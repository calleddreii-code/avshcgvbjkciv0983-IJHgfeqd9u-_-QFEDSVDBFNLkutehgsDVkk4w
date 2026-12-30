// Pure-JS port of protect.lua with hardened anti-tamper protections:
// - Rolling positional LCG stream cipher for encrypted guard payload
// - Per-build randomized 32-bit avalanche hashes (vmHash + bcHash + crossHash)
// - Expanded hook/spy/dumper blacklist checked against _G and env via rawget
// - Builtin shadowing, pcall honesty, and debugger timing/hook checks
import { Poly } from "./poly.js";
import { KEYWORDS, LETTERS, bytesToLatin1, rngHex, rngInt, rngNewBig, rngRange } from "./utils.js";

const ID_CHARS = LETTERS + "0123456789_";

export function hash32(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = (h ^ (s.charCodeAt(i) & 0xff)) >>> 0;
    h = (h + ((h << 5) >>> 0) + (h >>> 3)) >>> 0;
    h = (h ^ ((h << 7) >>> 0)) >>> 0;
    h = (h + (h >>> 11)) >>> 0;
  }
  return h >>> 0;
}

export function hashWithSeeds(s, seed1, seed2) {
  const str = typeof s === "string" ? s : bytesToLatin1(s);
  return (
    hash32(str, seed1 >>> 0).toString(16).padStart(8, "0") +
    hash32(str, seed2 >>> 0).toString(16).padStart(8, "0")
  );
}

export function hash(s) {
  return hashWithSeeds(s, 2166136261, 3735928559);
}

function newName(rng, used) {
  while (true) {
    const len = 5 + rngInt(rng, 4);
    let s = LETTERS[rngInt(rng, LETTERS.length)];
    for (let i = 1; i < len; i++) s += ID_CHARS[rngInt(rng, ID_CHARS.length)];
    if (!used.has(s) && !KEYWORDS.has(s)) {
      used.add(s);
      return s;
    }
  }
}

// Hardened rolling stream cipher: LCG state mixed with positional salt and rotation mask
function streamEncryptHex(str, initKey, mul, add, salt, rot) {
  let out = "";
  let k = initKey & 0xff;
  for (let i = 0; i < str.length; i++) {
    const idx = i + 1;
    const mask = ((k + idx * salt) & 0xff) ^ ((idx * rot) & 0xff);
    out += ((str.charCodeAt(i) & 0xff) ^ mask).toString(16).padStart(2, "0");
    k = (k * mul + add) & 0xff;
  }
  return out;
}

function renderTpl(tpl, map) {
  return tpl.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, k) => {
    if (!(k in map)) throw new Error(`protect: missing template key ${k}`);
    return String(map[k]);
  });
}

function loadAssets(assets) {
  const at = assets["assets/antitamper.lua"] || "";
  const bm = at.match(/local\s+PROTECTED_BUILTINS\s*=\s*\{([\s\S]*?)\}/);
  if (!bm) throw new Error("protect: PROTECTED_BUILTINS not found in antitamper.lua");
  const paths = bm[1].match(/[A-Za-z_][A-Za-z0-9_.]*/g) || [];
  const parseMeta = (src) => {
    const out = [];
    const re = /\{([^}]+)\}/g;
    let m;
    while ((m = re.exec(src))) {
      const s = m[1];
      const sm = s.match(/source\s*=\s*"([^"]*)"/);
      const nm = s.match(/name\s*=\s*"([^"]*)"/);
      if (sm && nm) out.push({ source: sm[1], line: -1, arity: 0, is_vararg: true, name: nm[1] });
    }
    return out;
  };
  const parseStrings = (src, key) => {
    const out = [];
    const re = new RegExp(
      key ? `${key}\\s*=\\s*"((?:\\\\.|[^"\\\\])*)"` : `"((?:\\\\.|[^"\\\\])*)"`,
      "g"
    );
    let m;
    while ((m = re.exec(src))) out.push(m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
    return out;
  };
  const meta = parseMeta(assets["assets/at_meta.lua"] || "");
  const bodies = parseStrings(assets["assets/at_cases.lua"] || "", "body");
  const errors = parseStrings(assets["assets/at_errors.lua"] || "", null);
  if (meta.length !== paths.length) throw new Error("protect: at_meta / PROTECTED_BUILTINS mismatch");
  if (bodies.length !== errors.length) throw new Error("protect: at_cases / at_errors mismatch");
  return { paths, meta, cases: bodies.map((body) => ({ body })), errors, commonSrc: meta[0].source };
}

