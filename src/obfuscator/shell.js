// Pure-JS port of shell.lua + assemble.lua.
// Always emits a polymorphic `return setmetatable({...}, {...})(...)` entrypoint at byte 0.
import { CFF } from "./cff.js";
import { Pack } from "./pack.js";
import {
  KEYWORDS,
  LETTERS,
  longLiteral,
  rngHex,
  rngInt,
  rngNewBig,
  rngRange,
  sha256Hex,
  shuffle,
} from "./utils.js";

function renderExpr(e) {
  switch (e.kind) {
    case "name": return e.name;
    case "literal":
    case "vararg": return e.text;
    case "binary": return `(${renderExpr(e.left)} ${e.op} ${renderExpr(e.right)})`;
    case "unary": return `(${e.op}${e.op === "not" ? " " : ""}${renderExpr(e.expr)})`;
    case "paren": return `(${renderExpr(e.expr)})`;
    case "function": return `function(${renderParams(e.func)})${renderFuncRest(e.func)}`;
    case "table":
      return `{${e.fields
        .map((f) =>
          f.kind === "named"
            ? `${f.name}=${renderExpr(f.value)}`
            : f.kind === "indexed"
              ? `[${renderExpr(f.key)}]=${renderExpr(f.value)}`
              : renderExpr(f.value)
        )
        .join(",")}}`;
    case "suffix":
      return (
        renderExpr(e.base) +
        e.suffixes
          .map((s) =>
            s.kind === "field"
              ? "." + s.name
              : s.kind === "index"
                ? `[${renderExpr(s.expr)}]`
                : s.kind === "call"
                  ? `(${s.args.map(renderExpr).join(",")})`
                  : s.kind === "method"
                    ? `:${s.name}(${s.args.map(renderExpr).join(",")})`
                    : `::${s.typ}`
          )
          .join("")
      );
    case "ifexpr":
      return `(${e.clauses
        .map((c, i) => `${i === 0 ? "if " : "elseif "}${renderExpr(c.cond)} then ${renderExpr(c.value)} `)
        .join("")}else ${renderExpr(e.else_)})`;
    default:
      throw new Error(`shell: cannot render expr ${e.kind}`);
  }
}

const renderParams = (fn) => {
  const p = fn.params.map((x) => x.name + (x.typ ? ":" + x.typ : ""));
  if (fn.vararg) p.push("..." + (fn.varargTyp ? ":" + fn.varargTyp : ""));
  return p.join(",");
};

const renderBlock = (b) => {
  const p = b.stmts.map(renderStmt).filter(Boolean);
  return p.length ? p.join(";") + ";" : "";
};

const renderFuncRest = (fn) => `${fn.rettype ? ":" + fn.rettype : ""} ${renderBlock(fn.body)} end`;

function renderStmt(s) {
  switch (s.kind) {
    case "local":
      return `local ${s.names.map((n) => n.name + (n.typ ? ":" + n.typ : "")).join(",")}${
        s.exprs.length ? "=" + s.exprs.map(renderExpr).join(",") : ""
      }`;
    case "localfunc":
      return `local function ${s.name}(${renderParams(s.func)})${renderFuncRest(s.func)}`;
    case "funcdecl":
      return `function ${s.target.base}${s.target.fields.map((f) => "." + f).join("")}${
        s.target.method ? ":" + s.target.method : ""
      }(${renderParams(s.func)})${renderFuncRest(s.func)}`;
    case "assign":
      return `${s.lhs.map(renderExpr).join(",")}${s.op}${s.rhs.map(renderExpr).join(",")}`;
    case "call":
      return renderExpr(s.expr);
    case "return":
      return s.exprs.length ? `return ${s.exprs.map(renderExpr).join(",")}` : "return";
    case "if":
      return (
        s.clauses
          .map((c, i) => `${i === 0 ? "if " : "elseif "}${renderExpr(c.cond)} then ${renderBlock(c.block)}`)
          .join(" ") +
        (s.else_ ? ` else ${renderBlock(s.else_)}` : "") +
        " end"
      );
    case "while":
      return `while ${renderExpr(s.cond)} do ${renderBlock(s.block)} end`;
    case "repeat":
      return `repeat ${renderBlock(s.block)} until ${renderExpr(s.cond)}`;
    case "do":
      return `do ${renderBlock(s.block)} end`;
    case "fornum":
      return `for ${s.var.name}=${renderExpr(s.start)},${renderExpr(s.stop)}${
        s.step ? "," + renderExpr(s.step) : ""
      } do ${renderBlock(s.block)} end`;
    case "forin":
      return `for ${s.vars.map((v) => v.name).join(",")} in ${s.exprs.map(renderExpr).join(",")} do ${renderBlock(
        s.block
      )} end`;
    case "break":
      return "break";
    case "continue":
      return "continue";
    case "raw":
    case "typealias":
      return s.raw;
    default:
      throw new Error(`shell: cannot render stmt ${s.kind}`);
  }
}

