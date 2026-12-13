// Cryptography and decompression primitives.
// Everything here is pure: it takes bytes/base64 and returns bytes or text.
// No module state, no DOM, no IndexedDB.
const XOR='11cbb5587e32846d4c26790c633da289f66fe5842a3a585ce1bc3a294af5ada7';
// Large bodies go through the browser's asynchronous decompressor: pako runs
// on the main thread and a 1-2MB article would block the UI and the second
// import lane while it expands. Small blocks stay synchronous because the
// stream API costs more than it saves there.
const INFLATE_ASYNC_MIN=64*1024;

function randomBytes(n){const u=new Uint8Array(n);crypto.getRandomValues(u);return u}

function toB64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode(...u8.subarray(i,i+0x8000));return btoa(s)}

function fromB64(s){const bin=atob(String(s||''));const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}

function bytesHex(s){return new Uint8Array(s.match(/.{2}/g).map(x=>parseInt(x,16)))}

function xor(a,b){const o=new Uint8Array(a.length);for(let i=0;i<a.length;i++)o[i]=a[i]^b[i];return o}

let _aesTables=null;

function aesTables(){
  if(_aesTables)return _aesTables;
  const xtime=a=>((a<<1)^((a&0x80)?0x1b:0))&0xff;
  const exp=new Uint8Array(512),log=new Uint8Array(256);
  let x=1;
  for(let i=0;i<255;i++){exp[i]=x;log[x]=i;x=xtime(x)^x;}
  for(let i=255;i<512;i++)exp[i]=exp[i-255];
  const gmul=(a,b)=>(a&&b)?exp[log[a]+log[b]]:0;
  const rotl8=(a,n)=>((a<<n)|(a>>>(8-n)))&0xff;
  const sbox=new Uint8Array(256),invSbox=new Uint8Array(256);
  for(let a=0;a<256;a++){
    const inv=a?exp[255-log[a]]:0;
    const s=(inv^rotl8(inv,1)^rotl8(inv,2)^rotl8(inv,3)^rotl8(inv,4)^0x63)&0xff;
    sbox[a]=s;invSbox[s]=a;
  }
  const M9=new Uint8Array(256),M11=new Uint8Array(256),M13=new Uint8Array(256),M14=new Uint8Array(256);
  for(let i=0;i<256;i++){M9[i]=gmul(i,9);M11[i]=gmul(i,11);M13[i]=gmul(i,13);M14[i]=gmul(i,14);}
  return (_aesTables={sbox,invSbox,M9,M11,M13,M14});
}

function aesExpandKey(key){
  const {sbox}=aesTables();
  const w=new Uint8Array(176);w.set(key);
  let rcon=1;
  for(let i=4;i<44;i++){
    let t0=w[(i-1)*4],t1=w[(i-1)*4+1],t2=w[(i-1)*4+2],t3=w[(i-1)*4+3];
    if(i%4===0){
      const tmp=t0;
      t0=sbox[t1]^rcon;t1=sbox[t2];t2=sbox[t3];t3=sbox[tmp];
      rcon=((rcon<<1)^((rcon&0x80)?0x1b:0))&0xff;
    }
    w[i*4]=w[(i-4)*4]^t0;w[i*4+1]=w[(i-4)*4+1]^t1;w[i*4+2]=w[(i-4)*4+2]^t2;w[i*4+3]=w[(i-4)*4+3]^t3;
  }
  return w;
}

function invShiftRows(s){
  let t=s[1];s[1]=s[13];s[13]=s[9];s[9]=s[5];s[5]=t;
  t=s[2];s[2]=s[10];s[10]=t;
  t=s[6];s[6]=s[14];s[14]=t;
  t=s[3];s[3]=s[7];s[7]=s[11];s[11]=s[15];s[15]=t;
}

function aesDecryptBlock(input,w){
  const {invSbox,M9,M11,M13,M14}=aesTables();
  const s=new Uint8Array(16);
  for(let i=0;i<16;i++)s[i]=input[i]^w[160+i];
  for(let round=9;round>0;round--){
    invShiftRows(s);
    for(let i=0;i<16;i++)s[i]=invSbox[s[i]];
    for(let i=0;i<16;i++)s[i]^=w[round*16+i];
    for(let c=0;c<4;c++){
      const i=c*4,a0=s[i],a1=s[i+1],a2=s[i+2],a3=s[i+3];
      s[i]=M14[a0]^M11[a1]^M13[a2]^M9[a3];
      s[i+1]=M9[a0]^M14[a1]^M11[a2]^M13[a3];
      s[i+2]=M13[a0]^M9[a1]^M14[a2]^M11[a3];
      s[i+3]=M11[a0]^M13[a1]^M9[a2]^M14[a3];
    }
  }
  invShiftRows(s);
  for(let i=0;i<16;i++)s[i]=invSbox[s[i]];
  for(let i=0;i<16;i++)s[i]^=w[i];
  return s;
}

function aesCbcDecryptBytes(data,key,iv){
  if(data.length%16)throw new Error('AES 密文长度无效');
  const w=aesExpandKey(key);
  const out=new Uint8Array(data.length);
  let prev=iv;
  for(let off=0;off<data.length;off+=16){
    const block=aesDecryptBlock(data.subarray(off,off+16),w);
    for(let i=0;i<16;i++)out[off+i]=block[i]^prev[i];
    prev=data.subarray(off,off+16);
  }
  const p=out[out.length-1];
  if(p<1||p>16||p>out.length)throw new Error('AES 填充无效');
  for(let i=out.length-p;i<out.length;i++)if(out[i]!==p)throw new Error('AES 填充无效');
  return out.subarray(0,out.length-p);
}

