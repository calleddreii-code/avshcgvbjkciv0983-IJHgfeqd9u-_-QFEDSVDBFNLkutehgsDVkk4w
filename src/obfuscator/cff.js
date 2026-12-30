// Pure-JS port of cff.lua: Luau lexer, AST parser, scope resolver, and control-flow flattener.
import {
  KEYWORDS,
  LETTERS,
  isAlnum,
  isAlpha,
  isDigit,
  isHex,
  isSpace,
  matchLongOpenAt,
  rngInt,
  rngNewBig,
  rngRange,
  shuffle,
} from "./utils.js";

export function tokenize(src) {
  const toks = [];
  let i = 0;
  const n = src.length;
  const push = (kind, text) => toks.push({ kind, text });
  while (i < n) {
    const c = src[i];
    if (isSpace(c)) {
      i++;
    } else if (c === "-" && src[i + 1] === "-") {
      let j = -1;
      if (src[i + 2] === "[") {
        const lo = matchLongOpenAt(src, i + 2);
        if (lo) {
          const close = "]" + lo.eq + "]";
          const e = src.indexOf(close, lo.contentStart);
          j = e >= 0 ? e + close.length : n;
        }
      }
      if (j < 0) {
        const e = src.indexOf("\n", i);
        j = e >= 0 ? e : n;
      }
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
      push("string", src.slice(i, j));
      i = j;
    } else if (c === "`") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === "\\") j += 2;
        else if (src[j] === "`") {
          j++;
          break;
        } else j++;
      }
      push("interp", src.slice(i, j));
      i = j;
    } else if (c === "[" && matchLongOpenAt(src, i)) {
      const lo = matchLongOpenAt(src, i);
      const close = "]" + lo.eq + "]";
      const e = src.indexOf(close, lo.contentStart);
      const j = e >= 0 ? e + close.length : n;
      push("string", src.slice(i, j));
      i = j;
    } else if (isAlpha(c)) {
      let j = i + 1;
      while (j < n && isAlnum(src[j])) j++;
      push("name", src.slice(i, j));
      i = j;
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1]))) {
      let j = i;
      const two = src.slice(i, i + 2).toLowerCase();
      if (two === "0x") {
        j = i + 2;
        while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
        if (src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
        }
        if (src[j] && src[j].toLowerCase() === "p") {
          j++;
          if (src[j] === "+" || src[j] === "-") j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
      } else if (two === "0b") {
        j = i + 2;
        while (j < n && (src[j] === "0" || src[j] === "1" || src[j] === "_")) j++;
      } else {
        if (c === ".") j = i + 1;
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
      push("number", src.slice(i, j));
      i = j;
    } else {
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (["...", "..=", "//=", "<<=", ">>="].includes(three)) {
        push("op", three);
        i += 3;
      } else if (
        [
          "..", "==", "~=", "<=", ">=", "::", "//", "<<", ">>",
          "+=", "-=", "*=", "/=", "%=", "^=", "&&", "||", "->",
        ].includes(two)
      ) {
        push("op", two);
        i += 2;
      } else {
        push("op", c);
        i++;
      }
    }
  }
  return toks;
}

function rawJoin(parts) {
  const out = [];
  let prev = null;
  for (const p of parts) {
    if (prev && isAlnum(prev[prev.length - 1]) && isAlnum(p[0])) out.push(" ");
    out.push(p);
    prev = p;
  }
  return out.join("");
}

const BINPREC = {
  or: [1, false],
  and: [2, false],
  "<": [3, false], ">": [3, false], "<=": [3, false], ">=": [3, false], "~=": [3, false], "==": [3, false],
  "|": [4, false], "~": [5, false], "&": [6, false],
  "<<": [7, false], ">>": [7, false],
  "..": [8, true],
  "+": [9, false], "-": [9, false],
  "*": [10, false], "/": [10, false], "//": [10, false], "%": [10, false],
  "^": [12, true],
};

