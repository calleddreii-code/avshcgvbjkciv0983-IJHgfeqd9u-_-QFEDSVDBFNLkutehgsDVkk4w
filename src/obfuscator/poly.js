// Pure-JS port of poly.lua: VM table polymorpher.
// Fix: filters out empty trailing entries caused by trailing commas so shuffling never emits `, ,`.
import {
  KEYWORDS,
  LETTERS,
  isAlnum,
  isAlpha,
  isDigit,
  isHex,
  isSpace,
  matchLongOpenAt,
  rngHex,
  rngInt,
  rngNew,
  rngRange,
  shuffle,
} from "./utils.js";

export function tokenize(src) {
  const toks = [];
  let i = 0;
  const n = src.length;
  const push = (kind, text, s, e) => toks.push({ kind, text, s, e });
  while (i < n) {
    const c = src[i];
    if (isSpace(c)) {
      let j = i + 1;
      while (j < n && isSpace(src[j])) j++;
      push("space", src.slice(i, j), i + 1, j);
      i = j;
    } else if (c === "-" && src[i + 1] === "-") {
      let j = -1;
      if (src[i + 2] === "[") {
        const lo = matchLongOpenAt(src, i + 2);
        if (lo) {
          const cl = "]" + lo.eq + "]";
          const e = src.indexOf(cl, lo.contentStart);
          j = e >= 0 ? e + cl.length : n;
        }
      }
      if (j < 0) {
        const e = src.indexOf("\n", i);
        j = e >= 0 ? e : n;
      }
      push("comment", src.slice(i, j), i + 1, j);
      i = j;
    } else if (c === "'" || c === '"') {
      const q = c;
      let j = i + 1;
      while (j < n) {
        if (src[j] === "\\") j += 2;
        else if (src[j] === q) {
          j++;
          break;
        } else j++;
      }
      push("string", src.slice(i, j), i + 1, j);
      i = j;
    } else if (c === "[") {
      const lo = matchLongOpenAt(src, i);
      if (lo) {
        const cl = "]" + lo.eq + "]";
        const e = src.indexOf(cl, lo.contentStart);
        const j = e >= 0 ? e + cl.length : n;
        push("string", src.slice(i, j), i + 1, j);
        i = j;
      } else {
        push("op", "[", i + 1, i + 1);
        i++;
      }
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1]))) {
      let j = i;
      const two = src.slice(i, i + 2).toLowerCase();
      if (two === "0x") {
        j += 2;
        while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
      } else if (two === "0b") {
        j += 2;
        while (j < n && (src[j] === "0" || src[j] === "1" || src[j] === "_")) j++;
      } else {
        while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        if (src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
        if (src[j] && src[j].toLowerCase() === "e") {
          j++;
          if (src[j] === "+" || src[j] === "-") j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
      }
      push("number", src.slice(i, j), i + 1, j);
      i = j;
    } else if (isAlpha(c)) {
      let j = i + 1;
      while (j < n && isAlnum(src[j])) j++;
      push("name", src.slice(i, j), i + 1, j);
      i = j;
    } else {
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (["...", "..=", "//=", "<<=", ">>="].includes(three)) {
        push("op", three, i + 1, i + 3);
        i += 3;
      } else if (
        [
          "..", "==", "~=", "<=", ">=", "::", "//", "<<", ">>",
          "+=", "-=", "*=", "/=", "%=", "^=", "&&", "||", "->",
        ].includes(two)
      ) {
        push("op", two, i + 1, i + 2);
        i += 2;
      } else {
        push("op", c, i + 1, i + 1);
        i++;
      }
    }
  }
  return toks;
}

const nextSig = (toks, i) => {
  while (i < toks.length && (toks[i].kind === "space" || toks[i].kind === "comment")) i++;
  return i;
};

const prevSig = (toks, i) => {
  while (i >= 0 && (toks[i].kind === "space" || toks[i].kind === "comment")) i--;
  return i;
};

const concatToks = (toks, a, b) => {
  let s = "";
  for (let i = a; i <= b; i++) s += toks[i].text;
  return s;
};

