// Pure-JS port of compiler.lua + enhanced Lua/Luau AST -> register VM compiler.
// Fixes: multi-return forin/assign/local calls, Luau backtick string interpolation (`interp`),
// and source-container fallback for unsupported syntax.
import { BC, OPID } from "./bc.js";
import { CFF } from "./cff.js";
import { isDigit, matchLongOpenAt } from "./utils.js";

export const X = (r) => ((r + 1) << 3) | 5;
export const lit = (n) => (n << 3) | 5;

function signbit(v) {
  const b = new ArrayBuffer(8);
  const dv = new DataView(b);
  dv.setFloat64(0, v, true);
  return dv.getUint8(7) >= 0x80;
}

export function encodeJump(t, slot, targetPc, pc) {
  const word =
    targetPc > pc
      ? ((((targetPc - pc - 1) & 0x1fffffff) << 3) | 1) >>> 0
      : ((((pc - targetPc + 1) & 0x1fffffff) << 3) | 4) >>> 0;
  const l = t.slice();
  l[slot - 1] = word;
  return l;
}

class Emitter {
  constructor(builder, func, funcs, pmap, urepr) {
    this.b = builder;
    this.f = func;
    this.funcs = funcs;
    this.pmap = pmap;
    this.urepr = urepr || [];
    this.ins = [];
    this.labels = new Map();
    this.wordPatches = [];
    this.vmfix = [];
    this.vmlabels = new Map();
    this.nexttmp = Math.max(func.maxstack + 1, 24);
    this.scratchUsed = 0;
    this._labelSeq = 0;
    this.totalWords = 0;
    for (const i of func.insns) {
      const last = i.idx + (i.aux !== null ? 2 : 1);
      if (last > this.totalWords) this.totalWords = last;
    }
  }
  ulabel(name) { return `${name}_${++this._labelSeq}`; }
  pc() { return this.ins.length + 1; }
  emit(op, w1 = 5, w2 = 5, w4 = 5) {
    this.ins.push([w1, w2, op, w4]);
    return this.ins.length;
  }
  alloc(n = 1) {
    const r = this.nexttmp;
    this.nexttmp += n;
    if (r + n > this.scratchUsed) this.scratchUsed = r + n;
    return r;
  }
  markWord(w) { this.labels.set(w, this.pc()); }
  mark(name) { this.vmlabels.set(name, this.pc()); }
  jmpWord(op, slot, targetWord, w1, w2, w4) {
    const idx = this.emit(op, w1, w2, w4);
    this.wordPatches.push([idx, slot, targetWord]);
    return idx;
  }
  jmpVm(op, slot, label, w1, w2, w4) {
    const idx = this.emit(op, w1, w2, w4);
    this.vmfix.push([idx, slot, label]);
    return idx;
  }
  branch(condReg, truthy, targetWord, vmLabel) {
    let idx;
    let slot;
    if (truthy) {
      idx = this.emit(151, condReg, 5, 0);
      slot = 4;
    } else {
      idx = this.emit(17, 0, 5, condReg);
      slot = 1;
    }
    if (targetWord != null) this.wordPatches.push([idx, slot, targetWord]);
    if (vmLabel != null) this.vmfix.push([idx, slot, vmLabel]);
    return idx;
  }
  jumpWord(t) { return this.jmpWord(105, 1, t, 0); }
  jumpVm(l) { return this.jmpVm(105, 1, l, 0); }
  loadInt(reg, v) { this.emit(37, this.b.kNum(v), 5, reg); }
  loadConst(reg, c) {
    if (c.kind === "nil") this.emit(102, reg);
    else if (c.kind === "bool") this.setBool(reg, c.value);
    else if (c.kind === "str") this.emit(37, this.b.kStr(c.value), 5, reg);
    else if (c.kind === "num" || c.kind === "int") {
      const v = c.value;
      if (v === 0 && signbit(v)) {
        this.loadInt(reg, 0);
        this.neg(reg, reg);
      } else if (Number.isInteger(v) && Math.abs(v) < 2 ** 53) {
        this.emit(37, this.b.kNum(v), 5, reg);
      } else {
        this.loadBitsFloat(reg, v);
      }
    } else {
      throw new Error(`unsupported const kind ${c.kind}`);
    }
  }
  pow2(k) {
    const res = (this.alloc(1) << 3) | 5;
    this.loadInt(res, 1);
    if (k === 0) return res;
    const factor = (this.alloc(1) << 3) | 5;
    this.loadInt(factor, 2);
    let n = k;
    while (n !== 0) {
      if (n & 1) this.mul(res, res, factor);
      n >>>= 1;
      if (n !== 0) this.mul(factor, factor, factor);
    }
    return res;
  }
  loadBitsFloat(reg, v) {
    if (Number.isNaN(v)) {
      const z = (this.alloc(1) << 3) | 5;
      this.loadInt(z, 0);
      this.div(reg, z, z);
      return;
    }
    if (!Number.isFinite(v)) {
      const one = (this.alloc(1) << 3) | 5;
      const zero = (this.alloc(1) << 3) | 5;
      this.loadInt(one, 1);
      this.loadInt(zero, 0);
      this.div(reg, one, zero);
      if (v < 0) this.neg(reg, reg);
      return;
    }
    if (v === 0) {
      this.loadInt(reg, 0);
      if (signbit(v)) this.neg(reg, reg);
      return;
    }
    const abs = Math.abs(v);
    let e = Math.floor(Math.log2(abs)) + 1;
    let m = abs / Math.pow(2, e);
    while (m >= 1) { m /= 2; e++; }
    while (m < 0.5) { m *= 2; e--; }
    const mant = Math.round(m * 2 ** 53) * (v < 0 ? -1 : 1);
    const exp = e - 53;
    this.loadInt(reg, mant);
    if (exp > 0) this.mul(reg, reg, this.pow2(exp));
    else if (exp < 0) {
      let k = -exp;
      while (k > 1023) {
        this.div(reg, reg, this.pow2(1023));
        k -= 1023;
      }
      if (k !== 0) this.div(reg, reg, this.pow2(k));
    }
  }
  setBool(reg, val) {
    const c = this.b.kNum(0);
    this.emit(31, c, c, reg);
    if (!val) this.emit(133, 5, reg, reg);
  }
  setNil(reg) { this.emit(102, reg); }
  add(d, a, b) { this.emit(68, b, a, d); }
  sub(d, a, b) { this.emit(90, b, d, a); }
  mul(d, a, b) { this.emit(88, d, b, a); }
  div(d, a, b) { this.emit(138, b, d, a); }
  mod(d, a, b) { this.emit(92, a, d, b); }
  neg(d, a) { this.emit(40, d, a); }
  length(d, a) { this.emit(141, d, a); }
  cmpGt(d, a, b) { this.emit(48, b, a, d); }
  cmpGe(d, a, b) { this.emit(122, b, a, d); }
  cmpLt(d, a, b) { this.emit(48, a, b, d); }
  cmpLe(d, a, b) { this.emit(122, a, b, d); }
  cmpEq(d, a, b) { this.emit(4, d, a, b); }
  getglobal(dest, name) { this.emit(115, dest, this.b.kStr(name), 5); }
  call(base, argsWord, resWord) { this.emit(82, argsWord, base, resWord); }
  mathBinop(dest, a, b, name) {
    const f = this.alloc(3);
    this.getglobal((f << 3) | 5, "math");
    this.emit(121, (f << 3) | 5, this.b.kStr(name), (f << 3) | 5);
    this.emit(104, a, ((f + 1) << 3) | 5, 5);
    this.emit(104, b, ((f + 2) << 3) | 5, 5);
    this.call((f << 3) | 5, lit(3), lit(2));
    this.emit(104, (f << 3) | 5, dest, 5);
  }
  mathFloorDiv(dest, a, b) {
    const q = this.alloc(1);
    this.div((q << 3) | 5, a, b);
    const f = this.alloc(3);
    this.getglobal((f << 3) | 5, "math");
    this.emit(121, (f << 3) | 5, this.b.kStr("floor"), (f << 3) | 5);
    this.emit(104, (q << 3) | 5, ((f + 1) << 3) | 5, 5);
    this.call((f << 3) | 5, lit(2), lit(2));
    this.emit(104, (f << 3) | 5, dest, 5);
  }
  str(cid) {
    const c = this.f.consts[cid];
    if (!c || c.kind !== "str") throw new Error(`expected string const ${cid}`);
    return c.value;
  }
  translate() {
    this.emit(91, 5, 5, lit(this.f.numparams));
    for (const ins of this.f.insns) {
      this.markWord(ins.idx);
      this.lower(ins);
    }
    this.endPc = this.pc();
    for (const [idx, slot, name] of this.vmfix) {
      this.ins[idx - 1] = encodeJump(this.ins[idx - 1], slot, this.vmlabels.get(name), idx);
    }
    for (const [idx, slot, word] of this.wordPatches) {
      let target = this.labels.get(word);
      if (target === undefined) {
        if (word >= this.totalWords) target = this.endPc;
        else throw new Error(`unresolved jump target word ${word} in func ${this.f.idx}`);
      }
      this.ins[idx - 1] = encodeJump(this.ins[idx - 1], slot, target, idx);
    }
    return [this.ins, this.nexttmp + 8];
  }
  lower(ins) {
    const f = this.f;
    const op = BC.OPS[ins.op] || `OP${ins.op}`;
    const { A, B, C, D, aux, idx } = ins;
    if (["NOP", "BREAK", "COVERAGE", "PREPVARARGS", "CAPTURE"].includes(op)) return;
    if (op === "MOVE") this.emit(104, X(B), X(A), 5);
    else if (op === "LOADK") this.loadConst(X(A), f.consts[D]);
    else if (op === "LOADKX") this.loadConst(X(A), f.consts[aux]);
    else if (op === "LOADN") this.emit(37, this.b.kNum(D), 5, X(A));
    else if (op === "LOADNIL") this.setNil(X(A));
    else if (op === "LOADB") {
      this.setBool(X(A), B !== 0);
      if (C !== 0) this.jumpWord(idx + 1 + C);
    } else if (op === "GETGLOBAL") this.getglobal(X(A), this.str(aux));
    else if (op === "SETGLOBAL") {
      const g = this.alloc(2);
      this.getglobal((g << 3) | 5, "getfenv");
      this.call((g << 3) | 5, lit(1), lit(2));
      this.emit(132, (g << 3) | 5, X(A), this.b.kStr(this.str(aux)));
    } else if (op === "GETUPVAL") {
      if (this.urepr[B] === "raw") this.emit(24, 5, lit(B), X(A));
      else this.emit(129, 5, X(A), lit(B));
    } else if (op === "SETUPVAL") {
      if (this.urepr[B] === "raw") throw new Error(`SETUPVAL on raw upval ${B}`);
      this.emit(79, lit(B), X(A), 5);
    } else if (op === "CLOSEUPVALS") this.emit(143, 5, X(A), 5);
    else if (op === "GETIMPORT") {
      const count = aux >>> 30;
      const ids = [(aux >>> 20) & 1023, (aux >>> 10) & 1023, aux & 1023];
      const dest = X(A);
      this.getglobal(dest, this.str(ids[0]));
      for (let i = 1; i < count; i++) this.emit(121, dest, this.b.kStr(this.str(ids[i])), dest);
    } else if (op === "GETTABLE") this.emit(23, X(C), X(B), X(A));
    else if (op === "SETTABLE") this.emit(53, X(B), X(C), X(A));
    else if (op === "GETTABLEKS") this.emit(121, X(A), this.b.kStr(this.str(aux)), X(B));
    else if (op === "SETTABLEKS") this.emit(132, X(B), X(A), this.b.kStr(this.str(aux)));
    else if (op === "GETTABLEN") this.emit(121, X(A), this.b.kNum(C + 1), X(B));
    else if (op === "SETTABLEN") this.emit(132, X(B), X(A), this.b.kNum(C + 1));
    else if (op === "NEWTABLE") this.emit(145, 5, 5, X(A));
    else if (op === "DUPTABLE") {
      const c = f.consts[D];
      const dest = X(A);
      this.emit(145, 5, 5, dest);
      if (c.kind === "tablec") {
        for (const [ki, vi] of c.value) {
          const kr = this.alloc(1);
          const vr = this.alloc(1);
          this.loadConst((kr << 3) | 5, f.consts[ki]);
          this.loadConst((vr << 3) | 5, f.consts[vi]);
          this.emit(53, dest, (kr << 3) | 5, (vr << 3) | 5);
        }
      }
    } else if (op === "SETLIST") {
      if (C === 0) this.emit(0, 5, ((aux - 1) << 3) | 5, X(A));
      else for (let j = 0; j < C - 1; j++) this.emit(132, X(A), X(B + j), this.b.kNum(aux + j));
    } else if (op === "NAMECALL") this.emit(126, this.b.kStr(this.str(aux)), X(B), X(A));
    else if (op === "CALL" || op === "CALLFB") this.call(X(A), lit(B), lit(C));
    else if (op === "RETURN") {
      if (B === 1) this.emit(110);
      else if (B === 2) this.emit(62, 5, X(A), 5);
      else if (B === 0) this.emit(21, 5, 5, X(A));
      else {
        this.emit(67, X(A + B - 2), 5, 5);
        this.emit(2);
        this.emit(21, 5, 5, X(A));
      }
    } else if (op === "JUMP" || op === "JUMPBACK") this.jumpWord(idx + 1 + D);
    else if (op === "JUMPX") this.jumpWord(idx + 1 + ins.E);
    else if (op === "JUMPIF") this.branch(X(A), true, idx + 1 + D);
    else if (op === "JUMPIFNOT") this.branch(X(A), false, idx + 1 + D);
    else if (op === "JUMPIFEQ") this.jmpWord(89, 4, idx + 1 + D, X(A), X(aux), 0);
    else if (op === "JUMPIFNOTEQ") this.jmpWord(95, 2, idx + 1 + D, X(A), 0, X(aux));
    else if (["JUMPIFLE", "JUMPIFLT", "JUMPIFNOTLE", "JUMPIFNOTLT"].includes(op)) {
      const tmp = this.alloc(1);
      if (op.endsWith("LE")) this.cmpLe((tmp << 3) | 5, X(A), X(aux));
      else this.cmpLt((tmp << 3) | 5, X(A), X(aux));
      this.branch((tmp << 3) | 5, !op.includes("NOT"), idx + 1 + D);
    } else if (["JUMPXEQKNIL", "JUMPXEQKB", "JUMPXEQKN", "JUMPXEQKS"].includes(op)) {
      const target = idx + 1 + D;
      const notflag = (aux >>> 31) & 1;
      const tmp = this.alloc(1);
      const val = this.alloc(1);
      if (ins.op === OPID.JUMPXEQKNIL) this.setNil((tmp << 3) | 5);
      else if (ins.op === OPID.JUMPXEQKB) this.setBool((tmp << 3) | 5, (aux & 1) !== 0);
      else this.loadConst((tmp << 3) | 5, f.consts[aux & 0xffffff]);
      this.cmpEq((val << 3) | 5, X(A), (tmp << 3) | 5);
      this.branch((val << 3) | 5, notflag === 0, target);
    } else if (op === "ADD") this.add(X(A), X(B), X(C));
    else if (op === "SUB") this.sub(X(A), X(B), X(C));
    else if (op === "MUL") this.mul(X(A), X(B), X(C));
    else if (op === "DIV") this.div(X(A), X(B), X(C));
    else if (op === "MOD") this.mod(X(A), X(B), X(C));
    else if (op === "POW") this.mathBinop(X(A), X(B), X(C), "pow");
    else if (op === "IDIV") this.mathFloorDiv(X(A), X(B), X(C));
    else if (["ADDK", "SUBK", "MULK", "DIVK", "MODK", "POWK"].includes(op)) {
      const kreg = this.alloc(1);
      this.loadConst(kreg, f.consts[C]);
      const b = op.slice(0, -1);
      if (b === "ADD") this.add(X(A), X(B), kreg);
      else if (b === "SUB") this.sub(X(A), X(B), kreg);
      else if (b === "MUL") this.mul(X(A), X(B), kreg);
      else if (b === "DIV") this.div(X(A), X(B), kreg);
      else if (b === "MOD") this.mod(X(A), X(B), kreg);
      else this.mathBinop(X(A), X(B), kreg, "pow");
    } else if (op === "SUBRK") {
      const k = this.alloc(1);
      this.loadConst(k, f.consts[B]);
      this.sub(X(A), k, X(C));
    } else if (op === "DIVRK") {
      const k = this.alloc(1);
      this.loadConst(k, f.consts[B]);
      this.div(X(A), k, X(C));
    } else if (op === "IDIVK") {
      const k = this.alloc(1);
      this.loadConst(k, f.consts[C]);
      this.mathFloorDiv(X(A), X(B), k);
    } else if (op === "AND" || op === "OR") {
      this._andor(X(A), X(B), X(C), op.toLowerCase());
    } else if (op === "ANDK" || op === "ORK") {
      const k = this.alloc(1);
      this.loadConst(k, f.consts[C]);
      this._andor(X(A), X(B), k, op === "ANDK" ? "and" : "or");
    } else if (op === "CONCAT") {
      const dest = X(A);
      const needTmp = B <= A && A <= C;
      const use = needTmp ? (this.alloc(1) << 3) | 5 : dest;
      this.emit(104, X(C), use, 5);
      for (let r = C - 1; r >= B; r--) this.emit(8, X(r), use, use);
      if (needTmp) this.emit(104, use, dest, 5);
    } else if (op === "NOT") this.emit(133, 5, X(B), X(A));
    else if (op === "MINUS") this.neg(X(A), X(B));
    else if (op === "LENGTH") this.length(X(A), X(B));
    else if (op === "NEWCLOSURE") this.emit(50, X(A), this.pmap.get(f.children[D]));
    else if (op === "DUPCLOSURE") this.emit(50, X(A), this.pmap.get(f.consts[D].value));
    else if (op === "GETVARARGS") {
      if (B === 0) this.emit(94, 5, 5, X(A));
      else this.emit(57, 5, lit(B - 1), X(A));
    } else if (op === "FORNPREP") {
      const limit = X(A);
      const step = X(A + 1);
      const vdx = X(A + 2);
      const tmp = (this.alloc(1) << 3) | 5;
      const zero = (this.alloc(1) << 3) | 5;
      const pos = this.ulabel("fpos");
      const done = this.ulabel("fdone");
      const target = idx + 1 + D;
      this.loadConst(zero, { kind: "num", value: 0 });
      this.cmpGt(tmp, step, zero);
      this.branch(tmp, true, null, pos);
      this.cmpLe(tmp, limit, vdx);
      this.branch(tmp, true, null, done);
      this.jumpWord(target);
      this.mark(pos);
      this.cmpLe(tmp, vdx, limit);
      this.branch(tmp, true, null, done);
      this.jumpWord(target);
      this.mark(done);
    } else if (op === "FORNLOOP") {
      const limit = X(A);
      const step = X(A + 1);
      const vdx = X(A + 2);
      const tmp = (this.alloc(1) << 3) | 5;
      const zero = (this.alloc(1) << 3) | 5;
      const pos = this.ulabel("lpos");
      const done = this.ulabel("ldone");
      const target = idx + 1 + D;
      this.loadConst(zero, { kind: "num", value: 0 });
      this.add(vdx, vdx, step);
      this.cmpGt(tmp, step, zero);
      this.branch(tmp, true, null, pos);
      this.cmpLe(tmp, limit, vdx);
      this.branch(tmp, true, target);
      this.jumpVm(done);
      this.mark(pos);
      this.cmpLe(tmp, vdx, limit);
      this.branch(tmp, true, target);
      this.mark(done);
    } else if (op.startsWith("FORGPREP")) {
      const gen = X(A);
      const state = X(A + 1);
      const ctrl = X(A + 2);
      const ok = this.ulabel("gok");
      const tmp = (this.alloc(1) << 3) | 5;
      const ftype = this.alloc(2);
      const fstr = (this.alloc(1) << 3) | 5;
      this.getglobal((ftype << 3) | 5, "type");
      this.emit(104, gen, ((ftype + 1) << 3) | 5, 5);
      this.call((ftype << 3) | 5, lit(2), lit(2));
      this.emit(37, this.b.kStr("function"), 5, fstr);
      this.cmpEq(tmp, (ftype << 3) | 5, fstr);
      this.branch(tmp, true, null, ok);
      this.emit(104, gen, state, 5);
      this.emit(115, gen, this.b.kStr("next"), 5);
      this.setNil(ctrl);
      this.mark(ok);
      this.jumpWord(idx + 1 + D);
    } else if (op === "FORGLOOP") {
      const nvars = aux & 0xff;
      const gen = X(A);
      const state = X(A + 1);
      const ctrl = X(A + 2);
      const base = this.alloc(3 + nvars);
      this.emit(104, gen, (base << 3) | 5, 5);
      this.emit(104, state, ((base + 1) << 3) | 5, 5);
      this.emit(104, ctrl, ((base + 2) << 3) | 5, 5);
      this.call((base << 3) | 5, lit(3), lit(nvars + 1));
      const nilr = (this.alloc(1) << 3) | 5;
      this.setNil(nilr);
      this.jmpWord(89, 4, idx + 2, nilr, (base << 3) | 5, 0);
      this.emit(104, (base << 3) | 5, ctrl, 5);
      for (let j = 0; j < nvars; j++) this.emit(104, ((base + j) << 3) | 5, X(A + 3 + j), 5);
      this.jumpWord(idx + 1 + D);
    } else {
      throw new Error(`unhandled Luau op ${op} in func ${f.idx}`);
    }
  }
  _andor(dest, a, b, kind) {
    const els = this.ulabel("aoe");
    const end = this.ulabel("aox");
    this.branch(a, kind !== "and", null, els);
    this.emit(104, b, dest, 5);
    this.jumpVm(end);
    this.mark(els);
    this.emit(104, a, dest, 5);
    this.mark(end);
  }
}

