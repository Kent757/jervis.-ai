import { useEffect, useRef } from "react";

export type JarvisState = "idle" | "listening" | "thinking" | "speaking";

interface JarvisCoreCanvasProps {
  state: JarvisState;
  audioLevelRef: React.MutableRefObject<number>;
}

const STATE_PALETTE: Record<JarvisState, { primary: string; secondary: string; glow: string }> = {
  idle: { primary: "#06B6D4", secondary: "#0284C7", glow: "rgba(6, 182, 212, 0.22)" },
  listening: { primary: "#38BDF8", secondary: "#0EA5E9", glow: "rgba(56, 189, 248, 0.36)" },
  thinking: { primary: "#F59E0B", secondary: "#38BDF8", glow: "rgba(245, 158, 11, 0.28)" },
  speaking: { primary: "#22D3EE", secondary: "#3B82F6", glow: "rgba(34, 211, 238, 0.42)" },
};

export function JarvisCoreCanvas({ state, audioLevelRef }: JarvisCoreCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisState>(state);
  stateRef.current = state;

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
    let smoothLevel = 0.08;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.max(Math.min(rect.width, rect.height), 240);
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const baseR = size * 0.36;
      const activeState = stateRef.current;
      const palette = STATE_PALETTE[activeState];

      const speed = prefersReduced
        ? 0
        : activeState === "thinking"
          ? 0.036
          : activeState === "speaking"
            ? 0.028
            : activeState === "listening"
              ? 0.022
              : 0.01;
      phase += speed;

      const targetLevel =
        activeState === "speaking" || activeState === "listening"
          ? Math.max(0.18, audioLevelRef.current)
          : activeState === "thinking"
            ? 0.35 + 0.14 * Math.sin(phase * 4.5)
            : 0.08 + 0.04 * Math.sin(phase * 2.2);
      smoothLevel += (targetLevel - smoothLevel) * 0.14;

      // Ambient radial aura behind reactor
      const auraR = baseR * (1.42 + smoothLevel * 0.28);
      const aura = ctx.createRadialGradient(cx, cy, baseR * 0.1, cx, cy, auraR);
      aura.addColorStop(0, palette.glow);
      aura.addColorStop(0.55, "rgba(8, 24, 48, 0.25)");
      aura.addColorStop(1, "rgba(5, 8, 15, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle degree calibration ticks on outermost ring
      const tickOuter = baseR * 1.18;
      ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const angle = (i / 60) * Math.PI * 2 + phase * 0.25;
        const isMajor = i % 5 === 0;
        const inner = tickOuter - (isMajor ? 9 : 4);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.lineTo(cx + Math.cos(angle) * tickOuter, cy + Math.sin(angle) * tickOuter);
        ctx.stroke();
      }

      // Outer segmented arcs (clockwise)
      const outerArcR = baseR * 1.02 + smoothLevel * 5;
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.strokeStyle = palette.primary;
      for (let i = 0; i < 3; i++) {
        const start = phase * 1.15 + i * ((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(cx, cy, outerArcR, start, start + 1.32);
        ctx.stroke();
      }

      // Hairline structural orbit
      ctx.strokeStyle = "rgba(27, 46, 78, 0.9)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.87, 0, Math.PI * 2);
      ctx.stroke();

      // Counter-rotating inner segmented ring
      const midR = baseR * 0.77 + smoothLevel * 8;
      ctx.strokeStyle = palette.secondary;
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const start = -phase * 1.85 + i * (Math.PI / 2);
        ctx.beginPath();
        ctx.arc(cx, cy, midR, start, start + 0.85);
        ctx.stroke();
      }

      // Dynamic acoustic ripple ring
      const rippleR = baseR * (0.58 + smoothLevel * 0.24);
      ctx.strokeStyle = palette.primary;
      ctx.globalAlpha = 0.52;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const angle = (i / 72) * Math.PI * 2;
        const wobble =
          Math.sin(angle * 8 + phase * 6) * (smoothLevel * 7) +
          Math.cos(angle * 5 - phase * 4) * (smoothLevel * 4);
        const r = rippleR + wobble;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Inner solid reactor core
      const coreR = baseR * (0.39 + smoothLevel * 0.08);
      const coreGrad = ctx.createRadialGradient(cx, cy, coreR * 0.08, cx, cy, coreR);
      coreGrad.addColorStop(0, "rgba(224, 247, 255, 0.92)");
      coreGrad.addColorStop(0.28, palette.primary);
      coreGrad.addColorStop(0.75, "rgba(9, 25, 52, 0.92)");
      coreGrad.addColorStop(1, "rgba(5, 12, 26, 0.98)");

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.stroke();

      // Clean geometric center reticle
      ctx.strokeStyle = "rgba(230, 241, 255, 0.65)";
      ctx.lineWidth = 1.25;
      const cross = coreR * 0.24;
      ctx.beginPath();
      ctx.moveTo(cx - cross, cy);
      ctx.lineTo(cx - 5, cy);
      ctx.moveTo(cx + 5, cy);
      ctx.lineTo(cx + cross, cy);
      ctx.moveTo(cx, cy - cross);
      ctx.lineTo(cx, cy - 5);
      ctx.moveTo(cx, cy + 5);
      ctx.lineTo(cx, cy + cross);
      ctx.stroke();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef]);

  return (
    <canvas
      ref={canvasRef}
      className="h-[290px] w-full max-w-[360px] select-none sm:h-[320px]"
      aria-label={`JARVIS AI core visualizer in ${state} state`}
    />
  );
}
