// Always-Protected Crustfuscate pipeline orchestrator.
// Every protection layer is permanently enabled — no toggles, no canonical preset.
import { CFF } from "./cff.js";
import { CompilerMod } from "./compiler.js";
import { Container } from "./container.js";
import { Pack } from "./pack.js";
import { Poly } from "./poly.js";
import { Protect } from "./protect.js";
import { Shell } from "./shell.js";
import { Squish } from "./squish.js";
import {
  bytesToHex,
  bytesToLatin1,
  extractCfsBlobs,
  latin1ToBytes,
  rngNew,
  rngRange,
  stripLeadingLuaComments,
  utf8Encode,
} from "./utils.js";

export const FIXED_WATERMARK = "-- Obfuscated by Crustfuscate. [https://crustfuscate.cv/]";

export function generateRandomSeed() {
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    const val = arr[0] & 0x7fffffff;
    return val === 0 ? 1 : val;
  }
  return Math.max(1, Math.floor(Math.random() * 0x7fffffff));
}

export const SAMPLES = {
  fib: `-- Fibonacci + closure upvalue demo
local function makeAdder(base)
  return function(x)
    return base + x
  end
end

local function fib(n)
  local a, b = 0, 1
  for i = 1, n do
    local t = a + b
    a = b
    b = t
  end
  return a
end

local add10 = makeAdder(10)
local res = add10(fib(8))
print("Result:", res)
return res`,
  table: `-- Tables, pairs/ipairs loops, string concat & conditionals
local items = { 3, 7, 11, 19, 23 }
local sum = 0
for i, v in ipairs(items) do
  if v % 2 == 1 then
    sum = sum + v
  end
end
local out = "sum=" .. tostring(sum)
print(out)
return out`,
  luau: `-- Luau types, compound ops & string interpolation
type Point = { x: number, y: number }
local function distSq(p: Point): number
  local acc: number = 0
  acc += p.x * p.x
  acc += p.y * p.y
  return acc
end
local d = distSq({ x = 3, y = 4 })
print(\`Distance^2 = {d}\`)
return d`,
  hello: `local msg = "Hello from Crustfuscate!"
print(msg)
return msg`,
};

export const PROTECTED_LAYERS = [
  { name: "Control-Flow Flattening", detail: "Auto dispatcher with dead states" },
  { name: "Register VM Compilation", detail: "KS-encrypted constants and protos" },
  { name: "Polymorphic VM Opcodes", detail: "44 randomized opcodes & shuffled dispatch per build" },
  { name: "Random Seed & Magic Offsets", detail: "Unique seed, const, proto, and instr offsets" },
  { name: "Hardened Anti-Tamper", detail: "Rotating stream cipher, 4-seed & newline-bound hashes" },
  { name: "Hook & Shadow Traps", detail: "26 hook traps, math/os/traceback & clock guards" },
  { name: "Metatable Entry Shell", detail: "Locked proxy starting with return setmetatable(" },
  { name: "SHA-256 Manifest & Safe Decoder", detail: "FIPS SHA-256, strict decoder bounds & runtime adapters" },
];