const GUARD_TEMPLATE = `do
local \${vm}=\${u};\${u}=nil;
local \${bc}=(type(\${buf})=="string") and \${buf} or buffer.tostring(\${buf});
local \${_rg}=rawget;local \${_re}=rawequal;local \${_ty}=type;local \${_pc}=pcall;local \${_xp}=xpcall;local \${_er}=error;
local \${_sb}=string.byte;local \${_sc}=string.char;local \${_ss}=string.sub;local \${_sg}=string.gsub;local \${_tc}=table.concat;
local \${_bx}=bit32.bxor;local \${_ba}=bit32.band;local \${_ls}=bit32.lshift;local \${_rs}=bit32.rshift;
local \${_t0}=0;local \${_os}=_G.os;local \${_hk}=false;
if \${_ty}(\${_os})=="table" and \${_ty}(\${_os}.clock)=="function" then local \${ok},\${tv}=\${_pc}(\${_os}.clock);if \${ok} and \${_ty}(\${tv})=="number" then \${_t0}=\${tv};\${_hk}=true;end;end;
local \${dec}=function(\${ph},\${pk},\${pm},\${pa2},\${psl},\${prt})local \${pt}={};local \${rk}=\${pk};local \${idx}=1;for \${i}=1,#\${ph},2 do local \${pa}=\${_sb}(\${ph},\${i});local \${pb}=\${_sb}(\${ph},\${i}+1);if \${pa}<58 then \${pa}=\${pa}-48 else \${pa}=\${pa}-87 end;if \${pb}<58 then \${pb}=\${pb}-48 else \${pb}=\${pb}-87 end;\${pt}[#\${pt}+1]=\${_sc}(\${_bx}(\${pa}*16+\${pb},\${_bx}(\${_ba}(\${rk}+\${idx}*\${psl},255),\${_ba}(\${idx}*\${prt},255))));\${rk}=(\${rk}*\${pm}+\${pa2})%256;\${idx}=\${idx}+1;end;return \${_tc}(\${pt});end;
local \${pay}=\${dec}("\${payload}",\${key},\${mul},\${add},\${salt},\${rot});
local \${F}={};
do local \${p}=1;while \${p}<=#\${pay} do local \${n}=\${_sb}(\${pay},\${p})*256+\${_sb}(\${pay},\${p}+1);\${F}[#\${F}+1]=\${_ss}(\${pay},\${p}+2,\${p}+1+\${n});\${p}=\${p}+\${n}+2;end;end;
local \${bad}=function()local \${z}=0;for \${i}=0,\${limit} do \${z}=\${_bx}(\${z},\${i});end;\${_er}(\${F}[\${failmsg}]);end;
if \${_ty}(\${_rg})~="function" or \${_ty}(\${_re})~="function" or \${_ty}(\${_pc})~="function" or \${_ty}(\${_xp})~="function" then \${bad}();end;
if not \${_re}(\${_rg}(_G,\${F}[\${kstr}]),string) or not \${_re}(\${_rg}(_G,\${F}[\${kbit}]),bit32) or not \${_re}(\${_rg}(_G,\${F}[\${ktbl}]),table) or not \${_re}(\${_rg}(_G,\${F}[\${kmath}]),math) then \${bad}();end;
if \${_hk} and not \${_re}(\${_rg}(_G,\${F}[\${kos}]),\${_os}) then \${bad}();end;
local \${pckok},\${pckmsg}=\${_pc}(function()\${_er}(\${F}[\${pcprobe}]);end);
if \${pckok} or not string.find(tostring(\${pckmsg}),\${F}[\${pcprobe}],1,true) then \${bad}();end;
local \${dbg}=\${_rg}(_G,\${F}[\${kdbg}]);
if \${_ty}(\${dbg})~="table" or \${_ty}(\${dbg}.info)~="function" then \${_er}(\${F}[\${debugmsg}]);end;
local \${_tb}=\${_rg}(\${dbg},\${F}[\${ktrb}]);
if \${_tb}~=nil and \${_ty}(\${_tb})~="function" then \${bad}();end;
local \${resolve}=function(\${pp})local \${cur}=_G;for \${part} in string.gmatch(\${pp},\${F}[\${splitpat}]) do if \${_ty}(\${cur})~="table" then return nil;end;\${cur}=\${_rg}(\${cur},\${part});end;return \${cur};end;
for \${i}=1,\${nbuiltins} do
local \${t}=\${resolve}(\${F}[\${path_base}+\${i}-1]);
if \${_ty}(\${t})~="function" then \${bad}();end;
local \${ok},\${msg}=\${_pc}(setfenv,\${t},{});
if \${ok} or \${msg}~=\${F}[\${setmsg}] then \${bad}();end;
local \${src},\${ln},\${nm},\${ar},\${va},\${id}=\${dbg}.info(\${t},\${F}[\${opt}]);
if \${src}~=\${F}[\${srcidx}] or \${ln}~=-1 or \${nm}~=\${F}[\${name_base}+\${i}-1] or \${ar}~=0 or \${va}~=true or not \${_re}(\${id},\${t}) then \${bad}();end;
end;
local \${handler}=function(\${pe})return \${pe};end;
if \${_xp}(getfenv,\${handler},-7106) then \${bad}();end;
if \${_xp}(setfenv,\${handler},-15302) then \${bad}();end;
local \${loadfn}=load or loadstring;
local \${norm}=function(\${pe})local \${s}=tostring(\${pe});\${s}=\${_sg}(\${s},\${F}[\${normpat1}],\${F}[\${empty}]);\${s}=\${_sg}(\${s},\${F}[\${normpat2}],\${F}[\${normrepl}]);return \${s};end;
for \${i}=1,\${ncase} do
local \${lf}=\${loadfn}(\${F}[\${prefix}]..\${F}[\${body_base}+\${i}-1]..\${F}[\${suffix}]);
if not \${lf} then \${bad}();end;
local \${fn}=\${lf}();
local \${ok},\${res}=\${_pc}(\${fn});
local \${obs};
if \${ok} then \${obs}=\${F}[\${okprefix}]..tostring(\${res});else \${obs}=\${F}[\${errprefix}]..\${norm}(\${res});end;
if \${obs}~=\${F}[\${expect_base}+\${i}-1] then \${bad}();end;
end;
local \${env}=_G;
if \${_ty}(getfenv)=="function" then local \${eok},\${ee}=\${_pc}(getfenv,1);if \${eok} and \${_ty}(\${ee})=="table" then \${env}=\${ee};end;end;
for \${i}=1,\${nhook} do
local \${hn}=\${F}[\${hook_base}+\${i}-1];
if \${_rg}(_G,\${hn})~=nil then \${bad}();end;
if not \${_re}(\${env},_G) and \${_rg}(\${env},\${hn})~=nil then \${bad}();end;
end;
if \${_ty}(\${dbg}.gethook)=="function" then local \${hok},\${hook}=\${_pc}(\${dbg}.gethook);if \${hok} and \${hook}~=nil then \${bad}();end;end;
if \${_ty}(\${dbg}.getlocal)=="function" and \${_ty}(\${dbg}.sethook)=="function" then local \${_sl}=\${_rg}(\${dbg},\${F}[\${kshook}]);if \${_ty}(\${_sl})=="function" and \${dbg}.info(\${_sl},\${F}[\${opt}])~=\${F}[\${srcidx}] then \${bad}();end;end;
local \${h32}=function(\${ps},\${pseed})local \${h}=\${pseed};for \${i}=1,#\${ps} do \${h}=\${_bx}(\${h},\${_sb}(\${ps},\${i}));\${h}=\${_ba}(\${h}+\${_ls}(\${h},5)+\${_rs}(\${h},3),0xffffffff);\${h}=\${_bx}(\${h},\${_ls}(\${h},7));\${h}=\${_ba}(\${h}+\${_rs}(\${h},11),0xffffffff);end;return \${h};end;
local \${dig}=function(\${ps},\${s1},\${s2})return string.format(\${F}[\${fmt}],\${h32}(\${ps},\${s1}),\${h32}(\${ps},\${s2}));end;
if \${_ty}(\${vm})~="string" or \${_ty}(\${bc})~="string" then \${bad}();end;
local \${eh}="\${vmhashslot}";
local \${vm2}=\${_sg}(\${vm},\${eh},\${F}[\${marker}],1);
if \${dig}(\${vm2},\${seed1},\${seed2})~=\${eh} then \${bad}();end;
if \${dig}(\${bc},\${seed1},\${seed2})~=\${F}[\${bchash}] then \${bad}();end;
local \${_},\${nlc}=\${_sg}(\${vm2},\${F}[\${nlpat}],\${F}[\${empty}]);
if \${dig}(\${bc}..\${F}[\${sep}]..\${F}[\${marker}]..\${F}[\${sep}]..tostring(#\${vm2})..\${F}[\${sep}]..tostring(\${nlc}),\${seed3},\${seed4})~=\${F}[\${crosshash}] then \${bad}();end;
if \${_hk} then local \${ok},\${t1}=\${_pc}(\${_os}.clock);if \${ok} and \${_ty}(\${t1})=="number" and (\${t1}-\${_t0})>12 then \${bad}();end;end;
end;`;