export class Parser {
  constructor(toks) {
    this.toks = toks;
    this.pos = 0;
  }
  peek(k = 0) { return this.toks[this.pos + k]; }
  at(text) { const t = this.peek(); return t !== undefined && t.text === text; }
  accept(text) { if (this.at(text)) return this.toks[this.pos++]; return null; }
  expect(text) {
    const t = this.accept(text);
    if (!t) {
      const got = this.peek();
      throw new Error(`cff: expected '${text}' near '${got ? got.text : "<eof>"}'`);
    }
    return t;
  }
  parseName() {
    const t = this.peek();
    if (!t || t.kind !== "name") {
      throw new Error(`cff: expected identifier near '${t ? t.text : "<eof>"}'`);
    }
    this.pos++;
    return t.text;
  }
  parseType() {
    const parts = [];
    const add = (t) => { if (t) parts.push(t.text); };
    const take = () => {
      const t = this.peek();
      if (!t) throw new Error("cff: unterminated type");
      this.pos++;
      return t;
    };
    const scanBalanced = (open, close) => {
      add(take());
      let depth = 1;
      while (depth > 0) {
        const t = take();
        if (t.text === open) depth++;
        else if (t.text === close) depth--;
        add(t);
      }
    };
    const scanGeneric = () => {
      add(take());
      let depth = 1;
      while (depth > 0) {
        const x = take();
        if (x.text === "<") depth++;
        else if (x.text === "<<") depth += 2;
        else if (x.text === ">") depth--;
        else if (x.text === ">>") depth -= 2;
        add(x);
      }
    };
    const parseSimple = () => {
      const t = this.peek();
      if (!t) throw new Error("cff: missing type");
      if (t.text === "{") scanBalanced("{", "}");
      else if (t.text === "(") scanBalanced("(", ")");
      else if (t.text === "...") {
        add(take());
        const n = this.peek();
        if (n && (n.kind === "name" || n.kind === "string" || n.text === "{" || n.text === "(" || n.text === "...")) {
          parseSimple();
        }
      } else if (t.text === "typeof") {
        add(take());
        if (this.at("(")) scanBalanced("(", ")");
      } else {
        add(take());
        if (t.kind === "name") {
          while (this.at(".")) {
            add(take());
            const n = this.peek();
            if (!n || n.kind !== "name") throw new Error("cff: bad dotted type");
            add(take());
          }
          if (this.at("<")) scanGeneric();
        }
      }
      while (this.at("?")) add(take());
      if (this.at("->")) {
        add(take());
        parseSimple();
      }
    };
    if (this.at("|") || this.at("&")) add(take());
    parseSimple();
    while (this.at("|") || this.at("&")) {
      add(take());
      parseSimple();
    }
    return rawJoin(parts);
  }
  parseExprList() {
    const out = [this.parseExpr()];
    while (this.accept(",")) out.push(this.parseExpr());
    return out;
  }
  parseExpr(minPrec = 1) {
    let left = this.parseUnary();
    while (true) {
      const t = this.peek();
      const info = t && BINPREC[t.text];
      if (!info || info[0] < minPrec) break;
      this.pos++;
      const nextMin = info[1] ? info[0] : info[0] + 1;
      const right = this.parseExpr(nextMin);
      left = { kind: "binary", op: t.text, left, right };
    }
    return left;
  }
  parseUnary() {
    const t = this.peek();
    if (t && (t.text === "not" || t.text === "-" || t.text === "#" || t.text === "~")) {
      this.pos++;
      return { kind: "unary", op: t.text, expr: this.parseExpr(11) };
    }
    return this.parseSimple();
  }
  parseArgs() {
    if (this.at("(")) {
      this.accept("(");
      const args = this.at(")") ? [] : this.parseExprList();
      this.expect(")");
      return args;
    }
    const t = this.peek();
    if (t && (t.kind === "string" || t.kind === "interp")) {
      this.pos++;
      return [{ kind: t.kind === "interp" ? "interp" : "literal", text: t.text }];
    }
    if (this.at("{")) return [this.parseTable()];
    throw new Error(`cff: expected call arguments near '${t ? t.text : "<eof>"}'`);
  }
  parseSuffixes(base) {
    const suffixes = [];
    while (true) {
      if (this.accept(".")) {
        suffixes.push({ kind: "field", name: this.parseName() });
      } else if (this.accept("[")) {
        const expr = this.parseExpr();
        this.expect("]");
        suffixes.push({ kind: "index", expr });
      } else if (this.accept(":")) {
        const name = this.parseName();
        suffixes.push({ kind: "method", name, args: this.parseArgs() });
      } else if (
        this.at("(") ||
        this.at("{") ||
        (this.peek() && (this.peek().kind === "string" || this.peek().kind === "interp"))
      ) {
        suffixes.push({ kind: "call", args: this.parseArgs() });
      } else if (this.accept("::")) {
        suffixes.push({ kind: "assert", typ: this.parseType() });
      } else break;
    }
    return suffixes.length === 0 ? base : { kind: "suffix", base, suffixes };
  }
  parsePrefixExp() {
    const t = this.peek();
    let base;
    if (t && t.text === "(") {
      this.accept("(");
      const expr = this.parseExpr();
      this.expect(")");
      base = { kind: "paren", expr };
    } else if (t && t.kind === "name") {
      this.pos++;
      base = { kind: "name", name: t.text };
    } else {
      throw new Error(`cff: expected expression near '${t ? t.text : "<eof>"}'`);
    }
    return this.parseSuffixes(base);
  }
  parseTable() {
    this.expect("{");
    const fields = [];
    while (!this.at("}")) {
      if (this.accept("[")) {
        const key = this.parseExpr();
        this.expect("]");
        this.expect("=");
        fields.push({ kind: "indexed", key, value: this.parseExpr() });
      } else if (this.peek() && this.peek().kind === "name" && this.peek(1) && this.peek(1).text === "=") {
        const name = this.parseName();
        this.expect("=");
        fields.push({ kind: "named", name, value: this.parseExpr() });
      } else {
        fields.push({ kind: "array", value: this.parseExpr() });
      }
      if (this.at(",") || this.at(";")) this.pos++;
      else break;
    }
    this.expect("}");
    return { kind: "table", fields };
  }
  parseFuncBody() {
    this.expect("(");
    const params = [];
    let vararg = false;
    let varargTyp = null;
    while (!this.at(")")) {
      if (this.accept("...")) {
        vararg = true;
        if (this.accept(":")) varargTyp = this.parseType();
      } else {
        const name = this.parseName();
        const typ = this.accept(":") ? this.parseType() : null;
        params.push({ name, typ });
      }
      if (!this.accept(",")) break;
    }
    this.expect(")");
    const rettype = this.accept(":") ? this.parseType() : null;
    const body = this.parseBlock(new Set(["end"]));
    this.expect("end");
    return { params, vararg, varargTyp, rettype, body };
  }
  parseSimple() {
    const t = this.peek();
    if (!t) throw new Error("cff: unexpected end of input in expression");
    if (t.kind === "number" || t.kind === "string") {
      this.pos++;
      return { kind: "literal", text: t.text };
    }
    if (t.kind === "interp") {
      this.pos++;
      return { kind: "interp", text: t.text };
    }
    if (t.text === "nil" || t.text === "true" || t.text === "false") {
      this.pos++;
      return { kind: "literal", text: t.text };
    }
    if (t.text === "...") {
      this.pos++;
      return { kind: "vararg", text: "..." };
    }
    if (t.text === "function") {
      this.pos++;
      return { kind: "function", func: this.parseFuncBody() };
    }
    if (t.text === "{") return this.parseTable();
    if (t.text === "if") {
      this.pos++;
      const clauses = [];
      const c0 = this.parseExpr();
      this.expect("then");
      const v0 = this.parseExpr();
      clauses.push({ cond: c0, value: v0 });
      while (this.accept("elseif")) {
        const c = this.parseExpr();
        this.expect("then");
        const v = this.parseExpr();
        clauses.push({ cond: c, value: v });
      }
      this.expect("else");
      const else_ = this.parseExpr();
      return { kind: "ifexpr", clauses, else_ };
    }
    if (t.kind === "name" || t.text === "(") return this.parsePrefixExp();
    throw new Error(`cff: unexpected token '${t.text}' in expression`);
  }
  parseStatement() {
    const t = this.peek();
    if (!t) throw new Error("cff: unexpected eof");
    const w = t.text;
    if (w === ";") {
      this.pos++;
      return { kind: "raw", raw: ";" };
    }
    if (w === "if") {
      this.pos++;
      const stops = new Set(["elseif", "else", "end"]);
      const clauses = [];
      const c0 = this.parseExpr();
      this.expect("then");
      clauses.push({ cond: c0, block: this.parseBlock(stops) });
      while (this.accept("elseif")) {
        const c = this.parseExpr();
        this.expect("then");
        clauses.push({ cond: c, block: this.parseBlock(stops) });
      }
      const else_ = this.accept("else") ? this.parseBlock(new Set(["end"])) : null;
      this.expect("end");
      return { kind: "if", clauses, else_ };
    }
    if (w === "while") {
      this.pos++;
      const cond = this.parseExpr();
      this.expect("do");
      const block = this.parseBlock(new Set(["end"]));
      this.expect("end");
      return { kind: "while", cond, block };
    }
    if (w === "repeat") {
      this.pos++;
      const block = this.parseBlock(new Set(["until"]));
      this.expect("until");
      const cond = this.parseExpr();
      return { kind: "repeat", block, cond };
    }
    if (w === "do") {
      this.pos++;
      const block = this.parseBlock(new Set(["end"]));
      this.expect("end");
      return { kind: "do", block };
    }
    if (w === "for") {
      this.pos++;
      const names = [];
      while (true) {
        const name = this.parseName();
        const typ = this.accept(":") ? this.parseType() : null;
        names.push({ name, typ });
        if (!this.accept(",")) break;
      }
      if (this.accept("=")) {
        if (names.length !== 1) throw new Error("cff: numeric for must have one variable");
        const start = this.parseExpr();
        this.expect(",");
        const stop = this.parseExpr();
        const step = this.accept(",") ? this.parseExpr() : null;
        this.expect("do");
        const block = this.parseBlock(new Set(["end"]));
        this.expect("end");
        return { kind: "fornum", var: names[0], start, stop, step, block };
      }
      this.expect("in");
      const exprs = this.parseExprList();
      this.expect("do");
      const block = this.parseBlock(new Set(["end"]));
      this.expect("end");
      return { kind: "forin", vars: names, exprs, block };
    }
    if (w === "function") {
      this.pos++;
      const base = this.parseName();
      const fields = [];
      while (this.accept(".")) fields.push(this.parseName());
      const method = this.accept(":") ? this.parseName() : null;
      const func = this.parseFuncBody();
      return { kind: "funcdecl", target: { base, fields, method }, func };
    }
    if (w === "local") {
      this.pos++;
      if (this.accept("function")) {
        const name = this.parseName();
        return { kind: "localfunc", name, func: this.parseFuncBody() };
      }
      const names = [];
      while (true) {
        const name = this.parseName();
        const typ = this.accept(":") ? this.parseType() : null;
        names.push({ name, typ });
        if (!this.accept(",")) break;
      }
      const exprs = this.accept("=") ? this.parseExprList() : [];
      return { kind: "local", names, exprs };
    }
    if (w === "return") {
      this.pos++;
      const nt = this.peek();
      const exprs =
        nt && ![";", "end", "else", "elseif", "until"].includes(nt.text)
          ? this.parseExprList()
          : [];
      this.accept(";");
      return { kind: "return", exprs };
    }
    if (w === "break") {
      this.pos++;
      return { kind: "break" };
    }
    if (w === "continue") {
      this.pos++;
      return { kind: "continue" };
    }
    if (w === "goto") {
      this.pos++;
      return { kind: "raw", raw: "goto " + this.parseName() };
    }
    if (w === "::") {
      this.pos++;
      const nm = this.parseName();
      this.expect("::");
      return { kind: "raw", raw: `::${nm}::` };
    }
    if (w === "type" || w === "export") {
      const p1 = this.peek(1);
      const p2 = this.peek(2);
      const isAlias =
        (w === "export" && p1 && p1.text === "type") ||
        (w === "type" && p1 && p1.kind === "name" && p2 && (p2.text === "=" || p2.text === "<"));
      if (isAlias) {
        const exp = this.accept("export");
        this.expect("type");
        const name = this.parseName();
        const genParts = [];
        if (this.at("<")) {
          let depth = 0;
          do {
            const x = this.peek();
            if (!x) throw new Error("cff: unterminated type generic");
            this.pos++;
            genParts.push(x.text);
            if (x.text === "<") depth++;
            else if (x.text === "<<") depth += 2;
            else if (x.text === ">") depth--;
            else if (x.text === ">>") depth -= 2;
          } while (depth > 0);
        }
        this.expect("=");
        const rhs = this.parseType();
        return {
          kind: "typealias",
          raw: `${exp ? "export " : ""}type ${name}${genParts.length ? rawJoin(genParts) : ""}=${rhs}`,
        };
      }
    }
    let first = this.parsePrefixExp();
    const op = this.peek() && this.peek().text;
    const aops = new Set(["=", "+=", "-=", "*=", "/=", "//=", "%=", "^=", "..="]);
    if (this.at(",") || aops.has(op)) {
      const lhs = [first];
      while (this.accept(",")) lhs.push(this.parsePrefixExp());
      const aop = this.peek() && this.peek().text;
      if (!aop || !aops.has(aop)) throw new Error(`cff: expected assignment operator near '${aop || "<eof>"}'`);
      this.pos++;
      return { kind: "assign", lhs, op: aop, rhs: this.parseExprList() };
    }
    if (op === "::") {
      this.accept("::");
      const typ = this.parseType();
      const suf = { kind: "assert", typ };
      if (first.kind === "suffix") first.suffixes.push(suf);
      else first = { kind: "suffix", base: first, suffixes: [suf] };
      return { kind: "call", expr: first };
    }
    return { kind: "call", expr: first };
  }
  parseBlock(stops) {
    const stmts = [];
    while (true) {
      const t = this.peek();
      if (!t || stops.has(t.text)) break;
      if (t.text === ";") {
        this.pos++;
        continue;
      }
      const s = this.parseStatement();
      if (!(s.kind === "raw" && s.raw === ";")) stmts.push(s);
    }
    return { kind: "block", stmts };
  }
  parseChunk() {
    const block = this.parseBlock(new Set());
    if (this.peek()) throw new Error(`cff: unexpected trailing token '${this.peek().text}'`);
    return block;
  }
}

