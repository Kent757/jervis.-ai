import { useEffect, useRef } from "react";
import type { JarvisState } from "./JarvisCoreCanvas";

interface AudioWaveformProps {
  state: JarvisState;
  audioLevelRef: React.MutableRefObject<number>;
  binsRef: React.MutableRefObject<number[]>;
}

const BAR_COLOR: Record<JarvisState, string> = {
  idle: "#06B6D4",
  listening: "#38BDF8",
  thinking: "#F59E0B",
  speaking: "#22D3EE",
};

export function AudioWaveform({ state, audioLevelRef, binsRef }: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisState>(state);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const barCount = 44;
    let rafId = 0;
    let t = 0;
    const heights = new Float32Array(barCount);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const midY = rect.height / 2;
      const step = rect.width / barCount;
      const activeState = stateRef.current;
      const color = BAR_COLOR[activeState];
      const liveBins = binsRef.current;
      const hasLiveBins = liveBins.length > 0 && (activeState === "listening" || activeState === "speaking");

      t += activeState === "idle" ? 0.045 : 0.11;

      // Subtle horizontal baseline
      ctx.strokeStyle = "rgba(27, 46, 78, 0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(rect.width, midY);
      ctx.stroke();

      ctx.fillStyle = color;
      for (let i = 0; i < barCount; i++) {
        const envelope = Math.sin((i / (barCount - 1)) * Math.PI);
        let target: number;

        if (hasLiveBins) {
          const binIdx = Math.min(liveBins.length - 1, Math.floor((i / barCount) * liveBins.length));
          const binVal = liveBins[binIdx] || 0;
          target = Math.max(0.08, binVal * (0.55 + envelope * 0.65));
        } else if (activeState === "thinking") {
          target = (0.18 + 0.52 * Math.abs(Math.sin(t * 1.4 - i * 0.28))) * envelope;
        } else if (activeState === "speaking" || activeState === "listening") {
          const amp = Math.max(0.28, audioLevelRef.current);
          target = (0.14 + amp * 0.78 * Math.abs(Math.sin(t * 1.6 + i * 0.42))) * envelope;
        } else {
          target = (0.08 + 0.15 * Math.abs(Math.sin(t + i * 0.3))) * envelope;
        }

        heights[i] += (target - heights[i]) * 0.22;
        const barH = Math.max(3, heights[i] * (rect.height - 12));
        const barW = Math.max(2, step * 0.44);
        const x = i * step + (step - barW) / 2;

        ctx.globalAlpha = activeState === "idle" ? 0.58 : 0.92;
        ctx.beginPath();
        ctx.roundRect(x, midY - barH / 2, barW, barH, 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, binsRef]);

  return (
    <canvas
      ref={canvasRef}
      className="h-16 w-full select-none"
      aria-label="Live audio waveform visualizer"
    />
  );
}