function findEntryMethod(vmSource) {
  const toks = Poly._internals.tokenize(vmSource);
  const sig = (i) => {
    while (i < toks.length && (toks[i].kind === "space" || toks[i].kind === "comment")) i++;
    return i;
  };
  const rm = vmSource.match(/return\s+([A-Za-z_][A-Za-z0-9_]*)\s*;?\s*$/);
  let openI = -1;
  let closeI = -1;
  if (rm) {
    const res = rm[1];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].kind === "name" && toks[i].text === "local") {
        const a = sig(i + 1);
        const b = sig(a + 1);
        const c = sig(b + 1);
        const d = sig(c + 1);
        if (
          toks[a] &&
          toks[a].text === res &&
          toks[b] &&
          toks[b].text === "=" &&
          toks[c] &&
          toks[c].text === "(" &&
          toks[d] &&
          toks[d].text === "{"
        ) {
          openI = d;
          let depth = 0;
          for (let j = d; j < toks.length; j++) {
            if (toks[j].kind === "op" && toks[j].text === "{") depth++;
            else if (toks[j].kind === "op" && toks[j].text === "}") {
              depth--;
              if (depth === 0) {
                closeI = j;
                break;
              }
            }
          }
          break;
        }
      }
    }
  }
  if (openI < 0) {
    const f = Poly._internals.findVmTable(toks);
    if (f) {
      openI = f[1];
      closeI = f[2];
    }
  }
  if (closeI < 0) return null;
  let i = sig(closeI + 1);
  if (toks[i] && toks[i].text === ")") i = sig(i + 1);
  if (toks[i] && toks[i].text === ":") {
    i = sig(i + 1);
    if (toks[i] && toks[i].kind === "name") return toks[i].text;
  }
  return null;
}