function newAllocator(seedBig, used) {
  const rng = rngNewBig(seedBig);
  return {
    rng,
    used: used || new Set(),
    newName() {
      while (true) {
        let s = "_cff";
        for (let i = 0; i < 5; i++) s += LETTERS[rngInt(this.rng, LETTERS.length)];
        if (!this.used.has(s) && !KEYWORDS.has(s)) {
          this.used.add(s);
          return s;
        }
      }
    },
    newStateId(ids) {
      while (true) {
        const v = rngRange(this.rng, 0x1000, 0xffffff);
        if (!ids.has(v)) {
          ids.add(v);
          return v;
        }
      }
    },
  };
}

function findMatchingBrace(s, startI) {
  let depth = 1;
  let j = startI + 1;
  let quote = null;
  while (j < s.length) {
    const c = s[j];
    if (quote) {
      if (c === "\\") j++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return j;
    }
    j++;
  }
  throw new Error("cff: unterminated interpolation expression");
}

function findFormatColon(s) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === ":" && depth === 0 && s[i + 1] !== ":" && s[i - 1] !== ":") return i;
  }
  return -1;
}

function parseExprText(text) {
  const p = new Parser(tokenize(text));
  const e = p.parseExpr();
  if (p.peek()) throw new Error(`cff: trailing token in interpolation near '${p.peek().text}'`);
  return e;
}

