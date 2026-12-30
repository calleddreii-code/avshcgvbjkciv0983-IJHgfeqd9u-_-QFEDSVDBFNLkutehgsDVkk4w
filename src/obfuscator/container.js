// Pure-JS port of container.lua: binary container builder, KS string cipher, and decoder.
import { bytesToHex, bytesToLatin1, concatBytes, latin1ToBytes } from "./utils.js";

export const KS = [
  0xdd, 0x58, 0xf3, 0x1e, 0xc1, 0x7c, 0xb7, 0xe2, 0x45, 0x80, 0xfb, 0xc6, 0x49, 0xa4, 0xbf, 0xaa,
  0xcd, 0xc8, 0xe3, 0x8e, 0x31, 0xec, 0xa7, 0x52, 0xb5, 0x70, 0xeb, 0xb6, 0xb9, 0x14, 0xaf, 0x1a,
  0x3d, 0xb8, 0xd3, 0x7e, 0x21, 0x5c, 0x97, 0xc2, 0xa5, 0xe0, 0xdb, 0x26, 0xa9, 0x84, 0x9f, 0x8a,
  0x2d, 0x28, 0xc3, 0xee, 0x11, 0xcc, 0x87, 0xb2, 0x95, 0x50, 0xcb, 0x96, 0x99, 0x74, 0x8f, 0x7a,
  0x1d, 0x98, 0x33, 0x5e, 0x01, 0xbc, 0xf7, 0x22, 0x85, 0xc0, 0x3b, 0x06, 0x89, 0xe4, 0xff, 0xea,
  0x0d, 0x08, 0x23, 0xce, 0x71, 0x2c, 0xe7, 0x92, 0xf5, 0xb0, 0x2b, 0xf6, 0xf9, 0x54, 0xef, 0x5a,
  0x7d, 0xf8, 0x13, 0xbe, 0x61, 0x9c, 0xd7, 0x02, 0xe5, 0x20, 0x1b, 0x66, 0xe9, 0xc4, 0xdf, 0xca,
  0x6d, 0x68, 0x03, 0x2e, 0x51, 0x0c, 0xc7, 0xf2, 0xd5, 0x90, 0x0b, 0xd6, 0xd9, 0xb4, 0xcf, 0xba,
  0x5d, 0xd8, 0x73, 0x9e, 0x41, 0xfc, 0x37, 0x62, 0xc5, 0x00, 0x7b, 0x46, 0xc9, 0x24, 0x3f, 0x2a,
  0x4d, 0x48, 0x63, 0x0e, 0xb1, 0x6c, 0x27, 0xd2, 0x35, 0xf0, 0x6b, 0x36, 0x39, 0x94, 0x2f, 0x9a,
  0xbd, 0x38, 0x53, 0xfe, 0xa1, 0xdc, 0x17, 0x42, 0x25, 0x60, 0x5b, 0xa6, 0x29, 0x04, 0x1f, 0x0a,
  0xad, 0xa8, 0x43, 0x6e, 0x91, 0x4c, 0x07, 0x32, 0x15, 0xd0, 0x4b, 0x16, 0x19, 0xf4, 0x0f, 0xfa,
  0x9d, 0x18, 0xb3, 0xde, 0x81, 0x3c, 0x77, 0xa2, 0x05, 0x40, 0xbb, 0x86, 0x09, 0x64, 0x7f, 0x6a,
  0x8d, 0x88, 0xa3, 0x4e, 0xf1, 0xac, 0x67, 0x12, 0x75, 0x30, 0xab, 0x76, 0x79, 0xd4, 0x6f, 0xda,
  0xfd, 0x78, 0x93, 0x3e, 0xe1, 0x1c, 0x57, 0x82, 0x65, 0xa0, 0x9b, 0xe6, 0x69, 0x44, 0x5f, 0x4a,
  0xed, 0xe8, 0x83, 0xae, 0xd1, 0x8c, 0x47, 0x72, 0x55, 0x10, 0x8b, 0x56, 0x59, 0x34, 0x4f, 0x3a,
];

export const BASE_MAGIC = { const: 51309, proto: 1746, instr: 7821 };

export function uleb(v) {
  let uv = Number(v);
  if (uv < 0) throw new Error(`uleb negative: ${v}`);
  const out = [];
  while (true) {
    const b = uv & 0x7f;
    uv = Math.floor(uv / 128);
    if (uv !== 0) out.push(b | 0x80);
    else {
      out.push(b);
      break;
    }
  }
  return new Uint8Array(out);
}

