import { ArrowRight } from "lucide-react";
import { FIXED_WATERMARK, PROTECTED_LAYERS } from "../obfuscator/index.js";
import { BlackCrab } from "./BlackCrab";
import { RainCanvas } from "./RainCanvas";

const DISCORD_URL = "https://discord.gg/mY2AXbW8Ma";

function DiscordIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.11 13.11 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
    </svg>
  );
}

interface HomePageProps {
  onOpenWorkbench: () => void;
}

const CAPABILITIES = [
  {
    index: "01",
    title: "Control-Flow Flattening",
    body: "Transforms linear Lua and Luau blocks into randomized state dispatchers injected with dead branches to break static tracing.",
    span: "md:col-span-2",
  },
  {
    index: "02",
    title: "Register VM Bytecode",
    body: "Compiles input scripts into a custom register-based container with KS-encrypted constants and per-seed magic offsets.",
    span: "md:col-span-1",
  },
  {
    index: "03",
    title: "Polymorphic VM Engine",
    body: "Permutes all 44 VM opcodes into unique mappings per build, shuffles dispatch branches and handlers, and rewrites numeric literals.",
    span: "md:col-span-1",
  },
  {
    index: "04",
    title: "Hardened Anti-Tamper",
    body: "Protects every build with a rolling cipher, 4-seed avalanche hashes, newline-bound cross checks, 26 hook traps, and a locked metatable proxy.",
    span: "md:col-span-2",
  },
];

