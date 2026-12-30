// Pure-JS port of squish.lua: minifier that preserves Lua token boundaries and long strings.
import { isAlnum, isAlpha, isDigit, isHex, isSpace, matchLongOpenAt } from "./utils.js";

const TWO_CHAR = new Set([
  "..", "==", "~=", "<=", ">=", "//", "::", "<<", ">>",
  "+=", "-=", "*=", "/=", "%=", "^=", "->", "&&", "||",
]);

function quoteContent(content) {
  let out = '"';
  for (let i = 0; i < content.length; i++) {
    const b = content.charCodeAt(i);
    if (b === 13 && content.charCodeAt(i + 1) === 10) {
      out += "\\n";
      i++;
    } else if (b === 10) out += "\\n";
    else if (b === 13) out += "\\r";
    else if (b === 34) out += '\\"';
    else if (b === 92) out += "\\\\";
    else if (b < 32 || b === 127) out += "\\" + String(b).padStart(3, "0");
    else out += content[i];
  }
  return out + '"';
}

function needsSpace(prev, prevKind, tok) {
  const l = prev[prev.length - 1];
  const f = tok[0];
  if (isAlnum(l) && isAlnum(f)) return true;
  if (prevKind === "number" && f === ".") return true;
  if (l === "-" && f === "-") return true;
  if (l === "." && f === ".") return true;
  if (l === "[" && (f === "[" || f === "=")) return true;
  if (TWO_CHAR.has(l + f)) return true;
  return false;
}

export function minify(src) {
  const out = [];
  let prev = null;
  let prevKind = null;
  let i = 0;
  const n = src.length;
  const emit = (tok, kind) => {
    if (prev !== null && needsSpace(prev, prevKind, tok)) out.push(" ");
    out.push(tok);
    prev = tok;
    prevKind = kind;
  };
  while (i < n) {
    const c = src[i];
    if (isSpace(c)) {
      i++;
    } else if (c === "-" && src[i + 1] === "-") {
      const lo = matchLongOpenAt(src, i + 2);
      if (lo) {
        const cl = "]" + lo.eq + "]";
        const e = src.indexOf(cl, lo.contentStart);
        i = e >= 0 ? e + cl.length : n;
      } else {
        const nl = src.indexOf("\n", i + 2);
        i = nl >= 0 ? nl + 1 : n;
      }
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === "\\") j += 2;
        else if (src[j] === c) {
          j++;
          break;
        } else j++;
      }
      emit(src.slice(i, j), "string");
      i = j;
    } else if (c === "[" && matchLongOpenAt(src, i)) {
      const lo = matchLongOpenAt(src, i);
      const cl = "]" + lo.eq + "]";
      const cs = src.indexOf(cl, lo.contentStart);
      if (cs < 0) throw new Error("squish: unterminated long string");
      const raw = src.slice(i, cs + cl.length);
      if (/[\r\n]/.test(raw)) {
        let inner = src.slice(lo.contentStart, cs);
        if (inner.startsWith("\r\n")) inner = inner.slice(2);
        else if (inner.startsWith("\n") || inner.startsWith("\r")) inner = inner.slice(1);
        emit(quoteContent(inner), "string");
      } else {
        emit(raw, "string");
      }
      i = cs + cl.length;
    } else if (isAlpha(c)) {
      let j = i + 1;
      while (j < n && isAlnum(src[j])) j++;
      emit(src.slice(i, j), "word");
      i = j;
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1]))) {
      let j = i;
      if (c === "0" && (src[i + 1] === "x" || src[i + 1] === "X")) {
        j += 2;
        while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
      } else {
        if (c === ".") j++;
        while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        if (src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
        if (src[j] && (src[j] === "e" || src[j] === "E")) {
          j++;
          if (src[j] === "+" || src[j] === "-") j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
      }
      emit(src.slice(i, j), "number");
      i = j;
    } else {
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (three === "..." || three === "..=") {
        emit(three, "op");
        i += 3;
      } else if (TWO_CHAR.has(two)) {
        emit(two, "op");
        i += 2;
      } else {
        emit(c, "op");
        i++;
      }
    }
  }
  return out.join("");
}

export const Squish = { minify };
export default Squish;