export function ulebRead(data, pos) {
  let v = 0;
  let shift = 1;
  while (true) {
    if (pos >= data.length) throw new Error("uleb: truncated");
    const b = data[pos++];
    v += (b & 0x7f) * shift;
    if (b < 0x80) return [v, pos];
    shift *= 128;
  }
}

export function u32(v) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, v >>> 0, true);
  return out;
}

export function u32Read(data, pos) {
  const dv = new DataView(data.buffer, data.byteOffset + pos, 4);
  return [dv.getUint32(0, true), pos + 4];
}

export function cNum(v) {
  let bv;
  if (typeof v === "bigint") bv = v;
  else {
    if (!Number.isInteger(v)) throw new Error(`cNum needs an integer (got ${v})`);
    bv = BigInt(v);
  }
  if (bv === -9223372036854775808n) throw new Error("cNum cannot negate mininteger");
  const stored = -bv;
  if (stored >= -2147483648n && stored <= 2147483647n) {
    const out = new Uint8Array(5);
    out[0] = 0x65;
    new DataView(out.buffer).setInt32(1, Number(stored), true);
    return out;
  }
  const out = new Uint8Array(9);
  out[0] = 0xdf;
  new DataView(out.buffer).setBigInt64(1, stored, true);
  return out;
}

export function cStr(s) {
  const raw = typeof s === "string" ? latin1ToBytes(s) : s;
  const blob = new Uint8Array(2 + raw.length);
  blob[0] = 0xb1;
  blob[1] = 0x09;
  for (let i = 0; i < raw.length; i++) blob[2 + i] = raw[i] ^ KS[i % 256];
  return concatBytes([new Uint8Array([0xb4]), uleb(blob.length), blob]);
}

export const reg = (r) => (r << 3) | 5;
export const cnst = (i) => (i << 3) | 0;

export function rewritePrefix(data, oldM = BASE_MAGIC, newM = BASE_MAGIC) {
  if (oldM.const === newM.const && oldM.proto === newM.proto && oldM.instr === newM.instr) {
    return data;
  }
  let pos = 0;
  let constMinus;
  [constMinus, pos] = ulebRead(data, pos);
  const nconst = constMinus - oldM.const;
  if (nconst < 0) throw new Error("rewritePrefix: bad const count");
  const flag = data.subarray(pos, pos + 1);
  pos++;
  const cstart = pos;
  for (let i = 0; i < nconst; i++) {
    const tag = data[pos++];
    if (tag === 0xa1 || tag === 0x8c) pos += 1;
    else if (tag === 0x7b || tag === 0x9e) pos += 2;
    else if (tag === 0xb4) {
      let n;
      [n, pos] = ulebRead(data, pos);
      pos += n;
    } else if (tag === 0x80 || tag === 0x65 || tag === 0xb2) pos += 4;
    else if (tag === 0xdf) pos += 8;
    else if (tag === 0x57 || tag === 0xca) {
      // zero-length constant tags
    } else {
      throw new Error(`rewritePrefix: unknown const tag 0x${tag.toString(16)} at ${pos - 1}`);
    }
  }
  const constRaw = data.subarray(cstart, pos);

  let protoMinus;
  [protoMinus, pos] = ulebRead(data, pos);
  const nproto = protoMinus - oldM.proto;
  if (nproto < 0) throw new Error("rewritePrefix: bad proto count");
  const protoParts = [];
  for (let pi = 0; pi < nproto; pi++) {
    const pstart = pos;
    let nup;
    [nup, pos] = ulebRead(data, pos);
    for (let u = 0; u < nup; u++) {
      [, pos] = ulebRead(data, pos);
    }
    [, pos] = ulebRead(data, pos);
    [, pos] = ulebRead(data, pos);
    let nopt;
    [nopt, pos] = u32Read(data, pos);
    for (let o = 0; o < nopt; o++) {
      let k;
      [k, pos] = u32Read(data, pos);
      if ((k & 1) !== 0) {
        [, pos] = u32Read(data, pos);
        [, pos] = u32Read(data, pos);
      }
    }
    const header = data.subarray(pstart, pos);
    let instrMinus;
    [instrMinus, pos] = ulebRead(data, pos);
    const ninstr = instrMinus - oldM.instr;
    if (ninstr < 0) throw new Error("rewritePrefix: bad instr count");
    const istart = pos;
    for (let j = 0; j < ninstr; j++) {
      for (let w = 0; w < 4; w++) {
        [, pos] = ulebRead(data, pos);
      }
    }
    const instrRaw = data.subarray(istart, pos);
    protoParts.push(concatBytes([header, uleb(ninstr + newM.instr), instrRaw]));
  }
  const mainStart = pos;
  [, pos] = ulebRead(data, pos);
  const mainRaw = data.subarray(mainStart, pos);
  const tail = data.subarray(pos);

  return concatBytes([
    uleb(nconst + newM.const),
    flag,
    constRaw,
    uleb(nproto + newM.proto),
    ...protoParts,
    mainRaw,
    tail,
  ]);
}

