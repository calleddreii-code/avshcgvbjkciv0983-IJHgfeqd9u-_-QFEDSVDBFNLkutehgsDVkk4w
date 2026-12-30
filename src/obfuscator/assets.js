// Pure-JS generators for all 10 missing Crustfuscate runtime assets.
// Every binary and Lua dependency can be imported directly in JS or downloaded individually.
import { Container, KS } from "./container.js";
import { bytesToHex, concatBytes } from "./utils.js";

export function buildS2Flag() {
  return new Uint8Array([0x00]);
}

export function buildS2Consts() {
  const baseConstStrings = [
    "", "table", "math", "string", "bit32", "buffer", "error", "pcall",
    "type", "next", "pairs", "ipairs", "select", "tostring", "tonumber", "print",
  ];
  return concatBytes([
    new Uint8Array([0x57]),       // #1 nil
    new Uint8Array([0xca]),       // #2 sentinel
    new Uint8Array([0xa1, 0x00]), // #3 false
    new Uint8Array([0xa1, 0x01]), // #4 true
    Container.cNum(0),            // #5 0
    ...baseConstStrings.map((s) => Container.cStr(s)), // #6..#21 (16 strings -> 21 total)
  ]);
}

export function buildS2Prefix() {
  return concatBytes([
    Container.uleb(0 + Container.BASE_MAGIC.const),
    new Uint8Array([0x00]),
    Container.uleb(1 + Container.BASE_MAGIC.proto),
    Container.uleb(0), // nup
    Container.uleb(4), // regs
    Container.uleb(0), // f3
    Container.u32(0),  // nopt
    Container.uleb(1 + Container.BASE_MAGIC.instr),
    Container.uleb(5), Container.uleb(5), Container.uleb(110), Container.uleb(5), // RETURN
    Container.uleb(0), // main
  ]);
}

export function buildMetaLua() {
  return `return {
  base_const_count = 21,
  f3 = 0,
  opt_count = 0,
  opt_raw = {},
  main = 1,
}
`;
}

