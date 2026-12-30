// Pure-JS port of bc.lua: Luau v14 binary bytecode parser and disassembler.
import { bytesToLatin1, latin1ToBytes } from "./utils.js";

export const OPS = [
  "NOP", "BREAK", "LOADNIL", "LOADB", "LOADN", "LOADK", "MOVE", "GETGLOBAL", "SETGLOBAL", "GETUPVAL", "SETUPVAL",
  "CLOSEUPVALS", "GETIMPORT", "GETTABLE", "SETTABLE", "GETTABLEKS", "SETTABLEKS", "GETTABLEN", "SETTABLEN",
  "NEWCLOSURE", "NAMECALL", "CALL", "RETURN", "JUMP", "JUMPBACK", "JUMPIF", "JUMPIFNOT", "JUMPIFEQ", "JUMPIFLE",
  "JUMPIFLT", "JUMPIFNOTEQ", "JUMPIFNOTLE", "JUMPIFNOTLT", "ADD", "SUB", "MUL", "DIV", "MOD", "POW", "ADDK",
  "SUBK", "MULK", "DIVK", "MODK", "POWK", "AND", "OR", "ANDK", "ORK", "CONCAT", "NOT", "MINUS", "LENGTH", "NEWTABLE",
  "DUPTABLE", "SETLIST", "FORNPREP", "FORNLOOP", "FORGLOOP", "FORGPREP_INEXT", "FASTCALL3", "FORGPREP_NEXT",
  "NATIVECALL", "GETVARARGS", "DUPCLOSURE", "PREPVARARGS", "LOADKX", "JUMPX", "FASTCALL", "COVERAGE", "CAPTURE",
  "SUBRK", "DIVRK", "FASTCALL1", "FASTCALL2", "FASTCALL2K", "FORGPREP", "JUMPXEQKNIL", "JUMPXEQKB", "JUMPXEQKN",
  "JUMPXEQKS", "IDIV", "IDIVK", "GETUDATAKS", "SETUDATAKS", "NAMECALLUDATA", "NEWCLASSMEMBER", "CALLFB", "CMPPROTO",
  "FASTPCALL", "NEWCLASS", "CONSTRUCT", "FINCONSTRUCT", "GETPRIVATEFIELD", "SETPRIVATEFIELD",
];

export const OPID = {};
OPS.forEach((nm, i) => {
  OPID[nm] = i;
});

export const AUX_OPS = new Set([
  7, 8, 12, 15, 16, 20, 27, 28, 29, 30, 31, 32, 53, 55, 58, 60, 66, 74, 75, 77, 78, 79, 80, 83, 84,
  85, 86, 87, 88, 90, 91, 93, 94,
]);

class Reader {
  constructor(data) {
    this.d = data instanceof Uint8Array ? data : latin1ToBytes(data);
    this.dv = new DataView(this.d.buffer, this.d.byteOffset, this.d.byteLength);
    this.o = 0;
  }
  u8() { return this.d[this.o++]; }
  i8() { return this.dv.getInt8(this.o++); }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.dv.getFloat64(this.o, true); this.o += 8; return v; }
  varint() {
    let v = 0;
    let s = 1;
    while (true) {
      const b = this.u8();
      v += (b & 0x7f) * s;
      if ((b & 0x80) === 0) break;
      s *= 128;
    }
    return v;
  }
  bytes(n) {
    const b = this.d.subarray(this.o, this.o + n);
    this.o += n;
    return b;
  }
}

function parseConst(r, strings) {
  const tag = r.u8();
  if (tag === 0) return { kind: "nil" };
  if (tag === 1) return { kind: "bool", value: r.u8() !== 0 };
  if (tag === 2) return { kind: "num", value: r.f64() };
  if (tag === 3) return { kind: "str", value: strings[r.varint()] };
  if (tag === 4) return { kind: "import", value: r.i32() };
  if (tag === 5) {
    const n = r.varint();
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(r.varint());
    return { kind: "table", value: keys };
  }
  if (tag === 6) return { kind: "closure", value: r.varint() };
  if (tag === 7) return { kind: "vec", value: [r.f32(), r.f32(), r.f32(), r.f32()] };
  if (tag === 8) {
    const n = r.varint();
    const ents = [];
    for (let i = 0; i < n; i++) ents.push([r.varint(), r.i32()]);
    return { kind: "tablec", value: ents };
  }
  if (tag === 9) return { kind: "int", value: r.i32() };
  if (tag === 10) {
    const classname = r.varint();
    const npi = r.u8();
    const nps = r.u8();
    const npn = r.varint();
    const nmn = r.varint();
    const props = [];
    const meths = [];
    for (let i = 0; i < npn; i++) props.push(r.varint());
    for (let i = 0; i < nmn; i++) meths.push(r.varint());
    return { kind: "class", value: [classname, npi, nps, props, meths] };
  }
  if (tag === 11) return { kind: "vecd", value: [r.f64(), r.f64(), r.f64(), r.f64()] };
  throw new Error(`unknown const tag ${tag}`);
}

