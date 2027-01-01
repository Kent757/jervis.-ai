import { useEffect, useRef } from "react";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { FeatureCollection, Geometry } from "geojson";
import countriesTopology from "world-atlas/countries-110m.json";
import type { JarvisState } from "./JarvisCoreCanvas";

interface AcousticRadarProps {
  state: JarvisState;
  audioLevelRef: React.MutableRefObject<number>;
  binsRef: React.MutableRefObject<number[]>;
  micPct: number;
  isConnected: boolean;
}

/** Left HUD visual: lightweight polar acoustic radar driven by real mic/output audio energy */
export function AcousticRadarPanel({
  state,
  audioLevelRef,
  binsRef,
  micPct,
  isConnected,
}: AcousticRadarProps) {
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
    let lastDraw = 0;
    let sweep = 0;

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      // Throttle to ~30fps to leave main thread completely clear for low-latency audio
      if (now - lastDraw < 32) return;
      lastDraw = now;

      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const r = Math.min(rect.width, rect.height) * 0.44;
      const active = stateRef.current;
      const level = audioLevelRef.current;
      const bins = binsRef.current;

      if (!prefersReduced) {
        sweep += active === "idle" ? 0.022 : 0.05;
      }

      const ringColor = active === "thinking" ? "rgba(245, 158, 11, 0.28)" : "rgba(56, 189, 248, 0.22)";
      const accent = active === "thinking" ? "#F59E0B" : "#22D3EE";

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1;
      for (const ratio of [0.33, 0.66, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * ratio, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      grad.addColorStop(0, "rgba(34, 211, 238, 0.02)");
      grad.addColorStop(
        1,
        active === "thinking" ? "rgba(245, 158, 11, 0.22)" : "rgba(34, 211, 238, 0.22)"
      );
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, sweep - 0.55, sweep);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * r, cy + Math.sin(sweep) * r);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const sampleCount = 32;
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= sampleCount; i++) {
        const idx = i % sampleCount;
        const angle = (idx / sampleCount) * Math.PI * 2;
        const binVal =
          bins.length > 0
            ? bins[Math.floor((idx / sampleCount) * bins.length)] || 0
            : Math.max(0.05, level * (0.45 + 0.55 * Math.sin(angle * 4 + sweep * 2)));
        const radius = r * (0.28 + Math.min(0.66, binVal * 0.68));
        const px = cx + Math.cos(angle) * radius;
        const py = cy + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = accent;
      for (let i = 0; i < 16; i += 2) {
        const angle = (i / 16) * Math.PI * 2;
        const binVal =
          bins.length > 0 ? bins[Math.floor((i / 16) * bins.length)] || 0 : level * 0.5;
        if (binVal > 0.14 || (!connectedRef.current && i % 4 === 0)) {
          const radius = r * (0.3 + Math.min(0.64, binVal * 0.72));
          ctx.globalAlpha = Math.min(0.9, 0.3 + binVal);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, binsRef]);

  return (
    <div className="flex flex-col items-center">
      <div className="mb-1.5 flex w-full max-w-[180px] items-center justify-between font-mono text-[10px] tracking-[0.14em] text-[#6B87B0]">
        <span>ACOUSTIC</span>
        <span className={isConnected ? "text-cyan-400" : "text-[#587299]"}>
          {isConnected ? "ACTIVE" : "STANDBY"}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="h-[144px] w-[144px] select-none sm:h-[164px] sm:w-[164px]"
        aria-label="Live polar acoustic visualizer"
      />
      <div className="mt-2 flex w-full max-w-[180px] items-center justify-between border-t border-[#12223A] pt-1.5 font-mono text-[10px] tabular-nums text-[#7C99C4]">
        <span>MIC {isConnected ? `${micPct}%` : "0%"}</span>
        <span>16 kHz PCM</span>
      </div>
    </div>
  );
}

// Precomputed 3D unit-sphere coordinates (x, y, z interleaved) for fast rotation without per-frame trig
interface PrecomputedRing {
  coords: Float32Array; // [x0, y0, z0, x1, y1, z1, ...]
  count: number;
  isPhilippines: boolean;
}

