// Pure-JS port of pack.lua: 12-state LZ range coder + Base85 CFS> blob codec.
import { concatBytes, latin1ToBytes } from "./utils.js";

const M32 = 0xffffffff;
const GT = [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 4, 5];

function bitlen(x) {
  let u = x >>> 0;
  let n = 0;
  while (u > 0) {
    u >>>= 1;
    n++;
  }
  return n;
}

function mk1(n) {
  return new Int32Array(n).fill(1024);
}

function mk2(rows, cols) {
  const t = new Array(rows);
  for (let i = 0; i < rows; i++) t[i] = new Int32Array(cols).fill(1024);
  return t;
}

class RangeEnc {
  constructor() {
    this.low = 0n;
    this.range = M32;
    this.cache = 0;
    this.cacheSize = 1;
    this.buf = [];
  }

  shiftLow() {
    if (this.low < 0xff000000n || this.low > 0xffffffffn) {
      let temp = this.cache;
      const carry = Number((this.low >> 32n) & 0xffn);
      while (true) {
        this.buf.push((temp + carry) & 0xff);
        temp = 0xff;
        this.cacheSize--;
        if (this.cacheSize === 0) break;
      }
      this.cache = Number((this.low >> 24n) & 0xffn);
    }
    this.cacheSize++;
    this.low = (this.low << 8n) & 0xffffffffn;
  }

  bit(probs, idx, b) {
    const p = this.range >>> 11;
    let o = probs[idx];
    const h = Math.imul(p, o) >>> 0;
    if (b === 0) {
      this.range = h;
      o = o + ((2048 - o) >>> 5);
    } else {
      this.low += BigInt(h);
      this.range = (this.range - h) >>> 0;
      o = o - (o >>> 5);
    }
    probs[idx] = o;
    if (this.range <= 0x00ffffff) {
      this.range = (this.range << 8) >>> 0;
      this.shiftLow();
    }
  }

  direct(value, nbits) {
    const uv = value >>> 0;
    for (let i = nbits - 1; i >= 0; i--) {
      this.range >>>= 1;
      if (((uv >>> i) & 1) === 1) this.low += BigInt(this.range);
      if (this.range <= 0x00ffffff) {
        this.range = (this.range << 8) >>> 0;
        this.shiftLow();
      }
    }
  }

  flush() {
    for (let i = 0; i < 5; i++) this.shiftLow();
  }
}

class RangeDec {
  constructor(data) {
    this.data = data;
    this.pos = 0;
    this.eofPad = 0;
    this.range = M32;
    this.code = 0;
    for (let i = 0; i < 5; i++) {
      this.code = ((this.code << 8) | this.readByte()) >>> 0;
    }
  }

  readByte() {
    if (this.pos < this.data.length) return this.data[this.pos++];
    this.eofPad++;
    if (this.eofPad > 5) {
      throw new Error("LZ decode: truncated stream");
    }
    return 0;
  }

  bit(probs, idx) {
    const p = this.range >>> 11;
    let o = probs[idx];
    const bound = Math.imul(p, o) >>> 0;
    let b;
    if (this.code < bound) {
      this.range = bound;
      o = o + ((2048 - o) >>> 5);
      b = 0;
    } else {
      this.code = (this.code - bound) >>> 0;
      this.range = (this.range - bound) >>> 0;
      o = o - (o >>> 5);
      b = 1;
    }
    probs[idx] = o;
    if (this.range <= 0x00ffffff) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.readByte()) >>> 0;
    }
    return b;
  }

  direct(nbits) {
    let res = 0;
    for (let i = 0; i < nbits; i++) {
      this.range >>>= 1;
      res = (res << 1) >>> 0;
      if (this.code >= this.range) {
        this.code = (this.code - this.range) >>> 0;
        res = (res | 1) >>> 0;
      }
      if (this.range <= 0x00ffffff) {
        this.range = (this.range << 8) >>> 0;
        this.code = ((this.code << 8) | this.readByte()) >>> 0;
      }
    }
    return res >>> 0;
  }
}

function newModel() {
  return {
    lit: mk2(8, 0x300),
    n: mk2(12, 1),
    w: mk1(12),
    J: mk2(4, 64),
    s: mk1(115),
    l: mk1(16),
    g: { b1: mk1(1), b2: mk1(1), low: mk1(8), mid: mk1(8), high: mk1(256) },
  };
}

