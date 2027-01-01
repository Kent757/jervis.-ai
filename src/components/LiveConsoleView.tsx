import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Globe,
  Keyboard,
  Loader2,
  MapPin,
  Music,
  Search,
  Send,
  Terminal,
  X,
} from "lucide-react";
import { JarvisCoreCanvas, type JarvisState } from "./JarvisCoreCanvas";
import { AcousticRadarPanel, ManilaGlobePanel, type GlobeCoords } from "./JarvisHudFlanks";
import {
  HudMicIcon,
  HudMicOffIcon,
  HudResetIcon,
  HudShieldIcon,
  HudSpeakerIcon,
  HudSpeakerOffIcon,
  HudTranscriptIcon,
} from "./JarvisIcons";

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

interface ActionLink {
  label: string;
  url: string;
}

interface SearchSource {
  title: string;
  url: string;
}

interface ActiveAction {
  id: string;
  commandType: string;
  target: string;
  status?: "searching" | "done" | "error";
  summary?: string;
  sources?: SearchSource[];
  links: ActionLink[];
}

function detectDeviceInfo(): string {
  if (typeof navigator === "undefined") return "Unknown Device";
  const ua = navigator.userAgent || "";

  let platformLabel = "Device";
  if (/iPhone/i.test(ua)) platformLabel = "iPhone";
  else if (/iPad/i.test(ua)) platformLabel = "iPad";
  else if (/Android/i.test(ua)) platformLabel = /Mobile/i.test(ua) ? "Android Phone" : "Android Tablet";
  else if (/Windows/i.test(ua)) platformLabel = "Windows PC";
  else if (/Macintosh|Mac OS X/i.test(ua)) platformLabel = "Mac";
  else if (/CrOS/i.test(ua)) platformLabel = "Chromebook";
  else if (/Linux/i.test(ua)) platformLabel = "Linux PC";

  let browserLabel = "";
  if (/Edg\//i.test(ua)) browserLabel = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browserLabel = "Opera";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browserLabel = "Chrome";
  else if (/Firefox\//i.test(ua)) browserLabel = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserLabel = "Safari";

  return browserLabel ? `${platformLabel} · ${browserLabel}` : platformLabel;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function formatCommandSummary(type?: string, target?: string): string | null {
  if (!type || type === "none") return null;
  const labels: Record<string, string> = {
    open_app: `commands.open_app("${target || ""}")`,
    play_music: `commands.play_music("${target || ""}")`,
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
  text: "Handa na po si JARVIS sa real-time Gemini 4 Live mode (Philippine Time). Pindutin ang gitnang mic icon at magsalita ka lang—sasagot ako agad.",
  timestamp: formatPhTime(),
};

function PhClockHeader({ deviceLabel }: { deviceLabel: string }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clockText = new Intl.DateTimeFormat("en-PH", {
    timeZone: PH_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(now);
  const dateText = new Intl.DateTimeFormat("en-PH", {
    timeZone: PH_TIMEZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(now);

  return (
    <div className="flex flex-col items-center text-center">
      <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums tracking-[0.12em] text-[#C8DCFA]">
        <span>{clockText}</span>
        <span className="text-[#3C567A]" aria-hidden="true">·</span>
        <span className="text-[#7896C0]">{dateText}</span>
      </div>
      <p className="mt-1.5 font-mono text-[10px] tracking-[0.16em] text-[#5D7AA6]">
        PHILIPPINE TIME · {deviceLabel.toUpperCase()}
      </p>
    </div>
  );
}

export function LiveConsoleView() {
  const [messages, setMessages] = useState<MessageItem[]>([INITIAL_GREETING]);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [state, setState] = useState<JarvisState>("idle");
  const [micPct, setMicPct] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showTextBox, setShowTextBox] = useState(false);
  const [inputText, setInputText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [activeAction, setActiveAction] = useState<ActiveAction | null>(null);
  const [deviceLabel] = useState<string>(() => detectDeviceInfo());
  const [userCoords, setUserCoords] = useState<GlobeCoords | null>(null);
  const [locating, setLocating] = useState(false);

  const userCoordsRef = useRef<GlobeCoords | null>(null);
  userCoordsRef.current = userCoords;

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

  const connectAttemptIdRef = useRef(0);
  const lastChunkSigRef = useRef("");
  const lastSpeakingEndRef = useRef(0);
  const lastMicUpdateRef = useRef(0);
  const lastMicPctRef = useRef(0);

  const activeUserMsgIdRef = useRef<string | null>(null);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const audioLevelRef = useRef(0.08);
  const binsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const [screenAwake, setScreenAwake] = useState(false);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // already released
      }
    }
    if (mountedRef.current) setScreenAwake(false);
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    if (document.visibilityState !== "visible") return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!connectedRef.current || !mountedRef.current) {
        await sentinel.release().catch(() => {});
        return;
      }
      wakeLockRef.current = sentinel;
      setScreenAwake(true);
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
          if (mountedRef.current) setScreenAwake(false);
        }
      });
    } catch {
      // Browser/battery saver may decline wake lock silently
      if (mountedRef.current) setScreenAwake(false);
    }
  }, []);

  useEffect(() => {
    if (showTranscript) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, state, showTranscript]);

  const stopOutputAudio = useCallback(() => {
    for (const node of activeNodesRef.current) {
      node.onended = null;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // already stopped
      }
    }
    activeNodesRef.current.clear();
    nextStartTimeRef.current = 0;
    lastChunkSigRef.current = "";
    lastSpeakingEndRef.current = performance.now();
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
    connectAttemptIdRef.current += 1;
    connectedRef.current = false;
    activeUserMsgIdRef.current = null;
    activeAssistantMsgIdRef.current = null;
    lastChunkSigRef.current = "";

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
    void releaseWakeLock();

    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      navigator.mediaSession.playbackState = "none";
    }

    if (mountedRef.current) {
      setIsConnected(false);
      setIsConnecting(false);
      setState("idle");
    }
  }, [releaseWakeLock, stopMicCapture, stopOutputAudio]);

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

  // Keep screen awake + resume AudioContext cleanly when returning to the tab during a Live session
  useEffect(() => {
    if (!isConnected) {
      void releaseWakeLock();
      return;
    }

    void acquireWakeLock();

    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: "JARVIS Live Voice",
          artist: deviceLabel,
          album: "JARVIS Studio",
        });
        navigator.mediaSession.playbackState = "playing";
        navigator.mediaSession.setActionHandler("stop", () => {
          disconnectLive();
        });
        navigator.mediaSession.setActionHandler("pause", () => {
          disconnectLive();
        });
      } catch {
        // Unsupported Media Session action/metadata on older browsers
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && connectedRef.current) {
        void acquireWakeLock();
        if (inputCtxRef.current?.state === "suspended") {
          inputCtxRef.current.resume().catch(() => {});
        }
        if (outputCtxRef.current?.state === "suspended") {
          outputCtxRef.current.resume().catch(() => {});
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        try {
          navigator.mediaSession.setActionHandler("stop", null);
          navigator.mediaSession.setActionHandler("pause", null);
        } catch {
          // ignore
        }
      }
    };
  }, [acquireWakeLock, deviceLabel, disconnectLive, isConnected, releaseWakeLock]);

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
      if (!voiceEnabledRef.current || !base64Pcm) return;
      const sig = `${base64Pcm.length}:${base64Pcm.slice(0, 48)}:${base64Pcm.slice(-24)}`;
      if (sig === lastChunkSigRef.current) return;
      lastChunkSigRef.current = sig;

      const ctx = ensureOutputContext();
      const analyser = outputAnalyserRef.current;
      if (!analyser) return;

      const buffer = decodePcm24kToBuffer(ctx, base64Pcm);
      if (buffer.length === 0) return;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);

      const now = ctx.currentTime;
      const startAt =
        nextStartTimeRef.current > now ? nextStartTimeRef.current : now + 0.025;
      nextStartTimeRef.current = startAt + buffer.duration;

      activeNodesRef.current.add(source);
      if (mountedRef.current) setState("speaking");
      startOutputMeter();

      source.onended = () => {
        activeNodesRef.current.delete(source);
        try {
          source.disconnect();
        } catch {
          // ignore
        }
        if (activeNodesRef.current.size === 0) {
          lastSpeakingEndRef.current = performance.now();
        }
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
    const myAttempt = ++connectAttemptIdRef.current;
    setIsConnecting(true);
    setState("thinking");

    if (!navigator.mediaDevices?.getUserMedia) {
      if (myAttempt === connectAttemptIdRef.current) {
        setIsConnecting(false);
        setState("idle");
        setNotice("Hindi ma-access ang mikropono sa browser na ito. Buksan sa Chrome o Edge.");
      }
      return;
    }

    try {
      ensureOutputContext();

      // Capture microphone first with echo cancellation so speaker output won't loop back
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!mountedRef.current || myAttempt !== connectAttemptIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({ device: deviceLabel });
      if (userCoordsRef.current) {
        params.set("lat", userCoordsRef.current.lat.toFixed(5));
        params.set("lon", userCoordsRef.current.lon.toFixed(5));
      }
      const ws = new WebSocket(`${protocol}//${window.location.host}/live?${params.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (
          !mountedRef.current ||
          myAttempt !== connectAttemptIdRef.current ||
          ws !== wsRef.current
        ) {
          return;
        }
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
            if (
              !connectedRef.current ||
              myAttempt !== connectAttemptIdRef.current ||
              ws !== wsRef.current ||
              ws.readyState !== WebSocket.OPEN
            ) {
              return;
            }
            const channelData = ev.inputBuffer.getChannelData(0);

            // Calculate live RMS for visual mic meter
            let sqSum = 0;
            for (let i = 0; i < channelData.length; i++) {
              sqSum += channelData[i] * channelData[i];
            }
            const rms = Math.sqrt(sqSum / channelData.length);
            const pct = Math.min(100, Math.round(rms * 420));
            const nowMs = performance.now();
            if (
              nowMs - lastMicUpdateRef.current >= 150 &&
              Math.abs(pct - lastMicPctRef.current) >= 4
            ) {
              lastMicUpdateRef.current = nowMs;
              lastMicPctRef.current = pct;
              setMicPct(pct);
            }

            // Suppress quiet speaker-to-mic bleed while JARVIS speaks (+180ms echo tail),
            // while still letting deliberate louder user barge-in interrupt immediately
            const isJarvisSpeaking = activeNodesRef.current.size > 0;
            const inEchoTail = performance.now() - lastSpeakingEndRef.current < 180;
            if ((isJarvisSpeaking || inEchoTail) && rms < 0.075) {
              return;
            }

            if (!isJarvisSpeaking) {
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
          const cmdStatus =
            msg.status === "searching" || msg.status === "done" || msg.status === "error"
              ? msg.status
              : undefined;
          const summary = typeof msg.summary === "string" ? msg.summary : undefined;
          const links: ActionLink[] = Array.isArray(msg.links)
            ? msg.links.filter(
                (item): item is ActionLink =>
                  typeof item === "object" &&
                  item !== null &&
                  typeof (item as ActionLink).label === "string" &&
                  typeof (item as ActionLink).url === "string" &&
                  isSafeHttpUrl((item as ActionLink).url)
              )
            : [];
          const sources: SearchSource[] = Array.isArray(msg.sources)
            ? msg.sources.filter(
                (item): item is SearchSource =>
                  typeof item === "object" &&
                  item !== null &&
                  typeof (item as SearchSource).title === "string" &&
                  typeof (item as SearchSource).url === "string" &&
                  isSafeHttpUrl((item as SearchSource).url)
              )
            : [];

          if (requiresConfirmation) {
            const cmdId = `cmd-${Date.now()}`;
            setMessages((prev) => [
              ...prev,
              {
                id: cmdId,
                role: "assistant",
                text: `Sensitibong utos: ${target || commandType}. Mangyaring kumpirmahin muna.`,
                timestamp: formatPhTime(),
                commandType,
                commandTarget: target,
                confirmationRequired: true,
                confirmationStatus: "pending",
              },
            ]);
            setPendingConfirm({ messageId: cmdId, action: target || commandType, prompt });
          } else {
            if (
              commandType === "play_music" ||
              commandType === "search_web" ||
              commandType === "open_website" ||
              commandType === "open_app"
            ) {
              setActiveAction({
                id: `act-${Date.now()}`,
                commandType,
                target,
                status: cmdStatus,
                summary,
                sources,
                links,
              });
            }

            // Avoid duplicating a transcript bubble for the "searching" placeholder
            if (cmdStatus !== "searching") {
              const cmdId = `cmd-${Date.now()}`;
              const bubbleText =
                commandType === "play_music"
                  ? `Handa na ang music links para sa "${target}". Pindutin ang YouTube o Spotify button sa screen.`
                  : commandType === "search_web" && summary
                    ? `Live web search (${target}): ${summary}`
                    : commandType === "open_app"
                      ? `Hindi kayang direktang magbukas ng "${target}" mula sa browser. Gamitin ang downloadable JARVIS_AI Python app sa Windows.`
                      : `Action ready: ${commandType} (${target || "system"}).`;
              setMessages((prev) => [
                ...prev,
                {
                  id: cmdId,
                  role: "assistant",
                  text: bubbleText,
                  timestamp: formatPhTime(),
                  commandType,
                  commandTarget: target,
                },
              ]);
            }
          }
        } else if (type === "error") {
          setNotice(String(msg.message || "Nagkaproblema ang Gemini 4 Live session."));
          disconnectLive();
        } else if (type === "closed") {
          disconnectLive();
        }
      };

      ws.onerror = () => {
        if (!mountedRef.current || myAttempt !== connectAttemptIdRef.current || ws !== wsRef.current) return;
        setNotice("Hindi makakonekta sa Gemini 4 Live WebSocket server.");
        disconnectLive();
      };

      ws.onclose = () => {
        if (!mountedRef.current || myAttempt !== connectAttemptIdRef.current || ws !== wsRef.current) return;
        if (connectedRef.current) {
          disconnectLive();
        }
      };
    } catch (err) {
      if (myAttempt !== connectAttemptIdRef.current) return;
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
    deviceLabel,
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

  const handleRequestLocation = () => {
    setNotice(null);
    if (!navigator.geolocation) {
      setNotice("Hindi suportado ang geolocation sa browser na ito. Manila (PH) ang default.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextCoords: GlobeCoords = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        };
        setLocating(false);
        setUserCoords(nextCoords);
        userCoordsRef.current = nextCoords;
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              context: {
                device: deviceLabel,
                lat: nextCoords.lat,
                lon: nextCoords.lon,
              },
            })
          );
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setNotice("Na-block ang location permission. I-allow sa browser bar para mai-pin ang lokasyon mo.");
        } else {
          setNotice("Hindi makuha ang lokasyon ngayon. Manila (PH) pa rin ang default ng globo.");
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleReset = () => {
    disconnectLive();
    setPendingConfirm(null);
    setActiveAction(null);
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
      ? "Nagsasalita si JARVIS — puwede kang sumingit anytime"
      : state === "thinking"
        ? "Nag-iisip si JARVIS..."
        : isConnected
          ? "Live · Magsalita ka lang, real-time kami mag-uusap"
          : "Standby · Pindutin ang gitnang mic icon para magsimula";

  const outPct = state === "speaking" ? Math.min(100, Math.round(audioLevelRef.current * 100)) : 0;

  return (
    <div className="hud-grid-bg relative min-h-[calc(100vh-128px)] w-full overflow-hidden">
      <div
        className={`mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-8 px-4 py-8 sm:px-6 lg:px-8 ${
          showTranscript ? "lg:grid-cols-12 lg:items-stretch" : ""
        }`}
      >
        {/* Main JARVIS Core HUD Stage */}
        <section
          className={`flex flex-col items-center justify-between ${
            showTranscript ? "lg:col-span-5" : "w-full py-2"
          }`}
        >
          {/* Isolated live PH clock so ticks never re-render the core/HUD stage */}
          <PhClockHeader deviceLabel={deviceLabel} />

          {/* Single-mounted Core, Radar, and Globe arranged cleanly via CSS ordering */}
          <div
            className={`my-5 grid w-full items-center justify-items-center gap-6 ${
              showTranscript
                ? "grid-cols-1"
                : "grid-cols-2 md:flex md:flex-row md:justify-between md:px-2 lg:px-6"
            }`}
          >
            {/* Center Core Ring + Flanking real audio % markers */}
            <div
              className={`relative flex flex-col items-center justify-center ${
                showTranscript ? "" : "col-span-2 order-1 md:order-2"
              }`}
            >
              <div className="mb-1 flex flex-col items-center font-mono tabular-nums">
                <span className="text-[10px] tracking-[0.2em] text-[#5E7BA6]">
                  AUDIO LEVEL
                </span>
                <span className="mt-0.5 text-sm font-medium text-[#DCEBFF]">
                  {isConnected ? `${Math.max(micPct, outPct).toFixed(0)}%` : "0%"}
                </span>
              </div>

              <div className="relative flex items-center justify-center">
                {!showTranscript && (
                  <div className="pointer-events-none mr-1.5 hidden flex-col items-end font-mono text-[10px] tabular-nums text-[#6380AB] lg:flex">
                    <span>MIC</span>
                    <span className={isConnected ? "text-cyan-300" : "text-[#4D668C]"}>
                      {isConnected ? `${micPct}%` : "0%"}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCoreTap}
                  className="group relative flex items-center justify-center rounded-full transition-transform duration-200 hover:scale-[1.015] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                  aria-label={isConnected ? "Stop live voice session" : "Start live voice session"}
                >
                  <JarvisCoreCanvas
                    state={state}
                    audioLevelRef={audioLevelRef}
                    binsRef={binsRef}
                    isConnected={isConnected}
                  />
                </button>

                {!showTranscript && (
                  <div className="pointer-events-none ml-1.5 hidden flex-col items-start font-mono text-[10px] tabular-nums text-[#6380AB] lg:flex">
                    <span>OUT</span>
                    <span className={state === "speaking" ? "text-cyan-300" : "text-[#4D668C]"}>
                      {outPct}%
                    </span>
                  </div>
                )}
              </div>

              <p
                className={`mt-1 text-center text-xs font-medium ${
                  state === "thinking"
                    ? "text-amber-300"
                    : state === "listening"
                      ? "text-sky-300"
                      : state === "speaking"
                        ? "text-cyan-300"
                        : "text-[#86A2C9]"
                }`}
                aria-live="polite"
              >
                {statusText}
              </p>
            </div>

            {!showTranscript && (
              <div className="order-2 flex w-full justify-center md:order-1 md:w-[175px] md:shrink-0 md:justify-start lg:w-[200px]">
                <AcousticRadarPanel
                  state={state}
                  audioLevelRef={audioLevelRef}
                  binsRef={binsRef}
                  micPct={micPct}
                  isConnected={isConnected}
                />
              </div>
            )}

            {!showTranscript && (
              <div className="order-3 flex w-full justify-center md:w-[175px] md:shrink-0 md:justify-end lg:w-[200px]">
                <ManilaGlobePanel
                  state={state}
                  coords={userCoords}
                  label={userCoords ? "GPS LOCK" : "PH · PHT"}
                />
              </div>
            )}
          </div>

          {/* Alerts & sensitive confirmation card stay visible even when transcript is hidden */}
          {notice && (
            <div className="mb-4 flex w-full max-w-[460px] items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{notice}</span>
            </div>
          )}

          {pendingConfirm && (
            <div className="mb-4 w-full max-w-[480px] rounded-xl border border-amber-500/45 bg-[#191309]/95 p-4">
              <div className="flex items-start gap-3">
                <HudShieldIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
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

          {/* Always-visible Action / Media Card (play_music, live search_web, open_website, open_app) */}
          {activeAction && (
            <div className="mb-4 w-full max-w-[520px] rounded-2xl border border-[#1B3354] bg-[#07101F]/95 p-4 backdrop-blur-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  {activeAction.commandType === "play_music" ? (
                    <Music className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                  ) : activeAction.commandType === "search_web" ? (
                    activeAction.status === "searching" ? (
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-cyan-400" />
                    ) : (
                      <Search className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                    )
                  ) : activeAction.commandType === "open_website" ? (
                    <Globe className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                  ) : (
                    <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] tracking-[0.14em] text-[#6B87B0]">
                      {activeAction.commandType === "play_music"
                        ? "MUSIC LAUNCHER"
                        : activeAction.commandType === "search_web"
                          ? activeAction.status === "searching"
                            ? "SEARCHING WEB..."
                            : "LIVE WEB SEARCH"
                          : activeAction.commandType === "open_website"
                            ? "WEBSITE LAUNCHER"
                            : "DESKTOP ACTION (WINDOWS APP)"}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-medium text-[#E6F1FF]">
                      {activeAction.target || activeAction.commandType}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveAction(null)}
                  aria-label="Dismiss action card"
                  className="rounded-lg p-1 text-[#6B87B0] transition-colors hover:bg-[#11223B] hover:text-[#E6F1FF]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {activeAction.commandType === "play_music" && (
                <p className="mt-2 text-xs leading-relaxed text-[#9DB7DA]">
                  Bina-block ng browser ang automatic popup at background autoplay, kaya i-click na lang sa ibaba para tumugtog agad:
                </p>
              )}

              {activeAction.commandType === "open_app" && (
                <p className="mt-2 text-xs leading-relaxed text-[#9DB7DA]">
                  Hindi kayang direktang buksan o galawin ng web page ang Windows apps o cellphone dahil sa security sandbox. Gamitin ang downloadable <span className="font-mono text-cyan-300">JARVIS_AI</span> Python app sa <span className="text-[#E6F1FF]">Python Files</span> tab para sa totoong PC control.
                </p>
              )}

              {activeAction.summary && (
                <p className="mt-2 text-xs leading-relaxed text-[#CBE0FA]">
                  {activeAction.summary}
                </p>
              )}

              {activeAction.links.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeAction.links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/12 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-400 hover:bg-cyan-500/20 hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {link.label}
                    </a>
                  ))}
                </div>
              )}

              {activeAction.sources && activeAction.sources.length > 0 && (
                <div className="mt-3 border-t border-[#14253E] pt-2.5">
                  <p className="mb-1.5 font-mono text-[10px] tracking-[0.12em] text-[#6B87B0]">
                    SOURCES
                  </p>
                  <div className="flex flex-col gap-1">
                    {activeAction.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 truncate text-xs text-[#8AB4E8] transition-colors hover:text-cyan-300"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sleek Floating Icon Control Dock */}
          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#152842] bg-[#070E1A]/90 p-2 backdrop-blur-md">
              <button
                type="button"
                onClick={() => {
                  if (voiceEnabled) stopOutputAudio();
                  setVoiceEnabled((prev) => !prev);
                }}
                aria-label={voiceEnabled ? "Mute JARVIS voice" : "Unmute JARVIS voice"}
                title={voiceEnabled ? "Mute voice" : "Unmute voice"}
                className={`flex h-12 w-12 items-center justify-center rounded-xl border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  voiceEnabled
                    ? "border-[#1C3354] bg-[#0B1628] text-[#B8D2F2] hover:border-cyan-500/60 hover:text-cyan-200"
                    : "border-amber-500/40 bg-amber-950/30 text-amber-300 hover:border-amber-400"
                }`}
              >
                {voiceEnabled ? (
                  <HudSpeakerIcon className="h-5 w-5" />
                ) : (
                  <HudSpeakerOffIcon className="h-5 w-5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleLive}
                aria-label={isConnected || isConnecting ? "End live voice session" : "Start live voice session"}
                title={isConnecting ? "Connecting..." : isConnected ? "End Live" : "Start Live"}
                className={`flex h-14 w-14 items-center justify-center rounded-xl border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                  isConnected
                    ? "border-cyan-300 bg-cyan-400 text-[#030B14] shadow-[0_0_24px_rgba(34,211,238,0.45)] hover:bg-cyan-300"
                    : isConnecting
                      ? "border-amber-400/70 bg-amber-500/20 text-amber-200"
                      : "border-cyan-500/60 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 hover:text-cyan-100"
                }`}
              >
                {isConnected || isConnecting ? (
                  <HudMicOffIcon className="h-6 w-6" />
                ) : (
                  <HudMicIcon className="h-6 w-6" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowTranscript((prev) => !prev)}
                aria-expanded={showTranscript}
                aria-label={showTranscript ? "Hide live transcript" : "Show live transcript"}
                title={showTranscript ? "Hide Transcript" : "Show Transcript"}
                className={`flex h-12 w-12 items-center justify-center rounded-xl border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  showTranscript
                    ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                    : "border-[#1C3354] bg-[#0B1628] text-[#B8D2F2] hover:border-cyan-500/60 hover:text-cyan-200"
                }`}
              >
                <HudTranscriptIcon className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={handleRequestLocation}
                disabled={locating}
                aria-label={userCoords ? "Refresh device GPS location" : "Enable device GPS location"}
                title={userCoords ? "Location locked (click to refresh)" : "Enable Location"}
                className={`flex h-12 w-12 items-center justify-center rounded-xl border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-60 ${
                  userCoords
                    ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                    : "border-[#1C3354] bg-[#0B1628] text-[#B8D2F2] hover:border-cyan-500/60 hover:text-cyan-200"
                }`}
              >
                {locating ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <MapPin className="h-5 w-5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset voice session"
                title="Reset session"
                className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#1C3354] bg-[#0B1628] text-[#B8D2F2] transition-all duration-150 hover:border-cyan-500/60 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <HudResetIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[10px] tracking-[0.12em] text-[#5E7BA6]">
              <span>{voiceEnabled ? "AUDIO ON" : "MUTED"}</span>
              <span aria-hidden="true">·</span>
              <span>{isConnecting ? "CONNECTING" : isConnected ? "END LIVE" : "START LIVE"}</span>
              <span aria-hidden="true">·</span>
              <span>{showTranscript ? "HIDE LOG" : "TRANSCRIPT"}</span>
              <span aria-hidden="true">·</span>
              <span>{userCoords ? "GPS ON" : "LOCATION"}</span>
              {screenAwake && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-400">SCREEN AWAKE</span>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Right Panel: Optional Live Streaming Conversation Transcript */}
        {showTranscript && (
          <section className="flex min-h-[540px] flex-col rounded-2xl border border-[#14253E] bg-[#060D19]/92 backdrop-blur-md lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14253E] px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-[#E6F1FF]">
                  Live Transcript
                </h2>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-[#7896C0]">
                  {messages.length} {messages.length === 1 ? "message" : "messages"} · Real-time audio
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowTextBox((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1C3354] bg-[#0B1628] px-3 py-1.5 text-xs font-medium text-[#9DB7DA] transition-colors hover:border-cyan-500/50 hover:text-[#E6F1FF]"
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
                          : "border border-[#152842] bg-[#040913] text-[#E6F1FF]"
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

            {showTextBox && (
              <form
                onSubmit={sendTypedMessage}
                className="flex items-center gap-2.5 border-t border-[#14253E] px-6 py-4"
              >
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Mag-type ng mensahe habang naka-Live..."
                  className="min-h-[42px] flex-1 rounded-lg border border-[#192948] bg-[#03070E] px-4 text-sm text-[#E6F1FF] placeholder-[#6580A8] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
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
        )}
      </div>
    </div>
  );
}
