import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  Keyboard,
  Mic,
  MicOff,
  Radio,
  RotateCcw,
  Send,
  ShieldAlert,
  Terminal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AudioWaveform } from "./AudioWaveform";
import { JarvisCoreCanvas, type JarvisState } from "./JarvisCoreCanvas";

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  commandType?: string;
  commandTarget?: string;
  confirmationRequired?: boolean;
  confirmationStatus?: "pending" | "confirmed" | "cancelled";
}

interface PendingConfirm {
  messageId: string;
  action: string;
  prompt: string;
}

const PH_TIMEZONE = "Asia/Manila";

function formatPhTime(): string {
  return new Intl.DateTimeFormat("fil-PH", {
    timeZone: PH_TIMEZONE,
    timeStyle: "short",
  }).format(new Date());
}

function formatCommandSummary(type?: string, target?: string): string | null {
  if (!type || type === "none") return null;
  const labels: Record<string, string> = {
    open_app: `commands.open_app("${target || ""}")`,
    search_web: `commands.search_web("${target || ""}")`,
    open_website: `commands.open_website("${target || ""}")`,
    get_datetime: "commands.get_datetime()",
    system_status: "commands.get_system_status()",
    take_screenshot: "commands.take_screenshot()",
    sensitive_power: `commands.run_sensitive_power_action("${target || ""}")`,
  };
  return labels[type] || `commands.execute("${type}")`;
}