function injectIntoEntry(vmSource, guardCode) {
  const method = findEntryMethod(vmSource);
  if (!method) return null;
  const toks = Poly._internals.tokenize(vmSource);
  const sig = (i) => {
    while (i < toks.length && (toks[i].kind === "space" || toks[i].kind === "comment")) i++;
    return i;
  };
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].kind === "name" && toks[i].text === method) {
      const a = sig(i + 1);
      const b = sig(a + 1);
      const c = sig(b + 1);
      if (toks[a] && toks[a].text === "=" && toks[b] && toks[b].text === "function" && toks[c] && toks[c].text === "(") {
        let depth = 0;
        for (let j = c; j < toks.length; j++) {
          if (toks[j].kind === "op" && toks[j].text === "(") depth++;
          else if (toks[j].kind === "op" && toks[j].text === ")") {
            depth--;
            if (depth === 0) return vmSource.slice(0, toks[j].e) + guardCode + vmSource.slice(toks[j].e);
          }
        }
      }
    }
  }
  return null;
}

const HOOK_BLACKLIST = [
  "hookfunction",
  "hookmetamethod",
  "replaceclosure",
  "setnamecallmethod",
  "getnamecallmethod",
  "newcclosure",
  "clonefunction",
  "restorefunction",
  "isfunctionhooked",
  "getrawmetatable",
  "setreadonly",
  "make_writeable",
  "checkcaller",
  "getcallingscript",
  "rconsoleprint",
  "saveinstance",
  "getgc",
  "getupvalues",
  "getrenv",
  "getgenv",
  "getsenv",
  "getconnections",
  "getscriptclosure",
  "decompile",
  "dumpstring",
  "getinstances",
];

