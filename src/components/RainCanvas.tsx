import { useEffect, useRef } from "react";

interface RainCanvasProps {
  /** "light" renders ink-black rain on white; "dark" renders silver-white rain on black */
  tone?: "light" | "dark";
  density?: number;
  className?: string;
}

interface Drop {
  x: number;
  y: number;
  len: number;
  speed: number;
  bucket: 0 | 1 | 2;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
}

const BUCKET_ALPHAS = [0.09, 0.16, 0.25];
const BUCKET_WIDTHS = [0.8, 1.1, 1.4];

export function RainCanvas({
  tone = "light",
  density = 56,
  className = "",
}: RainCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let running = false;
    let inView = true;
    let width = 0;
    let height = 0;
    let drops: Drop[] = [];
    const ripples: Ripple[] = [];

    const spawnDrop = (randomY: boolean): Drop => {
      const r = Math.random();
      const bucket: 0 | 1 | 2 = r < 0.45 ? 0 : r < 0.8 ? 1 : 2;
      const depth = bucket === 0 ? 0.25 : bucket === 1 ? 0.6 : 0.95;
      return {
        x: Math.random() * (width + 180) - 90,
        y: randomY ? Math.random() * height : -36 - Math.random() * 110,
        len: 16 + depth * 26,
        speed: 6 + depth * 9,
        bucket,
      };
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";

      const target = Math.max(22, Math.min(64, Math.round((width / 1280) * density)));
      drops = Array.from({ length: target }, () => spawnDrop(true));
    };

    const strokeRgb = tone === "light" ? "10,10,10" : "250,250,250";
    const windX = -1.6;

    const drawFrame = (animate: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const horizonY = height - 16;

      // Batch all raindrops into just 3 draw calls (one per depth bucket)
      for (let b = 0; b < 3; b++) {
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${strokeRgb},${BUCKET_ALPHAS[b]})`;
        ctx.lineWidth = BUCKET_WIDTHS[b];
        for (let i = 0; i < drops.length; i++) {
          const d = drops[i];
          if (d.bucket !== b) continue;
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + windX * (d.len / 18), d.y + d.len);
        }
        ctx.stroke();
      }

      if (animate) {
        for (let i = 0; i < drops.length; i++) {
          const d = drops[i];
          d.x += windX * (d.speed / 12);
          d.y += d.speed;
          if (d.y > horizonY) {
            if (d.bucket === 2 && ripples.length < 12) {
              ripples.push({
                x: d.x,
                y: horizonY + (Math.random() - 0.5) * 8,
                r: 2,
                maxR: 16 + Math.random() * 10,
              });
            }
            drops[i] = spawnDrop(false);
          }
        }
      }

      // Single batched draw call for all horizon splash ripples
      if (ripples.length > 0) {
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${strokeRgb},0.16)`;
        ctx.lineWidth = 0.9;
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          ctx.moveTo(rp.x + rp.r, rp.y);
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.24, 0, 0, Math.PI * 2);
          if (animate) {
            rp.r += 0.65;
            if (rp.r >= rp.maxR) ripples.splice(i, 1);
          }
        }
        ctx.stroke();
      }
    };

    const loop = () => {
      if (!running) return;
      drawFrame(true);
      rafId = window.requestAnimationFrame(loop);
    };

    const start = () => {
      if (prefersReduced || running || !inView || document.hidden) return;
      running = true;
      rafId = window.requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    resize();
    drawFrame(false);
    start();

    const resizeObserver = new ResizeObserver(resize);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);

    const viewObserver = new IntersectionObserver(
      (entries) => {
        inView = entries.some((e) => e.isIntersecting);
        if (inView) start();
        else stop();
      },
      { threshold: 0 }
    );
    viewObserver.observe(canvas);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      resizeObserver.disconnect();
      viewObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tone, density]);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      aria-hidden="true"
    />
  );
}