export function buildTemplateLua() {
  return `return(function(...) local U,c,E,B,S,T,P,M,N,I,D,q,w,v=string.char,{},(function() if type(loadstring)=="function" then return function(src,name) return loadstring(src,name);end;end;if type(load)=="function" then local vstr=tostring(_VERSION or "");if vstr=="Lua 5.1" then error("E_RUNTIME");end;return function(src,name) return load(src,name,"t");end;end;error("E_RUNTIME");end)(),string.byte,string.sub,string.rep,table.concat,math.floor,(type(buffer)=="table" and type(buffer.fromstring)=="function") and buffer.fromstring or nil,nil,nil,nil,0,0;for i=0,255 do c[i]=U(i);end;local p=function(fn,src,name) if type(fn)~="function" then error("E_COMP");end;if type(src)~="string" then error("E_SRC");end;local r,ce=fn(src,name);if type(r)~="function" then error(ce or "E_LOAD");end;return r;end;do local z=20624;if z==0 then local y=20.0;end;end;I=[=[CFS>]=];local b2,H=[=[CFS>]=],0;D=function(raw,maxOut,maxOps)
if type(raw)~="string" or S(raw,1,4)~="CFS>" then error("E_HDR");end;
local mOut=(maxOut==nil) and 8388608 or maxOut;
local mOps=(maxOps==nil) and 4194304 or maxOps;
if type(mOut)~="number" or mOut<1 or mOut~=M(mOut) or mOut>67108864 then error("E_ARG");end;
if type(mOps)~="number" or mOps<1 or mOps~=M(mOps) or mOps>67108864 then error("E_ARG");end;
local function b85(inp)
local s=S(inp,5);
local n=#s;
if n==0 or n>83886080 or (n%5)~=0 then error("E_LEN");end;
local o={};
for i=1,n,5 do
local a1,a2,a3,a4,a5=B(s,i,i+4);
if a1<33 or a1>117 or a2<33 or a2>117 or a3<33 or a3>117 or a4<33 or a4>117 or a5<33 or a5>117 then error("E_B85");end;
local val=((((a1-33)*85+(a2-33))*85+(a3-33))*85+(a4-33))*85+(a5-33);
if val<0 or val>4294967295 then error("E_OVF");end;
o[#o+1]=val%256;val=M(val/256);
o[#o+1]=val%256;val=M(val/256);
o[#o+1]=val%256;val=M(val/256);
o[#o+1]=val%256;
end;
return o;
end;
local b=b85(raw);
if #b<5 then error("E_EOF");end;
local pos=1;
local epad=0;
local function rb() if pos<=#b then local x=b[pos];pos=pos+1;return x;end;epad=epad+1;if epad>5 then error("E_EOF");end;return 0;end;
local rng=4294967295;
local code=0;
for i=1,5 do code=(code*256+rb())%4294967296;end;
local function rbit(pr,idx)
local o=pr[idx];
local bd=M(rng/2048)*o;
local bt;
if code<bd then
rng=bd;pr[idx]=o+M((2048-o)/32);bt=0;
else
code=code-bd;rng=rng-bd;pr[idx]=o-M(o/32);bt=1;
end;
while rng<=16777215 do
rng=rng*256;code=(code*256+rb())%4294967296;
end;
return bt;
end;
local function rdir(nb)
local r=0;
for i=1,nb do
rng=M(rng/2);r=r*2;
if code>=rng then code=code-rng;r=r+1;end;
while rng<=16777215 do
rng=rng*256;code=(code*256+rb())%4294967296;
end;
end;
return r;
end;
local function mk(cnt,off) local t={};for i=(off or 0),(off or 0)+cnt-1 do t[i]=1024;end;return t;end;
local lit={};for i=0,7 do lit[i]=mk(768,0);end;
local isM={};for i=0,11 do isM[i]=mk(1,0);end;
local isR=mk(12,0);
local pSlot={};for i=0,3 do pSlot[i]=mk(64,0);end;
local pS=mk(115,0);local pL=mk(16,0);
local g1,g2,gLo,gMi,gHi=mk(1,0),mk(1,0),mk(8,0),mk(8,0),mk(256,0);
local function dTree(pr,nb) local z=1;for i=1,nb do z=z*2+rbit(pr,z);end;return z-(2^nb);end;
local function dRTree(t,o0,pr) local o=1;local r=0;local m=1;for i=0,t-1 do local bt=rbit(pr,o0+o);o=o*2+bt;r=r+bt*m;m=m*2;end;return r;end;
local function dLen()
if rbit(g1,0)==0 then return dTree(gLo,3);end;
if rbit(g2,0)==0 then return 8+dTree(gMi,3);end;
return 16+dTree(gHi,8);
end;
local gt={[0]=0,0,0,0,1,2,3,4,5,6,4,5};
local out={0};local st=0;local rp=0;local ops=0;local ended=false;
while true do
ops=ops+1;
if ops>mOps then error("E_OPS");end;
if rbit(isM[st],0)==0 then
if (#out-1)>=mOut then error("E_LIM");end;
local prev=out[#out];local row=lit[M(prev/32)];local pr=1;
if st<7 then
for i=1,8 do pr=pr*2+rbit(row,pr);end;
else
if rp>=(#out-1) then error("E_REF");end;
local mb=out[#out-rp];
for o=7,0,-1 do
local R=M(mb/(2^o))%2;
local bt=rbit(row,pr+R*256+256);
pr=pr*2+bt;
if R~=bt then for oo=o-1,0,-1 do pr=pr*2+rbit(row,pr);end;break;end;
end;
end;
out[#out+1]=pr%256;st=gt[st];
else
rbit(isR,st);
local ln=dLen()+2;local rIdx=ln-2;if rIdx>3 then rIdx=3;end;
local sl=dTree(pSlot[rIdx],6);local dist;
if sl<4 then dist=sl;
else
local msb=M(sl/2)-1;
dist=(2+(sl%2))*(2^msb);
if sl<14 then dist=dist+dRTree(msb,dist-sl,pS);
else dist=dist+rdir(msb-4)*16+dRTree(4,0,pL);end;
end;
if dist==4294967295 then ended=true;break;end;
if dist>=(#out-1) then error("E_REF");end;
if (#out-1+ln)>mOut then error("E_LIM");end;
rp=dist;local dd=dist+1;st=st<7 and 7 or 10;
for k=1,ln do out[#out+1]=out[#out-dd+1];end;
end;
end;
if not ended then error("E_EOS");end;
local ch={};for i=2,#out do ch[i-1]=c[out[i]];end;
return P(ch);
end;local f=D(b2);q=D(I);w=T(" ",1);if N then local flen=#f;local okb,bv=pcall(N,f);if not okb or bv==nil or (type(bv)~="buffer" and type(bv)~="userdata") then error("E_BUF");end;if type(buffer.len)=="function" then local okl,bl=pcall(buffer.len,bv);if not okl or bl~=flen then error("E_BUF");end;elseif type(buffer.tostring)=="function" then local oks,bs=pcall(buffer.tostring,bv);if not oks or bs~=f then error("E_BUF");end;end;f=bv;end;local x=p(E,q,"Crustfuscate"..T(" ",1));if type(x)~="function" then error("E_LOAD");end;return x(f);end)()(...);`;
}