export function parseMetaLua(src) {
  const num = (re, d) => {
    const m = src.match(re);
    return m ? Number(m[1]) : d;
  };
  const optRawMatch = src.match(/opt_raw\s*=\s*\{([^}]*)\}/);
  const optRaw =
    optRawMatch && optRawMatch[1].trim()
      ? optRawMatch[1]
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => !Number.isNaN(n))
      : [];
  return {
    base_const_count: num(/base_const_count\s*=\s*(\d+)/, 21),
    f3: num(/\bf3\s*=\s*(\d+)/, 0),
    opt_count: num(/opt_count\s*=\s*(\d+)/, optRaw.length),
    opt_raw: optRaw,
    main: num(/\bmain\s*=\s*(\d+)/, 1),
  };
}

function writeProto(b, instrs, ups, regs, withOpt) {
  const parts = [uleb(ups.length)];
  for (const u of ups) parts.push(uleb(u));
  parts.push(uleb(regs));
  parts.push(uleb(b.meta.f3 || 0));
  if (withOpt) {
    parts.push(u32(b.meta.opt_count || 0));
    for (const w of b.meta.opt_raw || []) parts.push(u32(w));
  } else {
    parts.push(u32(0));
  }
  parts.push(uleb(instrs.length + b.magic.instr));
  for (const ins of instrs) {
    parts.push(uleb(ins[0]), uleb(ins[1]), uleb(ins[2]), uleb(ins[3]));
  }
  return concatBytes(parts);
}

export class Builder {
  constructor(assets, magic) {
    this.meta = parseMetaLua(assets["assets/meta.lua"]);
    this.magic = magic ? { ...magic } : { ...BASE_MAGIC };
    this.prefix = rewritePrefix(assets["assets/s2_prefix.bin"], BASE_MAGIC, this.magic);
    this.flag = assets["assets/s2_flag.bin"][0] || 0;
    this.baseConsts = assets["assets/s2_consts.bin"];
    this.baseCount = this.meta.base_const_count;
    this.extra = [];
    this.keys = new Map();
    this.instrs = [];
    this.regs = 23;
    this.protos = [];
  }

  kStr(s) {
    const key = "s\0" + s;
    if (this.keys.has(key)) return this.keys.get(key);
    const idx = this.baseCount + this.extra.length;
    const w = (idx + 1) << 3;
    this.keys.set(key, w);
    this.extra.push(cStr(s));
    return w;
  }

  kNum(v) {
    const key = "n\0" + String(v);
    if (this.keys.has(key)) return this.keys.get(key);
    const idx = this.baseCount + this.extra.length;
    const w = (idx + 1) << 3;
    this.keys.set(key, w);
    this.extra.push(cNum(v));
    return w;
  }

  pc() {
    return this.instrs.length + 1;
  }

  emit(op, w1 = 5, w2 = 5, w4 = 5) {
    this.instrs.push([w1, w2, op, w4]);
    return this.instrs.length;
  }

  addProto(instrs, ups, regs) {
    this.protos.push({ instrs, ups: ups || [], regs });
    return this.protos.length;
  }

  proto(idx) {
    return ((idx + 1) << 3) | 2;
  }

  bytes() {
    const parts = [
      this.prefix,
      uleb(this.baseCount + this.extra.length + this.magic.const),
      new Uint8Array([this.flag]),
      this.baseConsts,
      ...this.extra,
      uleb(1 + this.protos.length + this.magic.proto),
      writeProto(this, this.instrs, [], this.regs, this.protos.length === 0),
      ...this.protos.map((p) => writeProto(this, p.instrs, p.ups, p.regs, false)),
      uleb(this.meta.main),
    ];
    return concatBytes(parts);
  }
}