export function compileBytes(data, builder) {
  const parsed = BC.parse(data);
  const { funcs, main: mainIdx } = parsed;
  const pmap = new Map();
  const caps = new Map();
  const urepr = new Map();
  const compiled = new Map();

  function scanCaptures(f) {
    let i = 0;
    while (i < f.insns.length) {
      const ins = f.insns[i];
      if (ins.op === OPID.NEWCLOSURE || ins.op === OPID.DUPCLOSURE) {
        const child = ins.op === OPID.NEWCLOSURE ? f.children[ins.D] : f.consts[ins.D].value;
        const clist = [];
        let j = i + 1;
        while (j < f.insns.length && f.insns[j].op === OPID.CAPTURE) clist.push(f.insns[j++]);
        if (!caps.has(child)) caps.set(child, clist);
        const par = urepr.get(f.idx) || [];
        urepr.set(
          child,
          clist.map((c) => (c.A === 0 ? "raw" : c.A === 1 ? "cell" : par[c.B] || "cell"))
        );
        scanCaptures(funcs[child]);
        i = j;
      } else i++;
    }
  }
  function capWords(ci) {
    return (caps.get(ci) || []).map((c) => {
      const d = c.A === 0 ? 1 : c.A === 1 ? 0 : 2;
      return c.A === 2 ? (c.B << 2) | d : ((c.B + 1) << 2) | d;
    });
  }
  function compileFunc(f) {
    if (compiled.has(f.idx)) return compiled.get(f.idx);
    for (const ci of f.children) compileFunc(funcs[ci]);
    const em = new Emitter(builder, f, funcs, pmap, urepr.get(f.idx) || []);
    const [instrs, regs] = em.translate();
    compiled.set(f.idx, instrs);
    if (f.main) {
      builder.instrs = instrs;
      builder.regs = Math.max(23, regs);
    } else {
      pmap.set(f.idx, builder.proto(builder.addProto(instrs, capWords(f.idx), regs)));
    }
    return instrs;
  }
  scanCaptures(funcs[mainIdx]);
  compileFunc(funcs[mainIdx]);
  return { bytes: builder.bytes(), builder, parsed };
}