export function findVmTable(toks) {
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].kind === "name" && toks[i].text === "return") {
      const a = nextSig(toks, i + 1);
      const b = nextSig(toks, a + 1);
      // Supports both `return({...})` and `return setmetatable({...}, ...)`
      if (toks[a] && toks[a].text === "(" && toks[b] && toks[b].text === "{") {
        let depth = 0;
        for (let j = b; j < toks.length; j++) {
          if (toks[j].kind === "op" && toks[j].text === "{") depth++;
          else if (toks[j].kind === "op" && toks[j].text === "}") {
            depth--;
            if (depth === 0) return [i, b, j];
          }
        }
      } else if (
        toks[a] &&
        toks[a].kind === "name" &&
        toks[a].text === "setmetatable" &&
        toks[b] &&
        toks[b].text === "("
      ) {
        const c = nextSig(toks, b + 1);
        if (toks[c] && toks[c].text === "{") {
          let depth = 0;
          for (let j = c; j < toks.length; j++) {
            if (toks[j].kind === "op" && toks[j].text === "{") depth++;
            else if (toks[j].kind === "op" && toks[j].text === "}") {
              depth--;
              if (depth === 0) return [i, c, j];
            }
          }
        }
      }
    }
  }
  return null;
}

export function splitEntries(toks, openIdx, closeIdx) {
  const entries = [];
  let start = openIdx + 1;
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  const blocks = [];
  const atTop = () => brace === 0 && paren === 0 && bracket === 0 && blocks.length === 0;
  for (let i = openIdx + 1; i < closeIdx; i++) {
    const t = toks[i];
    if (t.kind === "op") {
      if (t.text === "{") brace++;
      else if (t.text === "}") brace--;
      else if (t.text === "(") paren++;
      else if (t.text === ")") paren--;
      else if (t.text === "[") bracket++;
      else if (t.text === "]") bracket--;
      else if (t.text === "," && atTop()) {
        entries.push({ start, stop: i - 1 });
        start = i + 1;
      }
    } else if (t.kind === "name") {
      if (["function", "if", "do", "repeat"].includes(t.text)) blocks.push(t.text);
      else if (t.text === "end" || t.text === "until") blocks.pop();
    }
  }
  entries.push({ start, stop: closeIdx - 1 });
  for (const e of entries) {
    while (e.start <= e.stop && (toks[e.start].kind === "space" || toks[e.start].kind === "comment")) e.start++;
    while (e.stop >= e.start && (toks[e.stop].kind === "space" || toks[e.stop].kind === "comment")) e.stop--;
  }
  // Drop empty entries from trailing commas (prevents `, ,` Lua syntax errors after shuffle)
  return entries.filter((e) => e.start <= e.stop);
}

export function entryKey(toks, e) {
  const i = nextSig(toks, e.start);
  if (i > e.stop || toks[i].kind !== "name") return null;
  const j = nextSig(toks, i + 1);
  if (j <= e.stop && toks[j].kind === "op" && toks[j].text === "=") return [toks[i].text, i];
  return null;
}

const ID_CHARS = LETTERS + "0123456789_";

function newName(rng, used) {
  while (true) {
    const len = 5 + rngInt(rng, 5);
    let s = LETTERS[rngInt(rng, LETTERS.length)];
    for (let i = 1; i < len; i++) s += ID_CHARS[rngInt(rng, ID_CHARS.length)];
    if (!used.has(s) && !KEYWORDS.has(s)) {
      used.add(s);
      return s;
    }
  }
}

function deadStmt(rng, used) {
  const kind = rngInt(rng, 4);
  const v = newName(rng, used);
  const n = rngRange(rng, 0, 99999);
  if (kind === 0) {
    const a = rngRange(rng, 10000, 99999);
    const b = a + 1 + rngInt(rng, 4000);
    return `if ${a}==${b} then local ${v}=${n}; end;`;
  }
  if (kind === 1) {
    const a = rngRange(rng, 100, 9000);
    const m = rngRange(rng, 3, 17);
    return `if (${a}%${m})==(${(a % m) + 1}) then local ${v}=${n}; end;`;
  }
  if (kind === 2) {
    const a = rngRange(rng, 10, 5000);
    return `if (${a}*2)<${a} then local ${v}=${n}; end;`;
  }
  const a = rngRange(rng, 50, 5000);
  const b = rngRange(rng, 50, 5000);
  return `if (${a}+${b})<${a} then local ${v}=${n}; end;`;
}