export function lzEncode(data) {
  const src = data instanceof Uint8Array ? data : latin1ToBytes(data);
  const rc = new RangeEnc();
  const m = newModel();
  const out = [0];
  let state = 0;
  let rep = 0;

  function encLiteral(val) {
    rc.bit(m.n[state], 0, 0);
    const prev = out[out.length - 1];
    const row = m.lit[prev >>> 5];
    if (state < 7) {
      let p = 1;
      for (let o = 7; o >= 0; o--) {
        const b = (val >>> o) & 1;
        rc.bit(row, p, b);
        p = p * 2 + b;
      }
    } else {
      const mb = out[out.length - 1 - rep];
      let p = 1;
      for (let o = 7; o >= 0; o--) {
        const r = (mb >>> o) & 1;
        let b = (val >>> o) & 1;
        rc.bit(row, p + r * 256 + 256, b);
        p = p * 2 + b;
        if (r !== b) {
          for (let oo = o - 1; oo >= 0; oo--) {
            b = (val >>> oo) & 1;
            rc.bit(row, p, b);
            p = p * 2 + b;
          }
          break;
        }
      }
    }
    out.push(val);
    state = GT[state];
  }

  function encLen(v) {
    if (v < 8) {
      rc.bit(m.g.b1, 0, 0);
      let z = 1;
      for (let i = 2; i >= 0; i--) {
        const b = (v >>> i) & 1;
        rc.bit(m.g.low, z, b);
        z = z * 2 + b;
      }
    } else if (v < 16) {
      rc.bit(m.g.b1, 0, 1);
      rc.bit(m.g.b2, 0, 0);
      let z = 1;
      for (let i = 2; i >= 0; i--) {
        const b = ((v - 8) >>> i) & 1;
        rc.bit(m.g.mid, z, b);
        z = z * 2 + b;
      }
    } else {
      rc.bit(m.g.b1, 0, 1);
      rc.bit(m.g.b2, 0, 1);
      let z = 1;
      for (let i = 7; i >= 0; i--) {
        const b = ((v - 16) >>> i) & 1;
        rc.bit(m.g.high, z, b);
        z = z * 2 + b;
      }
    }
  }

  function encRTree(t, baseOff, probs, value) {
    let o = 1;
    for (let r = 0; r < t; r++) {
      const b = (value >>> r) & 1;
      rc.bit(probs, baseOff + o, b);
      o = o * 2 + b;
    }
  }

  function encSlot(dist, row) {
    const udist = dist >>> 0;
    let slot;
    if (udist < 4) {
      slot = udist;
    } else {
      const msb = bitlen(udist) - 1;
      slot = 2 * msb + ((udist >>> (msb - 1)) & 1);
    }
    let z = 1;
    for (let i = 5; i >= 0; i--) {
      const b = (slot >>> i) & 1;
      rc.bit(m.J[row], z, b);
      z = z * 2 + b;
    }
    if (udist >= 4) {
      const msb = bitlen(udist) - 1;
      const base = ((2 + (slot & 1)) << (msb - 1)) >>> 0;
      const footer = (udist - base) >>> 0;
      if (slot < 14) {
        encRTree(msb - 1, base - slot, m.s, footer);
      } else {
        rc.direct(footer >>> 4, msb - 5);
        encRTree(4, 0, m.l, footer & 15);
      }
    }
  }

  function encMatch(dist, length) {
    rc.bit(m.n[state], 0, 1);
    rc.bit(m.w, state, 0);
    encLen(length - 2);
    const row = Math.min(length - 2, 3);
    encSlot((dist - 1) >>> 0, row);
    rep = dist - 1;
    state = state < 7 ? 7 : 10;
    const endpoint = out.length - 1 + length;
    while (out.length - 1 < endpoint) {
      out.push(out[out.length - dist]);
    }
  }

  const n = src.length;
  const head = new Map();
  const prev = new Int32Array(n).fill(-1);
  const MAXLEN = 273;
  let i = 0;

  while (i < n) {
    let bestLen = 0;
    let bestDist = 0;
    if (i + 2 < n) {
      const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
      let cand = head.has(key) ? head.get(key) : -1;
      let chain = 0;
      while (cand >= 0 && chain < 48) {
        if (src[cand] === src[i] && src[cand + 1] === src[i + 1] && src[cand + 2] === src[i + 2]) {
          const maxl = Math.min(MAXLEN, n - i);
          let l = 3;
          while (l < maxl && src[cand + l] === src[i + l]) l++;
          if (l > bestLen) {
            bestLen = l;
            bestDist = i - cand;
            if (l === MAXLEN) break;
          }
        }
        cand = prev[cand];
        chain++;
      }
      prev[i] = head.has(key) ? head.get(key) : -1;
      head.set(key, i);
    }
    if (bestLen >= 3 && bestDist >= 1) {
      encMatch(bestDist, bestLen);
      const stop = Math.min(i + bestLen, n - 2);
      for (let j = i + 1; j < stop; j++) {
        const key = (src[j] << 16) | (src[j + 1] << 8) | src[j + 2];
        prev[j] = head.has(key) ? head.get(key) : -1;
        head.set(key, j);
      }
      i += bestLen;
    } else {
      encLiteral(src[i]);
      i++;
    }
  }

  rc.bit(m.n[state], 0, 1);
  rc.bit(m.w, state, 0);
  encLen(0);
  encSlot(0xffffffff, 0);
  rc.flush();
  return Uint8Array.from(rc.buf);
}

