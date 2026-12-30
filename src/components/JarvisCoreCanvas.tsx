import { useEffect, useRef } from "react";

export type JarvisState = "idle" | "listening" | "thinking" | "speaking";

interface JarvisCoreCanvasProps {
  state: JarvisState;
  audioLevelRef: React.MutableRefObject<number>;
  binsRef?: React.MutableRefObject<number[]>;
  isConnected?: boolean;
}

const STATE_PALETTE: Record<
  JarvisState,
  { arcA: string; arcB: string; glow: string; label: string; labelColor: string }
> = {
  idle: {
    arcA: "#22D3EE",
    arcB: "#6366F1",
    glow: "rgba(34, 211, 238, 0.14)",
    label: "STANDBY",
    labelColor: "rgba(148, 179, 214, 0.72)",
  },
  listening: {
    arcA: "#22D3EE",
    arcB: "#818CF8",
    glow: "rgba(56, 189, 248, 0.28)",
    label: "LISTENING...",
    labelColor: "rgba(125, 211, 252, 0.92)",
  },
  thinking: {
    arcA: "#F59E0B",
    arcB: "#38BDF8",
    glow: "rgba(245, 158, 11, 0.24)",
    label: "THINKING...",
    labelColor: "rgba(252, 211, 77, 0.92)",
  },
  speaking: {
    arcA: "#06B6D4",
    arcB: "#60A5FA",
    glow: "rgba(34, 211, 238, 0.34)",
    label: "SPEAKING...",
    labelColor: "rgba(103, 232, 249, 0.96)",
  },
};