export function splitInterp(raw) {
  const inner = raw.slice(1, raw.endsWith("`") ? -1 : raw.length);
  const parts = [];
  let buf = "";
  const flush = () => {
    if (buf.length) {
      parts.push({ kind: "raw", text: buf });
      buf = "";
    }
  };
  let i = 0;
  while (i < inner.length) {
    const c = inner[i];
    if (c === "\\") {
      buf += inner.slice(i, i + 2);
      i += 2;
    } else if (c === "{") {
      flush();
      const j = findMatchingBrace(inner, i);
      const exprtext = inner.slice(i + 1, j);
      let node;
      let suffix = "";
      try {
        node = parseExprText(exprtext);
      } catch (err) {
        const colon = findFormatColon(exprtext);
        if (colon < 0) throw err;
        suffix = exprtext.slice(colon);
        node = parseExprText(exprtext.slice(0, colon));
      }
      parts.push({ kind: "expr", node, suffix });
      i = j + 1;
    } else {
      buf += c;
      i++;
    }
  }
  flush();
  return parts;
}

function lookup(env, name) {
  for (let i = env.length - 1; i >= 0; i--) {
    if (Object.prototype.hasOwnProperty.call(env[i], name)) return env[i][name];
  }
  return null;
}

export function resolveExpr(e, env, A) {
  switch (e.kind) {
    case "name": {
      const u = lookup(env, e.name);
      if (u) e.name = u;
      break;
    }
    case "literal":
    case "vararg":
      break;
    case "binary":
      resolveExpr(e.left, env, A);
      resolveExpr(e.right, env, A);
      break;
    case "unary":
    case "paren":
      resolveExpr(e.expr, env, A);
      break;
    case "function":
      resolveFunc(e.func, env, A, false);
      break;
    case "table":
      for (const f of e.fields) {
        if (f.kind === "indexed") {
          resolveExpr(f.key, env, A);
          resolveExpr(f.value, env, A);
        } else resolveExpr(f.value, env, A);
      }
      break;
    case "suffix":
      resolveExpr(e.base, env, A);
      for (const s of e.suffixes) {
        if (s.kind === "index") resolveExpr(s.expr, env, A);
        else if (s.kind === "call" || s.kind === "method") {
          for (const a of s.args) resolveExpr(a, env, A);
        }
      }
      break;
    case "ifexpr":
      for (const c of e.clauses) {
        resolveExpr(c.cond, env, A);
        resolveExpr(c.value, env, A);
      }
      resolveExpr(e.else_, env, A);
      break;
    case "interp": {
      const parts = splitInterp(e.text);
      for (const p of parts) if (p.kind === "expr") resolveExpr(p.node, env, A);
      e.parts = parts;
      break;
    }
    default:
      throw new Error(`cff: cannot resolve expr ${e.kind}`);
  }
}