function unquoteLuaString(text) {
  if (text.startsWith("[")) {
    const lo = matchLongOpenAt(text, 0);
    if (!lo) return text;
    const close = "]" + lo.eq + "]";
    let inner = text.slice(lo.contentStart, text.length - close.length);
    if (inner.startsWith("\r\n")) inner = inner.slice(2);
    else if (inner.startsWith("\n") || inner.startsWith("\r")) inner = inner.slice(1);
    return inner;
  }
  const inner = text.slice(1, -1);
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "\\" && i + 1 < inner.length) {
      const c = inner[++i];
      if (c === "n") out += "\n";
      else if (c === "r") out += "\r";
      else if (c === "t") out += "\t";
      else if (c === "a") out += "\x07";
      else if (c === "b") out += "\b";
      else if (c === "f") out += "\f";
      else if (c === "v") out += "\v";
      else if (c === "\\" || c === '"' || c === "'") out += c;
      else if (c === "\n") out += "\n";
      else if (c === "x" && i + 2 < inner.length) {
        out += String.fromCharCode(parseInt(inner.slice(i + 1, i + 3), 16));
        i += 2;
      } else if (isDigit(c)) {
        let digits = c;
        while (digits.length < 3 && i + 1 < inner.length && isDigit(inner[i + 1])) digits += inner[++i];
        out += String.fromCharCode(parseInt(digits, 10) & 255);
      } else out += c;
    } else out += inner[i];
  }
  return out;
}