export function JarvisCoreCanvas({
  state,
  audioLevelRef,
  binsRef,
  isConnected = false,
}: JarvisCoreCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisState>(state);
  const connectedRef = useRef<boolean>(isConnected);
  stateRef.current = state;
  connectedRef.current = isConnected;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let phase = 0;
    let smoothLevel = 0.06;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.max(Math.min(rect.width, rect.height), 260);
      if (
        canvas.width !== Math.round(rect.width * dpr) ||
        canvas.height !== Math.round(rect.height * dpr)
      ) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const baseR = size * 0.38;
      const activeState = stateRef.current;
      const palette = STATE_PALETTE[activeState];

      const speed = prefersReduced
        ? 0
        : activeState === "thinking"
          ? 0.028
          : activeState === "speaking"
            ? 0.022
            : activeState === "listening"
              ? 0.015
              : 0.006;
      phase += speed;

      const targetLevel =
        activeState === "speaking" || activeState === "listening"
          ? Math.max(0.14, audioLevelRef.current)
          : activeState === "thinking"
            ? 0.28 + 0.1 * Math.sin(phase * 4.2)
            : 0.05 + 0.025 * Math.sin(phase * 2);
      smoothLevel += (targetLevel - smoothLevel) * 0.14;

      // Ambient dark obsidian halo behind ring
      const auraR = baseR * (1.36 + smoothLevel * 0.18);
      const aura = ctx.createRadialGradient(cx, cy, baseR * 0.35, cx, cy, auraR);
      aura.addColorStop(0, palette.glow);
      aura.addColorStop(0.55, "rgba(8, 22, 42, 0.18)");
      aura.addColorStop(1, "rgba(3, 7, 14, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Outermost precision radial compass tick ring (72 ticks)
      const tickOuter = baseR * 1.18;
      ctx.lineWidth = 1;
      for (let i = 0; i < 72; i++) {
        const angle = (i / 72) * Math.PI * 2 + phase * 0.08;
        const isMajor = i % 6 === 0;
        const isMid = i % 3 === 0;
        const tickLen = isMajor ? 10 : isMid ? 6 : 3.5;
        ctx.strokeStyle = isMajor
          ? "rgba(103, 232, 249, 0.42)"
          : "rgba(56, 189, 248, 0.18)";
        ctx.beginPath();
        ctx.moveTo(
          cx + Math.cos(angle) * (tickOuter - tickLen),
          cy + Math.sin(angle) * (tickOuter - tickLen)
        );
        ctx.lineTo(
          cx + Math.cos(angle) * tickOuter,
          cy + Math.sin(angle) * tickOuter
        );
        ctx.stroke();
      }

      // Faint outer structural circle
      ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.07, 0, Math.PI * 2);
      ctx.stroke();

      // Sleek dual-color opposing thin arc rings (layered translucent glow — zero expensive shadowBlur)
      const outerArcR = baseR * 1.01 + smoothLevel * 3;
      ctx.save();
      ctx.lineCap = "round";

      const startA = phase * 0.9 + Math.PI * 0.62;
      const startB = -phase * 0.72 - Math.PI * 0.36;

      // Soft outer halo stroke layer
      ctx.globalAlpha = 0.24 + smoothLevel * 0.14;
      ctx.lineWidth = 7;
      ctx.strokeStyle = palette.arcA;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR, startA, startA + Math.PI * 0.68);
      ctx.stroke();

      ctx.strokeStyle = palette.arcB;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR - 1, startB, startB + Math.PI * 0.62);
      ctx.stroke();

      // Primary crisp cyan-teal sweeping arc
      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.arcA;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR, startA, startA + Math.PI * 0.68);
      ctx.stroke();

      // Subtle trailing cyan micro-arc
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR, startA - 0.36, startA - 0.12);
      ctx.stroke();

      // Secondary crisp periwinkle/indigo counter-arc
      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.arcB;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR - 1, startB, startB + Math.PI * 0.62);
      ctx.stroke();

      // Fine inner secondary accent arcs
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = palette.arcA;
      ctx.globalAlpha = 0.7;
      const innerArcR = baseR * 0.87;
      ctx.beginPath();
      ctx.arc(cx, cy, innerArcR, phase * 1.3 + 0.4, phase * 1.3 + 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, innerArcR, phase * 1.3 + Math.PI + 0.6, phase * 1.3 + Math.PI + 1.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();

      // Faint hairline orbit around the dark inner disc
      ctx.strokeStyle = "rgba(56, 189, 248, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.8, 0, Math.PI * 2);
      ctx.stroke();

      // Dark translucent obsidian inner glass core (hollow, NOT a bright blob)
      const coreR = baseR * 0.72;
      const innerGrad = ctx.createRadialGradient(cx, cy, coreR * 0.12, cx, cy, coreR);
      innerGrad.addColorStop(0, "rgba(7, 17, 32, 0.92)");
      innerGrad.addColorStop(0.75, "rgba(4, 10, 20, 0.96)");
      innerGrad.addColorStop(1, "rgba(12, 42, 68, 0.5)");
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Crisp inner rim ring pulsing subtly with audio
      ctx.strokeStyle =
        activeState === "thinking"
          ? "rgba(245, 158, 11, 0.45)"
          : `rgba(56, 189, 248, ${0.22 + smoothLevel * 0.42})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.stroke();

      // Small glowing lower arc inside inner glass (matches reference screenshot detail)
      ctx.save();
      ctx.strokeStyle = palette.arcA;
      ctx.globalAlpha = 0.55 + smoothLevel * 0.35;
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 0.84, Math.PI * 0.28, Math.PI * 0.72);
      ctx.stroke();
      ctx.restore();

      // Centered tracked wordmark inside core
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(230, 241, 255, 0.94)";
      ctx.font = `600 ${Math.round(baseR * 0.145)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText("J . A . R . V . I . S", cx, cy - baseR * 0.14);

      // Subtle state line below wordmark
      ctx.fillStyle = palette.labelColor;
      ctx.font = `500 ${Math.max(9, Math.round(baseR * 0.072))}px "JetBrains Mono", ui-monospace, monospace`;
      const stateLabel =
        connectedRef.current || activeState !== "idle" ? palette.label : "TAP TO CONNECT";
      ctx.fillText(stateLabel, cx, cy + baseR * 0.04);

      // Delicate live audio waveform line inside core (matches screenshot center line)
      const waveW = coreR * 0.88;
      const waveY = cy + baseR * 0.24;
      const samples = 40;
      const liveBins = binsRef?.current;
      ctx.strokeStyle = palette.arcA;
      ctx.globalAlpha = activeState === "idle" ? 0.35 : 0.88;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const x = cx - waveW / 2 + u * waveW;
        const envelope = Math.sin(u * Math.PI);
        let amp: number;
        if (
          liveBins &&
          liveBins.length > 0 &&
          (activeState === "speaking" || activeState === "listening")
        ) {
          const idx = Math.min(liveBins.length - 1, Math.floor(u * liveBins.length));
          amp = (liveBins[idx] || 0) * baseR * 0.18 * envelope;
        } else {
          amp =
            Math.sin(u * 14 + phase * 5) *
            Math.cos(u * 6 - phase * 3) *
            baseR *
            (activeState === "idle" ? 0.025 : 0.08 + smoothLevel * 0.12) *
            envelope;
        }
        const y = waveY + amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, binsRef]);

  return (
    <canvas
      ref={canvasRef}
      className="h-[320px] w-full max-w-[380px] select-none sm:h-[360px]"
      aria-label={`JARVIS AI core visualizer in ${state} state`}
    />
  );
}