export function resolveFunc(func, env, A, isMethod) {
  const scope = {};
  env.push(scope);
  if (isMethod) scope.self = "self";
  for (const p of func.params) {
    const u = A.newName();
    scope[p.name] = u;
    p.name = u;
  }
  resolveBlock(func.body, env, A);
  env.pop();
}

export function resolveStmt(s, env, A) {
  switch (s.kind) {
    case "local":
      for (const e of s.exprs) resolveExpr(e, env, A);
      for (const n of s.names) {
        const u = A.newName();
        env[env.length - 1][n.name] = u;
        n.name = u;
      }
      break;
    case "localfunc": {
      const u = A.newName();
      env[env.length - 1][s.name] = u;
      s.name = u;
      resolveFunc(s.func, env, A, false);
      break;
    }
    case "funcdecl": {
      const u = lookup(env, s.target.base);
      if (u) s.target.base = u;
      resolveFunc(s.func, env, A, s.target.method !== null);
      break;
    }
    case "assign":
      for (const e of s.lhs) resolveExpr(e, env, A);
      for (const e of s.rhs) resolveExpr(e, env, A);
      break;
    case "call":
      resolveExpr(s.expr, env, A);
      break;
    case "return":
      for (const e of s.exprs) resolveExpr(e, env, A);
      break;
    case "if":
      for (const c of s.clauses) {
        resolveExpr(c.cond, env, A);
        resolveBlock(c.block, env, A);
      }
      if (s.else_) resolveBlock(s.else_, env, A);
      break;
    case "while":
      resolveExpr(s.cond, env, A);
      resolveBlock(s.block, env, A);
      break;
    case "repeat":
      env.push({});
      for (const st of s.block.stmts) resolveStmt(st, env, A);
      resolveExpr(s.cond, env, A);
      env.pop();
      break;
    case "do":
      resolveBlock(s.block, env, A);
      break;
    case "fornum": {
      resolveExpr(s.start, env, A);
      resolveExpr(s.stop, env, A);
      if (s.step) resolveExpr(s.step, env, A);
      const scope = {};
      env.push(scope);
      const u = A.newName();
      scope[s.var.name] = u;
      s.var.name = u;
      resolveBlock(s.block, env, A);
      env.pop();
      break;
    }
    case "forin": {
      for (const e of s.exprs) resolveExpr(e, env, A);
      const scope = {};
      env.push(scope);
      for (const v of s.vars) {
        const u = A.newName();
        scope[v.name] = u;
        v.name = u;
      }
      resolveBlock(s.block, env, A);
      env.pop();
      break;
    }
    case "break":
    case "continue":
    case "raw":
    case "typealias":
      break;
    default:
      throw new Error(`cff: cannot resolve stmt ${s.kind}`);
  }
}