function parseLuaNumber(text) {
  const clean = text.replace(/_/g, "");
  if (clean.startsWith("0b") || clean.startsWith("0B")) return parseInt(clean.slice(2), 2);
  return Number(clean);
}

function isCallExpr(e) {
  if (!e || e.kind !== "suffix" || !e.suffixes.length) return false;
  const last = e.suffixes[e.suffixes.length - 1];
  return last.kind === "call" || last.kind === "method";
}

export function compileSourceDirect(src, builder) {
  const toks = CFF._internals.tokenize(src);
  const chunk = new CFF._internals.Parser(toks).parseChunk();

  function compileFunc(funcNode, parentCtx, isMain) {
    const ctx = {
      parent: parentCtx,
      ins: [],
      scopes: [new Map()],
      nextReg: 0,
      maxReg: 0,
      upvals: [],
      upMap: new Map(),
      breaks: [],
      conts: [],
    };
    const allocReg = () => {
      const r = ctx.nextReg++;
      if (ctx.nextReg > ctx.maxReg) ctx.maxReg = ctx.nextReg;
      return r;
    };
    const emit = (op, w1 = 5, w2 = 5, w4 = 5) => {
      ctx.ins.push([w1, w2, op, w4]);
      return ctx.ins.length;
    };
    const pc = () => ctx.ins.length + 1;
    const patch = (idx, slot, target) => {
      ctx.ins[idx - 1] = encodeJump(ctx.ins[idx - 1], slot, target, idx);
    };
    const pushScope = () => ctx.scopes.push(new Map());
    const popScope = () => ctx.scopes.pop();
    const declareLocal = (name) => {
      const r = allocReg();
      ctx.scopes[ctx.scopes.length - 1].set(name, r);
      return r;
    };
    const findLocalIn = (c, name) => {
      for (let i = c.scopes.length - 1; i >= 0; i--) {
        if (c.scopes[i].has(name)) return c.scopes[i].get(name);
      }
      return -1;
    };
    const resolveVar = (c, name) => {
      const local = findLocalIn(c, name);
      if (local >= 0) return { kind: "local", reg: local };
      if (!c.parent) return { kind: "global", name };
      if (c.upMap.has(name)) return { kind: "upval", idx: c.upMap.get(name) };
      const par = resolveVar(c.parent, name);
      if (par.kind === "global") return par;
      const idx = c.upvals.length;
      if (par.kind === "local") c.upvals.push(((par.reg + 1) << 2) | 0);
      else c.upvals.push((par.idx << 2) | 2);
      c.upMap.set(name, idx);
      return { kind: "upval", idx };
    };
    const emitLoadNum = (dst, num) => {
      if (Number.isInteger(num) && Math.abs(num) < 2 ** 52) {
        emit(37, builder.kNum(num), 5, X(dst));
      } else {
        const saved = ctx.nextReg;
        const f = allocReg();
        const rtmp = allocReg();
        emit(115, X(f), builder.kStr("tonumber"), 5);
        emit(37, builder.kStr(String(num)), 5, X(rtmp));
        emit(82, lit(2), X(f), lit(2));
        if (f !== dst) emit(104, X(f), X(dst), 5);
        ctx.nextReg = saved;
      }
    };
    const emitBool = (dst, val) => {
      const c0 = builder.kNum(0);
      emit(31, c0, c0, X(dst));
      if (!val) emit(133, 5, X(dst), X(dst));
    };
    const emitGetVar = (name, dst) => {
      const v = resolveVar(ctx, name);
      if (v.kind === "local") {
        if (v.reg !== dst) emit(104, X(v.reg), X(dst), 5);
      } else if (v.kind === "upval") emit(129, 5, X(dst), lit(v.idx));
      else emit(115, X(dst), builder.kStr(v.name), 5);
    };
    const emitSetVar = (name, srcReg) => {
      const v = resolveVar(ctx, name);
      if (v.kind === "local") {
        if (v.reg !== srcReg) emit(104, X(srcReg), X(v.reg), 5);
      } else if (v.kind === "upval") emit(79, lit(v.idx), X(srcReg), 5);
      else {
        const g = allocReg();
        emit(115, X(g), builder.kStr("getfenv"), 5);
        emit(82, lit(1), X(g), lit(2));
        emit(132, X(g), X(srcReg), builder.kStr(v.name));
        ctx.nextReg--;
      }
    };

    // Emit a call expression capturing `nResults` contiguous return values starting at `baseReg`
    const compileMultiCall = (expr, baseReg, nResults) => {
      const saved = ctx.nextReg;
      const last = expr.suffixes[expr.suffixes.length - 1];
      const prefix = expr.suffixes.slice(0, -1);
      if (prefix.length === 0) compileExpr(expr.base, baseReg);
      else compileExpr({ kind: "suffix", base: expr.base, suffixes: prefix }, baseReg);
      if (last.kind === "call") {
        ctx.nextReg = baseReg + 1;
        for (const a of last.args) compileExpr(a, allocReg());
        emit(82, lit(last.args.length + 1), X(baseReg), lit(nResults + 1));
      } else {
        emit(126, builder.kStr(last.name), X(baseReg), X(baseReg));
        ctx.nextReg = baseReg + 2;
        for (const a of last.args) compileExpr(a, allocReg());
        emit(82, lit(last.args.length + 2), X(baseReg), lit(nResults + 1));
      }
      ctx.nextReg = Math.max(saved, baseReg + nResults);
    };

    const compileExpr = (e, dst) => {
      const saved = ctx.nextReg;
      const need = dst !== undefined ? dst : allocReg();
      switch (e.kind) {
        case "literal":
          if (e.text === "nil") emit(102, X(need));
          else if (e.text === "true") emitBool(need, true);
          else if (e.text === "false") emitBool(need, false);
          else if (e.text.startsWith("'") || e.text.startsWith('"') || e.text.startsWith("[")) {
            emit(37, builder.kStr(unquoteLuaString(e.text)), 5, X(need));
          } else {
            emitLoadNum(need, parseLuaNumber(e.text));
          }
          break;
        case "interp": {
          const parts = CFF._internals.splitInterp(e.text);
          if (parts.length === 0) {
            emit(37, builder.kStr(""), 5, X(need));
            break;
          }
          const partRegs = [];
          for (const p of parts) {
            const pr = allocReg();
            if (p.kind === "raw") {
              emit(37, builder.kStr(p.text.replace(/\\(.)/g, "$1")), 5, X(pr));
            } else {
              // Convert interpolated expression via tostring(...)
              const f = pr;
              const argR = allocReg();
              emit(115, X(f), builder.kStr("tostring"), 5);
              compileExpr(p.node, argR);
              emit(82, lit(2), X(f), lit(2));
              ctx.nextReg = f + 1;
            }
            partRegs.push(pr);
          }
          let acc = partRegs[0];
          for (let i = 1; i < partRegs.length; i++) {
            emit(8, X(acc), X(partRegs[i]), X(acc));
          }
          if (acc !== need) emit(104, X(acc), X(need), 5);
          ctx.nextReg = saved > need ? saved : need + 1;
          break;
        }
        case "name":
          emitGetVar(e.name, need);
          break;
        case "paren":
          compileExpr(e.expr, need);
          break;
        case "vararg":
          emit(57, 5, lit(1), X(need));
          break;
        case "unary": {
          const t = compileExpr(e.expr, need);
          if (e.op === "not") emit(133, 5, X(t), X(need));
          else if (e.op === "-") emit(40, X(need), X(t));
          else if (e.op === "#") emit(141, X(need), X(t));
          else throw new Error(`Unsupported unary op: ${e.op}`);
          break;
        }
        case "binary": {
          if (e.op === "and" || e.op === "or") {
            compileExpr(e.left, need);
            const jmp = e.op === "and" ? emit(17, 0, 5, X(need)) : emit(151, X(need), 5, 0);
            compileExpr(e.right, need);
            patch(jmp, e.op === "and" ? 1 : 4, pc());
            break;
          }
          const a = allocReg();
          compileExpr(e.left, a);
          const b = allocReg();
          compileExpr(e.right, b);
          switch (e.op) {
            case "+": emit(68, X(b), X(a), X(need)); break;
            case "-": emit(90, X(b), X(need), X(a)); break;
            case "*": emit(88, X(need), X(b), X(a)); break;
            case "/": emit(138, X(b), X(need), X(a)); break;
            case "%": emit(92, X(a), X(need), X(b)); break;
            case "//": {
              const f = allocReg();
              allocReg();
              emit(115, X(f), builder.kStr("math"), 5);
              emit(121, X(f), builder.kStr("floor"), X(f));
              emit(138, X(b), X(f + 1), X(a));
              emit(82, lit(2), X(f), lit(2));
              emit(104, X(f), X(need), 5);
              break;
            }
            case "^": {
              const f = allocReg();
              allocReg();
              allocReg();
              emit(115, X(f), builder.kStr("math"), 5);
              emit(121, X(f), builder.kStr("pow"), X(f));
              emit(104, X(a), X(f + 1), 5);
              emit(104, X(b), X(f + 2), 5);
              emit(82, lit(3), X(f), lit(2));
              emit(104, X(f), X(need), 5);
              break;
            }
            case "..": emit(8, X(a), X(b), X(need)); break;
            case "==": emit(4, X(need), X(a), X(b)); break;
            case "~=": emit(4, X(need), X(a), X(b)); emit(133, 5, X(need), X(need)); break;
            case "<": emit(48, X(a), X(b), X(need)); break;
            case "<=": emit(122, X(a), X(b), X(need)); break;
            case ">": emit(48, X(b), X(a), X(need)); break;
            case ">=": emit(122, X(b), X(a), X(need)); break;
            default: throw new Error(`Unsupported binary op: ${e.op}`);
          }
          ctx.nextReg = saved > need ? saved : need + 1;
          break;
        }
        case "table": {
          emit(145, 5, 5, X(need));
          let arrIdx = 1;
          for (const f of e.fields) {
            const kr = allocReg();
            const vr = allocReg();
            if (f.kind === "array") {
              emitLoadNum(kr, arrIdx++);
              compileExpr(f.value, vr);
            } else if (f.kind === "named") {
              emit(37, builder.kStr(f.name), 5, X(kr));
              compileExpr(f.value, vr);
            } else {
              compileExpr(f.key, kr);
              compileExpr(f.value, vr);
            }
            emit(53, X(need), X(kr), X(vr));
            ctx.nextReg -= 2;
          }
          break;
        }
        case "function": {
          const pWord = compileFunc(e.func, ctx, false);
          emit(50, X(need), pWord);
          break;
        }
        case "suffix": {
          const cur = allocReg();
          compileExpr(e.base, cur);
          for (const s of e.suffixes) {
            if (s.kind === "field") {
              emit(121, X(cur), builder.kStr(s.name), X(cur));
            } else if (s.kind === "index") {
              const kr = allocReg();
              compileExpr(s.expr, kr);
              emit(23, X(kr), X(cur), X(cur));
              ctx.nextReg--;
            } else if (s.kind === "assert") {
              // erased at runtime
            } else if (s.kind === "call") {
              const base = cur;
              ctx.nextReg = base + 1;
              for (const a of s.args) compileExpr(a, allocReg());
              emit(82, lit(s.args.length + 1), X(base), lit(2));
            } else if (s.kind === "method") {
              const base = cur;
              emit(126, builder.kStr(s.name), X(base), X(base));
              ctx.nextReg = base + 2;
              for (const a of s.args) compileExpr(a, allocReg());
              emit(82, lit(s.args.length + 2), X(base), lit(2));
            }
          }
          if (cur !== need) emit(104, X(cur), X(need), 5);
          ctx.nextReg = saved > need ? saved : need + 1;
          break;
        }
        case "ifexpr": {
          const endJmps = [];
          for (const cl of e.clauses) {
            const cr = allocReg();
            compileExpr(cl.cond, cr);
            const jf = emit(17, 0, 5, X(cr));
            ctx.nextReg--;
            compileExpr(cl.value, need);
            endJmps.push(emit(105, 0, 5, 5));
            patch(jf, 1, pc());
          }
          compileExpr(e.else_, need);
          for (const j of endJmps) patch(j, 1, pc());
          break;
        }
        default:
          throw new Error(`AST node requires source container mode: ${e.kind}`);
      }
      if (dst !== undefined) ctx.nextReg = saved;
      return need;
    };

    const compileCallDiscard = (expr) => {
      if (isCallExpr(expr)) {
        const saved = ctx.nextReg;
        const base = allocReg();
        compileMultiCall(expr, base, 0);
        ctx.nextReg = saved;
        return;
      }
      const saved = ctx.nextReg;
      compileExpr(expr, allocReg());
      ctx.nextReg = saved;
    };

    const compileAssignLhs = (target, srcReg) => {
      if (target.kind === "name") {
        emitSetVar(target.name, srcReg);
        return;
      }
      if (target.kind === "suffix" && target.suffixes.length > 0) {
        const last = target.suffixes[target.suffixes.length - 1];
        const saved = ctx.nextReg;
        const obj = allocReg();
        const pre = target.suffixes.slice(0, -1);
        if (pre.length === 0) compileExpr(target.base, obj);
        else compileExpr({ kind: "suffix", base: target.base, suffixes: pre }, obj);
        if (last.kind === "field") emit(132, X(obj), X(srcReg), builder.kStr(last.name));
        else if (last.kind === "index") {
          const kr = allocReg();
          compileExpr(last.expr, kr);
          emit(53, X(obj), X(kr), X(srcReg));
        } else throw new Error("Unsupported assignment target");
        ctx.nextReg = saved;
        return;
      }
      throw new Error(`Invalid assignment LHS: ${target.kind}`);
    };

    const compileBlock = (block) => {
      pushScope();
      for (const s of block.stmts) compileStmt(s);
      popScope();
    };

    const compileStmt = (s) => {
      switch (s.kind) {
        case "typealias":
        case "raw":
          break;
        case "do":
          compileBlock(s.block);
          break;
        case "call":
          compileCallDiscard(s.expr);
          break;
        case "local": {
          const n = s.names.length;
          if (s.exprs.length === 1 && n > 1 && isCallExpr(s.exprs[0])) {
            const base = ctx.nextReg;
            for (let i = 0; i < n; i++) allocReg();
            compileMultiCall(s.exprs[0], base, n);
            for (let i = 0; i < n; i++) {
              ctx.scopes[ctx.scopes.length - 1].set(s.names[i].name, base + i);
            }
          } else {
            const temps = [];
            for (let i = 0; i < n; i++) {
              const tr = allocReg();
              if (i < s.exprs.length) compileExpr(s.exprs[i], tr);
              else emit(102, X(tr));
              temps.push(tr);
            }
            for (let i = 0; i < n; i++) {
              ctx.scopes[ctx.scopes.length - 1].set(s.names[i].name, temps[i]);
            }
          }
          break;
        }
        case "localfunc": {
          const r = declareLocal(s.name);
          emit(50, X(r), compileFunc(s.func, ctx, false));
          break;
        }
        case "funcdecl": {
          const pWord = compileFunc(s.func, ctx, false);
          const saved = ctx.nextReg;
          const fr = allocReg();
          emit(50, X(fr), pWord);
          if (s.target.fields.length === 0 && !s.target.method) {
            emitSetVar(s.target.base, fr);
          } else {
            const obj = allocReg();
            emitGetVar(s.target.base, obj);
            for (let i = 0; i < s.target.fields.length - 1; i++) {
              emit(121, X(obj), builder.kStr(s.target.fields[i]), X(obj));
            }
            const key = s.target.method || s.target.fields[s.target.fields.length - 1];
            if (s.target.method && s.target.fields.length > 0) {
              emit(121, X(obj), builder.kStr(s.target.fields[s.target.fields.length - 1]), X(obj));
            }
            emit(132, X(obj), X(fr), builder.kStr(key));
          }
          ctx.nextReg = saved;
          break;
        }
        case "assign": {
          const saved = ctx.nextReg;
          if (s.op === "=") {
            const n = s.lhs.length;
            if (s.rhs.length === 1 && n > 1 && isCallExpr(s.rhs[0])) {
              const base = ctx.nextReg;
              for (let i = 0; i < n; i++) allocReg();
              compileMultiCall(s.rhs[0], base, n);
              for (let i = 0; i < n; i++) compileAssignLhs(s.lhs[i], base + i);
            } else {
              const tmps = [];
              for (let i = 0; i < n; i++) {
                const tr = allocReg();
                if (i < s.rhs.length) compileExpr(s.rhs[i], tr);
                else emit(102, X(tr));
                tmps.push(tr);
              }
              for (let i = 0; i < n; i++) compileAssignLhs(s.lhs[i], tmps[i]);
            }
          } else {
            const binOp = s.op.slice(0, -1);
            const rhsExpr = { kind: "binary", op: binOp, left: s.lhs[0], right: s.rhs[0] };
            const tr = allocReg();
            compileExpr(rhsExpr, tr);
            compileAssignLhs(s.lhs[0], tr);
          }
          ctx.nextReg = saved;
          break;
        }
        case "if": {
          const endJmps = [];
          for (const cl of s.clauses) {
            const saved = ctx.nextReg;
            const cr = allocReg();
            compileExpr(cl.cond, cr);
            const jf = emit(17, 0, 5, X(cr));
            ctx.nextReg = saved;
            compileBlock(cl.block);
            endJmps.push(emit(105, 0, 5, 5));
            patch(jf, 1, pc());
          }
          if (s.else_) compileBlock(s.else_);
          for (const j of endJmps) patch(j, 1, pc());
          break;
        }
        case "while": {
          const topPc = pc();
          const bSave = ctx.breaks;
          const cSave = ctx.conts;
          ctx.breaks = [];
          ctx.conts = [];
          const saved = ctx.nextReg;
          const cr = allocReg();
          compileExpr(s.cond, cr);
          const jf = emit(17, 0, 5, X(cr));
          ctx.nextReg = saved;
          compileBlock(s.block);
          patch(emit(105, 0, 5, 5), 1, topPc);
          const endPc = pc();
          patch(jf, 1, endPc);
          for (const b of ctx.breaks) patch(b, 1, endPc);
          for (const c of ctx.conts) patch(c, 1, topPc);
          ctx.breaks = bSave;
          ctx.conts = cSave;
          break;
        }
        case "repeat": {
          const topPc = pc();
          const bSave = ctx.breaks;
          const cSave = ctx.conts;
          ctx.breaks = [];
          ctx.conts = [];
          pushScope();
          for (const st of s.block.stmts) compileStmt(st);
          const contPc = pc();
          const cr = allocReg();
          compileExpr(s.cond, cr);
          const jt = emit(17, 0, 5, X(cr));
          patch(jt, 1, topPc);
          popScope();
          const endPc = pc();
          for (const b of ctx.breaks) patch(b, 1, endPc);
          for (const c of ctx.conts) patch(c, 1, contPc);
          ctx.breaks = bSave;
          ctx.conts = cSave;
          break;
        }
        case "fornum": {
          const saved = ctx.nextReg;
          const vReg = allocReg();
          const limReg = allocReg();
          const stepReg = allocReg();
          const zeroReg = allocReg();
          const tmpReg = allocReg();
          compileExpr(s.start, vReg);
          compileExpr(s.stop, limReg);
          if (s.step) compileExpr(s.step, stepReg);
          else emitLoadNum(stepReg, 1);
          emitLoadNum(zeroReg, 0);
          const bSave = ctx.breaks;
          const cSave = ctx.conts;
          ctx.breaks = [];
          ctx.conts = [];
          const loopPc = pc();
          emit(48, X(zeroReg), X(stepReg), X(tmpReg));
          const jPos = emit(151, X(tmpReg), 5, 0);
          emit(122, X(limReg), X(vReg), X(tmpReg));
          const jNegOk = emit(105, 0, 5, 5);
          patch(jPos, 4, pc());
          emit(122, X(vReg), X(limReg), X(tmpReg));
          patch(jNegOk, 1, pc());
          const jExit = emit(17, 0, 5, X(tmpReg));
          pushScope();
          ctx.scopes[ctx.scopes.length - 1].set(s.var.name, vReg);
          compileBlock(s.block);
          popScope();
          const contPc = pc();
          emit(68, X(stepReg), X(vReg), X(vReg));
          patch(emit(105, 0, 5, 5), 1, loopPc);
          const endPc = pc();
          patch(jExit, 1, endPc);
          for (const b of ctx.breaks) patch(b, 1, endPc);
          for (const c of ctx.conts) patch(c, 1, contPc);
          ctx.breaks = bSave;
          ctx.conts = cSave;
          ctx.nextReg = saved;
          break;
        }
        case "forin": {
          const saved = ctx.nextReg;
          const genR = allocReg();
          const stR = allocReg();
          const ctlR = allocReg();
          // Capture all 3 iterator triple values when given a single call (e.g. pairs(t), ipairs(t))
          if (s.exprs.length === 1 && isCallExpr(s.exprs[0])) {
            compileMultiCall(s.exprs[0], genR, 3);
          } else {
            if (s.exprs[0]) compileExpr(s.exprs[0], genR);
            else emit(102, X(genR));
            if (s.exprs[1]) compileExpr(s.exprs[1], stR);
            else emit(102, X(stR));
            if (s.exprs[2]) compileExpr(s.exprs[2], ctlR);
            else emit(102, X(ctlR));
          }
          const tR = allocReg();
          allocReg();
          const sR = allocReg();
          emit(115, X(tR), builder.kStr("type"), 5);
          emit(104, X(genR), X(tR + 1), 5);
          emit(82, lit(2), X(tR), lit(2));
          emit(37, builder.kStr("function"), 5, X(sR));
          emit(4, X(tR), X(tR), X(sR));
          const jOk = emit(151, X(tR), 5, 0);
          emit(104, X(genR), X(stR), 5);
          emit(115, X(genR), builder.kStr("next"), 5);
          emit(102, X(ctlR));
          patch(jOk, 4, pc());
          const nvars = s.vars.length;
          const bSave = ctx.breaks;
          const cSave = ctx.conts;
          ctx.breaks = [];
          ctx.conts = [];
          const loopPc = pc();
          const callBase = allocReg();
          for (let i = 1; i < Math.max(3, nvars); i++) allocReg();
          emit(104, X(genR), X(callBase), 5);
          emit(104, X(stR), X(callBase + 1), 5);
          emit(104, X(ctlR), X(callBase + 2), 5);
          emit(82, lit(3), X(callBase), lit(nvars + 1));
          const nilR = allocReg();
          emit(102, X(nilR));
          const jDone = emit(89, X(nilR), X(callBase), 0);
          emit(104, X(callBase), X(ctlR), 5);
          pushScope();
          for (let i = 0; i < nvars; i++) ctx.scopes[ctx.scopes.length - 1].set(s.vars[i].name, callBase + i);
          compileBlock(s.block);
          popScope();
          patch(emit(105, 0, 5, 5), 1, loopPc);
          const endPc = pc();
          patch(jDone, 4, endPc);
          for (const b of ctx.breaks) patch(b, 1, endPc);
          for (const c of ctx.conts) patch(c, 1, loopPc);
          ctx.breaks = bSave;
          ctx.conts = cSave;
          ctx.nextReg = saved;
          break;
        }
        case "break":
          ctx.breaks.push(emit(105, 0, 5, 5));
          break;
        case "continue":
          ctx.conts.push(emit(105, 0, 5, 5));
          break;
        case "return": {
          if (s.exprs.length === 0) emit(110);
          else if (s.exprs.length === 1) {
            const r = allocReg();
            compileExpr(s.exprs[0], r);
            emit(62, 5, X(r), 5);
          } else {
            const start = ctx.nextReg;
            for (const e of s.exprs) {
              const r = allocReg();
              compileExpr(e, r);
            }
            emit(67, X(ctx.nextReg - 1), 5, 5);
            emit(2);
            emit(21, 5, 5, X(start));
          }
          break;
        }
        default:
          throw new Error(`Unsupported stmt in direct compiler: ${s.kind}`);
      }
    };

    const params = isMain ? [] : funcNode.params;
    for (const p of params) declareLocal(p.name);
    emit(91, 5, 5, lit(params.length));
    compileBlock(isMain ? funcNode : funcNode.body);
    emit(110);

    const regs = Math.max(isMain ? 23 : 8, ctx.maxReg + 6);
    if (isMain) {
      builder.instrs = ctx.ins;
      builder.regs = regs;
      return 0;
    }
    return builder.proto(builder.addProto(ctx.ins, ctx.upvals, regs));
  }

  compileFunc(chunk, null, true);
  return { bytes: builder.bytes(), builder, mode: "register-vm" };
}

export function compileSourceBox(src, builder) {
  builder.instrs = [
    [5, 5, 91, lit(0)],
    [builder.kStr(src), 5, 200, 5],
    [5, 5, 110, 5],
  ];
  builder.regs = 23;
  return { bytes: builder.bytes(), builder, mode: "source-container" };
}

export const CompilerMod = { X, lit, encodeJump, compileBytes, compileSourceDirect, compileSourceBox };
export default CompilerMod;