function parseIntTok(text) {
  const t = text.replace(/_/g, "");
  if (/^0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t, 16);
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  return null;
}

const isIntTok = (t) => /^\d+$/.test(t) || /^0[xX][0-9a-fA-F]+$/.test(t);

export function transform(src, opts = {}) {
  const rng = rngNew(opts.seed ?? Date.now());
  const magic = opts.magic || {};
  const mConst = magic.const ?? 51309;
  const mProto = magic.proto ?? 1746;
  const mInstr = magic.instr ?? 7821;

  const toks = tokenize(src);
  const found = findVmTable(toks);
  if (!found) throw new Error("poly: top-level VM table not found");
  const [returnIdx, openIdx, closeIdx] = found;

  const used = new Set(KEYWORDS);
  for (const t of toks) if (t.kind === "name") used.add(t.text);

  for (const t of toks) {
    if (t.kind === "number") {
      const v = parseIntTok(t.text);
      if (v === 51309) t.text = String(mConst);
      else if (v === 1746) t.text = String(mProto);
      else if (v === 7821) t.text = String(mInstr);
    }
  }

  const entries = splitEntries(toks, openIdx, closeIdx);
  const rename = new Map();
  if (opts.rename !== false) {
    for (const e of entries) {
      const ek = entryKey(toks, e);
      if (ek && !rename.has(ek[0])) {
        rename.set(ek[0], newName(rng, used));
        e.keyIdx = ek[1];
        e.keyOld = ek[0];
      }
    }
    for (const e of entries) if (e.keyIdx !== undefined) toks[e.keyIdx].text = rename.get(e.keyOld);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.kind === "name" && rename.has(t.text)) {
        const p = prevSig(toks, i - 1);
        if (p >= 0 && toks[p].kind === "op" && (toks[p].text === ":" || toks[p].text === ".")) {
          t.text = rename.get(t.text);
        }
      }
    }
  }

  const texts = entries.map((e) => {
    let text = concatToks(toks, e.start, e.stop);
    if (opts.dead !== false && /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*function/.test(text)) {
      const dead = deadStmt(rng, used);
      const fm = text.match(/function\s*\(/);
      if (fm) {
        let depth = 0;
        const pos = fm.index + fm[0].length - 1;
        for (let j = pos; j < text.length; j++) {
          if (text[j] === "(") depth++;
          else if (text[j] === ")") {
            depth--;
            if (depth === 0) {
              text = text.slice(0, j + 1) + dead + text.slice(j + 1);
              break;
            }
          }
        }
      }
    }
    return text;
  });
  if (opts.shuffle !== false) shuffle(rng, texts);

  let before = concatToks(toks, 0, returnIdx - 1);
  if (opts.dead !== false) before += deadStmt(rng, used);
  before += concatToks(toks, returnIdx, openIdx);
  const after = concatToks(toks, closeIdx, toks.length - 1);
  let final = before + texts.join(",") + after;

  const toks2 = tokenize(final);
  final = toks2
    .map((t, i) => {
      if (opts.renumber !== false && t.kind === "number" && isIntTok(t.text)) {
        const v = parseIntTok(t.text);
        if (v !== null && v >= 3) {
          const roll = rngInt(rng, 100);
          let repl = t.text;
          if (roll < 24) repl = "0x" + v.toString(16).toUpperCase();
          else if (roll < 42 && v <= 1000000) {
            const a = rngRange(rng, 0, v);
            repl = `(${a}+${v - a})`;
          } else if (roll < 56) {
            const b = rngRange(rng, 1, 2000);
            repl = `(${v + b}-${b})`;
          } else if (roll < 72 && v <= 500000) {
            const d = rngInt(rng, 2) === 0 ? 2 : 4;
            const q = Math.floor(v / d);
            const r = v - q * d;
            repl = `(${q}*${d}+${r})`;
          }
          const prev = prevSig(toks2, i - 1);
          const nxt = nextSig(toks2, i + 1);
          if (prev >= 0 && toks2[prev].kind === "op" && toks2[prev].text === "..") repl = " " + repl;
          if (nxt < toks2.length && toks2[nxt].kind === "op" && toks2[nxt].text === "..") repl = repl + " ";
          return repl;
        }
      }
      return t.text;
    })
    .join("");

  if (opts.antidump !== false) {
    const m = src.match(/^\s*local\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\.\.\./);
    const buf = m ? m[1] : "R";
    const res = newName(rng, used);
    const t2 = tokenize(final);
    const f2 = findVmTable(t2);
    if (f2) {
      t2[f2[0]].text = `local ${res}=`;
      let last = t2.length - 1;
      while (last >= 0 && (t2[last].kind === "space" || t2[last].kind === "comment")) last--;
      t2[last].text +=
        (t2[last].kind === "op" && t2[last].text === ";" ? "" : ";") + `${buf}=nil;return ${res};`;
      final = concatToks(t2, 0, t2.length - 1);
    }
  }

  final = `-- ${rngHex(rng, 16)}\n` + final;
  return { source: final, magic: { const: mConst, proto: mProto, instr: mInstr }, renamedCount: rename.size };
}