const WORLD_RINGS: PrecomputedRing[] = (() => {
  const topo = countriesTopology as unknown as Topology<{
    countries: GeometryCollection;
  }>;
  const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry>;
  const out: PrecomputedRing[] = [];
  const degToRad = Math.PI / 180;

  const pushRing = (ring: number[][], isPhilippines: boolean) => {
    const stride = ring.length > 60 ? 2 : 1; // gentle simplification keeps crisp coastlines at small HUD size
    const kept: number[] = [];
    for (let i = 0; i < ring.length; i += stride) {
      const lon = ring[i][0] * degToRad;
      const lat = ring[i][1] * degToRad;
      const cosLat = Math.cos(lat);
      kept.push(cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon));
    }
    if (kept.length >= 9) {
      // Close ring
      kept.push(kept[0], kept[1], kept[2]);
      out.push({
        coords: new Float32Array(kept),
        count: kept.length / 3,
        isPhilippines,
      });
    }
  };

  for (const f of fc.features) {
    const geom = f.geometry;
    if (!geom) continue;
    const isPh = String(f.id ?? "") === "608";
    if (geom.type === "Polygon") {
      for (const ring of geom.coordinates) pushRing(ring, isPh);
    } else if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates) {
        for (const ring of poly) pushRing(ring, isPh);
      }
    }
  }
  return out;
})();