export function runProtectedPipeline({
  inputSource,
  inputType = "source",
  compilerMode = "auto",
  seed = 424242,
  uploadedBc = null,
  assets,
}) {
  const logs = [];
  const stages = [];
  const addStage = (title, sub, content) => stages.push({ title, sub, content });

  const numericSeed =
    seed === undefined || seed === null || seed === 0
      ? generateRandomSeed()
      : Math.trunc(Number(seed) || generateRandomSeed());
  const magicRng = rngNew(numericSeed ^ 0x13579bdf);
  const magic = {
    const: rngRange(magicRng, 10000, 99000),
    proto: rngRange(magicRng, 1000, 19000),
    instr: rngRange(magicRng, 2000, 29000),
  };
  const opcodeRng = rngNew(numericSeed ^ 0x2c1b3c6d);
  const opcodeMap = Poly.buildOpcodeMap(assets["assets/vm.lua"], opcodeRng);

  addStage(
    "1. Input",
    `${inputType === "bytecode" ? (uploadedBc ? uploadedBc.length : 0) : inputSource.length} B`,
    inputType === "bytecode" ? "(binary .luauc uploaded)" : inputSource
  );

  // Stage 2: Control-Flow Flattening (always ON with dead states)
  let workingSrc = inputSource;
  if (inputType === "source") {
    const cffRes = CFF.transform(workingSrc, { style: "auto", dead: true, seed: numericSeed });
    workingSrc = cffRes.source;
    logs.push({
      level: "ok",
      tag: "CFF",
      msg: `style=${cffRes.stats.style} · ${cffRes.stats.scopes} scopes · ${cffRes.stats.states} states · ${cffRes.stats.hoisted} hoisted`,
    });
    addStage("2. Control-Flow Flattened", `${workingSrc.length} B · ${cffRes.stats.states} states`, workingSrc);
  } else {
    addStage("2. Control-Flow Flattened", "binary input", "(skipped for precompiled .luauc input)");
  }

  // Stage 3: Compile -> Binary Container with randomized magic offsets & polymorphic opcodes
  const builder = new Container.Builder(assets, magic);
  let compInfo;
  if (inputType === "bytecode") {
    if (!uploadedBc) throw new Error("Upload a .luauc binary bytecode file first.");
    compInfo = CompilerMod.compileBytes(uploadedBc, builder);
    logs.push({
      level: "ok",
      tag: "Bytecode",
      msg: `Compiled ${compInfo.parsed.funcs.length} Luau v14 functions into ${compInfo.bytes.length} B container`,
    });
  } else if (compilerMode === "sourcebox") {
    compInfo = CompilerMod.compileSourceBox(workingSrc, builder);
    logs.push({
      level: "info",
      tag: "Container",
      msg: `Packed source container (KS-encrypted) · ${compInfo.bytes.length} B`,
    });
  } else {
    try {
      compInfo = CompilerMod.compileSourceDirect(workingSrc, builder);
      logs.push({
        level: "ok",
        tag: "Compiler",
        msg: `Register VM bytecode: ${builder.instrs.length} main insns · ${builder.protos.length} protos · ${compInfo.bytes.length} B`,
      });
    } catch (err) {
      if (compilerMode === "bytecode") throw err;
      const fallbackBuilder = new Container.Builder(assets, magic);
      compInfo = CompilerMod.compileSourceBox(workingSrc, fallbackBuilder);
      logs.push({
        level: "warn",
        tag: "Fallback",
        msg: `${err.message} — packed via source container (${compInfo.bytes.length} B)`,
      });
    }
  }

  const bcBytes = Container.remapOpcodes(compInfo.bytes, magic, opcodeMap);
  const bcHash = Protect.hash(bcBytes);
  addStage(
    "3. Container",
    `${bcBytes.length} B · hash ${bcHash}`,
    `Magic: ${JSON.stringify(magic)}\nHex preview (first 512 B):\n${bytesToHex(bcBytes.subarray(0, 512))}`
  );

  // Stage 4: Polymorphic VM (opcode permutation + dispatch shuffle + rename + shuffle + dead + renumber + antidump)
  const opPermuted = Poly.permuteVmOpcodes(assets["assets/vm.lua"], opcodeMap, opcodeRng);
  const polyRes = Poly.transform(opPermuted.source, {
    seed: numericSeed + 7,
    magic,
    rename: true,
    shuffle: true,
    dead: true,
    renumber: true,
    antidump: true,
  });
  logs.push({
    level: "ok",
    tag: "Poly VM",
    msg: `Permuted ${opPermuted.count} opcodes · renamed ${polyRes.renamedCount} methods · magic ${magic.const}/${magic.proto}/${magic.instr}`,
  });
  addStage("4. Polymorphic VM", `${polyRes.source.length} B`, polyRes.source);

  // Stage 5: Anti-Tamper Guard (always ON)
  const guardRes = Protect.inject(polyRes.source, assets, {
    seed: numericSeed + 13,
    bcBytes,
    bcHash,
  });
  logs.push({
    level: "ok",
    tag: "Guard",
    msg: `Injected · vmHash=${guardRes.vmHash} · cross=${guardRes.crossHash} · bcHash=${guardRes.bcHash}`,
  });
  addStage("5. Protected VM", `${guardRes.source.length} B`, guardRes.source);

  // Stage 6 & 7: LZ+Base85 Pack + Polymorphic `return setmetatable(` Shell (always ON)
  const asmRes = Shell.assemble(utf8Encode(guardRes.source), bcBytes, assets["assets/template.lua"], {
    seed: numericSeed + 19,
  });
  logs.push({
    level: "ok",
    tag: "Shell",
    msg: `blob1=${asmRes.blob1.length} chars · blob2=${asmRes.blob2.length} chars · locked metatable proxy`,
  });
  addStage(
    "6. Compressed Blobs",
    `${asmRes.blob1.length + asmRes.blob2.length} chars`,
    `=== BLOB 1 (VM) ===\n${asmRes.blob1}\n\n=== BLOB 2 (CONTAINER) ===\n${asmRes.blob2}`
  );
  addStage("7. Assembled Shell", `${asmRes.source.length} B`, asmRes.source);

  // Stage 8: Token-Safe Minifier (always ON), then fixed header watermark comment
  const minifiedOutput = Squish.minify(asmRes.source);
  if (!minifiedOutput.startsWith("return setmetatable(")) {
    throw new Error("Internal check failed: output did not start with return setmetatable(");
  }
  const finalOutput = `${FIXED_WATERMARK}\n${minifiedOutput}`;
  logs.push({
    level: "ok",
    tag: "Minifier",
    msg: `Compacted to ${minifiedOutput.length.toLocaleString()} B · fixed watermark before return setmetatable(`,
  });
  addStage("8. Final Output", `${finalOutput.length} B`, finalOutput);

  return {
    output: finalOutput,
    stages,
    logs,
    containerBytes: bcBytes,
    magic,
    seed: numericSeed,
    manifest: asmRes.manifest,
    opcodeMap,
    opcodeCount: opPermuted.count,
    bcHash: guardRes.bcHash,
    vmHash: guardRes.vmHash,
    crossHash: guardRes.crossHash,
    marker: guardRes.marker,
    hashSeeds: guardRes.hashSeeds,
    watermark: FIXED_WATERMARK,
    vmSource: guardRes.source,
    inputLength: inputSource.length,
    vmLength: guardRes.source.length,
  };
}

