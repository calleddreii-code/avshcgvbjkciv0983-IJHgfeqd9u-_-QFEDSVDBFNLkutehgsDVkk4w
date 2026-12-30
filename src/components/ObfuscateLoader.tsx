import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { PROTECTED_LAYERS } from "../obfuscator/index.js";
import { BlackCrab } from "./BlackCrab";
import { RainCanvas } from "./RainCanvas";

export const OBFUSCATE_DURATION_MS = 15000;

interface ObfuscateLoaderProps {
  active: boolean;
  onComplete: () => void;
}

export function ObfuscateLoader({ active, onComplete }: ObfuscateLoaderProps) {
  // Only re-render React when the active stage index changes (8 times total, not 60fps)
  const [stageIdx, setStageIdx] = useState(0);
  const [isDone, setIsDone] = useState(false);

  const barRef = useRef<HTMLDivElement | null>(null);
  const crabWrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const timeRef = useRef<HTMLDivElement | null>(null);
  const pctRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!active) return;

    const totalStages = PROTECTED_LAYERS.length;
    const start = performance.now();
    let rafId = 0;
    let lastStage = 0;
    let finished = false;
    setStageIdx(0);
    setIsDone(false);

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(1, elapsed / OBFUSCATE_DURATION_MS);
      const pctNum = pct * 100;

      // Imperative DOM updates for silky 60fps with zero React reconciliation overhead
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${pct.toFixed(4)})`;
      }
      if (crabWrapRef.current && trackRef.current) {
        const travel = Math.max(0, trackRef.current.clientWidth - 72);
        crabWrapRef.current.style.transform = `translate3d(${(travel * pct).toFixed(1)}px, 0, 0)`;
      }
      if (timeRef.current) {
        const remainingSec = Math.max(0, (1 - pct) * (OBFUSCATE_DURATION_MS / 1000));
        timeRef.current.textContent = `${remainingSec.toFixed(1)}s`;
      }
      if (pctRef.current) {
        pctRef.current.textContent = `${Math.round(pctNum)}% complete`;
      }

      const nextStage = Math.min(totalStages - 1, Math.floor(pct * totalStages));
      if (nextStage !== lastStage) {
        lastStage = nextStage;
        setStageIdx(nextStage);
      }

      if (pct >= 1) {
        if (!finished) {
          finished = true;
          setIsDone(true);
          onCompleteRef.current();
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active]);

  if (!active) return null;

  const currentStage = PROTECTED_LAYERS[stageIdx] ?? PROTECTED_LAYERS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Obfuscating script"
      className="cf-animate-in fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#0a0a0a] px-6 text-white"
    >
      <RainCanvas tone="dark" density={38} className="opacity-65" />

      <div className="relative z-10 flex w-full max-w-xl flex-col gap-8">
        {/* Top headline + countdown */}
        <div className="flex items-end justify-between gap-4 border-b border-white/15 pb-5">
          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-neutral-400">
              Protected Build Pipeline
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {currentStage.name}
            </h2>
            <p className="mt-1.5 text-sm text-neutral-400">{currentStage.detail}</p>
          </div>

          <div className="shrink-0 text-right font-mono tabular-nums">
            <div ref={timeRef} className="text-3xl font-semibold text-white sm:text-4xl">
              15.0s
            </div>
            <div ref={pctRef} className="mt-0.5 text-xs text-neutral-500">
              0% complete
            </div>
          </div>
        </div>

        {/* GPU-composited progress track with scuttling white crab */}
        <div ref={trackRef} className="relative pt-14">
          <div
            ref={crabWrapRef}
            className="pointer-events-none absolute left-0 top-0 will-change-transform"
            style={{ transform: "translate3d(0px, 0, 0)" }}
          >
            <BlackCrab inverted className="w-[72px]" />
          </div>

          <div className="cf-shimmer relative h-1.5 w-full overflow-hidden bg-white/15">
            <div
              ref={barRef}
              className="h-full w-full origin-left bg-white will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
        </div>

        {/* 8 real protection stage checklist */}
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PROTECTED_LAYERS.map((layer, idx) => {
            const done = idx < stageIdx || isDone;
            const current = idx === stageIdx && !isDone;
            return (
              <li
                key={layer.name}
                className={`flex items-center gap-2.5 border px-3 py-2 text-xs transition-colors duration-200 ${
                  done
                    ? "border-white/30 bg-white/10 text-white"
                    : current
                      ? "border-white bg-white text-[#0a0a0a]"
                      : "border-white/10 text-neutral-500"
                }`}
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center font-mono text-[10px]">
                  {done ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    String(idx + 1).padStart(2, "0")
                  )}
                </span>
                <span className="truncate font-medium">{layer.name}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