function newAlloc(rng, used) {
  return {
    rng,
    used,
    newName() {
      while (true) {
        const len = rngInt(rng, 3) + 1;
        let s = "";
        for (let i = 0; i < len; i++) s += LETTERS[rngInt(rng, LETTERS.length)];
        if (!used.has(s) && !KEYWORDS.has(s)) {
          used.add(s);
          return s;
        }
      }
    },
  };
}

export function splitTemplate(s) {
  const cfs = s.indexOf("CFS>");
  const start = Math.max(0, cfs >= 0 ? cfs - 10 : 0);
  const i1 = s.indexOf("[=[", start);
  if (i1 < 0) throw new Error("shell: blob1 open marker not found");
  const j1 = s.indexOf("]=]", i1);
  if (j1 < 0) throw new Error("shell: blob1 close marker not found");
  const i2 = s.indexOf("[=[", j1);
  if (i2 < 0) throw new Error("shell: blob2 open marker not found");
  const j2 = s.indexOf("]=]", i2);
  if (j2 < 0) throw new Error("shell: blob2 close marker not found");
  return [s.slice(0, i1), s.slice(j1 + 3, i2), s.slice(j2 + 3)];
}

function findLiteralIn(node, target, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.kind === "literal" && node.text === target) out.push(node);
  for (const v of Object.values(node)) {
    if (Array.isArray(v)) v.forEach((x) => findLiteralIn(x, target, out));
    else if (v && typeof v === "object") findLiteralIn(v, target, out);
  }
  return out;
}

function addDeadStmts(rng, block, count, tagbase) {
  let n = block.stmts.length;
  for (let i = 0; i < count; i++) {
    const kind = rngInt(rng, 4);
    let cond;
    if (kind === 0) {
      const a = rngRange(rng, 10000, 99999);
      const b = a + 1 + rngRange(rng, 1, 9999);
      cond = {
        kind: "binary",
        op: "==",
        left: { kind: "literal", text: String(a) },
        right: { kind: "literal", text: String(b) },
      };
    } else if (kind === 1) {
      const a = rngRange(rng, 100, 9000);
      const m = rngRange(rng, 3, 17);
      cond = {
        kind: "binary",
        op: "==",
        left: {
          kind: "paren",
          expr: {
            kind: "binary",
            op: "%",
            left: { kind: "literal", text: String(a) },
            right: { kind: "literal", text: String(m) },
          },
        },
        right: { kind: "literal", text: String((a % m) + 1) },
      };
    } else if (kind === 2) {
      const a = rngRange(rng, 50, 5000);
      cond = {
        kind: "binary",
        op: "<",
        left: {
          kind: "paren",
          expr: {
            kind: "binary",
            op: "*",
            left: { kind: "literal", text: String(a) },
            right: { kind: "literal", text: "2" },
          },
        },
        right: { kind: "literal", text: String(a) },
      };
    } else {
      const a = rngRange(rng, 50, 5000);
      const b = rngRange(rng, 50, 5000);
      cond = {
        kind: "binary",
        op: "<",
        left: {
          kind: "paren",
          expr: {
            kind: "binary",
            op: "+",
            left: { kind: "literal", text: String(a) },
            right: { kind: "literal", text: String(b) },
          },
        },
        right: { kind: "literal", text: String(a) },
      };
    }
    const lo = Math.min(1, Math.max(0, n - 1));
    const pos = rngRange(rng, lo, Math.max(lo, n - 1));
    block.stmts.splice(pos, 0, {
      kind: "if",
      clauses: [
        {
          cond,
          block: {
            kind: "block",
            stmts: [
              {
                kind: "local",
                names: [{ name: `__shell_dead_${tagbase}_${i}` }],
                exprs: [{ kind: "literal", text: String(rngRange(rng, 0, 999999)) }],
              },
            ],
          },
        },
      ],
    });
    n++;
  }
}