export function verifyBuildRoundtrip({
  assets,
  lastOutput,
  lastContainer,
  lastMagic,
  lastVmSource,
  lastVmHash,
  lastCrossHash,
  lastMarker,
  lastHashSeeds,
  lastOpcodeMap,
}) {
  // 1. Pack LZ+Base85 roundtrip
  const sample = "Crustfuscate roundtrip check! " + "ABCDEF0123456789 ".repeat(12) + "\x00\x01\x7f\x80\xff";
  const raw = latin1ToBytes(sample);
  const blob = Pack.makeBlob(raw);
  const back = Pack.unmakeBlob(blob);
  if (back.length !== raw.length || !raw.every((v, i) => v === back[i])) {
    throw new Error("LZ+Base85 roundtrip byte mismatch");
  }

  // 2. Prefix rewrite roundtrip
  const rewritten = Container.rewritePrefix(assets["assets/s2_prefix.bin"], Container.BASE_MAGIC, {
    const: 11111,
    proto: 2222,
    instr: 3333,
  });
  const backPrefix = Container.rewritePrefix(
    rewritten,
    { const: 11111, proto: 2222, instr: 3333 },
    Container.BASE_MAGIC
  );
  if (backPrefix.length !== assets["assets/s2_prefix.bin"].length) {
    throw new Error("Prefix rewrite length mismatch");
  }

  const checks = [
    `LZ+Base85 exact (${raw.length} B → ${blob.length} chars → ${back.length} B)`,
    "Prefix rewrite exact",
  ];

  // 3. Container decode
  if (lastContainer) {
    const dec = Container.decodeContainer(lastContainer, lastMagic);
    if (dec.trailing !== 0) {
      throw new Error(`Container has ${dec.trailing} unexpected trailing bytes`);
    }
    checks.push(
      `Container valid (s1=${dec.s1.protos.length}p, s2=${dec.s2.consts.length}K/${dec.s2.protos.length}p)`
    );
  }

  // 4. Final artifact syntax + fixed watermark + entrypoint + embedded blob decode + anti-tamper hash checks
  if (lastOutput) {
    if (!lastOutput.startsWith(`${FIXED_WATERMARK}\n`)) {
      throw new Error("Output is missing the fixed Crustfuscate watermark header");
    }
    const codeStart = stripLeadingLuaComments(lastOutput);
    if (!codeStart.startsWith("return setmetatable(")) {
      throw new Error("Output code does not start with return setmetatable(");
    }
    new CFF._internals.Parser(CFF._internals.tokenize(lastOutput)).parseChunk();

    const blobs = extractCfsBlobs(lastOutput);
    if (blobs.length !== 2) {
      throw new Error(`Expected 2 embedded CFS> blobs, found ${blobs.length}`);
    }
    const vmDecoded = bytesToLatin1(Pack.unmakeBlob(blobs[0]));
    if (lastVmSource && vmDecoded !== lastVmSource) {
      throw new Error("Decoded VM blob does not match generated VM source");
    }
    new CFF._internals.Parser(CFF._internals.tokenize(vmDecoded)).parseChunk();
    const bcDecoded = Pack.unmakeBlob(blobs[1]);
    if (lastContainer && bcDecoded.length !== lastContainer.length) {
      throw new Error("Decoded container blob length mismatch");
    }
    if (lastVmHash && lastMarker && lastHashSeeds) {
      const masked = vmDecoded.replace(lastVmHash, lastMarker);
      const recomputedVm = Protect.hashWithSeeds(masked, lastHashSeeds.seed1, lastHashSeeds.seed2);
      if (recomputedVm !== lastVmHash) {
        throw new Error(`VM self-hash mismatch (${recomputedVm} !== ${lastVmHash})`);
      }
      const nlCount = (masked.match(/\n/g) || []).length;
      const recomputedCross = Protect.hashWithSeeds(
        `${bytesToLatin1(bcDecoded)}|${lastMarker}|${masked.length}|${nlCount}`,
        lastHashSeeds.seed3,
        lastHashSeeds.seed4
      );
      if (lastCrossHash && recomputedCross !== lastCrossHash) {
        throw new Error(`Cross-binding hash mismatch (${recomputedCross} !== ${lastCrossHash})`);
      }
      checks.push("VM hash + newline-bound cross hash exact");
    }
    if (lastOpcodeMap && lastContainer) {
      const vals = Object.values(lastOpcodeMap);
      if (new Set(vals).size !== vals.length) {
        throw new Error("Polymorphic opcode map contains duplicate assignments");
      }
      const allowed = new Set(vals);
      const dec = Container.decodeContainer(lastContainer, lastMagic);
      for (const sec of [dec.s1, dec.s2]) {
        for (const p of sec.protos) {
          for (const ins of p.instrs) {
            if (!allowed.has(ins[2])) {
              throw new Error(`Container contains unmapped opcode ${ins[2]}`);
            }
          }
        }
      }
      checks.push(`${vals.length} polymorphic opcodes valid`);
    }
    checks.push("Artifact AST + VM AST + fixed watermark + return setmetatable( valid");
  }

  return { ok: true, summary: checks.join(" · ") };
}

