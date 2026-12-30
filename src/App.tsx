import React, { Component, Suspense, lazy, useCallback, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ShieldCheck,
  Shuffle,
  Upload,
  X,
} from "lucide-react";
import { HomePage } from "./components/HomePage";
import { ObfuscateLoader } from "./components/ObfuscateLoader";
import {
  PROTECTED_LAYERS,
  SAMPLES,
  buildDefaultAssets,
  generateRandomSeed,
  runProtectedPipeline,
  verifyBuildRoundtrip,
} from "./obfuscator/index.js";
import type { AssetMap, PipelineResult } from "./obfuscator/types";

const LuauEditor = lazy(() =>
  import("./components/LuauEditor").then((m) => ({ default: m.LuauEditor }))
);

class EditorErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full min-h-[300px] flex-1 flex-col items-center justify-center gap-2 bg-[#0a0a0a] p-6 text-center font-mono text-xs text-neutral-400">
          <div className="font-semibold text-white">Editor failed to load</div>
          <div className="max-w-sm break-words text-neutral-500">{this.state.error}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

const EditorFallback = (
  <div className="flex h-full min-h-[300px] w-full flex-1 items-center justify-center bg-[#0a0a0a] font-mono text-xs text-neutral-500">
    Loading editor...
  </div>
);

type ViewId = "home" | "workbench";
type InputType = "source" | "bytecode";
type CompilerMode = "auto" | "bytecode" | "sourcebox";

const SAMPLE_OPTIONS: Array<{ id: keyof typeof SAMPLES; label: string }> = [
  { id: "fib", label: "Fibonacci & Closure" },
  { id: "table", label: "Tables & ipairs" },
  { id: "luau", label: "Luau Types & Interp" },
  { id: "hello", label: "Hello World" },
];

function downloadBlob(name: string, content: string, type = "text/plain") {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function App() {
  const [view, setView] = useState<ViewId>("home");
  const [assets] = useState<AssetMap>(() => buildDefaultAssets());
  const [seed, setSeed] = useState<number>(() => generateRandomSeed());
  const [inputType, setInputType] = useState<InputType>("source");
  const [compilerMode, setCompilerMode] = useState<CompilerMode>("auto");
  const [sampleId, setSampleId] = useState<string>("fib");
  const [inputSource, setInputSource] = useState<string>(SAMPLES.fib);
  const [uploadedBc, setUploadedBc] = useState<Uint8Array | null>(null);
  const [uploadedBcName, setUploadedBcName] = useState<string>("");

  const [build, setBuild] = useState<PipelineResult | null>(null);
  const [buildError, setBuildError] = useState<string>("");
  const [syntaxErrors, setSyntaxErrors] = useState<number>(0);
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // 15-second animated obfuscation loader state
  const [isObfuscating, setIsObfuscating] = useState<boolean>(false);
  const pendingResultRef = useRef<{ res: PipelineResult | null; err: string | null }>({
    res: null,
    err: null,
  });

  const [toast, setToast] = useState<string>("");
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  // Triggered whenever user clicks "Obfuscate" — fresh random seed + 15s loading screen
  const handleStartObfuscate = useCallback(() => {
    if (isObfuscating) return;
    const buildSeed = generateRandomSeed();
    setSeed(buildSeed);
    setView("workbench");
    setIsObfuscating(true);
    setVerifyMsg(null);
    setBuildError("");
    pendingResultRef.current = { res: null, err: null };

    window.setTimeout(() => {
      try {
        const res = runProtectedPipeline({
          inputSource,
          inputType,
          compilerMode,
          seed: buildSeed,
          uploadedBc,
          assets,
        });
        pendingResultRef.current = { res, err: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pendingResultRef.current = { res: null, err: message };
      }
    }, 60);
  }, [assets, compilerMode, inputSource, inputType, isObfuscating, uploadedBc]);

  const handleLoaderComplete = useCallback(() => {
    setIsObfuscating(false);
    const { res, err } = pendingResultRef.current;
    if (err) {
      setBuildError(err);
      showToast(`Build error: ${err}`);
    } else if (res) {
      setBuild(res);
      setBuildError("");
      showToast(`Built ${res.output.length.toLocaleString()} B (Protected)`);
    }
  }, [showToast]);

  const handleVerify = () => {
    if (!build) {
      showToast("Run Obfuscate first");
      return;
    }
    try {
      const res = verifyBuildRoundtrip({
        assets,
        lastOutput: build.output,
        lastContainer: build.containerBytes ?? null,
        lastMagic: build.magic,
        lastVmSource: build.vmSource,
        lastVmHash: build.vmHash,
        lastCrossHash: build.crossHash,
        lastMarker: build.marker,
        lastHashSeeds: build.hashSeeds,
        lastOpcodeMap: build.opcodeMap,
      });
      setVerifyMsg({ ok: true, text: res.summary });
      showToast("All verification checks passed");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setVerifyMsg({ ok: false, text: msg });
      showToast(`Verify failed: ${msg}`);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${label}`);
    } catch {
      showToast("Clipboard unavailable");
    }
  };

  const handleLoadSample = (id: string) => {
    setSampleId(id);
    setInputSource(SAMPLES[id]);
    setInputType("source");
  };

  const handleLuaucUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    setUploadedBc(buf);
    setUploadedBcName(file.name);
    showToast(`Loaded ${file.name} (${buf.length.toLocaleString()} B)`);
  };

  const openWorkbench = () => {
    setView("workbench");
    window.scrollTo({ top: 0 });
  };

  const outputLines = build ? build.output.split("\n").length : 0;

  return (
    <div
      className={`flex min-h-[100dvh] flex-col bg-white text-[#0a0a0a] ${
        view === "workbench"
          ? "xl:[@media(min-height:780px)]:h-[100dvh] xl:[@media(min-height:780px)]:overflow-hidden"
          : ""
      }`}
    >
      {/* Strict 3-zone monochrome top bar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-neutral-200 bg-white/95 px-4 backdrop-blur-sm sm:gap-8 sm:px-6">
        <button
          type="button"
          onClick={() => setView("home")}
          className="shrink-0 whitespace-nowrap text-base font-extrabold tracking-tight text-[#0a0a0a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a]"
        >
          Crustfuscate
        </button>

        <nav className="flex h-full items-center gap-5 sm:gap-7" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => setView("home")}
            className={`h-full shrink-0 whitespace-nowrap border-b-2 px-1 text-xs font-medium transition-colors duration-150 sm:text-sm ${
              view === "home"
                ? "border-[#0a0a0a] text-[#0a0a0a]"
                : "border-transparent text-neutral-500 hover:text-[#0a0a0a]"
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={openWorkbench}
            className={`h-full shrink-0 whitespace-nowrap border-b-2 px-1 text-xs font-medium transition-colors duration-150 sm:text-sm ${
              view === "workbench"
                ? "border-[#0a0a0a] text-[#0a0a0a]"
                : "border-transparent text-neutral-500 hover:text-[#0a0a0a]"
            }`}
          >
            Obfuscator
          </button>
        </nav>

        <div className="shrink-0">
          {view === "home" ? (
            <button
              type="button"
              onClick={openWorkbench}
              className="shrink-0 whitespace-nowrap bg-[#0a0a0a] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2"
            >
              Launch
            </button>
          ) : (
            <button
              type="button"
              disabled={isObfuscating}
              onClick={handleStartObfuscate}
              className="shrink-0 whitespace-nowrap bg-[#0a0a0a] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-neutral-800 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0a0a] focus-visible:ring-offset-2"
            >
              {isObfuscating ? "Obfuscating..." : "Obfuscate"}
            </button>
          )}
        </div>
      </header>

      {/* ==================== HOME VIEW ==================== */}
      {view === "home" && (
        <main className="cf-animate-in flex flex-1 flex-col">
          <HomePage onOpenWorkbench={openWorkbench} />
        </main>
      )}

      {/* ==================== WORKBENCH VIEW ==================== */}
      {view === "workbench" && (
        <main className="cf-animate-in flex min-h-0 flex-1 flex-col xl:flex-row">
          {/* Compact horizontal strip on < xl, sleek sidebar on xl+ */}
          <aside className="flex w-full shrink-0 flex-col gap-4 border-b border-neutral-200 bg-neutral-50 p-4 xl:w-72 xl:overflow-y-auto xl:border-b-0 xl:border-r 2xl:w-80">
            <div className="flex flex-col gap-3">
              <h2 className="hidden text-xs font-semibold text-[#0a0a0a] xl:block">
                Build Settings
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="optSeed" className="text-xs text-neutral-600">
                    Seed
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="optSeed"
                      type="number"
                      value={seed}
                      onChange={(e) => setSeed(Number(e.target.value))}
                      className="min-w-0 flex-1 border border-neutral-300 bg-white px-2.5 py-2 font-mono text-xs tabular-nums text-[#0a0a0a] focus:border-[#0a0a0a] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setSeed(generateRandomSeed())}
                      title="Randomize seed"
                      aria-label="Randomize seed"
                      className="flex shrink-0 items-center justify-center border border-neutral-300 bg-white px-3 text-neutral-700 transition-colors hover:border-[#0a0a0a] hover:text-[#0a0a0a]"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    Auto-randomized on every obfuscation.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-neutral-600">Input Format</span>
                  <div className="grid grid-cols-2 gap-1 border border-neutral-300 bg-white p-1">
                    <button
                      type="button"
                      onClick={() => setInputType("source")}
                      className={`whitespace-nowrap px-2 py-1.5 text-xs font-medium transition-colors ${
                        inputType === "source"
                          ? "bg-[#0a0a0a] text-white"
                          : "text-neutral-600 hover:text-[#0a0a0a]"
                      }`}
                    >
                      Lua Source
                    </button>
                    <button
                      type="button"
                      onClick={() => setInputType("bytecode")}
                      className={`whitespace-nowrap px-2 py-1.5 text-xs font-medium transition-colors ${
                        inputType === "bytecode"
                          ? "bg-[#0a0a0a] text-white"
                          : "text-neutral-600 hover:text-[#0a0a0a]"
                      }`}
                    >
                      Luau .luauc
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="optCompiler" className="text-xs text-neutral-600">
                    Compiler
                  </label>
                  <select
                    id="optCompiler"
                    value={compilerMode}
                    onChange={(e) => setCompilerMode(e.target.value as CompilerMode)}
                    className="border border-neutral-300 bg-white px-2.5 py-2 text-xs text-[#0a0a0a] focus:border-[#0a0a0a] focus:outline-none"
                  >
                    <option value="auto">Auto (VM to Source fallback)</option>
                    <option value="bytecode">Register VM Only</option>
                    <option value="sourcebox">Source Container Only</option>
                  </select>
                </div>
              </div>

              {inputType === "bytecode" && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center justify-center gap-2 border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-[#0a0a0a] transition-colors hover:border-[#0a0a0a]">
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[220px] truncate">
                      {uploadedBcName || "Upload .luauc binary"}
                    </span>
                    <input
                      type="file"
                      accept=".luauc,.bin,.bc"
                      onChange={handleLuaucUpload}
                      className="hidden"
                    />
                  </label>
                  {uploadedBc && (
                    <p className="font-mono text-[11px] tabular-nums text-neutral-600">
                      Loaded {uploadedBc.length.toLocaleString()} bytes
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Compact expandable summary on < xl so editors aren't pushed offscreen */}
            <details className="group border-t border-neutral-200 pt-3 xl:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[#0a0a0a]">
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Protected Preset Active · {PROTECTED_LAYERS.length} hardened layers enforced
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-neutral-500 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
                {PROTECTED_LAYERS.map((layer) => (
                  <div key={layer.name} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0a0a0a]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0a0a0a]">{layer.name}</div>
                      <div className="text-[11px] text-neutral-500">{layer.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </details>

            {/* Full vertical list on xl+ */}
            <div className="hidden border-t border-neutral-200 pt-4 xl:block">
              <div className="mb-2 flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0a0a0a]" />
                <h2 className="text-xs font-semibold text-[#0a0a0a]">Protected Preset Active</h2>
              </div>
              <p className="mb-3 text-[11px] leading-relaxed text-neutral-600">
                All protection layers are permanently enabled. Outputs include the fixed header
                watermark and begin with{" "}
                <code className="font-mono font-medium text-[#0a0a0a]">return setmetatable(</code>.
              </p>
              <ul className="divide-y divide-neutral-200">
                {PROTECTED_LAYERS.map((layer) => (
                  <li key={layer.name} className="flex items-start gap-2.5 py-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0a0a0a]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0a0a0a]">{layer.name}</div>
                      <div className="text-[11px] text-neutral-500">{layer.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
            {/* Workspace action bar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <label htmlFor="sampleSelect" className="shrink-0 text-xs text-neutral-600">
                  Sample
                </label>
                <select
                  id="sampleSelect"
                  value={sampleId}
                  onChange={(e) => handleLoadSample(e.target.value)}
                  className="min-w-0 max-w-[220px] border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-[#0a0a0a] focus:border-[#0a0a0a] focus:outline-none"
                >
                  {SAMPLE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleVerify}
                  className="shrink-0 whitespace-nowrap border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0a0a0a] transition-colors hover:border-[#0a0a0a] hover:bg-neutral-50"
                >
                  Verify Roundtrip
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(build?.output ?? "", "output artifact")}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0a0a0a] transition-colors hover:border-[#0a0a0a] hover:bg-neutral-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!build?.output) {
                      showToast("Run Obfuscate first");
                      return;
                    }
                    downloadBlob("protected.lua", build.output);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0a0a0a] transition-colors hover:border-[#0a0a0a] hover:bg-neutral-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .lua
                </button>
              </div>
            </div>

            {/* Optional single-line notice only for build error or verify result (no logs box) */}
            {(buildError || verifyMsg) && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-2 font-mono text-[11px]">
                <p className="min-w-0 truncate text-[#0a0a0a]">
                  {buildError ? (
                    <>
                      <span className="font-semibold">ERROR</span> · {buildError}
                    </>
                  ) : verifyMsg ? (
                    <>
                      <span className="font-semibold">
                        {verifyMsg.ok ? "VERIFY OK" : "VERIFY FAIL"}
                      </span>{" "}
                      · <span className="text-neutral-600">{verifyMsg.text}</span>
                    </>
                  ) : null}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBuildError("");
                    setVerifyMsg(null);
                  }}
                  aria-label="Dismiss notice"
                  className="shrink-0 p-0.5 text-neutral-500 hover:text-[#0a0a0a]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Dual monochrome Monaco Luau editors */}
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
              <div className="flex h-[380px] min-w-0 flex-col overflow-hidden border-b border-neutral-200 sm:h-[460px] lg:h-[560px] lg:border-b-0 lg:border-r lg:border-neutral-800 xl:h-auto xl:min-h-[460px] xl:[@media(min-height:780px)]:min-h-0">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neutral-800 bg-[#121212] px-4 py-2 text-xs text-white">
                  <span className="flex items-center gap-2 font-semibold">
                    <span>Input Source</span>
                    <span className="font-mono text-[10px] font-normal text-neutral-500">Luau</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
                    {syntaxErrors > 0 && (
                      <span className="mr-2 font-semibold text-white">
                        {syntaxErrors} syntax {syntaxErrors === 1 ? "error" : "errors"} ·
                      </span>
                    )}
                    {inputSource.length.toLocaleString()} B · {inputSource.split("\n").length} lines
                  </span>
                </div>
                <EditorErrorBoundary>
                  <Suspense fallback={EditorFallback}>
                    <LuauEditor
                      path="input.luau"
                      value={inputSource}
                      onChange={setInputSource}
                      validate
                      onSyntaxCountChange={setSyntaxErrors}
                      ariaLabel="Input Lua or Luau source code"
                    />
                  </Suspense>
                </EditorErrorBoundary>
              </div>

              <div className="flex h-[380px] min-w-0 flex-col overflow-hidden sm:h-[460px] lg:h-[560px] xl:h-auto xl:min-h-[460px] xl:[@media(min-height:780px)]:min-h-0">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neutral-800 bg-[#121212] px-4 py-2 text-xs text-white">
                  <span className="flex items-center gap-2 font-semibold">
                    <span>Output Artifact</span>
                    <span className="font-mono text-[10px] font-normal text-neutral-500">Lua</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
                    {build
                      ? `${build.output.length.toLocaleString()} B · ${outputLines} lines`
                      : "Click Obfuscate"}
                  </span>
                </div>
                <EditorErrorBoundary>
                  <Suspense fallback={EditorFallback}>
                    <LuauEditor
                      path="output.lua"
                      value={build?.output ?? ""}
                      readOnly
                      wordWrap="on"
                      ariaLabel="Obfuscated Lua output artifact"
                    />
                  </Suspense>
                </EditorErrorBoundary>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* 15-second animated obfuscation loading screen */}
      <ObfuscateLoader active={isObfuscating} onComplete={handleLoaderComplete} />

      {/* Non-blocking monochrome toast */}
      {toast && (
        <div
          role="status"
          className="cf-animate-up fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] truncate bg-[#0a0a0a] px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