export function inject(vmSource, assets, opts = {}) {
  const used = new Set(KEYWORDS);
  for (const w of vmSource.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []) used.add(w);
  const rng = rngNewBig(BigInt(Math.trunc(opts.seed ?? Date.now())) ^ 0x5bd1e995n);
  const uvar = newName(rng, used);
  const hm = vmSource.match(/local\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\.\.\.\s*;/);
  if (!hm) throw new Error("protect: VM chunk vararg header not found");
  const bufvar = hm[1];
  vmSource = vmSource.slice(0, hm.index) + `local ${bufvar},${uvar}=...;` + vmSource.slice(hm.index + hm[0].length);

  // Shift vararg forward index so user script varargs `...` pass past `(bcBytes, vmSource)`
  vmSource = vmSource.replace(/select\(\s*2\s*,\s*\.\.\.\s*\)/g, "select(3,...)");

  const a = loadAssets(assets);
  const fields = [];
  const findex = new Map();
  const intern = (s) => {
    s = String(s);
    if (findex.has(s)) return findex.get(s);
    fields.push(s);
    findex.set(s, fields.length);
    return fields.length;
  };
  const push = (s) => {
    fields.push(String(s));
    return fields.length;
  };

  const i_debugmsg = intern("The debug library is required on Luau platforms.");
  const i_failmsg = intern(`E_${rngHex(rng, 8)}`);
  const i_setmsg = intern("'setfenv' cannot change environment of given object");
  const i_splitpat = intern("[^%.]+");
  const i_opt = intern("slnaf");
  const i_normpat1 = intern("^.-:%d+: ");
  const i_normpat2 = intern("0x%x+");
  const i_normrepl = intern("0x?");
  const i_empty = intern("");
  const i_prefix = intern("return function() ");
  const i_suffix = intern(" end");
  const i_okprefix = intern("OK:");
  const i_errprefix = intern("ERR:");
  const i_fmt = intern("%08x%08x");
  const i_srcidx = intern(a.commonSrc);
  const i_kstr = intern("string");
  const i_kbit = intern("bit32");
  const i_ktbl = intern("table");
  const i_kmath = intern("math");
  const i_kos = intern("os");
  const i_kdbg = intern("debug");
  const i_kshook = intern("sethook");
  const i_ktrb = intern("traceback");
  const i_nlpat = intern("\n");
  const i_pcprobe = intern(rngHex(rng, 10));
  const i_sep = intern("|");

  const i_path_base = fields.length + 1;
  a.paths.forEach(push);
  const i_name_base = fields.length + 1;
  a.meta.forEach((m) => push(m.name));
  const i_body_base = fields.length + 1;
  a.cases.forEach((c) => push(c.body));
  const i_expect_base = fields.length + 1;
  a.errors.forEach(push);
  const i_hook_base = fields.length + 1;
  HOOK_BLACKLIST.forEach(push);

  const marker = rngHex(rng, 16);
  const i_marker = intern(marker);

  // Randomized per-build hash seeds so signatures cannot be hardcoded or cross-reused
  const seed1 = (rngRange(rng, 0x10000000, 0x7fffffff) ^ 0x811c9dc5) >>> 0;
  const seed2 = (rngRange(rng, 0x10000000, 0x7fffffff) ^ 0x9e3779b9) >>> 0;
  const seed3 = (rngRange(rng, 0x10000000, 0x7fffffff) ^ 0x85ebca6b) >>> 0;
  const seed4 = (rngRange(rng, 0x10000000, 0x7fffffff) ^ 0xc2b2ae35) >>> 0;

  const bcStr = typeof opts.bcBytes === "string" ? opts.bcBytes : bytesToLatin1(opts.bcBytes);
  const bchash = hashWithSeeds(bcStr, seed1, seed2);
  const i_bchash = intern(bchash);

  // Reserve crossHash field slot (fixed 16 hex chars) so payload length stays invariant when patched
  const crossPlaceholder = rngHex(rng, 16);
  const i_crosshash = push(crossPlaceholder);

  const buildPayload = (crossVal) => {
    fields[i_crosshash - 1] = crossVal;
    let payload = "";
    for (const f of fields) payload += String.fromCharCode((f.length >>> 8) & 0xff, f.length & 0xff) + f;
    return payload;
  };

  // Hardened rolling stream cipher params (odd multiplier ensures full period mod 256)
  const key = 1 + rngInt(rng, 254);
  const mul = 1 + rngInt(rng, 63) * 4;
  const add = 1 + rngInt(rng, 127) * 2;
  const salt = 3 + rngInt(rng, 250);
  const rot = 1 + rngInt(rng, 126) * 2;
  const slot = rngHex(rng, 16);
  const limit = opts.punishLimit ?? (1400000000 + rngRange(rng, 50000000, 400000000));

  const map = {
    u: uvar,
    buf: bufvar,
    payload: streamEncryptHex(buildPayload(crossPlaceholder), key, mul, add, salt, rot),
    key,
    mul,
    add,
    salt,
    rot,
    limit: `(${Math.floor(limit / 2)}+${limit - Math.floor(limit / 2)})`,
    seed1: `0x${seed1.toString(16).toUpperCase()}`,
    seed2: `0x${seed2.toString(16).toUpperCase()}`,
    seed3: `0x${seed3.toString(16).toUpperCase()}`,
    seed4: `0x${seed4.toString(16).toUpperCase()}`,
    failmsg: i_failmsg,
    debugmsg: i_debugmsg,
    setmsg: i_setmsg,
    splitpat: i_splitpat,
    opt: i_opt,
    srcidx: i_srcidx,
    kstr: i_kstr,
    kbit: i_kbit,
    ktbl: i_ktbl,
    kmath: i_kmath,
    kos: i_kos,
    kdbg: i_kdbg,
    kshook: i_kshook,
    ktrb: i_ktrb,
    nlpat: i_nlpat,
    pcprobe: i_pcprobe,
    sep: i_sep,
    nbuiltins: a.paths.length,
    path_base: i_path_base,
    name_base: i_name_base,
    ncase: a.cases.length,
    body_base: i_body_base,
    expect_base: i_expect_base,
    normpat1: i_normpat1,
    normpat2: i_normpat2,
    normrepl: i_normrepl,
    empty: i_empty,
    prefix: i_prefix,
    suffix: i_suffix,
    okprefix: i_okprefix,
    errprefix: i_errprefix,
    nhook: HOOK_BLACKLIST.length,
    hook_base: i_hook_base,
    fmt: i_fmt,
    marker: i_marker,
    bchash: i_bchash,
    crosshash: i_crosshash,
    vmhashslot: slot,
  };
  for (const k of [
    "vm", "bc", "dec", "pay", "F", "p", "n", "bad", "z", "i", "dbg", "resolve", "cur", "part", "t",
    "ok", "msg", "src", "ln", "nm", "ar", "va", "id", "handler", "loadfn", "norm", "s", "lf", "fn",
    "res", "obs", "env", "eok", "ee", "hn", "hok", "hook", "h32", "dig", "eh", "vm2", "ph", "pk",
    "pt", "pa", "pb", "pp", "pe", "ps", "pseed", "h", "pm", "pa2", "psl", "prt", "rk", "idx",
    "_rg", "_re", "_ty", "_pc", "_xp", "_er", "_sb", "_sc", "_ss", "_sg", "_tc",
    "_bx", "_ba", "_ls", "_rs", "_t0", "_os", "_hk", "tv", "t1", "pckok", "pckmsg", "_sl",
    "_tb", "nlc", "_", "s1", "s2",
  ]) {
    map[k] = newName(rng, used);
  }

  // Pass 1: measure masked VM byte length and newline count so crossHash binds (bc | marker | #vm2 | nlCount)
  const guardPass1 = renderTpl(GUARD_TEMPLATE, map).replace(/\s+/g, " ");
  const withSlot1 = injectIntoEntry(vmSource, guardPass1);
  if (!withSlot1) throw new Error("protect: could not locate entry handler for guard injection");
  const vm2Pass1 = withSlot1.replace(slot, marker);
  const nlCount = (vm2Pass1.match(/\n/g) || []).length;

  // Pass 2: encrypt final payload with exact crossHash (identical hex length), then compute vmHash
  const crossHash = hashWithSeeds(`${bcStr}|${marker}|${vm2Pass1.length}|${nlCount}`, seed3, seed4);
  const finalPayloadHex = streamEncryptHex(buildPayload(crossHash), key, mul, add, salt, rot);
  if (finalPayloadHex.length !== map.payload.length) {
    throw new Error("protect: crossHash payload length mismatch");
  }
  const guardFinal = renderTpl(GUARD_TEMPLATE, { ...map, payload: finalPayloadHex }).replace(/\s+/g, " ");
  const withSlotFinal = injectIntoEntry(vmSource, guardFinal);
  if (!withSlotFinal) throw new Error("protect: could not locate entry handler for guard injection");
  const maskedFinal = withSlotFinal.replace(slot, marker);
  const verifiedVmHash = hashWithSeeds(maskedFinal, seed1, seed2);
  const finalSource = withSlotFinal.replace(slot, verifiedVmHash);

  return {
    source: finalSource,
    vmHash: verifiedVmHash,
    bcHash: bchash,
    crossHash,
    marker,
    hashSeeds: { seed1, seed2, seed3, seed4 },
  };
}

export const Protect = { hash, hash32, hashWithSeeds, inject, HOOK_BLACKLIST };
export default Protect;