export function buildVmLua() {
  const ksLua = "{" + KS.map((b) => "0x" + b.toString(16).padStart(2, "0")).join(",") + "}";
  return `local R=...;
local M=math.floor;
local KS=${ksLua};
return({
F=function(self,...)
local data=(type(R)=="string") and R or buffer.tostring(R);
local c1,p1,i1=51309,1746,7821;
local sec1,pos=self:sec(data,1,c1,p1,i1);
local sec2=self:sec(data,pos,c1,p1,i1);
local env=(getfenv and getfenv(1)) or _G;
local fn=self:make(sec2.protos[sec2.main],sec2,nil,env);
return fn(...);
end,
uleb=function(self,d,p)
local v,m=0,1;
while true do
local b=string.byte(d,p);p=p+1;
v=v+(b%128)*m;
if b<128 then return v,p;end;
m=m*128;
end;
end,
u32=function(self,d,p)
local a,b,c,e=string.byte(d,p,p+3);
return a+b*256+c*65536+e*16777216,p+4;
end,
i32=function(self,d,p)
local v;v,p=self:u32(d,p);
if v>=2147483648 then v=v-4294967296;end;
return v,p;
end,
bxor=function(self,a,b)
if bit32 and bit32.bxor then return bit32.bxor(a,b);end;
local r,m=0,1;
for _=1,8 do
local x,y=a%2,b%2;
if x~=y then r=r+m;end;
a,b,m=M(a/2),M(b/2),m*2;
end;
return r;
end,
sec=function(self,d,p,mc,mp,mi)
local nc;nc,p=self:uleb(d,p);nc=nc-mc;
local flag=string.byte(d,p);p=p+1;
local K={};
for i=1,nc do
local tag=string.byte(d,p);p=p+1;
if tag==0x57 or tag==0xCA then K[i]=nil;
elseif tag==0xA1 or tag==0x8C then K[i]=string.byte(d,p)~=0;p=p+1;
elseif tag==0x7B or tag==0x9E then local a,b=string.byte(d,p,p+1);K[i]=a+b*256;p=p+2;
elseif tag==0x65 then local v;v,p=self:i32(d,p);K[i]=-v;
elseif tag==0xDF then local lo,hi;lo,p=self:u32(d,p);hi,p=self:i32(d,p);K[i]=-(lo+hi*4294967296);
elseif tag==0x80 or tag==0xB2 then local v;v,p=self:u32(d,p);K[i]=v;
elseif tag==0xB4 then
local ln;ln,p=self:uleb(d,p);
local h1,h2=string.byte(d,p,p+1);
if h1==0xB1 and h2==0x09 then
local t={};
for j=1,ln-2 do t[j]=string.char(self:bxor(string.byte(d,p+1+j),KS[(j-1)%256+1]));end;
K[i]=table.concat(t);
else K[i]=string.sub(d,p,p+ln-1);end;
p=p+ln;
end;
end;
local np;np,p=self:uleb(d,p);np=np-mp;
local P={};
for pi=1,np do
local nu;nu,p=self:uleb(d,p);
local ups={};for u=1,nu do local uv;uv,p=self:uleb(d,p);ups[u]=uv;end;
local regs;regs,p=self:uleb(d,p);
local f3;f3,p=self:uleb(d,p);
local no;no,p=self:u32(d,p);
for _=1,no do local k;k,p=self:u32(d,p);if k%2==1 then _,p=self:u32(d,p);_,p=self:u32(d,p);end;end;
local ni;ni,p=self:uleb(d,p);ni=ni-mi;
local ins={};
for j=1,ni do
local w1,w2,op,w4;
w1,p=self:uleb(d,p);w2,p=self:uleb(d,p);op,p=self:uleb(d,p);w4,p=self:uleb(d,p);
ins[j]={w1,w2,op,w4};
end;
P[pi]={ups=ups,regs=regs,ins=ins};
end;
local main;main,p=self:uleb(d,p);
return {flag=flag,K=K,protos=P,main=main},p;
end,
rd=function(self,w,X,K)
local tag=w%8;local val=M(w/8);
if tag==5 then return X[val];end;
if tag==0 then return K[val];end;
return nil;
end,
jmp=function(self,pc,w)
local tag=w%8;local val=M(w/8);
if tag==1 then return pc+1+val;end;
if tag==4 then return pc+1-val;end;
return pc+1;
end,
make=function(self,proto,sec,ups,env)
local vm=self;
local upk=table.unpack or unpack;
local pck=table.pack or function(...) return {n=select("#",...),...};end;
return function(...)
local X={};local K=proto.K or sec.K;local ins=proto.ins;
local args=pck(...);local vargs={};local top=0;local pc=1;local cells={};
while pc<=#ins do
local t=ins[pc];local w1,w2,op,w4=t[1],t[2],t[3],t[4];
if op==91 then
local np=M(w4/8);
for i=1,np do X[i]=args[i];end;
vargs={};for i=np+1,args.n do vargs[i-np]=args[i];end;
pc=pc+1;
elseif op==37 then X[M(w4/8)]=vm:rd(w1,X,K);pc=pc+1;
elseif op==102 then X[M(w1/8)]=nil;pc=pc+1;
elseif op==104 then X[M(w2/8)]=X[M(w1/8)];pc=pc+1;
elseif op==31 then X[M(w4/8)]=(vm:rd(w1,X,K)==vm:rd(w2,X,K));pc=pc+1;
elseif op==133 then X[M(w4/8)]=not X[M(w2/8)];pc=pc+1;
elseif op==115 then
local nm=vm:rd(w2,X,K);
if nm=="getfenv" and not env.getfenv then X[M(w1/8)]=function() return env;end;
else X[M(w1/8)]=env[nm];end;
pc=pc+1;
elseif op==121 then X[M(w1/8)]=X[M(w4/8)][vm:rd(w2,X,K)];pc=pc+1;
elseif op==132 then X[M(w1/8)][vm:rd(w4,X,K)]=X[M(w2/8)];pc=pc+1;
elseif op==23 then X[M(w4/8)]=X[M(w2/8)][X[M(w1/8)]];pc=pc+1;
elseif op==53 then X[M(w1/8)][X[M(w2/8)]]=X[M(w4/8)];pc=pc+1;
elseif op==145 then X[M(w4/8)]={};pc=pc+1;
elseif op==126 then local o=X[M(w2/8)];local b=M(w4/8);X[b]=o[vm:rd(w1,X,K)];X[b+1]=o;pc=pc+1;
elseif op==82 then
local b=M(w2/8);local aw=M(w1/8);local rw=M(w4/8);
local na=(aw==0) and (top-b) or (aw-1);
local al={};for i=1,na do al[i]=X[b+i];end;
local res=pck(X[b](upk(al,1,na)));
if rw==0 then for i=1,res.n do X[b+i-1]=res[i];end;top=b+res.n-1;
else for i=1,rw-1 do X[b+i-1]=res[i];end;end;
pc=pc+1;
elseif op==68 then X[M(w4/8)]=X[M(w2/8)]+X[M(w1/8)];pc=pc+1;
elseif op==90 then X[M(w2/8)]=X[M(w4/8)]-X[M(w1/8)];pc=pc+1;
elseif op==88 then X[M(w1/8)]=X[M(w4/8)]*X[M(w2/8)];pc=pc+1;
elseif op==138 then X[M(w2/8)]=X[M(w4/8)]/X[M(w1/8)];pc=pc+1;
elseif op==92 then X[M(w2/8)]=X[M(w1/8)]%X[M(w4/8)];pc=pc+1;
elseif op==40 then X[M(w1/8)]=-X[M(w2/8)];pc=pc+1;
elseif op==141 then X[M(w1/8)]=#X[M(w2/8)];pc=pc+1;
elseif op==8 then X[M(w4/8)]=X[M(w1/8)]..X[M(w2/8)];pc=pc+1;
elseif op==48 then X[M(w4/8)]=X[M(w2/8)]>X[M(w1/8)];pc=pc+1;
elseif op==122 then X[M(w4/8)]=X[M(w2/8)]>=X[M(w1/8)];pc=pc+1;
elseif op==4 then X[M(w1/8)]=(X[M(w2/8)]==X[M(w4/8)]);pc=pc+1;
elseif op==105 then pc=vm:jmp(pc,w1);
elseif op==151 then if X[M(w1/8)] then pc=vm:jmp(pc,w4);else pc=pc+1;end;
elseif op==17 then if not X[M(w4/8)] then pc=vm:jmp(pc,w1);else pc=pc+1;end;
elseif op==89 then if X[M(w1/8)]==X[M(w2/8)] then pc=vm:jmp(pc,w4);else pc=pc+1;end;
elseif op==95 then if X[M(w1/8)]~=X[M(w4/8)] then pc=vm:jmp(pc,w2);else pc=pc+1;end;
elseif op==50 then
local cp=sec.protos[M(w2/8)];local cu={};
for ui,cw in ipairs(cp.ups) do
local d=cw%4;local sr=M(cw/4);
if d==1 then cu[ui]=X[sr];
elseif d==2 then cu[ui]=ups[sr+1];
else
if not cells[sr] then cells[sr]=setmetatable({},{__index=function() return X[sr];end,__newindex=function(_,_,v) X[sr]=v;end});end;
cu[ui]=cells[sr];
end;
end;
X[M(w1/8)]=vm:make(cp,sec,cu,env);pc=pc+1;
elseif op==24 then X[M(w4/8)]=ups[M(w2/8)+1];pc=pc+1;
elseif op==129 then X[M(w2/8)]=ups[M(w4/8)+1][1];pc=pc+1;
elseif op==79 then ups[M(w1/8)+1][1]=X[M(w2/8)];pc=pc+1;
elseif op==143 then
local from=M(w2/8);
for sr,cl in pairs(cells) do
if sr>=from then local val=X[sr];setmetatable(cl,nil);cl[1]=val;cells[sr]=nil;end;
end;
pc=pc+1;
elseif op==94 then local b=M(w4/8);for i=1,#vargs do X[b+i-1]=vargs[i];end;top=b+#vargs-1;pc=pc+1;
elseif op==57 then local b=M(w4/8);local n=M(w2/8);for i=1,n do X[b+i-1]=vargs[i];end;pc=pc+1;
elseif op==0 then local tbl=X[M(w4/8)];local st=M(w2/8)+1;local b=M(w4/8);for i=b+1,top do tbl[st+(i-b-1)]=X[i];end;pc=pc+1;
elseif op==67 then top=M(w1/8);pc=pc+1;
elseif op==2 then pc=pc+1;
elseif op==21 then return upk(X,M(w4/8),top);
elseif op==62 then return X[M(w2/8)];
elseif op==110 then return;
elseif op==200 then
local lf=loadstring or load;
local fn,err=lf(vm:rd(w1,X,K),"Crustfuscate");
if not fn then error(err);end;
return fn(...);
else pc=pc+1;end;
end;
end;
end,
}):F(select(2,...));`;
}