const MAX_ALLOWED_OUT = 64 * 1024 * 1024;
const MAX_ALLOWED_OPS = 64 * 1024 * 1024;

export function lzDecode(data, maxOut = MAX_ALLOWED_OUT, maxOps = 16 * 1024 * 1024) {
  if (!Number.isInteger(maxOut) || maxOut < 1 || maxOut > MAX_ALLOWED_OUT) {
    throw new Error(`LZ decode: invalid maxOut (${maxOut})`);
  }
  if (!Number.isInteger(maxOps) || maxOps < 1 || maxOps > MAX_ALLOWED_OPS) {
    throw new Error(`LZ decode: invalid maxOps (${maxOps})`);
  }
  const src = data instanceof Uint8Array ? data : latin1ToBytes(data);
  if (src.length < 5) {
    throw new Error("LZ decode: input too short");
  }
  if (src.length > MAX_ALLOWED_OUT) {
    throw new Error(`LZ decode: encoded input exceeds limit (${MAX_ALLOWED_OUT})`);
  }
  const rc = new RangeDec(src);
  const m = newModel();
  const out = [0];
  let state = 0;
  let rep = 0;
  let ops = 0;
  let ended = false;

  function decTree(probs, nbits) {
    let z = 1;
    for (let i = 0; i < nbits; i++) z = z * 2 + rc.bit(probs, z);
    return z - (1 << nbits);
  }

  function decRTree(t, baseOff, probs) {
    let o = 1;
    let res = 0;
    for (let r = 0; r < t; r++) {
      const b = rc.bit(probs, baseOff + o);
      o = o * 2 + b;
      res |= b << r;
    }
    return res >>> 0;
  }

  function decLen() {
    if (rc.bit(m.g.b1, 0) === 0) return decTree(m.g.low, 3);
    if (rc.bit(m.g.b2, 0) === 0) return 8 + decTree(m.g.mid, 3);
    return 16 + decTree(m.g.high, 8);
  }

  while (true) {
    ops++;
    if (ops > maxOps) {
      throw new Error(`LZ decode: operation limit exceeded (${maxOps})`);
    }
    if (rc.bit(m.n[state], 0) === 0) {
      if (out.length - 1 >= maxOut) {
        throw new Error(`LZ decode: output limit exceeded (${maxOut})`);
      }
      const prev = out[out.length - 1];
      const row = m.lit[prev >>> 5];
      let p = 1;
      if (state < 7) {
        for (let o = 0; o < 8; o++) p = p * 2 + rc.bit(row, p);
      } else {
        if (rep >= out.length - 1) {
          throw new Error(`LZ decode: invalid literal rep distance ${rep} at ${out.length - 1}`);
        }
        const mb = out[out.length - 1 - rep];
        for (let o = 7; o >= 0; o--) {
          const r = (mb >>> o) & 1;
          const b = rc.bit(row, p + r * 256 + 256);
          p = p * 2 + b;
          if (r !== b) {
            for (let oo = o - 1; oo >= 0; oo--) p = p * 2 + rc.bit(row, p);
            break;
          }
        }
      }
      out.push(p & 0xff);
      state = GT[state];
    } else {
      rc.bit(m.w, state);
      const len = decLen() + 2;
      const row = Math.min(len - 2, 3);
      const slot = decTree(m.J[row], 6);
      let dist;
      if (slot < 4) {
        dist = slot;
      } else {
        const msb = (slot >>> 1) - 1;
        dist = ((2 + (slot & 1)) << msb) >>> 0;
        if (slot < 14) {
          dist = (dist + decRTree(msb, dist - slot, m.s)) >>> 0;
        } else {
          const directBits = rc.direct(msb - 4);
          const lowBits = decRTree(4, 0, m.l);
          dist = (dist + ((directBits << 4) >>> 0) + lowBits) >>> 0;
        }
      }
      if (dist === 0xffffffff) {
        ended = true;
        break;
      }
      rep = dist;
      const d = dist + 1;
      if (d >= out.length) {
        throw new Error(`LZ decode: invalid distance ${d} at ${out.length - 1}`);
      }
      if (out.length - 1 + len > maxOut) {
        throw new Error(`LZ decode: match exceeds output limit (${maxOut})`);
      }
      state = state < 7 ? 7 : 10;
      for (let k = 0; k < len; k++) out.push(out[out.length - d]);
    }
  }

  if (!ended) {
    throw new Error("LZ decode: missing end-of-stream marker");
  }
  return Uint8Array.from(out.slice(1));
}

