// Streaming JSON/Base64 sinks, packed-value writers and restore ID remapping.
// Library backup and restore: streaming JSON, Base64 sinks, ID remapping and
// the encrypted-vault backup path.

async function streamFromB64(s){
 const bin=atob(s),u=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++){
  u[i]=bin.charCodeAt(i);
  if((i&0x7ffff)===0x7ffff)await tick();
 }
 return u;
}
function tick(){return new Promise(r=>setTimeout(r,0))}
// Stream the backup JSON directly into small Blob parts. This keeps only a
// ~1 MB text buffer plus the current media Blob in JavaScript memory instead of
// materialising the whole (often 300 MB+) Base64 JSON as strings.
function createJsonSink(){
 const parts=[];let buf='';
 const flush=()=>{if(buf){parts.push(new Blob([buf]));buf=''}};
 return {write(s){if(!s)return;buf+=s;if(buf.length>=0x100000)flush()},parts(){flush();return parts}};
}
async function writeBase64(u8,sink,onBytes,state){
 const BLOCK=3*0x8000;
 for(let i=0;i<u8.length;i+=BLOCK){
  const block=u8.subarray(i,Math.min(i+BLOCK,u8.length));
  let bin='';
  for(let j=0;j<block.length;j+=0x8000)bin+=String.fromCharCode(...block.subarray(j,Math.min(j+0x8000,block.length)));
  await sink.write(btoa(bin));
  if(onBytes)onBytes(block.length);
  if(Date.now()-state.lastYield>60){await tick();state.lastYield=Date.now()}
 }
}
async function writeBlobBase64(blob,sink,onBytes,state){
 const BLOCK=3*0x8000;
 for(let i=0;i<blob.size;i+=BLOCK){
  const block=new Uint8Array(await blob.slice(i,Math.min(i+BLOCK,blob.size)).arrayBuffer());
  let bin='';
  for(let j=0;j<block.length;j+=0x8000)bin+=String.fromCharCode(...block.subarray(j,Math.min(j+0x8000,block.length)));
  await sink.write(btoa(bin));
  if(onBytes)onBytes(block.length);
  if(Date.now()-state.lastYield>60){await tick();state.lastYield=Date.now()}
 }
}
async function writePackedValue(v,sink,onBytes,state){
 if(v instanceof Blob){
  await sink.write('{"__offlineType":"Blob","mime":'+JSON.stringify(v.type||'')+',"data":"');
  await writeBlobBase64(v,sink,onBytes,state);
  await sink.write('"}');return;
 }
 if(v instanceof ArrayBuffer){
  await sink.write('{"__offlineType":"ArrayBuffer","data":"');
  await writeBase64(new Uint8Array(v),sink,onBytes,state);
  await sink.write('"}');return;
 }
 if(ArrayBuffer.isView(v)){
  await sink.write('{"__offlineType":'+JSON.stringify(v.constructor.name)+',"data":"');
  await writeBase64(new Uint8Array(v.buffer,v.byteOffset,v.byteLength),sink,onBytes,state);
  await sink.write('"}');return;
 }
 if(v===null||typeof v==='number'||typeof v==='boolean'||typeof v==='string'){
  if(typeof v==='string'&&onBytes&&v.length>512)onBytes(v.length*2);
  await sink.write(typeof v==='number'&&!Number.isFinite(v)?'null':JSON.stringify(v));return;
 }
 if(Array.isArray(v)){
  await sink.write('[');
  for(let i=0;i<v.length;i++){if(i)await sink.write(',');await writePackedValue(v[i],sink,onBytes,state);if(Date.now()-state.lastYield>50){await tick();state.lastYield=Date.now()}}
  await sink.write(']');return;
 }
 if(typeof v==='object'){
  await sink.write('{');let first=true;
  for(const [k,x] of Object.entries(v)){
   if(x===undefined||typeof x==='function'||typeof x==='symbol')continue;
   if(!first)await sink.write(',');first=false;
   await sink.write(JSON.stringify(k)+':');
   await writePackedValue(x,sink,onBytes,state);
   if(Date.now()-state.lastYield>50){await tick();state.lastYield=Date.now()}
  }
  await sink.write('}');return;
 }
 await sink.write('null');
}
async function unpackValue(v){
  if(Array.isArray(v)){const out=[];for(const x of v)out.push(await unpackValue(x));return out}
  if(v&&typeof v==='object'){
   if(v.__offlineType){const u=await streamFromB64(v.data||'');if(v.__offlineType==='Blob')return new Blob([u],{type:v.mime||'application/octet-stream'});if(v.__offlineType==='ArrayBuffer')return u.buffer;const C=window[v.__offlineType];if(typeof C==='function'&&C.BYTES_PER_ELEMENT)return new C(u.buffer);return u;}
   const o={};for(const [k,x] of Object.entries(v))o[k]=await unpackValue(x);return o;
  }
  return v;
}