export function buildAntitamperLua() {
  return `local PROTECTED_BUILTINS = {
  pcall,
  xpcall,
  error,
  getfenv,
  setfenv,
  rawget,
  rawset,
  rawequal,
  getmetatable,
  setmetatable,
  select,
  type,
  tostring,
  tonumber,
  string.byte,
  string.char,
  string.sub,
  string.gsub,
  string.gmatch,
  string.format,
  table.concat,
  bit32.bxor,
  bit32.band,
  bit32.lshift,
  bit32.rshift,
  debug.info,
}
return PROTECTED_BUILTINS
`;
}

export function buildAtMetaLua() {
  const metaNames = [
    "pcall", "xpcall", "error", "getfenv", "setfenv", "rawget", "rawset", "rawequal",
    "getmetatable", "setmetatable", "select", "type", "tostring", "tonumber",
    "byte", "char", "sub", "gsub", "gmatch", "format", "concat",
    "bxor", "band", "lshift", "rshift", "info",
  ];
  return (
    "return {\n" +
    metaNames
      .map((n) => `  { source = "[C]", line = -1, name = "${n}", arity = 0, is_vararg = true },`)
      .join("\n") +
    "\n}\n"
  );
}

export function buildAtCasesLua() {
  return `return {
  { body = "return typeof(1)" },
  { body = "return 1 + 2" },
  { body = "error('probe')" },
  { body = "return string.sub('abc', 2, 2)" },
  { body = "return bit32.bxor(5, 3)" },
  { body = "return tostring(rawequal(1, 1))" },
  { body = "return string.byte('A')" },
  { body = "return select('#', 1, 2, 3)" },
}
`;
}