function decodeSection(data, pos, magic) {
  let constMinus;
  [constMinus, pos] = ulebRead(data, pos);
  const nconst = constMinus - magic.const;
  if (nconst < 0) throw new Error(`Bad nconst: ${nconst} (check magic offsets)`);
  const flag = data[pos++];
  const consts = [];
  for (let i = 0; i < nconst; i++) {
    const tag = data[pos++];
    if (tag === 0x57) consts.push({ tag: "0x57", type: "nil", value: null });
    else if (tag === 0xca) consts.push({ tag: "0xCA", type: "sentinel", value: null });
    else if (tag === 0xa1 || tag === 0x8c) {
      consts.push({ tag: "0x" + tag.toString(16), type: "bool/u8", value: data[pos++] });
    } else if (tag === 0x7b || tag === 0x9e) {
      const v = data[pos] | (data[pos + 1] << 8);
      pos += 2;
      consts.push({ tag: "0x" + tag.toString(16), type: "u16", value: v });
    } else if (tag === 0x65) {
      const dv = new DataView(data.buffer, data.byteOffset + pos, 4);
      const val = -dv.getInt32(0, true);
      pos += 4;
      consts.push({ tag: "0x65", type: "i32", value: val });
    } else if (tag === 0xdf) {
      const dv = new DataView(data.buffer, data.byteOffset + pos, 8);
      const val = -dv.getBigInt64(0, true);
      pos += 8;
      consts.push({ tag: "0xDF", type: "i64", value: val.toString() });
    } else if (tag === 0x80 || tag === 0xb2) {
      const dv = new DataView(data.buffer, data.byteOffset + pos, 4);
      const val = dv.getUint32(0, true);
      pos += 4;
      consts.push({ tag: "0x" + tag.toString(16), type: "u32", value: val });
    } else if (tag === 0xb4) {
      let len;
      [len, pos] = ulebRead(data, pos);
      const blob = data.subarray(pos, pos + len);
      pos += len;
      let dec = "";
      let ks = false;
      if (blob.length >= 2 && blob[0] === 0xb1 && blob[1] === 0x09) {
        ks = true;
        const out = new Uint8Array(blob.length - 2);
        for (let j = 0; j < out.length; j++) out[j] = blob[2 + j] ^ KS[j % 256];
        dec = bytesToLatin1(out);
      } else {
        dec = bytesToHex(blob);
      }
      consts.push({ tag: "0xB4", type: ks ? "str(KS)" : "bytes", value: dec });
    } else {
      throw new Error(`Unknown tag 0x${tag.toString(16)} at ${pos - 1}`);
    }
  }
  let protoMinus;
  [protoMinus, pos] = ulebRead(data, pos);
  const nproto = protoMinus - magic.proto;
  if (nproto < 0) throw new Error(`Bad nproto: ${nproto}`);
  const protos = [];
  for (let pi = 0; pi < nproto; pi++) {
    let nup;
    [nup, pos] = ulebRead(data, pos);
    const ups = [];
    for (let u = 0; u < nup; u++) {
      let uv;
      [uv, pos] = ulebRead(data, pos);
      ups.push(uv);
    }
    let regs;
    [regs, pos] = ulebRead(data, pos);
    let f3;
    [f3, pos] = ulebRead(data, pos);
    let nopt;
    [nopt, pos] = u32Read(data, pos);
    const opts = [];
    for (let o = 0; o < nopt; o++) {
      let k;
      [k, pos] = u32Read(data, pos);
      if ((k & 1) !== 0) {
        let a;
        let b;
        [a, pos] = u32Read(data, pos);
        [b, pos] = u32Read(data, pos);
        opts.push([k, a, b]);
      } else {
        opts.push([k]);
      }
    }
    let instrMinus;
    [instrMinus, pos] = ulebRead(data, pos);
    const ninstr = instrMinus - magic.instr;
    if (ninstr < 0) throw new Error(`Bad ninstr: ${ninstr}`);
    const instrs = [];
    for (let j = 0; j < ninstr; j++) {
      let w1, w2, op, w4;
      [w1, pos] = ulebRead(data, pos);
      [w2, pos] = ulebRead(data, pos);
      [op, pos] = ulebRead(data, pos);
      [w4, pos] = ulebRead(data, pos);
      instrs.push([w1, w2, op, w4]);
    }
    protos.push({ ups, regs, f3, opts, instrs });
  }
  let main;
  [main, pos] = ulebRead(data, pos);
  return { flag, consts, protos, main, nextPos: pos };
}