// Generate a collision-free randomized bijection for every `op==N` opcode in vm.lua
export function buildOpcodeMap(vmSource, rng) {
  const originalOps = [...new Set([...vmSource.matchAll(/\bop==(\d+)/g)].map((m) => Number(m[1])))].sort(
    (a, b) => a - b
  );
  const pool = [];
  for (let i = 0; i <= 250; i++) pool.push(i);
  shuffle(rng, pool);
  const opcodeMap = {};
  for (let i = 0; i < originalOps.length; i++) {
    opcodeMap[originalOps[i]] = pool[i];
  }
  return opcodeMap;
}

// Remap every `op==OLD` to `op==NEW` AND shuffle the if/elseif dispatch branch order per build
export function permuteVmOpcodes(vmSource, opcodeMap, rng) {
  if (!opcodeMap) return { source: vmSource, count: 0 };

  const dispatchStart = vmSource.indexOf("if op==");
  const dispatchEnd = vmSource.indexOf("\nelse pc=pc+1;end;", dispatchStart);
  if (dispatchStart < 0 || dispatchEnd < 0) {
    // Safe fallback: remap literals only
    const replaced = vmSource.replace(/\bop==(\d+)/g, (_, n) => {
      const oldOp = Number(n);
      return `op==${Object.prototype.hasOwnProperty.call(opcodeMap, oldOp) ? opcodeMap[oldOp] : oldOp}`;
    });
    return { source: replaced, count: Object.keys(opcodeMap).length };
  }

  const head = vmSource.slice(0, dispatchStart);
  const body = vmSource.slice(dispatchStart, dispatchEnd);
  const tail = vmSource.slice(dispatchEnd);

  // Split dispatch chain strictly on top-level `if op==` / `\nelseif op==` boundaries
  const parts = body.split(/\n(?=elseif op==)/);
  const branches = parts.map((chunk, idx) => {
    const normalized = idx === 0 ? chunk.replace(/^if op==/, "op==") : chunk.replace(/^elseif op==/, "op==");
    return normalized.replace(/^op==(\d+)/, (_, n) => {
      const oldOp = Number(n);
      return `op==${Object.prototype.hasOwnProperty.call(opcodeMap, oldOp) ? opcodeMap[oldOp] : oldOp}`;
    });
  });

  if (rng) shuffle(rng, branches);

  const rebuilt = branches
    .map((b, idx) => (idx === 0 ? `if ${b}` : `elseif ${b}`))
    .join("\n");

  return { source: head + rebuilt + tail, count: branches.length };
}

export const Poly = {
  transform,
  buildOpcodeMap,
  permuteVmOpcodes,
  _internals: { tokenize, findVmTable, splitEntries, entryKey },
};
export default Poly;
