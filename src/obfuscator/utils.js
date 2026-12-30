// Shared Lua/Luau utilities, byte helpers, and 63-bit XorShift PRNG.

export const KEYWORDS = new Set(
  (
    "and break do else elseif end false for function goto if in local nil not or " +
    "repeat return then true until while continue type export declare"
  ).split(/\s+/)
);

export const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const isDigit = (c) => c >= "0" && c <= "9";
export const isHex = (c) =>
  (c >= "0" && c <= "9") || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");
export const isAlpha = (c) =>
  c !== undefined &&
  c !== "" &&
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_");
export const isAlnum = (c) => isAlpha(c) || isDigit(c);
export const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r";

export function utf8Encode(str) {
  return new TextEncoder().encode(str);
}

export function utf8Decode(bytes) {
  return new TextDecoder("latin1").decode(bytes);
}

export function latin1ToBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

export function bytesToLatin1(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 4096) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + 4096, bytes.length))));
  }
  return chunks.join("");
}

export function bytesToHex(bytes, sep = " ") {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(sep);
}

export function hexToBytes(hex) {
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  if (clean.length % 2 !== 0) throw new Error("Hex string has odd length");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function concatBytes(arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

// 63-bit XorShift PRNG matching the original Lua modules
const MASK63 = 0x7fffffffffffffffn;

export function rngNew(seed) {
  let s = BigInt(Math.trunc(Number(seed) || 0)) & MASK63;
  if (s === 0n) s = 0x2545f4914f6cdd1dn;
  return { state: s };
}

export function rngNewBig(seedBig) {
  let s = BigInt(seedBig) & MASK63;
  if (s === 0n) s = 0x2545f4914f6cdd1dn;
  return { state: s };
}

export function rngNext(r) {
  let x = r.state;
  x = (x ^ ((x << 13n) & MASK63)) & MASK63;
  x = (x ^ (x >> 7n)) & MASK63;
  x = (x ^ ((x << 17n) & MASK63)) & MASK63;
  r.state = x;
  return x;
}

export function rngInt(r, n) {
  if (n <= 0) return 0;
  return Number(rngNext(r) % BigInt(n));
}

export function rngRange(r, a, b) {
  return a + rngInt(r, b - a + 1);
}

export function rngHex(r, digits) {
  let out = "";
  for (let i = 0; i < digits; i++) out += rngInt(r, 16).toString(16);
  return out;
}

export function shuffle(rng, list) {
  for (let i = list.length - 1; i >= 1; i--) {
    const j = rngInt(rng, i + 1);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

export function matchLongOpenAt(s, i) {
  if (s[i] !== "[") return null;
  let j = i + 1;
  while (j < s.length && s[j] === "=") j++;
  if (s[j] !== "[") return null;
  return { level: j - i - 1, eq: s.slice(i + 1, j), contentStart: j + 1 };
}

export function safeLevel(text) {
  let level = 1;
  while (text.includes("]" + "=".repeat(level) + "]")) level++;
  return level;
}

export function longOpen(level) {
  return "[" + "=".repeat(level) + "[";
}

export function longClose(level) {
  return "]" + "=".repeat(level) + "]";
}

export function longLiteral(blob) {
  const lvl = safeLevel(blob);
  return longOpen(lvl) + blob + longClose(lvl);
}

// Extract proper Lua long-string CFS> blobs without swallowing closing brackets
export function extractCfsBlobs(source) {
  const blobs = [];
  const re = /\[(=*)\[(CFS>[\s\S]*?)\]\1\]/g;
  let m;
  while ((m = re.exec(source))) {
    blobs.push(m[2]);
  }
  return blobs;
}

// Sanitize a custom watermark into safe Lua line comments (immune to ]=] long-comment breakouts)
export function formatHeaderWatermark(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(/\0/g, "").replace(/\r\n?/g, "\n").trim();
  if (!cleaned) return "";
  const lines = cleaned.split("\n").map((line) => {
    const trimmed = line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
    return trimmed.length ? `-- ${trimmed}` : "--";
  });
  return lines.join("\n") + "\n";
}

// Strip leading whitespace and Lua comments so we can verify the first code statement
export function stripLeadingLuaComments(source) {
  let i = 0;
  const n = source.length;
  while (i < n) {
    if (isSpace(source[i])) {
      i++;
      continue;
    }
    if (source[i] === "-" && source[i + 1] === "-") {
      if (source[i + 2] === "[") {
        const lo = matchLongOpenAt(source, i + 2);
        if (lo) {
          const cl = "]" + lo.eq + "]";
          const end = source.indexOf(cl, lo.contentStart);
          i = end >= 0 ? end + cl.length : n;
          continue;
        }
      }
      const nl = source.indexOf("\n", i + 2);
      i = nl >= 0 ? nl + 1 : n;
      continue;
    }
    break;
  }
  return source.slice(i);
}

// Synchronous FIPS 180-4 SHA-256 (works identically on strings/latin1 and Uint8Array in browser & Node)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(input) {
  const bytes = input instanceof Uint8Array ? input : latin1ToBytes(String(input));
  const len = bytes.length;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len << 3) >>> 0;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes, 0);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const ror = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
      const ch = (e & f) ^ ((~e) & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}