function rotr(x,n){return ((x>>>n)|(x<<(32-n)))>>>0}

const SHA_K=new Uint32Array([
0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);

function sha256Bytes(msg){
  const H=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const l=msg.length,bitLen=l*8;
  const total=(((l+9)+63)>>6)<<6;
  const data=new Uint8Array(total);data.set(msg);data[l]=0x80;
  const dv=new DataView(data.buffer);
  dv.setUint32(total-8,Math.floor(bitLen/0x100000000));
  dv.setUint32(total-4,bitLen>>>0);
  const w=new Uint32Array(64);
  for(let off=0;off<total;off+=64){
    for(let i=0;i<16;i++)w[i]=dv.getUint32(off+i*4);
    for(let i=16;i<64;i++){
      const s0=rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3);
      const s1=rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10);
      w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    let a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for(let i=0;i<64;i++){
      const S1=rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch=(e&f)^(~e&g);
      const t1=(h+S1+ch+SHA_K[i]+w[i])>>>0;
      const S0=rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj=(a&b)^(a&c)^(b&c);
      const t2=(S0+maj)>>>0;
      h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
    }
    H[0]=(H[0]+a)>>>0;H[1]=(H[1]+b)>>>0;H[2]=(H[2]+c)>>>0;H[3]=(H[3]+d)>>>0;
    H[4]=(H[4]+e)>>>0;H[5]=(H[5]+f)>>>0;H[6]=(H[6]+g)>>>0;H[7]=(H[7]+h)>>>0;
  }
  const out=new Uint8Array(32),odv=new DataView(out.buffer);
  for(let i=0;i<8;i++)odv.setUint32(i*4,H[i]);
  return out;
}

function hasWebCrypto(){try{return typeof crypto!=='undefined'&&crypto&&crypto.subtle&&typeof crypto.subtle.digest==='function'&&typeof crypto.subtle.importKey==='function'}catch(e){return false}}

async function sha256Digest(msg){if(hasWebCrypto()){try{return new Uint8Array(await crypto.subtle.digest('SHA-256',msg))}catch(e){}}return sha256Bytes(msg)}

async function aesCbcDecryptData(blob,ki){
  if(hasWebCrypto()){
    const key=await crypto.subtle.importKey('raw',ki.key,{name:'AES-CBC'},false,['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv:ki.iv},key,blob));
  }
  return aesCbcDecryptBytes(blob,ki.key,ki.iv);
}

async function keyIv(pub){let parts=[pub.lang,pub.symbol,pub.year];if(Number(pub.issue||0)!==0)parts.push(pub.issue);const digest=await sha256Digest(new TextEncoder().encode(parts.join('_')));const full=xor(digest,bytesHex(XOR));return {key:full.slice(0,16),iv:full.slice(16,32)}}

function canStreamInflate(){return typeof DecompressionStream!=='undefined'&&typeof Blob!=='undefined'&&typeof Response!=='undefined'}

async function inflateWithStream(data,format){
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflateZlib(data){
  const large=(Number(data&&data.byteLength)||0)>=INFLATE_ASYNC_MIN;
  if(large&&canStreamInflate()){
    try{return await inflateWithStream(data,'deflate')}catch(e){}
  }
  if(window.pako&&typeof window.pako.inflate==='function')return window.pako.inflate(data);
  if(canStreamInflate())return inflateWithStream(data,'deflate');
  throw new Error('内置解压组件未能加载，请重新打开完整的单文件 HTML。');
}

async function inflateRaw(data){
  const large=(Number(data&&data.byteLength)||0)>=INFLATE_ASYNC_MIN;
  if(large&&canStreamInflate()){
    try{return await inflateWithStream(data,'deflate-raw')}catch(e){}
  }
  if(window.pako&&typeof window.pako.inflateRaw==='function')return window.pako.inflateRaw(data);
  if(canStreamInflate())return inflateWithStream(data,'deflate-raw');
  throw new Error('内置 raw 解压组件未能加载，请重新打开完整的单文件 HTML。');
}

async function decryptContent(blob,ki){if(!blob||!blob.length)return '';const plain=await aesCbcDecryptData(blob,ki);const inflated=await inflateZlib(new Uint8Array(plain));return new TextDecoder('utf-8').decode(inflated)}

async function decryptContentAny(blob,ki){
  if(!blob||!blob.length)return {html:'',mode:'empty'};
  let plain=null,aesErr=null;
  try{
    plain=await aesCbcDecryptData(blob,ki);
  }catch(e){aesErr=e}
  const attempts=[];
  if(plain){attempts.push(['aes+zlib',()=>inflateZlib(plain)],['aes+raw',()=>inflateRaw(plain)]);}
  attempts.push(['plain+zlib',()=>inflateZlib(new Uint8Array(blob))],['plain+raw',()=>inflateRaw(new Uint8Array(blob))]);
  for(const [mode,fn] of attempts){
    try{const out=await fn();const html=new TextDecoder('utf-8',{fatal:false}).decode(out);if(html&&html.length)return {html,mode};}catch(e){}
  }
  try{const txt=new TextDecoder('utf-8',{fatal:false}).decode(new Uint8Array(blob));if(/<\s*[a-zA-Z!]/.test(txt))return {html:txt,mode:'plain-text'};}catch(e){}
  throw aesErr||new Error('无法解码内容');
}