// Precompute Manila unit vector (14.60° N, 120.98° E)
const MANILA_VEC = (() => {
  const lat = (14.6 * Math.PI) / 180;
  const lon = (120.98 * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return { x: cosLat * Math.sin(lon), y: Math.sin(lat), z: cosLat * Math.cos(lon) };
})();

// Precompute static latitude/longitude graticule lines as 3D unit vectors
const GRATICULE_LINES: Float32Array[] = (() => {
  const lines: Float32Array[] = [];
  const d2r = Math.PI / 180;
  for (const latDeg of [-60, -30, 0, 30, 60]) {
    const lat = latDeg * d2r;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    const arr: number[] = [];
    for (let lonDeg = -180; lonDeg <= 180; lonDeg += 10) {
      const lon = lonDeg * d2r;
      arr.push(cosLat * Math.sin(lon), sinLat, cosLat * Math.cos(lon));
    }
    lines.push(new Float32Array(arr));
  }
  for (let lonDeg = -180; lonDeg < 180; lonDeg += 30) {
    const lon = lonDeg * d2r;
    const sinLon = Math.sin(lon);
    const cosLon = Math.cos(lon);
    const arr: number[] = [];
    for (let latDeg = -80; latDeg <= 80; latDeg += 10) {
      const lat = latDeg * d2r;
      const cosLat = Math.cos(lat);
      arr.push(cosLat * sinLon, Math.sin(lat), cosLat * cosLon);
    }
    lines.push(new Float32Array(arr));
  }
  return lines;
})();

const TILT_RAD = (14 * Math.PI) / 180;
const SIN_TILT = Math.sin(TILT_RAD);
const COS_TILT = Math.cos(TILT_RAD);

export interface GlobeCoords {
  lat: number;
  lon: number;
}

function latLonToVec(latDeg: number, lonDeg: number) {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return { x: cosLat * Math.sin(lon), y: Math.sin(lat), z: cosLat * Math.cos(lon) };
}

function formatCoord(value: number, pos: string, neg: string): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? pos : neg}`;
}

/** Right HUD visual: fast batched 3D spinning globe with real world continent maps & Manila/GPS pinpoint */
export function ManilaGlobePanel({
  state,
  coords,
  label,
}: {
  state: JarvisState;
  coords?: GlobeCoords | null;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisState>(state);
  stateRef.current = state;

  const pinVecRef = useRef(MANILA_VEC);
  const snapYawRef = useRef<number | null>(null);

  useEffect(() => {
    if (coords) {
      pinVecRef.current = latLonToVec(coords.lat, coords.lon);
      snapYawRef.current = (coords.lon * Math.PI) / 180;
    } else {
      pinVecRef.current = MANILA_VEC;
      snapYawRef.current = null;
    }
  }, [coords]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastDraw = 0;
    let yaw = (121 * Math.PI) / 180; // start centered on Philippines
    let orbitT = 0;

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      // Smooth ~24fps redraw: looks fluid while using 60% less CPU
      if (now - lastDraw < 40) return;
      lastDraw = now;

      if (snapYawRef.current !== null) {
        yaw = snapYawRef.current;
        snapYawRef.current = null;
      }

      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const r = Math.min(rect.width, rect.height) * 0.4;
      const active = stateRef.current;
      const accent = active === "thinking" ? "#F59E0B" : "#22D3EE";
      const landStroke =
        active === "thinking" ? "rgba(245, 158, 11, 0.62)" : "rgba(56, 189, 248, 0.58)";
      const landFill =
        active === "thinking" ? "rgba(245, 158, 11, 0.14)" : "rgba(34, 211, 238, 0.14)";
      const phFill =
        active === "thinking" ? "rgba(251, 191, 36, 0.5)" : "rgba(34, 211, 238, 0.48)";

      if (!prefersReduced) {
        yaw += active === "thinking" ? 0.018 : active === "speaking" ? 0.012 : 0.008;
        orbitT += active === "thinking" ? 0.09 : 0.05;
      }

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);

      // Ambient radial aura behind globe
      const aura = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.24);
      aura.addColorStop(
        0,
        active === "thinking" ? "rgba(245, 158, 11, 0.13)" : "rgba(34, 211, 238, 0.12)"
      );
      aura.addColorStop(1, "rgba(3, 7, 14, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
      ctx.fill();

      // Rear orbital arc half
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.46);
      ctx.strokeStyle =
        active === "thinking" ? "rgba(245, 158, 11, 0.2)" : "rgba(96, 165, 250, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.2, r * 0.33, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Sphere clip
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      const oceanGrad = ctx.createRadialGradient(
        cx - r * 0.25,
        cy - r * 0.25,
        r * 0.05,
        cx,
        cy,
        r
      );
      oceanGrad.addColorStop(0, "rgba(10, 32, 56, 0.62)");
      oceanGrad.addColorStop(0.8, "rgba(3, 10, 22, 0.88)");
      oceanGrad.addColorStop(1, "rgba(2, 6, 14, 0.96)");
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Batched graticule draw call (single beginPath + stroke)
      ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      for (const line of GRATICULE_LINES) {
        let drawing = false;
        for (let i = 0; i < line.length; i += 3) {
          const vx = line[i];
          const vy = line[i + 1];
          const vz = line[i + 2];
          const rx = vx * cosY - vz * sinY;
          const rz1 = vx * sinY + vz * cosY;
          const rz = vy * SIN_TILT + rz1 * COS_TILT;
          if (rz >= 0) {
            const ry = -(vy * COS_TILT - rz1 * SIN_TILT);
            const px = cx + rx * r;
            const py = cy + ry * r;
            if (!drawing) {
              ctx.moveTo(px, py);
              drawing = true;
            } else {
              ctx.lineTo(px, py);
            }
          } else {
            drawing = false;
          }
        }
      }
      ctx.stroke();

      // Batched world land fill (single beginPath + fill!) & coastlines (single beginPath + stroke!)
      ctx.beginPath();
      const phRings: PrecomputedRing[] = [];
      for (let ri = 0; ri < WORLD_RINGS.length; ri++) {
        const ring = WORLD_RINGS[ri];
        if (ring.isPhilippines) {
          phRings.push(ring);
          continue;
        }
        const c = ring.coords;
        let visible = false;
        for (let i = 0; i < c.length; i += 3) {
          const rz1 = c[i] * sinY + c[i + 2] * cosY;
          if (c[i + 1] * SIN_TILT + rz1 * COS_TILT > 0) {
            visible = true;
            break;
          }
        }
        if (!visible) continue;
        for (let i = 0; i < c.length; i += 3) {
          const vx = c[i];
          const vy = c[i + 1];
          const vz = c[i + 2];
          const rx = vx * cosY - vz * sinY;
          const rz1 = vx * sinY + vz * cosY;
          const ry = -(vy * COS_TILT - rz1 * SIN_TILT);
          const rz = vy * SIN_TILT + rz1 * COS_TILT;
          let px: number;
          let py: number;
          if (rz < 0) {
            const len = Math.hypot(rx, ry) || 1;
            px = cx + (rx / len) * r;
            py = cy + (ry / len) * r;
          } else {
            px = cx + rx * r;
            py = cy + ry * r;
          }
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fillStyle = landFill;
      ctx.fill();

      // Batched coastlines stroke (strictly front-facing)
      ctx.strokeStyle = landStroke;
      ctx.lineWidth = 0.68;
      ctx.beginPath();
      for (let ri = 0; ri < WORLD_RINGS.length; ri++) {
        const ring = WORLD_RINGS[ri];
        if (ring.isPhilippines) continue;
        const c = ring.coords;
        let drawing = false;
        for (let i = 0; i < c.length; i += 3) {
          const vx = c[i];
          const vy = c[i + 1];
          const vz = c[i + 2];
          const rx = vx * cosY - vz * sinY;
          const rz1 = vx * sinY + vz * cosY;
          const rz = vy * SIN_TILT + rz1 * COS_TILT;
          if (rz >= 0) {
            const ry = -(vy * COS_TILT - rz1 * SIN_TILT);
            const px = cx + rx * r;
            const py = cy + ry * r;
            if (!drawing) {
              ctx.moveTo(px, py);
              drawing = true;
            } else {
              ctx.lineTo(px, py);
            }
          } else {
            drawing = false;
          }
        }
      }
      ctx.stroke();

      // Highlight Philippines separately on top
      if (phRings.length > 0) {
        ctx.fillStyle = phFill;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        for (const ring of phRings) {
          const c = ring.coords;
          let drawing = false;
          for (let i = 0; i < c.length; i += 3) {
            const vx = c[i];
            const vy = c[i + 1];
            const vz = c[i + 2];
            const rx = vx * cosY - vz * sinY;
            const rz1 = vx * sinY + vz * cosY;
            const rz = vy * SIN_TILT + rz1 * COS_TILT;
            if (rz > 0) {
              const ry = -(vy * COS_TILT - rz1 * SIN_TILT);
              const px = cx + rx * r;
              const py = cy + ry * r;
              if (!drawing) {
                ctx.moveTo(px, py);
                drawing = true;
              } else {
                ctx.lineTo(px, py);
              }
            } else {
              drawing = false;
            }
          }
        }
        ctx.fill();
        ctx.stroke();
      }

      // Active location pinpoint pulse (defaults to Manila, updates to user GPS when granted)
      const pinVec = pinVecRef.current;
      const mrx = pinVec.x * cosY - pinVec.z * sinY;
      const mrz1 = pinVec.x * sinY + pinVec.z * cosY;
      const mrz = pinVec.y * SIN_TILT + mrz1 * COS_TILT;
      if (mrz > 0) {
        const mry = -(pinVec.y * COS_TILT - mrz1 * SIN_TILT);
        const mx = cx + mrx * r;
        const my = cy + mry * r;
        const pulse = 4.5 + ((orbitT * 2.2) % 7);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = Math.max(0.15, 0.85 - (pulse - 4.5) / 8);
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.arc(mx, my, pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.fillStyle = "#E6FAFF";
        ctx.beginPath();
        ctx.arc(mx, my, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore(); // end sphere clip

      // Crisp outer glass rim
      ctx.strokeStyle =
        active === "thinking" ? "rgba(245, 158, 11, 0.6)" : "rgba(56, 189, 248, 0.56)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Front orbital track + satellite blip (no expensive shadowBlur)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.46);
      ctx.strokeStyle =
        active === "thinking" ? "rgba(245, 158, 11, 0.68)" : "rgba(96, 165, 250, 0.72)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.2, r * 0.33, 0, 0, Math.PI);
      ctx.stroke();

      const sx = Math.cos(orbitT) * r * 1.2;
      const sy = Math.sin(orbitT) * r * 0.33;
      ctx.fillStyle = accent;
      ctx.globalAlpha = sy >= 0 ? 0.38 : 0.16;
      ctx.beginPath();
      ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#E6FAFF";
      ctx.globalAlpha = sy >= 0 ? 1 : 0.45;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const displayLat = coords ? formatCoord(coords.lat, "N", "S") : "14.60° N";
  const displayLon = coords ? formatCoord(coords.lon, "E", "W") : "120.98° E";
  const displayLabel = label || (coords ? "GPS LOCK" : "PH · PHT");

  return (
    <div className="flex flex-col items-center">
      <div className="mb-1.5 flex w-full max-w-[180px] items-center justify-between font-mono text-[10px] tracking-[0.14em] text-[#6B87B0]">
        <span>GLOBE</span>
        <span className="text-cyan-400">{displayLabel}</span>
      </div>
      <canvas
        ref={canvasRef}
        className="h-[156px] w-[156px] select-none sm:h-[172px] sm:w-[172px]"
        aria-label={
          coords
            ? `Animated spinning 3D globe pinned at ${displayLat}, ${displayLon}`
            : "Animated spinning 3D globe with world continent map centered on Manila, Philippines"
        }
      />
      <div className="mt-2 flex w-full max-w-[180px] items-center justify-between border-t border-[#12223A] pt-1.5 font-mono text-[10px] tabular-nums text-[#7C99C4]">
        <span>{displayLat}</span>
        <span>{displayLon}</span>
      </div>
    </div>
  );
}