// Convert Float32 microphone samples to 16-bit little-endian PCM base64 (16kHz input)
function downsampleFloat32ToInt16Base64(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000
): string {
  let samples: Float32Array;
  if (inputRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputRate / targetRate;
    const outLength = Math.max(1, Math.round(input.length / ratio));
    samples = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const idx = Math.min(input.length - 1, Math.floor(i * ratio));
      samples[i] = input[idx];
    }
  }

  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const bytes = new Uint8Array(pcm16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// Decode 24kHz raw 16-bit little-endian PCM base64 into an AudioBuffer
function decodePcm24kToBuffer(ctx: AudioContext, base64: string): AudioBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const buffer = ctx.createBuffer(1, sampleCount, 24000);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    channel[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return buffer;
}

const INITIAL_GREETING: MessageItem = {
  id: "init-greeting",
  role: "assistant",
  text: "Handa na po si JARVIS sa real-time Gemini 4 Live mode (Philippine Time). Pindutin ang Start Live at magsalita ka lang—sasagot ako agad.",
  timestamp: formatPhTime(),
};

export function LiveConsoleView() {
  const [messages, setMessages] = useState<MessageItem[]>([INITIAL_GREETING]);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [state, setState] = useState<JarvisState>("idle");
  const [micPct, setMicPct] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showTextBox, setShowTextBox] = useState(false);
  const [inputText, setInputText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const muteGainRef = useRef<GainNode | null>(null);

  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const activeNodesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const outputRafRef = useRef(0);

  const voiceEnabledRef = useRef(true);
  voiceEnabledRef.current = voiceEnabled;
  const connectedRef = useRef(false);
  connectedRef.current = isConnected;

  const activeUserMsgIdRef = useRef<string | null>(null);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const audioLevelRef = useRef(0.08);
  const binsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, state]);

  const stopOutputAudio = useCallback(() => {
    for (const node of activeNodesRef.current) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // already stopped
      }
    }
    activeNodesRef.current.clear();
    nextStartTimeRef.current = 0;
    if (outputRafRef.current) {
      cancelAnimationFrame(outputRafRef.current);
      outputRafRef.current = 0;
    }
    binsRef.current = [];
    audioLevelRef.current = 0.08;
  }, []);

  const stopMicCapture = useCallback(() => {
    try {
      processorRef.current?.disconnect();
      inputSourceRef.current?.disconnect();
      muteGainRef.current?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    if (processorRef.current) processorRef.current.onaudioprocess = null;
    processorRef.current = null;
    inputSourceRef.current = null;
    muteGainRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputCtxRef.current && inputCtxRef.current.state !== "closed") {
      inputCtxRef.current.close().catch(() => {});
    }
    inputCtxRef.current = null;
    setMicPct(0);
  }, []);

  const disconnectLive = useCallback(() => {
    connectedRef.current = false;
    activeUserMsgIdRef.current = null;
    activeAssistantMsgIdRef.current = null;

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
    }

    stopMicCapture();
    stopOutputAudio();

    if (mountedRef.current) {
      setIsConnected(false);
      setIsConnecting(false);
      setState("idle");
    }
  }, [stopMicCapture, stopOutputAudio]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      disconnectLive();
      if (outputCtxRef.current && outputCtxRef.current.state !== "closed") {
        outputCtxRef.current.close().catch(() => {});
      }
      outputCtxRef.current = null;
    };
  }, [disconnectLive]);

  const ensureOutputContext = useCallback(() => {
    if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 24000 });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.connect(ctx.destination);
      outputCtxRef.current = ctx;
      outputAnalyserRef.current = analyser;
    }
    if (outputCtxRef.current.state === "suspended") {
      outputCtxRef.current.resume().catch(() => {});
    }
    return outputCtxRef.current;
  }, []);

  const startOutputMeter = useCallback(() => {
    if (outputRafRef.current) return;
    const analyser = outputAnalyserRef.current;
    if (!analyser) return;
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (activeNodesRef.current.size === 0) {
        outputRafRef.current = 0;
        binsRef.current = [];
        audioLevelRef.current = 0.08;
        if (mountedRef.current && connectedRef.current) {
          setState("listening");
        }
        return;
      }
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      const bins: number[] = [];
      for (let i = 0; i < freqData.length; i++) {
        const v = freqData[i] / 255;
        bins.push(v);
        sum += v;
      }
      binsRef.current = bins;
      audioLevelRef.current = Math.min(1, (sum / freqData.length) * 2.3);
      outputRafRef.current = requestAnimationFrame(tick);
    };
    outputRafRef.current = requestAnimationFrame(tick);
  }, []);

  const schedulePcmChunk = useCallback(
    (base64Pcm: string) => {
      if (!voiceEnabledRef.current) return;
      const ctx = ensureOutputContext();
      const analyser = outputAnalyserRef.current;
      if (!analyser) return;

      const buffer = decodePcm24kToBuffer(ctx, base64Pcm);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
      nextStartTimeRef.current = startAt + buffer.duration;

      activeNodesRef.current.add(source);
      if (mountedRef.current) setState("speaking");
      startOutputMeter();

      source.onended = () => {
        activeNodesRef.current.delete(source);
      };
      source.start(startAt);
    },
    [ensureOutputContext, startOutputMeter]
  );

  const appendOrUpdateTranscript = useCallback(
    (role: "user" | "assistant", chunk: string) => {
      const cleaned = chunk;
      if (!cleaned) return;
      const idRef = role === "user" ? activeUserMsgIdRef : activeAssistantMsgIdRef;

      setMessages((prev) => {
        if (!idRef.current) {
          const newId = `${role === "user" ? "u" : "a"}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 6)}`;
          idRef.current = newId;
          if (role === "assistant") {
            // New model turn resets active user bubble for next sentence
            activeUserMsgIdRef.current = null;
          }
          return [
            ...prev,
            {
              id: newId,
              role,
              text: cleaned.trimStart(),
              timestamp: formatPhTime(),
            },
          ];
        }

        const targetId = idRef.current;
        return prev.map((m) =>
          m.id === targetId ? { ...m, text: `${m.text}${cleaned}` } : m
        );
      });
    },
    []
  );

  const startLiveSession = useCallback(async () => {
    setNotice(null);
    disconnectLive();
    setIsConnecting(true);
    setState("thinking");

    if (!navigator.mediaDevices?.getUserMedia) {
      setIsConnecting(false);
      setState("idle");
      setNotice("Hindi ma-access ang mikropono sa browser na ito. Buksan sa Chrome o Edge.");
      return;
    }

    try {
      ensureOutputContext();

      // Capture microphone first so permission errors are caught immediately
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        const type = String(msg.type || "");
        if (type === "ready") {
          setIsConnecting(false);
          setIsConnected(true);
          connectedRef.current = true;
          setState("listening");

          // Start 16kHz PCM mic streaming immediately once Live session is open
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const inputCtx = new AudioCtx({ sampleRate: 16000 });
          if (inputCtx.state === "suspended") inputCtx.resume().catch(() => {});
          inputCtxRef.current = inputCtx;

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(2048, 1, 1);
          // Zero-gain node prevents mic feedback while keeping onaudioprocess active
          const muteGain = inputCtx.createGain();
          muteGain.gain.value = 0;

          inputSourceRef.current = source;
          processorRef.current = processor;
          muteGainRef.current = muteGain;

          processor.onaudioprocess = (ev) => {
            if (!connectedRef.current || ws.readyState !== WebSocket.OPEN) return;
            const channelData = ev.inputBuffer.getChannelData(0);

            // Calculate live RMS for visual mic meter
            let sqSum = 0;
            for (let i = 0; i < channelData.length; i++) {
              sqSum += channelData[i] * channelData[i];
            }
            const rms = Math.sqrt(sqSum / channelData.length);
            const pct = Math.min(100, Math.round(rms * 420));
            setMicPct(pct);

            // Only override waveform with mic energy when JARVIS isn't speaking
            if (activeNodesRef.current.size === 0) {
              audioLevelRef.current = Math.min(1, rms * 5.2);
            }

            const base64 = downsampleFloat32ToInt16Base64(channelData, inputCtx.sampleRate, 16000);
            ws.send(JSON.stringify({ audio: base64 }));
          };

          source.connect(processor);
          processor.connect(muteGain);
          muteGain.connect(inputCtx.destination);
        } else if (type === "audio" && typeof msg.data === "string") {
          schedulePcmChunk(msg.data);
        } else if (type === "input_transcript" && typeof msg.text === "string") {
          appendOrUpdateTranscript("user", msg.text);
        } else if (type === "output_transcript" && typeof msg.text === "string") {
          appendOrUpdateTranscript("assistant", msg.text);
        } else if (type === "interrupted") {
          stopOutputAudio();
          activeAssistantMsgIdRef.current = null;
          setState("listening");
        } else if (type === "turn_complete") {
          activeUserMsgIdRef.current = null;
          activeAssistantMsgIdRef.current = null;
          if (activeNodesRef.current.size === 0 && connectedRef.current) {
            setState("listening");
          }
        } else if (type === "command") {
          const commandType = String(msg.commandType || "none");
          const target = String(msg.target || "");
          const requiresConfirmation = Boolean(msg.requiresConfirmation);
          const prompt = String(
            msg.prompt || `Sigurado ka bang gusto mong isagawa ang '${target || commandType}'?`
          );
          const cmdId = `cmd-${Date.now()}`;
          setMessages((prev) => [
            ...prev,
            {
              id: cmdId,
              role: "assistant",
              text: requiresConfirmation
                ? `Sensitibong utos: ${target || commandType}. Mangyaring kumpirmahin muna.`
                : `Aprubadong Windows command ready: ${commandType} (${target || "system"}).`,
              timestamp: formatPhTime(),
              commandType,
              commandTarget: target,
              confirmationRequired: requiresConfirmation,
              confirmationStatus: requiresConfirmation ? "pending" : undefined,
            },
          ]);
          if (requiresConfirmation) {
            setPendingConfirm({ messageId: cmdId, action: target || commandType, prompt });
          }
        } else if (type === "error") {
          setNotice(String(msg.message || "Nagkaproblema ang Gemini 4 Live session."));
          disconnectLive();
        } else if (type === "closed") {
          disconnectLive();
        }
      };

      ws.onerror = () => {
        if (!mountedRef.current) return;
        setNotice("Hindi makakonekta sa Gemini 4 Live WebSocket server.");
        disconnectLive();
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        if (connectedRef.current) {
          disconnectLive();
        }
      };
    } catch (err) {
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setNotice("Na-block ang mikropono. I-allow ang Microphone sa browser bar o buksan sa bagong tab.");
      } else if (name === "NotFoundError") {
        setNotice("Walang nakitang mikropono sa iyong computer.");
      } else {
        setNotice("Hindi mabuksan ang real-time voice session. Pakisuri ang mikropono.");
      }
      disconnectLive();
    }
  }, [
    appendOrUpdateTranscript,
    disconnectLive,
    ensureOutputContext,
    schedulePcmChunk,
    stopOutputAudio,
  ]);

  const handleToggleLive = () => {
    if (isConnected || isConnecting) disconnectLive();
    else void startLiveSession();
  };

  const handleCoreTap = () => {
    if (state === "speaking") {
      stopOutputAudio();
      activeAssistantMsgIdRef.current = null;
      setState("listening");
      return;
    }
    handleToggleLive();
  };

  const sendTypedMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text) return;
    setInputText("");

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", text, timestamp: formatPhTime() },
      ]);
      activeUserMsgIdRef.current = null;
      activeAssistantMsgIdRef.current = null;
      wsRef.current.send(JSON.stringify({ text }));
      setState("thinking");
    } else {
      setNotice("Pindutin muna ang Start Live para makapagpadala sa real-time session.");
    }
  };

  const handleConfirmDecision = (approved: boolean) => {
    if (!pendingConfirm) return;
    const target = pendingConfirm;
    setPendingConfirm(null);
    setMessages((prev) => [
      ...prev.map((m) =>
        m.id === target.messageId
          ? {
              ...m,
              confirmationStatus: (approved ? "confirmed" : "cancelled") as
                | "confirmed"
                | "cancelled",
            }
          : m
      ),
      {
        id: `cf-${Date.now()}`,
        role: "assistant",
        text: approved
          ? `Kinumpirma mo ang "${target.action}". Sa Windows desktop app, ipapatupad ito ng commands.py.`
          : `Kinansela ko po ang "${target.action}". Walang binago sa system.`,
        timestamp: formatPhTime(),
      },
    ]);
  };

  const handleReset = () => {
    disconnectLive();
    setPendingConfirm(null);
    setNotice(null);
    setMessages([
      {
        id: `reset-${Date.now()}`,
        role: "assistant",
        text: "Na-reset na ang session. Pindutin ang Start Live para sa bagong real-time usapan.",
        timestamp: formatPhTime(),
      },
    ]);
  };

  const statusText = isConnecting
    ? "Kumokonekta sa Gemini 4 Live..."
    : state === "speaking"
      ? "Nagsasalita si JARVIS... (puwede kang sumingit anytime)"
      : state === "thinking"
        ? "Nag-iisip si JARVIS..."
        : isConnected
          ? "Live! Magsalita ka lang—real-time kami mag-uusap"
          : "Handa — Pindutin ang Start Live";

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:items-stretch lg:px-8">
      {/* Left Anchor: Real-Time Gemini 4 Live Core */}
      <section className="flex flex-col justify-between rounded-2xl border border-[#192948] bg-[#0A1222] p-6 lg:col-span-5">
        <div className="flex items-center justify-between gap-4 border-b border-[#192948] pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#E6F1FF]">
              JARVIS Voice Console
            </h1>
            <p className="mt-1 text-xs text-[#8AA4C8]">
              Gemini 4 Live · Real-time streaming · Philippine Time (PHT)
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-2 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div className="my-4 flex flex-col items-center justify-center">
          <button
            type="button"
            onClick={handleCoreTap}
            className="relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            aria-label={isConnected ? "Stop live voice session" : "Start live voice session"}
          >
            <JarvisCoreCanvas state={state} audioLevelRef={audioLevelRef} />
          </button>

          <div className="mt-2 flex items-center gap-2 text-sm font-medium" aria-live="polite">
            {state === "listening" && <Mic className="h-4 w-4 text-sky-400" />}
            {state === "thinking" && <Brain className="h-4 w-4 text-amber-400" />}
            {state === "speaking" && <Volume2 className="h-4 w-4 text-cyan-300" />}
            {state === "idle" && <Radio className="h-4 w-4 text-cyan-400" />}
            <span
              className={
                state === "thinking"
                  ? "text-amber-300"
                  : state === "listening"
                    ? "text-sky-300"
                    : "text-cyan-300"
              }
            >
              {statusText}
            </span>
          </div>

          <div className="mt-3 w-full">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#7C99C4]">
              <span>Mic stream (16 kHz PCM)</span>
              <span>{isConnected ? `${micPct}%` : "Standby"}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#111C33]">
              <div
                className="h-full bg-cyan-400 transition-all duration-75"
                style={{ width: `${isConnected ? Math.max(2, micPct) : 0}%` }}
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#192948] bg-[#05080F] px-3 py-2">
          <AudioWaveform state={state} audioLevelRef={audioLevelRef} binsRef={binsRef} />
        </div>

        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>{notice}</span>
          </div>
        )}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={handleToggleLive}
            className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              isConnected || isConnecting
                ? "bg-sky-400 text-[#04101A] hover:bg-sky-300"
                : "bg-cyan-500 text-[#04101A] hover:bg-cyan-400"
            }`}
          >
            {isConnected || isConnecting ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            {isConnecting ? "Connecting..." : isConnected ? "End Live" : "Start Live"}
          </button>

          <button
            type="button"
            onClick={() => {
              if (voiceEnabled) stopOutputAudio();
              setVoiceEnabled((prev) => !prev);
            }}
            className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              voiceEnabled
                ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                : "border-[#192948] bg-[#111C33] text-[#8AA4C8] hover:border-cyan-500/50"
            }`}
          >
            {voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {voiceEnabled ? "Voice On" : "Muted"}
          </button>
        </div>

        <p className="mt-3 text-center text-xs text-[#6F8BB5]">
          Real-time bidirectional voice · Deep male Charon voice · Instant barge-in
        </p>
      </section>

      {/* Right Panel: Live Streaming Conversation Transcript */}
      <section className="flex min-h-[560px] flex-col rounded-2xl border border-[#192948] bg-[#0A1222] lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#192948] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#E6F1FF]">
              Live Transcript
            </h2>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-[#8AA4C8]">
              {messages.length} {messages.length === 1 ? "message" : "messages"} · Real-time audio
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowTextBox((prev) => !prev)}
            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#9DB7DA] transition-colors hover:border-cyan-500/50 hover:text-[#E6F1FF]"
          >
            <Keyboard className="h-3.5 w-3.5" />
            {showTextBox ? "Hide Keyboard" : "Type instead"}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5" style={{ maxHeight: "520px" }}>
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const commandCall = formatCommandSummary(msg.commandType, msg.commandTarget);
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 ${
                    isUser
                      ? "bg-[#112647] text-[#F1F7FF]"
                      : "border border-[#192948] bg-[#070C16] text-[#E6F1FF]"
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#7C99C4]">
                    <span className={isUser ? "text-sky-300" : "text-cyan-400"}>
                      {isUser ? "Ikaw" : "JARVIS"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{msg.timestamp}</span>
                  </div>
                  <p className="text-sm leading-relaxed">{msg.text}</p>

                  {commandCall && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#192948] bg-[#0A1222] px-3 py-2 font-mono text-xs text-cyan-300">
                      <Terminal className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      <span className="break-all">{commandCall}</span>
                      <span className="ml-auto font-sans text-[11px] text-[#7C99C4]">
                        {msg.confirmationRequired
                          ? msg.confirmationStatus === "confirmed"
                            ? "Confirmed (demo)"
                            : msg.confirmationStatus === "cancelled"
                              ? "Cancelled"
                              : "Awaiting confirmation"
                          : "Windows preview"}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={scrollEndRef} />
        </div>

        {pendingConfirm && (
          <div className="mx-6 mb-4 rounded-xl border border-amber-500/45 bg-[#191309] p-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-amber-200">
                  Kailangan ng kumpirmasyon para sa sensitibong aksyon
                </p>
                <p className="mt-1 text-xs leading-relaxed text-amber-100/85">
                  {pendingConfirm.prompt}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmDecision(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-[#0B0904] transition-colors hover:bg-amber-400"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Kumpirmahin
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmDecision(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C364A] bg-[#111C33] px-3.5 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:bg-[#192948]"
                  >
                    <X className="h-3.5 w-3.5" />
                    Kanselahin
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {showTextBox && (
          <form
            onSubmit={sendTypedMessage}
            className="flex items-center gap-2.5 border-t border-[#192948] px-6 py-4"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Mag-type ng mensahe habang naka-Live..."
              className="min-h-[42px] flex-1 rounded-lg border border-[#192948] bg-[#05080F] px-4 text-sm text-[#E6F1FF] placeholder-[#6580A8] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || !isConnected}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-sky-500 px-4 text-sm font-semibold text-[#04101A] transition-colors hover:bg-sky-400 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