export function a85Encode(data) {
  const src = data instanceof Uint8Array ? data : latin1ToBytes(data);
  const pad = (4 - (src.length % 4)) % 4;
  const padded = pad > 0 ? concatBytes([src, new Uint8Array(pad)]) : src;
  const dv = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  const out = new Array(padded.length / 4);
  let idx = 0;
  for (let i = 0; i < padded.length; i += 4) {
    let v = dv.getUint32(i, true);
    const c5 = 33 + (v % 85);
    v = Math.floor(v / 85);
    const c4 = 33 + (v % 85);
    v = Math.floor(v / 85);
    const c3 = 33 + (v % 85);
    v = Math.floor(v / 85);
    const c2 = 33 + (v % 85);
    v = Math.floor(v / 85);
    const c1 = 33 + (v % 85);
    out[idx++] = String.fromCharCode(c1, c2, c3, c4, c5);
  }
  return out.join("");
}

export function a85Decode(str) {
  if (typeof str !== "string") {
    throw new Error("Base85 input must be a string");
  }
  const s = str.startsWith("CFS>") ? str.slice(4) : str;
  if (s.length === 0 || s.length % 5 !== 0) {
    throw new Error(`Base85 length must be a positive multiple of 5 (got ${s.length})`);
  }
  const out = new Uint8Array((s.length / 5) * 4);
  const dv = new DataView(out.buffer);
  let oi = 0;
  for (let i = 0; i < s.length; i += 5) {
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const code = s.charCodeAt(i + j);
      if (code < 33 || code > 117) {
        throw new Error(`Base85 invalid char code ${code} at offset ${i + j}`);
      }
      v = v * 85 + (code - 33);
    }
    if (v < 0 || v > 0xffffffff) {
      throw new Error(`Base85 32-bit word overflow at offset ${i}`);
    }
    dv.setUint32(oi, v, true);
    oi += 4;
  }
  return out;
}

export function makeBlob(data) {
  return "CFS>" + a85Encode(lzEncode(data));
}

export function unmakeBlob(blob, maxOut = MAX_ALLOWED_OUT, maxOps = 16 * 1024 * 1024) {
  if (typeof blob !== "string" || !blob.startsWith("CFS>")) {
    throw new Error("Blob missing required CFS> prefix");
  }
  if (blob.length > Math.ceil((MAX_ALLOWED_OUT * 5) / 4) + 8) {
    throw new Error("Blob encoded length exceeds maximum allowed size");
  }
  return lzDecode(a85Decode(blob), maxOut, maxOps);
}

export const Pack = { lzEncode, lzDecode, a85Encode, a85Decode, makeBlob, unmakeBlob };
export default Pack;
