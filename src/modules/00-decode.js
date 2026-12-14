// Off-main-thread body decoding: AES-CBC decrypt, zlib/raw inflate and UTF-8
// decode. SQLite page traversal and IndexedDB writes stay on the main thread,
// but this is the CPU-heavy half of a text import, and a small pool lets one
// large publication use more than one core.
//
// The pool size comes from the memory budget and the number of items left in
// the queue: a 2GB phone keeps one worker, a roomy desktop may run three, and
// a nearly finished batch does not leave idle workers behind.
const DECODE_WORKER_SOURCE=`var keyCache={};
function hexToBytes(h){var n=(h||'').length>>1,u=new Uint8Array(n);for(var i=0;i<n;i++)u[i]=parseInt(h.substr(i*2,2),16);return u}
function inflate(u8,fmt){var stream=new Blob([u8]).stream().pipeThrough(new DecompressionStream(fmt));return new Response(stream).arrayBuffer().then(function(b){return new Uint8Array(b)})}
function text(u8){return new TextDecoder('utf-8',{fatal:false}).decode(u8)}
async function importKey(hex){
  if(keyCache[hex])return keyCache[hex];
  var key=await crypto.subtle.importKey('raw',hexToBytes(hex),{name:'AES-CBC'},false,['decrypt']);
  keyCache[hex]=key;return key;
}
self.onmessage=async function(e){
  var m=e.data||{},id=m.id;
  try{
    var buf=await m.blob.arrayBuffer();
    var raw=new Uint8Array(buf),plain=null;
    try{
      var key=await importKey(m.keyHex);
      plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv:hexToBytes(m.ivHex)},key,buf));
    }catch(err){plain=null}
    var attempts=[];
    if(plain)attempts.push(['aes+zlib',plain,'deflate'],['aes+raw',plain,'deflate-raw']);
    attempts.push(['plain+zlib',raw,'deflate'],['plain+raw',raw,'deflate-raw']);
    for(var i=0;i<attempts.length;i++){
      try{
        var out=await inflate(attempts[i][1],attempts[i][2]);
        var html=text(out);
        if(html)return self.postMessage({id:id,ok:true,html:html,mode:attempts[i][0]});
      }catch(err){}
    }
    try{
      var txt=text(raw);
      if(/<\\s*[a-zA-Z!]/.test(txt))return self.postMessage({id:id,ok:true,html:txt,mode:'plain-text'});
    }catch(err){}
    self.postMessage({id:id,ok:false,error:'decode-failed'});
  }catch(err){
    self.postMessage({id:id,ok:false,error:String(err&&err.message||err)});
  }
};`;
let decodeWorkerUrl=null;
let decodePoolBudget=0;
let decodeSeq=0;
let decodeIdleTimer=null;
const decodeWorkers=[];
const decodeQueue=[];
const decodePoolStats={created:0,decoded:0,failed:0,fallbacks:0,peakActive:0};