export function assemble(vmBytes, bcBytes, template, opts = {}) {
  const [before, middle, after] = splitTemplate(template);
  const P1 = "__Crustfuscate_SHELL_BLOB1_7f3a__";
  const P2 = "__Crustfuscate_SHELL_BLOB2_9c5e__";
  const synthetic = `${before}"${P1}"${middle}"${P2}"${after}`;
  const toks = CFF._internals.tokenize(synthetic);
  const used = new Set(KEYWORDS);
  for (const t of toks) if (t.kind === "name") used.add(t.text);

  const rng = rngNewBig(BigInt(Math.trunc(opts.seed ?? Date.now())) ^ 0x3c6ef372fe94f82bn);
  const block = new CFF._internals.Parser(toks).parseChunk();
  const top = block.stmts[0].exprs[0];
  const outer = top.base.expr.func;
  const st = outer.body.stmts;
  if (st.length < 14) throw new Error(`shell: expected 14 loader statements, got ${st.length}`);
  const [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14] = st;

  const pairs = s1.names.map((nm, i) => [nm, s1.exprs[i]]);
  const role = Object.fromEntries(pairs.map((p) => [p[0].name, p]));
  const bytePair = role.U;
  const tablePair = role.c;
  const ordered = shuffle(rng, pairs.slice());
  const nchunks = rngRange(rng, 1, 3);
  const sizes = [];
  let rem = ordered.length;
  for (let ci = 0; ci < nchunks; ci++) {
    if (ci === nchunks - 1) sizes.push(rem);
    else {
      const lo = ci === 0 ? 2 : 1;
      const hi = rem - (nchunks - 1 - ci);
      const take = rngRange(rng, lo, Math.max(lo, hi));
      sizes.push(take);
      rem -= take;
    }
  }
  for (const req of [bytePair, tablePair]) {
    const idx = ordered.indexOf(req);
    if (idx >= sizes[0]) {
      const other = req === bytePair ? tablePair : bytePair;
      const choices = [];
      for (let i = 0; i < sizes[0]; i++) if (ordered[i] !== other) choices.push(i);
      const sw = choices[rngInt(rng, choices.length)];
      [ordered[idx], ordered[sw]] = [ordered[sw], ordered[idx]];
    }
  }
  const chunks = [];
  let ptr = 0;
  for (const sz of sizes) {
    const slice = ordered.slice(ptr, ptr + sz);
    chunks.push({ kind: "local", names: slice.map((x) => x[0]), exprs: slice.map((x) => x[1]) });
    ptr += sz;
  }

  findLiteralIn(s4, "20624").forEach((l) => {
    l.text = String(rngRange(rng, 2, 90000));
  });
  findLiteralIn(s4, "20.0").forEach((l) => {
    l.text = `${rngRange(rng, 6, 40)}.0`;
  });
  try {
    const arg3 = s12.exprs[0].suffixes[0].args[2];
    if (arg3 && arg3.kind === "binary" && arg3.op === "..") {
      arg3.right.suffixes[0].args[1].text = String(rngRange(rng, 1, 4));
    }
  } catch {
    // optional s12 perturbation
  }

  const [postA, postB] = rngInt(rng, 2) === 0 ? [s11, s10] : [s10, s11];
  const setup = [chunks[0]];
  let packPlaced = false;
  const maybePack = () => {
    if (!packPlaced && rngInt(rng, 3) === 0) {
      setup.push(s3);
      packPlaced = true;
    }
  };
  maybePack();
  setup.push(s2);
  for (let i = 1; i < chunks.length; i++) {
    maybePack();
    setup.push(chunks[i]);
  }
  if (!packPlaced && rngInt(rng, 2) === 0) {
    setup.push(s3);
    packPlaced = true;
  }
  setup.push(s4);
  if (!packPlaced) setup.push(s3);

  // Canonical v3 manifest with real FIPS 180-4 SHA-256 digests on both encoded and decoded payloads
  const blob1 = Pack.makeBlob(vmBytes);
  const blob2 = Pack.makeBlob(bcBytes);
  const manifestVer = 3;
  const buildId = rngHex(rng, 16);
  const sha1 = sha256Hex(blob1);
  const sha2 = sha256Hex(blob2);
  const vmMaxOut = vmBytes.length;
  const bcMaxOut = bcBytes.length;
  const vmMaxOps = Math.max(256, (vmMaxOut + 64) * 4);
  const bcMaxOps = Math.max(256, (bcMaxOut + 64) * 4);
  const manifestStr = `${manifestVer}|${buildId}|${blob1.length}|${blob2.length}|${vmMaxOut}|${bcMaxOut}|${sha1}|${sha2}`;
  const shaManifest = sha256Hex(manifestStr);
  const shaVm = sha256Hex(vmBytes);
  const shaBc = sha256Hex(bcBytes);

  const manifest = {
    version: manifestVer,
    buildId,
    encodedVmLength: blob1.length,
    encodedContainerLength: blob2.length,
    maxOutVm: vmMaxOut,
    maxOutContainer: bcMaxOut,
    maxOpsVm: vmMaxOps,
    maxOpsContainer: bcMaxOps,
    sha256Blob1: sha1,
    sha256Blob2: sha2,
    sha256Manifest: shaManifest,
    sha256Vm: shaVm,
    sha256Container: shaBc,
  };

  const mkNumExpr = (val) => {
    const off = rngRange(rng, 17, 4096);
    return {
      kind: "paren",
      expr: {
        kind: "binary",
        op: "-",
        left: { kind: "literal", text: String(val + off) },
        right: { kind: "literal", text: String(off) },
      },
    };
  };

  const failStmt = (code) => ({
    kind: "call",
    expr: {
      kind: "suffix",
      base: { kind: "name", name: "error" },
      suffixes: [{ kind: "call", args: [{ kind: "literal", text: `"${code}"` }] }],
    },
  });

  const parseStmt = (luaCode) => new CFF._internals.Parser(CFF._internals.tokenize(luaCode)).parseChunk().stmts;

  // Validate ALL required globals up front and capture dedicated immutable aliases for SHA-256
  const primGuardStmts = parseStmt(
    `local __cf_ty,__cf_ts,__cf_pc,__cf_er,__cf_sf,__cf_ch,__cf_by,__cf_rp,__cf_cc,__cf_fl=type,tostring,pcall,error,string.format,U,B,T,P,M;` +
    `if __cf_ty(__cf_ty)~="function" or __cf_ty(__cf_ts)~="function" or __cf_ty(__cf_pc)~="function" or __cf_ty(__cf_er)~="function" or __cf_ty(__cf_sf)~="function" or __cf_ty(setmetatable)~="function" or __cf_ty(__cf_ch)~="function" or __cf_ty(__cf_by)~="function" or __cf_ty(S)~="function" or __cf_ty(__cf_rp)~="function" or __cf_ty(__cf_cc)~="function" or __cf_ty(__cf_fl)~="function" then __cf_er("E_RUNTIME"); end;`
  );

  // Pure-Lua FIPS 180-4 SHA-256 (validates every bit32 member before selecting it; portable 32-bit fallback otherwise)
  const shaK =
    "0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5," +
    "0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174," +
    "0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da," +
    "0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967," +
    "0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85," +
    "0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070," +
    "0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3," +
    "0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2";

  const hashFnStmts = parseStmt(
    `local function __cf_sha(ps) ` +
    `local _b3=(__cf_ty(bit32)=="table" and __cf_ty(bit32.bxor)=="function" and __cf_ty(bit32.band)=="function" and __cf_ty(bit32.bnot)=="function" and __cf_ty(bit32.rshift)=="function" and __cf_ty(bit32.lshift)=="function" and __cf_ty(bit32.bor)=="function") and bit32 or nil; ` +
    `local function _bx(x,y) if _b3 then return _b3.bxor(x,y); end; local r,p=0,1; for _=1,32 do local a,b=x%2,y%2; if a~=b then r=r+p; end; x,y,p=__cf_fl(x/2),__cf_fl(y/2),p*2; end; return r; end; ` +
    `local function _ba(x,y) if _b3 then return _b3.band(x,y); end; local r,p=0,1; for _=1,32 do if (x%2)==1 and (y%2)==1 then r=r+p; end; x,y,p=__cf_fl(x/2),__cf_fl(y/2),p*2; end; return r; end; ` +
    `local function _bn(x) if _b3 then return _b3.bnot(x); end; return 4294967295-(x%4294967296); end; ` +
    `local function _rs(x,n) if _b3 then return _b3.rshift(x,n); end; return __cf_fl((x%4294967296)/(2^n)); end; ` +
    `local function _rr(x,n) if _b3 then return _ba(_b3.bor(_b3.rshift(x,n),_b3.lshift(x,32-n)),4294967295); end; local d=2^n; return (_rs(x,n)+((x%d)*(2^(32-n))))%4294967296; end; ` +
    `local K={${shaK}}; ` +
    `local H={0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19}; ` +
    `local ln=#ps; local pd=__cf_rp(__cf_ch(0),(55-ln)%64); local bt=ln*8; local hi=__cf_fl(bt/4294967296); local lo=bt%4294967296; ` +
    `local mg=ps..__cf_ch(128)..pd..__cf_ch(__cf_fl(hi/16777216)%256,__cf_fl(hi/65536)%256,__cf_fl(hi/256)%256,hi%256,__cf_fl(lo/16777216)%256,__cf_fl(lo/65536)%256,__cf_fl(lo/256)%256,lo%256); ` +
    `local _w={}; ` +
    `for i=1,#mg,64 do ` +
    `for j=1,16 do local o=i+(j-1)*4; local a,b,c2,d=__cf_by(mg,o,o+3); _w[j]=a*16777216+b*65536+c2*256+d; end; ` +
    `for j=17,64 do local x,y=_w[j-15],_w[j-2]; local s0=_bx(_bx(_rr(x,7),_rr(x,18)),_rs(x,3)); local s1=_bx(_bx(_rr(y,17),_rr(y,19)),_rs(y,10)); _w[j]=(_w[j-16]+s0+_w[j-7]+s1)%4294967296; end; ` +
    `local a,b,c2,d,e,f2,g,h=H[1],H[2],H[3],H[4],H[5],H[6],H[7],H[8]; ` +
    `for j=1,64 do ` +
    `local S1=_bx(_bx(_rr(e,6),_rr(e,11)),_rr(e,25)); local ch=_bx(_ba(e,f2),_ba(_bn(e),g)); local t1=(h+S1+ch+K[j]+_w[j])%4294967296; ` +
    `local S0=_bx(_bx(_rr(a,2),_rr(a,13)),_rr(a,22)); local mj=_bx(_bx(_ba(a,b),_ba(a,c2)),_ba(b,c2)); local t2=(S0+mj)%4294967296; ` +
    `h=g; g=f2; f2=e; e=(d+t1)%4294967296; d=c2; c2=b; b=a; a=(t1+t2)%4294967296; end; ` +
    `H[1]=(H[1]+a)%4294967296; H[2]=(H[2]+b)%4294967296; H[3]=(H[3]+c2)%4294967296; H[4]=(H[4]+d)%4294967296; ` +
    `H[5]=(H[5]+e)%4294967296; H[6]=(H[6]+f2)%4294967296; H[7]=(H[7]+g)%4294967296; H[8]=(H[8]+h)%4294967296; end; ` +
    `local hx={}; for i=1,8 do hx[i]=__cf_sf("%08x",H[i]); end; return __cf_cc(hx); end;`
  );

  const manifestGuardStmts = parseStmt(
    `local __cf_ver=${manifestVer};` +
    `if __cf_ver~=3 or __cf_ty(I)~="string" or __cf_ty(b2)~="string" or S(I,1,4)~="CFS>" or S(b2,1,4)~="CFS>" then __cf_er("E_HDR"); end;` +
    `if #I~=${blob1.length} or #b2~=${blob2.length} or ((#I-4)%5)~=0 or ((#b2-4)%5)~=0 then __cf_er("E_LEN"); end;` +
    `local __cf_s1=__cf_sha(I); local __cf_s2=__cf_sha(b2);` +
    `if __cf_s1~="${sha1}" or __cf_s2~="${sha2}" then __cf_er("E_HASH"); end;` +
    `local __cf_sm=__cf_sha(__cf_ts(__cf_ver).."|${buildId}|"..__cf_ts(#I).."|"..__cf_ts(#b2).."|${vmMaxOut}|${bcMaxOut}|"..__cf_s1.."|"..__cf_s2);` +
    `if __cf_sm~="${shaManifest}" then __cf_er("E_HASH"); end;`
  );

  // Pass tight per-build resource budgets (maxOut, maxOps) into D(...) calls
  if (s8?.exprs?.[0]?.suffixes?.[0]?.args) {
    s8.exprs[0].suffixes[0].args.push(mkNumExpr(bcMaxOut), mkNumExpr(bcMaxOps));
  }
  if (s9?.rhs?.[0]?.suffixes?.[0]?.args) {
    s9.rhs[0].suffixes[0].args.push(mkNumExpr(vmMaxOut), mkNumExpr(vmMaxOps));
  }

  // Post-decode exact byte-length & SHA-256 verification BEFORE buffer.fromstring / compilation
  const postDecodeGuardStmts = parseStmt(
    `if __cf_ty(f)~="string" or __cf_ty(q)~="string" or #f~=${bcMaxOut} or #q~=${vmMaxOut} then __cf_er("E_LEN"); end;` +
    `if __cf_sha(f)~="${shaBc}" or __cf_sha(q)~="${shaVm}" then __cf_er("E_HASH"); end;`
  );

  // Explicit check that loaded chunk returns callable function
  const retCheckStmt = {
    kind: "if",
    clauses: [
      {
        cond: {
          kind: "binary",
          op: "~=",
          left: {
            kind: "suffix",
            base: { kind: "name", name: "__cf_ty" },
            suffixes: [{ kind: "call", args: [{ kind: "name", name: "__shell_antidump_result" }] }],
          },
          right: { kind: "literal", text: '"function"' },
        },
        block: { kind: "block", stmts: [failStmt("E_RET")] },
      },
    ],
  };

  const all = [
    ...setup,
    ...primGuardStmts,
    s5,
    s6,
    ...hashFnStmts,
    ...manifestGuardStmts,
    s7,
    s8,
    s9,
    ...postDecodeGuardStmts,
    postA,
    postB,
    s12,
    s13,
  ];
  const finalCall = s14.exprs[0];
  // Pass (bcBytes, vmSource, ...) so protected guard gets vmSource AND user varargs are preserved
  const callArgs = finalCall.suffixes[finalCall.suffixes.length - 1].args;
  callArgs.push({ kind: "name", name: "q" });
  callArgs.push({ kind: "vararg", text: "..." });

  // Anti-dump clearing + return type check are always enabled in Protected mode
  all.push({ kind: "local", names: [{ name: "__shell_antidump_result" }], exprs: [finalCall] });
  all.push(retCheckStmt);
  for (const v of shuffle(rng, ["q", "U", "f", "I", "D", "x", "__cf_sha"])) {
    all.push({ kind: "assign", op: "=", lhs: [{ kind: "name", name: v }], rhs: [{ kind: "literal", text: "nil" }] });
  }
  all.push({ kind: "return", exprs: [{ kind: "name", name: "__shell_antidump_result" }] });

  outer.body.stmts = all;
  addDeadStmts(rng, outer.body, rngRange(rng, 1, 2), "outer");
  if (s7.rhs[0] && s7.rhs[0].kind === "function") {
    addDeadStmts(rng, s7.rhs[0].func.body, rngRange(rng, 0, 2), "decomp");
  }

  // Always allow outer `function(...)` to forward script varargs cleanly
  outer.vararg = true;

  // Always wrap the loader inside `return setmetatable({...}, { __call = ..., ... })(...)`
  // so every obfuscated artifact literally starts with `return setmetatable(` at byte 0.
  const uk = new Set(KEYWORDS);
  const fk = () => {
    let s = "";
    do {
      s = LETTERS[rngInt(rng, 52)] + LETTERS[rngInt(rng, 52)] + LETTERS[rngInt(rng, 52)];
    } while (uk.has(s));
    uk.add(s);
    return s;
  };

  // Empty proxy table so __newindex intercepts ALL writes and __index intercepts ALL reads;
  // the loader closure lives strictly inside __call with no fields exposed on the public object.
  const innerFn = block.stmts[0].exprs[0].base.expr;
  const callNode = (base, args) => ({ kind: "suffix", base, suffixes: [{ kind: "call", args }] });
  const mtFields = [
    {
      kind: "named",
      name: "__metatable",
      value: { kind: "literal", text: `"${fk()}"` },
    },
    {
      kind: "named",
      name: "__tostring",
      value: {
        kind: "function",
        func: {
          params: [],
          vararg: false,
          body: { kind: "block", stmts: [{ kind: "return", exprs: [{ kind: "literal", text: '""' }] }] },
        },
      },
    },
    {
      kind: "named",
      name: "__index",
      value: {
        kind: "function",
        func: {
          params: [],
          vararg: false,
          body: { kind: "block", stmts: [{ kind: "return", exprs: [{ kind: "literal", text: "nil" }] }] },
        },
      },
    },
    {
      kind: "named",
      name: "__newindex",
      value: {
        kind: "function",
        func: {
          params: [],
          vararg: false,
          body: {
            kind: "block",
            stmts: [
              {
                kind: "call",
                expr: callNode({ kind: "name", name: "error" }, [{ kind: "literal", text: '"Read-only object"' }]),
              },
            ],
          },
        },
      },
    },
    {
      kind: "named",
      name: "__len",
      value: {
        kind: "function",
        func: {
          params: [],
          vararg: false,
          body: { kind: "block", stmts: [{ kind: "return", exprs: [{ kind: "literal", text: "0" }] }] },
        },
      },
    },
    {
      kind: "named",
      name: "__concat",
      value: {
        kind: "function",
        func: {
          params: [],
          vararg: false,
          body: { kind: "block", stmts: [{ kind: "return", exprs: [{ kind: "literal", text: '""' }] }] },
        },
      },
    },
    {
      kind: "named",
      name: "__call",
      value: {
        kind: "function",
        func: {
          params: [{ name: "__mt_self" }],
          vararg: true,
          body: {
            kind: "block",
            stmts: [
              {
                kind: "local",
                names: [{ name: "__mt_fn" }],
                exprs: [callNode(innerFn, [{ kind: "vararg", text: "..." }])],
              },
              {
                kind: "return",
                exprs: [callNode({ kind: "name", name: "__mt_fn" }, [{ kind: "vararg", text: "..." }])],
              },
            ],
          },
        },
      },
    },
  ];
  shuffle(rng, mtFields);

  block.stmts[0].exprs[0] = callNode(
    {
      kind: "suffix",
      base: { kind: "name", name: "setmetatable" },
      suffixes: [
        {
          kind: "call",
          args: [
            { kind: "table", fields: [] },
            { kind: "table", fields: mtFields },
          ],
        },
      ],
    },
    [{ kind: "vararg", text: "..." }]
  );

  const A = newAlloc(rng, used);
  CFF._internals.resolveBlock(block, [], A);
  let rendered = renderBlock(block);
  rendered = rendered.replace(`"${P1}"`, () => longLiteral(blob1));
  rendered = rendered.replace(`"${P2}"`, () => longLiteral(blob2));

  // Ensure exact prefix `return setmetatable(` with no leading comment or whitespace
  rendered = rendered.replace(/^return\s+setmetatable\(/, "return setmetatable(");

  return {
    source: rendered,
    shellStyle: "setmetatable-call",
    entryStyle: "setmetatable",
    blob1,
    blob2,
    manifest,
  };
}

export const Shell = { assemble, splitTemplate };
export const Assemble = { assemble, loadShell: splitTemplate };
export default Shell;