function parseFunc(idx, blob, strings) {
  const r = new Reader(blob);
  const f = {
    idx,
    insns: [],
    consts: [],
    children: [],
    maxstack: r.u8(),
    numparams: r.u8(),
    numup: r.u8(),
    isvararg: r.u8(),
    flags: r.u8(),
    main: false,
    captures: [],
  };
  const tlen = r.varint();
  r.bytes(tlen);
  const n = r.varint();
  const words = [];
  for (let i = 0; i < n; i++) words.push(r.u32());
  const nc = r.varint();
  for (let i = 0; i < nc; i++) f.consts.push(parseConst(r, strings));
  const nch = r.varint();
  for (let i = 0; i < nch; i++) f.children.push(r.varint());
  f.linedefined = r.varint();
  f.debugname = r.varint();
  if (r.u8() !== 0) {
    const logspan = r.u8();
    r.bytes(n);
    const nbase = n > 0 ? ((n - 1) >>> logspan) + 1 : 0;
    for (let i = 0; i < nbase; i++) r.i32();
  }
  if (r.u8() !== 0) {
    const nl = r.varint();
    for (let i = 0; i < nl; i++) {
      r.varint();
      r.varint();
      r.varint();
      r.u8();
    }
    const nu = r.varint();
    for (let i = 0; i < nu; i++) r.varint();
  }
  const nfb = r.varint();
  for (let i = 0; i < nfb; i++) {
    const kind = r.u8();
    if (kind === 0 || kind === 1) r.varint();
    else throw new Error(`feedback kind ${kind}`);
  }
  if ((f.flags & 8) !== 0) r.varint();
  if (r.o !== blob.length) throw new Error(`func ${idx}: trailing bytes ${r.o} != ${blob.length}`);
  let i = 0;
  while (i < n) {
    const word = words[i];
    const sw = word >= 0x80000000 ? word - 0x100000000 : word;
    const ins = {
      idx: i,
      op: word & 0xff,
      A: (word >>> 8) & 0xff,
      B: (word >>> 16) & 0xff,
      C: (word >>> 24) & 0xff,
      D: Math.floor(sw / 65536),
      E: Math.floor(sw / 256),
      aux: null,
    };
    f.insns.push(ins);
    if (AUX_OPS.has(ins.op)) {
      if (i + 1 >= n) throw new Error("missing aux word");
      ins.aux = words[i + 1];
      i += 2;
    } else {
      i += 1;
    }
  }
  return f;
}

export function parse(data) {
  const r = new Reader(data);
  const version = r.u8();
  const typesVersion = r.u8();
  const nstr = r.varint();
  const strings = [""];
  for (let i = 1; i <= nstr; i++) {
    const ln = r.varint();
    strings[i] = bytesToLatin1(r.bytes(ln));
  }
  while (true) {
    const b = r.u8();
    if (b === 0) break;
    r.varint();
  }
  const nfunc = r.varint();
  const funcs = [];
  for (let fi = 0; fi < nfunc; fi++) {
    const sz = r.varint();
    funcs.push(parseFunc(fi, r.bytes(sz), strings));
  }
  const main = r.varint();
  funcs[main].main = true;
  return { funcs, main, version, typesVersion, strings };
}

export function disassemble(parsed) {
  const lines = [
    `Luau bytecode v${parsed.version} (types v${parsed.typesVersion}), ${parsed.funcs.length} funcs, main=#${parsed.main}, ${parsed.strings.length - 1} strings\n`,
  ];
  for (const f of parsed.funcs) {
    lines.push(
      `=== Func #${f.idx}${f.main ? " [MAIN]" : ""} params=${f.numparams} up=${f.numup} stack=${f.maxstack} vararg=${f.isvararg} ===`
    );
    f.consts.forEach((c, ci) =>
      lines.push(`  K${ci}: ${c.kind} ${c.value !== undefined ? JSON.stringify(c.value) : ""}`)
    );
    for (const ins of f.insns) {
      const nm = OPS[ins.op] || `OP${ins.op}`;
      lines.push(
        `  ${String(ins.idx).padStart(4, " ")}  ${nm.padEnd(16)} A=${ins.A} B=${ins.B} C=${ins.C} D=${ins.D}${
          ins.aux !== null ? " AUX=0x" + ins.aux.toString(16) : ""
        }`
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

export const BC = { OPS, OPID, AUX_OPS, parse, disassemble };
export default BC;