function decodeWorkersSupported(){
  try{
    return typeof Worker==='function'&&typeof Blob==='function'&&typeof DecompressionStream==='function'
      &&typeof crypto!=='undefined'&&!!crypto.subtle&&typeof URL!=='undefined'&&typeof URL.createObjectURL==='function';
  }catch(e){return false}
}
function decodeWorkerUrlFor(){
  if(decodeWorkerUrl)return decodeWorkerUrl;
  decodeWorkerUrl=URL.createObjectURL(new Blob([DECODE_WORKER_SOURCE],{type:'text/javascript'}));
  return decodeWorkerUrl;
}
// 0 means "ask the memory budget". The queue overrides it with the number of
// remaining items so a final book does not spin up the whole pool.
function decodePoolSetBudget(n){
  decodePoolBudget=Math.max(0,Math.min(4,Number(n)||0));
  decodePoolPump();
}
function decodePoolLimit(){
  if(!decodeWorkersSupported())return 0;
  if(decodePoolBudget>0)return decodePoolBudget;
  try{return Math.max(0,Math.min(4,Number(memoryBudget().decodeWorkers)||1))}catch(e){return 1}
}
function decodePoolIdleWorker(){
  for(const rec of decodeWorkers)if(!rec.job)return rec;
  return null;
}
function decodeKillWorker(rec){
  const i=decodeWorkers.indexOf(rec);
  if(i>=0)decodeWorkers.splice(i,1);
  try{rec.worker.terminate()}catch(e){}
}
function decodePoolFallback(job,error){
  decodePoolStats.fallbacks++;
  // Keep the same fallback chain as the main thread; this also covers a worker
  // that failed to start or crashed halfway through a batch.
  decryptContentAny(job.blob,job.ki).then(
    r=>job.resolve(r),
    e=>{decodePoolStats.failed++;job.reject(e||new Error(error||'解码失败'))}
  );
}
function decodeEnsureWorker(){
  if(decodeWorkers.length>=decodePoolLimit())return null;
  try{
    const worker=new Worker(decodeWorkerUrlFor());
    const rec={worker,job:null};
    worker.onmessage=e=>{
      const m=e.data||{},job=rec.job;
      if(!job||job.id!==m.id)return;
      rec.job=null;
      if(m.ok){decodePoolStats.decoded++;job.resolve({html:m.html,mode:m.mode})}
      else decodePoolFallback(job,m.error);
      decodePoolPump();
    };
    worker.onerror=e=>{
      const job=rec.job;rec.job=null;
      const msg=String(e&&e.message||'解码线程出错');
      decodeKillWorker(rec);
      if(job)decodePoolFallback(job,msg);
      decodePoolPump();
    };
    worker.onmessageerror=()=>{
      const job=rec.job;rec.job=null;
      decodeKillWorker(rec);
      if(job)decodePoolFallback(job,'解码线程消息错误');
      decodePoolPump();
    };
    decodeWorkers.push(rec);
    decodePoolStats.created++;
    return rec;
  }catch(e){return null}
}
function decodePoolScheduleIdle(){
  try{clearTimeout(decodeIdleTimer)}catch(e){}
  decodeIdleTimer=setTimeout(()=>{
    decodeIdleTimer=null;
    if(decodeQueue.length||decodeWorkers.some(w=>!!w.job))return;
    decodePoolShutdown();
  },15000);
}
function decodePoolShutdown(){
  try{clearTimeout(decodeIdleTimer)}catch(e){}
  decodeIdleTimer=null;
  for(const rec of decodeWorkers.splice(0)){
    const job=rec.job;
    rec.job=null;
    try{rec.worker.terminate()}catch(e){}
    if(job)decodePoolFallback(job,'解码线程已关闭');
  }
  const rest=decodeQueue.splice(0);
  for(const job of rest)decodePoolFallback(job,'解码线程已关闭');
}
function decodePoolPump(){
  while(decodeQueue.length){
    const rec=decodePoolIdleWorker()||decodeEnsureWorker();
    if(!rec){
      // Only fall back when no worker exists at all (creation failed or the
      // feature is unavailable). If the pool is simply full, leave the job
      // queued; the next finished worker picks it up.
      if(!decodeWorkers.length||decodePoolLimit()<1){
        const rest=decodeQueue.splice(0);
        for(const job of rest)decodePoolFallback(job,'解码线程不可用');
      }
      break;
    }
    const job=decodeQueue.shift();
    job.id=++decodeSeq;
    rec.job=job;
    try{
      const wire=job.blob instanceof Blob?job.blob:new Blob([job.blob]);
      rec.worker.postMessage({id:job.id,keyHex:job.keyHex,ivHex:job.ivHex,blob:wire});
    }catch(e){
      rec.job=null;
      decodePoolFallback(job,e&&e.message||String(e));
    }
  }
  const busy=decodeWorkers.filter(w=>!!w.job).length;
  if(busy>decodePoolStats.peakActive)decodePoolStats.peakActive=busy;
  if(!decodeQueue.length&&!busy)decodePoolScheduleIdle();
}
function decodeKeyHex(u8){
  let out='';
  for(const b of u8)out+=b.toString(16).padStart(2,'0');
  return out;
}
// Drop-in replacement for decryptContentAny when a worker pool is available.
// Keeps the original blob so a worker failure can fall back to the main thread.
function decodeContentAny(blob,ki){
  const size=blob instanceof Blob?blob.size:Number(blob&&blob.length||0);
  if(!size||!ki||!ki.key)return decryptContentAny(blob,ki);
  if(!decodeWorkersSupported()||decodePoolLimit()<1)return decryptContentAny(blob,ki);
  if(decodeIdleTimer){try{clearTimeout(decodeIdleTimer)}catch(e){};decodeIdleTimer=null}
  const keyHex=decodeKeyHex(ki.key),ivHex=decodeKeyHex(ki.iv);
  return new Promise((resolve,reject)=>{
    decodeQueue.push({blob,ki,keyHex,ivHex,resolve,reject});
    decodePoolPump();
  });
}
function decodePoolSnapshot(){
  return {
    supported:decodeWorkersSupported(),
    limit:decodePoolLimit(),
    workers:decodeWorkers.length,
    busy:decodeWorkers.filter(w=>!!w.job).length,
    queued:decodeQueue.length,
    created:decodePoolStats.created,
    decoded:decodePoolStats.decoded,
    failed:decodePoolStats.failed,
    fallbacks:decodePoolStats.fallbacks,
    peakActive:decodePoolStats.peakActive
  };
}