export function HomePage({ onOpenWorkbench }: HomePageProps) {
  return (
    <div className="flex flex-1 flex-col bg-white text-[#0a0a0a]">
      {/* ==================== HERO WITH RAIN & ANIMATED BLACK CRAB ==================== */}
      <section className="relative flex min-h-[calc(100dvh-3.5rem)] flex-col justify-between overflow-hidden border-b border-neutral-200 bg-white">
        <RainCanvas tone="light" density={56} />

        {/* Subtle wet horizon grid */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-neutral-100/90 to-transparent"
          aria-hidden="true"
        />

        {/* Hero foreground */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-20 sm:px-10 lg:px-12">
          <div className="max-w-3xl">
            <p className="cf-animate-up mb-5 text-xs font-medium tracking-wide text-neutral-500">
              Lua and Luau Protection Workbench · Always Protected Preset
            </p>

            <h1
              className="cf-animate-up cf-delay-1 text-[clamp(2.5rem,5.8vw,5rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-[#0a0a0a]"
              style={{ textWrap: "balance" }}
            >
              Armor your Lua &amp; Luau source before it ships.
            </h1>

            <p className="cf-animate-up cf-delay-2 mt-6 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg">
              Crustfuscate flattens control flow, compiles to a polymorphic register VM, binds
              integrity with rolling stream-encrypted hashes, and wraps every artifact inside a
              locked <code className="font-mono text-[0.9em] text-[#0a0a0a]">return setmetatable(</code>{" "}
              proxy.
            </p>

            <div className="cf-animate-up cf-delay-3 mt-9 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={onOpenWorkbench}
                className="group inline-flex shrink-0 items-center gap-2 whitespace-nowrap bg-[#0a0a0a] px-6 py-3.5 text-sm font-semibold text-white transition-all duration-200 hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2"
              >
                Open Obfuscator
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </button>

              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap border border-[#0a0a0a] bg-white px-5 py-3.5 text-sm font-semibold text-[#0a0a0a] transition-colors duration-200 hover:bg-[#0a0a0a] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2"
              >
                <DiscordIcon className="h-4 w-4 shrink-0" />
                Join Server
              </a>

              <a
                href="#architecture"
                className="ml-1 whitespace-nowrap border-b border-neutral-300 pb-1 text-sm font-medium text-neutral-700 transition-colors hover:border-[#0a0a0a] hover:text-[#0a0a0a]"
              >
                See Protection Layers
              </a>
            </div>
          </div>
        </div>

        {/* Scuttling articulated black crab along the wet bottom horizon */}
        <div className="relative z-10 h-32 w-full overflow-hidden border-t border-neutral-900/15 sm:h-40">
          <div className="cf-crab-track absolute bottom-2 left-0">
            <BlackCrab className="w-36 sm:w-44" />
          </div>
        </div>
      </section>

      {/* ==================== INFINITE MONOCHROME MARQUEE ==================== */}
      <div className="overflow-hidden border-b border-neutral-200 bg-[#0a0a0a] py-4 text-white">
        <div className="cf-marquee-track items-center gap-10 whitespace-nowrap font-mono text-xs tracking-wide">
          {[...PROTECTED_LAYERS, ...PROTECTED_LAYERS].map((layer, idx) => (
            <span key={`${layer.name}-${idx}`} className="inline-flex items-center gap-10">
              <span>{layer.name}</span>
              <span className="text-neutral-600" aria-hidden="true">
                /
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* ==================== ASYMMETRIC ARCHITECTURE BENTO ==================== */}
      <section id="architecture" className="mx-auto w-full max-w-6xl px-6 py-24 sm:px-10 lg:px-12">
        <div className="mb-14 flex flex-col justify-between gap-6 border-b border-neutral-200 pb-8 md:flex-row md:items-end">
          <div>
            <p className="mb-3 text-xs font-medium text-neutral-500">Protection Architecture</p>
            <h2
              className="text-3xl font-bold tracking-tight text-[#0a0a0a] sm:text-4xl"
              style={{ textWrap: "balance" }}
            >
              Every layer locked on by default.
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-neutral-600">
            Zero toggles and zero weakened presets. Every artifact goes through all eight passes in
            one deterministic pipeline seeded per build.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-px bg-neutral-200 md:grid-cols-3">
          {CAPABILITIES.map((cap) => (
            <article
              key={cap.index}
              className={`cf-card-hover flex flex-col justify-between gap-8 bg-white p-8 ${cap.span}`}
            >
              <div className="flex items-center justify-between font-mono text-xs text-neutral-400">
                <span>{cap.index}</span>
                <span>Always Active</span>
              </div>
              <div>
                <h3 className="text-xl font-bold tracking-tight text-[#0a0a0a]">{cap.title}</h3>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-neutral-600">{cap.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ==================== ARTIFACT PREVIEW BAND ==================== */}
      <section className="border-y border-neutral-200 bg-neutral-50">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-stretch gap-12 px-6 py-20 sm:px-10 lg:grid-cols-12 lg:px-12">
          <div className="flex flex-col justify-center lg:col-span-5">
            <p className="mb-3 text-xs font-medium text-neutral-500">Output Guarantee</p>
            <h2 className="text-3xl font-bold tracking-tight text-[#0a0a0a]">
              Fixed watermark, locked metatable entry.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-neutral-600">
              Every build stamps the fixed Crustfuscate header comment on line one, followed
              immediately by a read-only <code className="font-mono text-[#0a0a0a]">setmetatable</code>{" "}
              proxy that blocks inspection, mutation, and blob replacement before decoding a single
              byte.
            </p>
            <div className="mt-8 grid grid-cols-3 gap-6 border-t border-neutral-200 pt-6 font-mono tabular-nums">
              <div>
                <div className="text-2xl font-bold text-[#0a0a0a]">44</div>
                <div className="mt-0.5 text-xs text-neutral-500">Permuted opcodes</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-[#0a0a0a]">26</div>
                <div className="mt-0.5 text-xs text-neutral-500">Hook traps</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-[#0a0a0a]">4</div>
                <div className="mt-0.5 text-xs text-neutral-500">Hash seeds</div>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center lg:col-span-7">
            <div className="border border-neutral-900 bg-[#0a0a0a] p-6 font-mono text-xs leading-7 text-neutral-300 sm:p-8 sm:text-[13px]">
              <div className="text-neutral-500">{FIXED_WATERMARK}</div>
              <div>
                <span className="font-semibold text-white">return setmetatable</span>
                <span className="text-neutral-400">{"({}, {"}</span>
              </div>
              <div className="pl-5 text-neutral-400">
                <span className="text-white">__metatable</span>=
                <span className="text-neutral-300">"locked"</span>,{" "}
                <span className="text-white">__index</span>=
                <span className="font-semibold text-white">function</span>(){" "}
                <span className="font-semibold text-white">return nil end</span>,
              </div>
              <div className="pl-5 text-neutral-400">
                <span className="text-white">__newindex</span>=
                <span className="font-semibold text-white">function</span>(){" "}
                <span className="font-semibold text-white">error</span>
                <span className="text-neutral-300">("Read-only object")</span>{" "}
                <span className="font-semibold text-white">end</span>,
              </div>
              <div className="pl-5 text-neutral-500">
                -- SHA-256 manifest, strict decoder bounds &amp; private loader closure
              </div>
              <div className="pl-5 text-neutral-400">
                <span className="text-white">__call</span>=
                <span className="font-semibold text-white">function</span>(_, ...){" "}
                <span className="font-semibold text-white">return</span> (
                <span className="font-semibold text-white">function</span>(...) ...{" "}
                <span className="font-semibold text-white">end</span>)(...)(...){" "}
                <span className="font-semibold text-white">end</span>
              </div>
              <div className="text-neutral-400">{"})(...)"}</div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== BOTTOM CTA & QUIET FOOTER ==================== */}
      <section className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-8 px-6 py-20 sm:px-10 md:flex-row md:items-center lg:px-12">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0a0a0a] sm:text-3xl">
            Ready to protect your script?
          </h2>
          <p className="mt-2 text-sm text-neutral-600">
            Open the Monaco Luau workbench with live syntax checks and instant verification.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWorkbench}
          className="group inline-flex shrink-0 items-center gap-2 whitespace-nowrap bg-[#0a0a0a] px-6 py-3.5 text-sm font-semibold text-white transition-all duration-200 hover:bg-neutral-800"
        >
          Launch Workbench
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </button>
      </section>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-3 px-6 py-6 text-xs text-neutral-500 sm:flex-row sm:items-center sm:px-10 lg:px-12">
          <span className="font-semibold text-[#0a0a0a]">Crustfuscate</span>
          <div className="flex items-center gap-5">
            <a
              href={DISCORD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[#0a0a0a] transition-opacity hover:opacity-70"
            >
              <DiscordIcon className="h-3.5 w-3.5" />
              Join Server
            </a>
            <span className="font-mono">https://crustfuscate.cv/</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