export function resolveBlock(block, env, A) {
  env.push({});
  for (const s of block.stmts) resolveStmt(s, env, A);
  env.pop();
}

const fmtId = (id) => "0x" + id.toString(16).toUpperCase();
const CFF_STYLES = ["branch", "repeat", "guarded"];

class Flattener {
  constructor(A, opts = {}) {
    this.A = A;
    this.opts = opts;
    let style = opts.style || "auto";
    this.dead = opts.dead !== false;
    this.rng = rngNewBig(BigInt(opts.seed ?? 1) ^ 0x9e3779b97f4a7c15n);
    if (style === "auto") style = CFF_STYLES[rngInt(this.rng, CFF_STYLES.length)];
    if (!CFF_STYLES.includes(style)) throw new Error(`cff: unknown dispatcher style ${style}`);
    this.style = style;
    this.stats = { scopes: 0, states: 0, hoisted: 0, style };
  }
  renderExpr(e) {
    switch (e.kind) {
      case "name": return e.name;
      case "literal": return e.text;
      case "vararg": return "...";
      case "binary": return `(${this.renderExpr(e.left)} ${e.op} ${this.renderExpr(e.right)})`;
      case "unary": return `(${e.op} ${this.renderExpr(e.expr)})`;
      case "paren": return `(${this.renderExpr(e.expr)})`;
      case "function": return this.renderFunction(e.func);
      case "table": {
        const parts = e.fields.map((f) => {
          if (f.kind === "named") return `${f.name} = ${this.renderExpr(f.value)}`;
          if (f.kind === "indexed") return `[${this.renderExpr(f.key)}] = ${this.renderExpr(f.value)}`;
          return this.renderExpr(f.value);
        });
        return `{${parts.join(", ")}}`;
      }
      case "suffix": {
        const out = [this.renderExpr(e.base)];
        for (const s of e.suffixes) {
          if (s.kind === "field") out.push("." + s.name);
          else if (s.kind === "index") out.push(`[${this.renderExpr(s.expr)}]`);
          else if (s.kind === "call") out.push(`(${s.args.map((a) => this.renderExpr(a)).join(", ")})`);
          else if (s.kind === "method") out.push(`:${s.name}(${s.args.map((a) => this.renderExpr(a)).join(", ")})`);
          else if (s.kind === "assert") out.push(` :: ${s.typ}`);
        }
        return out.join("");
      }
      case "ifexpr": {
        const parts = e.clauses.map(
          (c, i) => `${i === 0 ? "if " : "elseif "}${this.renderExpr(c.cond)} then ${this.renderExpr(c.value)}`
        );
        parts.push(`else ${this.renderExpr(e.else_)}`);
        return `(${parts.join(" ")})`;
      }
      case "interp":
        return (
          "`" +
          (e.parts || [])
            .map((p) => (p.kind === "raw" ? p.text : `{${this.renderExpr(p.node)}${p.suffix}}`))
            .join("") +
          "`"
        );
      default:
        throw new Error(`cff: cannot render expr ${e.kind}`);
    }
  }
  renderParams(func) {
    const parts = func.params.map((p) => p.name + (p.typ ? `: ${p.typ}` : ""));
    if (func.vararg) parts.push("..." + (func.varargTyp ? `: ${func.varargTyp}` : ""));
    return parts.join(", ");
  }
  renderFunction(func) {
    const ret = func.rettype ? `: ${func.rettype}` : "";
    return `function(${this.renderParams(func)})${ret}\n${this.flattenScope(func.body, { loopType: null })}\nend`;
  }
  renderFuncDecl(s) {
    let target = s.target.base + s.target.fields.map((f) => "." + f).join("");
    if (s.target.method) target += ":" + s.target.method;
    const ret = s.func.rettype ? `: ${s.func.rettype}` : "";
    return `function ${target}(${this.renderParams(s.func)})${ret}\n${this.flattenScope(s.func.body, { loopType: null })}\nend`;
  }
  renderLoop(s) {
    if (s.kind === "while") {
      return `while ${this.renderExpr(s.cond)} do\n${this.flattenScope(s.block, { loopType: "while" })}\nend`;
    }
    if (s.kind === "repeat") return this.transformRepeat(s);
    if (s.kind === "fornum") {
      const v = s.var.name + (s.var.typ ? `: ${s.var.typ}` : "");
      const step = s.step ? `, ${this.renderExpr(s.step)}` : "";
      return `for ${v} = ${this.renderExpr(s.start)}, ${this.renderExpr(s.stop)}${step} do\n${this.flattenScope(s.block, { loopType: "for" })}\nend`;
    }
    if (s.kind === "forin") {
      const vars = s.vars.map((v) => v.name + (v.typ ? `: ${v.typ}` : "")).join(", ");
      const exprs = s.exprs.map((e) => this.renderExpr(e)).join(", ");
      return `for ${vars} in ${exprs} do\n${this.flattenScope(s.block, { loopType: "for" })}\nend`;
    }
    throw new Error(`cff: renderLoop on ${s.kind}`);
  }
  newScope(ctx) {
    const ids = new Set();
    const S = {
      states: [],
      ids,
      hoisted: [],
      hoistedSet: new Set(),
      pre: [],
      ctx: ctx || {},
      svar: this.A.newName(),
      usedBreak: false,
      usedContinue: false,
      global: false,
    };
    S.done = this.A.newStateId(ids);
    S.brk = this.A.newStateId(ids);
    S.cont = this.A.newStateId(ids);
    this.stats.scopes++;
    return S;
  }
  addState(S, code, forcedId) {
    const id = forcedId ?? this.A.newStateId(S.ids);
    S.ids.add(id);
    S.states.push({ id, code });
    this.stats.states++;
    return id;
  }
  addDeadState(S) {
    if (!this.dead || S.states.length === 0) return;
    const id = this.A.newStateId(S.ids);
    const k = rngRange(this.rng, 17, 9999);
    this.addState(S, `${S.svar} = (${S.svar} + ${k}) - ${S.svar}; ${S.svar} = ${fmtId(id)}; break`, id);
  }
  addHoisted(S, name, typ) {
    if (!S.hoistedSet.has(name)) {
      S.hoistedSet.add(name);
      S.hoisted.push({ name, typ });
      this.stats.hoisted++;
    }
  }
  renderDispatcher(S, entry) {
    const out = [];
    if (S.hoisted.length) {
      out.push("local " + S.hoisted.map((h) => h.name + (h.typ ? `: ${h.typ}` : "")).join(", "));
    }
    out.push(`${S.global ? "" : "local "}${S.svar} = ${fmtId(entry)}`);
    if (this.style === "repeat") out.push("repeat");
    else if (this.style === "guarded") out.push(`while ${S.svar} ~= ${fmtId(S.done)} do`);
    else out.push("while true do");
    const order = S.states.slice();
    shuffle(this.rng, order);
    order.forEach((st, i) => {
      out.push(`${i === 0 ? "if " : "elseif "}${S.svar} == ${fmtId(st.id)} then\n${st.code}`);
    });
    if (this.style === "guarded") out.push(`else ${S.svar} = ${fmtId(S.done)} end`);
    else out.push("else break end");
    out.push(this.style === "repeat" ? "until false" : "end");
    return out;
  }
  compileBlock(S, block, nextId, ctx) {
    let nid = nextId;
    for (let i = block.stmts.length - 1; i >= 0; i--) nid = this.compileStmt(S, block.stmts[i], nid, ctx);
    return nid;
  }
  compileStmt(S, s, nextId, ctx) {
    const sv = S.svar;
    const simple = (code) => (!code ? nextId : this.addState(S, `${code}; ${sv} = ${fmtId(nextId)}`));
    switch (s.kind) {
      case "local":
        for (const n of s.names) this.addHoisted(S, n.name, n.typ);
        if (!s.exprs.length) return nextId;
        return simple(`${s.names.map((n) => n.name).join(", ")} = ${s.exprs.map((e) => this.renderExpr(e)).join(", ")}`);
      case "localfunc":
        this.addHoisted(S, s.name, null);
        return simple(`${s.name} = ${this.renderFunction(s.func)}`);
      case "funcdecl":
        return simple(this.renderFuncDecl(s));
      case "assign":
        return simple(`${s.lhs.map((e) => this.renderExpr(e)).join(", ")} ${s.op} ${s.rhs.map((e) => this.renderExpr(e)).join(", ")}`);
      case "call":
        return simple(this.renderExpr(s.expr));
      case "return": {
        const ret = s.exprs.length ? "return " + s.exprs.map((e) => this.renderExpr(e)).join(", ") : "return";
        return this.addState(S, `${sv} = nil; ${ret}`);
      }
      case "break":
        S.usedBreak = true;
        return this.addState(S, `${sv} = ${fmtId(S.brk)}; break`);
      case "continue":
        if (ctx && ctx.loopType === "repeat") {
          S.usedContinue = true;
          return this.addState(S, `${sv} = ${fmtId(S.done)}; break`);
        }
        if (ctx && (ctx.loopType === "while" || ctx.loopType === "for")) {
          S.usedContinue = true;
          return this.addState(S, `${sv} = ${fmtId(S.cont)}; break`);
        }
        throw new Error("cff: continue outside a loop");
      case "if": {
        const entries = s.clauses.map((cl) => ({ cond: cl.cond, entry: this.compileBlock(S, cl.block, nextId, ctx) }));
        const elseEntry = s.else_ ? this.compileBlock(S, s.else_, nextId, ctx) : nextId;
        const parts = entries.map((e, i) => `${i === 0 ? "if " : "elseif "}${this.renderExpr(e.cond)} then ${sv} = ${fmtId(e.entry)}`);
        parts.push(`else ${sv} = ${fmtId(elseEntry)} end`);
        return this.addState(S, parts.join(" "));
      }
      case "do":
        return this.compileBlock(S, s.block, nextId, ctx);
      case "while":
      case "repeat":
      case "fornum":
      case "forin":
        return simple(this.renderLoop(s));
      case "typealias":
        S.pre.push(s.raw);
        return nextId;
      case "raw":
        return s.raw === ";" ? nextId : simple(s.raw);
      default:
        throw new Error(`cff: cannot flatten stmt ${s.kind}`);
    }
  }
  flattenScope(block, ctx) {
    const S = this.newScope(ctx);
    const entry = this.compileBlock(S, block, S.done, ctx || {});
    if (S.states.length === 0) return S.pre.join("\n");
    S.global = S.hoisted.length >= 250;
    this.addDeadState(S);
    const out = [...S.pre, ...this.renderDispatcher(S, entry)];
    if (ctx && (ctx.loopType === "while" || ctx.loopType === "for")) {
      const clean = S.global ? `${S.svar} = nil; ` : "";
      if (S.usedBreak) out.push(`if ${S.svar} == ${fmtId(S.brk)} then ${clean}break end`);
      if (S.usedContinue) out.push(`if ${S.svar} == ${fmtId(S.cont)} then ${clean}continue end`);
      if (S.global) out.push(`${S.svar} = nil`);
    } else if (S.global) out.push(`${S.svar} = nil`);
    return out.join("\n");
  }
  transformRepeat(s) {
    const ctx = { loopType: "repeat" };
    const S = this.newScope(ctx);
    const entry = this.compileBlock(S, s.block, S.done, ctx);
    const cond = this.renderExpr(s.cond);
    if (S.states.length === 0) return "";
    S.global = S.hoisted.length >= 250;
    this.addDeadState(S);
    const clean = S.global ? `${S.svar} = nil; ` : "";
    const out = [
      ...S.pre,
      "while true do",
      ...this.renderDispatcher(S, entry),
      `if ${S.svar} == ${fmtId(S.brk)} then ${clean}break end`,
    ];
    if (S.global) out.push(`${S.svar} = nil`);
    out.push(`if ${cond} then break end`, "end");
    return out.join("\n");
  }
}

export function transform(src, opts = {}) {
  const toks = tokenize(src);
  const used = new Set(KEYWORDS);
  for (const t of toks) if (t.kind === "name") used.add(t.text);
  const block = new Parser(toks).parseChunk();
  const seed = BigInt(Math.trunc(opts.seed ?? Date.now()));
  const A = newAllocator(seed ^ 0x6a09e667f3bcc909n, used);
  resolveBlock(block, [], A);
  const F = new Flattener(A, { ...opts, seed: Number(seed & 0x7fffffffn) });
  let out = F.flattenScope(block, { loopType: null });
  if (out !== "") out += "\n";
  return { source: out, stats: F.stats };
}

export const CFF = {
  transform,
  _internals: { tokenize, Parser, splitInterp, resolveBlock, resolveStmt, resolveExpr, resolveFunc },
};
export default CFF;