export function decodeContainer(data, magic = BASE_MAGIC) {
  const s1 = decodeSection(data, 0, magic);
  const s2 = decodeSection(data, s1.nextPos, magic);
  return { s1, s2, trailing: data.length - s2.nextPos };
}

function remapSectionOpcodes(data, pos, magic, opcodeMap) {
  const parts = [];
  const start = pos;
  let constMinus;
  [constMinus, pos] = ulebRead(data, pos);
  const nconst = constMinus - magic.const;
  if (nconst < 0) throw new Error(`remapOpcodes: bad nconst ${nconst}`);
  pos++; // flag
  for (let i = 0; i < nconst; i++) {
    const tag = data[pos++];
    if (tag === 0xa1 || tag === 0x8c) pos += 1;
    else if (tag === 0x7b || tag === 0x9e) pos += 2;
    else if (tag === 0xb4) {
      let len;
      [len, pos] = ulebRead(data, pos);
      pos += len;
    } else if (tag === 0x80 || tag === 0x65 || tag === 0xb2) pos += 4;
    else if (tag === 0xdf) pos += 8;
    else if (tag === 0x57 || tag === 0xca) {
      // zero-length constant tags
    } else {
      throw new Error(`remapOpcodes: unknown const tag 0x${tag.toString(16)} at ${pos - 1}`);
    }
  }
  let protoMinus;
  [protoMinus, pos] = ulebRead(data, pos);
  const nproto = protoMinus - magic.proto;
  if (nproto < 0) throw new Error(`remapOpcodes: bad nproto ${nproto}`);

  // Copy everything up through proto count verbatim
  parts.push(data.subarray(start, pos));

  for (let pi = 0; pi < nproto; pi++) {
    const pStart = pos;
    let nup;
    [nup, pos] = ulebRead(data, pos);
    for (let u = 0; u < nup; u++) {
      [, pos] = ulebRead(data, pos);
    }
    [, pos] = ulebRead(data, pos); // regs
    [, pos] = ulebRead(data, pos); // f3
    let nopt;
    [nopt, pos] = u32Read(data, pos);
    for (let o = 0; o < nopt; o++) {
      let k;
      [k, pos] = u32Read(data, pos);
      if ((k & 1) !== 0) {
        [, pos] = u32Read(data, pos);
        [, pos] = u32Read(data, pos);
      }
    }
    let instrMinus;
    [instrMinus, pos] = ulebRead(data, pos);
    const ninstr = instrMinus - magic.instr;
    if (ninstr < 0) throw new Error(`remapOpcodes: bad ninstr ${ninstr}`);
    parts.push(data.subarray(pStart, pos));

    for (let j = 0; j < ninstr; j++) {
      let w1, w2, op, w4;
      [w1, pos] = ulebRead(data, pos);
      [w2, pos] = ulebRead(data, pos);
      [op, pos] = ulebRead(data, pos);
      [w4, pos] = ulebRead(data, pos);
      const mapped = Object.prototype.hasOwnProperty.call(opcodeMap, op) ? opcodeMap[op] : op;
      parts.push(uleb(w1), uleb(w2), uleb(mapped), uleb(w4));
    }
  }
  const mainStart = pos;
  [, pos] = ulebRead(data, pos);
  parts.push(data.subarray(mainStart, pos));
  return { bytes: concatBytes(parts), nextPos: pos };
}

export function remapOpcodes(data, magic = BASE_MAGIC, opcodeMap = null) {
  if (!opcodeMap) return data;
  const r1 = remapSectionOpcodes(data, 0, magic, opcodeMap);
  const r2 = remapSectionOpcodes(data, r1.nextPos, magic, opcodeMap);
  const tail = data.subarray(r2.nextPos);
  return tail.length > 0 ? concatBytes([r1.bytes, r2.bytes, tail]) : concatBytes([r1.bytes, r2.bytes]);
}

export const Container = {
  KS,
  BASE_MAGIC,
  uleb,
  ulebRead,
  u32,
  u32Read,
  cNum,
  cStr,
  reg,
  cnst,
  rewritePrefix,
  remapOpcodes,
  Builder,
  decodeContainer,
  parseMetaLua,
};
export default Container;