export function buildAtErrorsLua() {
  return `return {
  "OK:number",
  "OK:3",
  "ERR:probe",
  "OK:b",
  "OK:6",
  "OK:true",
  "OK:65",
  "OK:3",
}
`;
}

export function buildDefaultAssets() {
  return {
    "assets/meta.lua": buildMetaLua(),
    "assets/s2_flag.bin": buildS2Flag(),
    "assets/s2_consts.bin": buildS2Consts(),
    "assets/s2_prefix.bin": buildS2Prefix(),
    "assets/template.lua": buildTemplateLua(),
    "assets/vm.lua": buildVmLua(),
    "assets/antitamper.lua": buildAntitamperLua(),
    "assets/at_meta.lua": buildAtMetaLua(),
    "assets/at_cases.lua": buildAtCasesLua(),
    "assets/at_errors.lua": buildAtErrorsLua(),
  };
}

// Export all 10 dependencies as a single standalone ES module (.js) string
export function exportAssetsAsJsModule(assets) {
  const entries = Object.entries(assets).map(([key, val]) => {
    const safeName = key.replace(/[^a-zA-Z0-9]+/g, "_");
    if (val instanceof Uint8Array) {
      return `  // ${val.length} bytes (${safeName})\n  ${JSON.stringify(key)}: hexToBytes("${bytesToHex(val, "")}")`;
    }
    return `  ${JSON.stringify(key)}: ${JSON.stringify(val)}`;
  });
  return `// Standalone synthesized Crustfuscate runtime dependencies (ES Module)
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export const ASSETS = {
${entries.join(",\n")}
};

export default ASSETS;
`;
}