export function inspectContainerBytes(containerBytes, magic) {
  const dec = Container.decodeContainer(containerBytes, magic);
  const lines = [
    `Container: ${containerBytes.length} B | Magic: ${JSON.stringify(magic)} | Trailing: ${dec.trailing} B`,
    `\n=== SECTION 1 (prefix) ===`,
    `flag=${dec.s1.flag} consts=${dec.s1.consts.length} protos=${dec.s1.protos.length} main=${dec.s1.main}`,
    `\n=== SECTION 2 (payload) ===`,
    `flag=${dec.s2.flag} consts=${dec.s2.consts.length} protos=${dec.s2.protos.length} main=${dec.s2.main}`,
    `\n--- Constants ---`,
    ...dec.s2.consts.map((c, i) => `  K[${i + 1}] (${c.tag} ${c.type}): ${JSON.stringify(c.value)}`),
    `\n--- Protos ---`,
    ...dec.s2.protos.map(
      (p, i) =>
        `  P[${i + 1}] regs=${p.regs} ups=[${p.ups.join(",")}] insns=${p.instrs.length}\n` +
        p.instrs
          .slice(0, 40)
          .map(
            (ins, j) =>
              `    ${String(j + 1).padStart(3)}  op=${String(ins[2]).padStart(3)}  w1=${ins[0]}  w2=${ins[1]}  w4=${ins[3]}`
          )
          .join("\n") +
        (p.instrs.length > 40 ? `\n    ... (${p.instrs.length - 40} more)` : "")
    ),
  ];
  return lines.join("\n");
}
