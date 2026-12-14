// Adaptive memory budget for background work (import queue, restore).
// The browser never reports physically free memory, so this module derives a
// conservative working budget from the JS heap limit (Chromium), deviceMemory
// and hardwareConcurrency. Background jobs ask it how many lanes may run and
// how large their stream caches may be, and call memoryCheckpoint() at safe
// points so a tight device backs off instead of reaching an OOM crash.
const MEM_STREAM_CHUNK=8*1024*1024;
const MEM_RESERVE_MIN=64*1024*1024;
const MEM_RESERVE_MAX=128*1024*1024;
const MEM_WORKING_MIN=48*1024*1024;
const MEM_WORKING_MAX=512*1024*1024;
const MEM_DB_STREAM_MIN=64*1024*1024;
const MEM_DB_STREAM_MAX=192*1024*1024;
const MEM_HIGH_WATER=0.78;
const MEM_PANIC_WATER=0.88;
let memTrimmers=null;
const memCounters={samples:0,peakUsed:0,pauses:0,waits:0,startedAt:Date.now()};

function memoryHeapSample(){
  try{
    const m=typeof performance!=='undefined'&&performance.memory;
    if(!m)return null;
    const used=Number(m.usedJSHeapSize||0),limit=Number(m.jsHeapSizeLimit||0);
    if(!used||!limit)return null;
    return {used,limit,total:Number(m.totalJSHeapSize||0)};
  }catch(e){return null}
}

function memoryCoreCount(){
  const cores=Number(typeof navigator!=='undefined'&&navigator.hardwareConcurrency||0);
  return cores>0?cores:4;
}

function memoryTier(){
  const dm=Number(typeof navigator!=='undefined'&&navigator.deviceMemory||0);
  const cores=Number(typeof navigator!=='undefined'&&navigator.hardwareConcurrency||0);
  if(dm&&dm<=2)return 'constrained';
  if(!dm&&cores&&cores<=4)return 'constrained';
  if(dm>=6&&(!cores||cores>=8))return 'roomy';
  return 'balanced';
}

// One call returns everything a background job needs. When the heap API is
// missing (Safari/Firefox) the tier defaults are used, so the result is still
// bounded instead of growing with the device's theoretical memory.
function memoryBudget(){
  const tier=memoryTier();
  const heap=memoryHeapSample();
  if(heap){
    memCounters.samples++;
    if(heap.used>memCounters.peakUsed)memCounters.peakUsed=heap.used;
  }
  const limit=heap?heap.limit:0;
  const used=heap?heap.used:0;
  let working;
  if(heap){
    const reserve=Math.min(MEM_RESERVE_MAX,Math.max(MEM_RESERVE_MIN,Math.round(limit*0.15)));
    const headroom=Math.max(0,limit-used-reserve);
    working=Math.round(headroom*0.5);
  }else{
    working=tier==='constrained'?MEM_WORKING_MIN:tier==='roomy'?256*1024*1024:128*1024*1024;
  }
  working=Math.min(MEM_WORKING_MAX,Math.max(MEM_WORKING_MIN,working));
  // A 2GB phone may report a large heap limit; cap the tier below the raw
  // headroom so the budget stays conservative on devices users actually have.
  const tierCap=tier==='constrained'?128*1024*1024:tier==='balanced'?256*1024*1024:MEM_WORKING_MAX;
  working=Math.min(tierCap,working);
  const pressure=heap?used/limit:0;
  let maxLanes=tier==='constrained'?1:2;
  if(pressure>MEM_PANIC_WATER)maxLanes=1;
  const totalStream=tier==='constrained'?8*1024*1024:tier==='roomy'?32*1024*1024:16*1024*1024;
  const streamCache=Math.min(totalStream,Math.max(8*1024*1024,Math.round(working*0.25)));
  let pageCache=Math.min(4*1024*1024,Math.max(1024*1024,Math.round(streamCache/Math.max(1,maxLanes)/4)));
  let chunkCache=Math.min(3,Math.max(1,Math.round((streamCache/Math.max(1,maxLanes)-pageCache)/MEM_STREAM_CHUNK)||1));
  const dbCap=tier==='constrained'?96*1024*1024:tier==='balanced'?160*1024*1024:MEM_DB_STREAM_MAX;
  let dbStream=Math.min(dbCap,Math.max(MEM_DB_STREAM_MIN,Math.round(working*0.4)));
  // Back off while the page is already under pressure. Only the caches shrink;
  // a running job is never killed, it pauses at its next checkpoint.
  if(pressure>MEM_PANIC_WATER){
    chunkCache=1;pageCache=1024*1024;dbStream=MEM_DB_STREAM_MIN;
  }else if(pressure>MEM_HIGH_WATER){
    chunkCache=Math.max(1,chunkCache-1);pageCache=Math.max(1024*1024,Math.round(pageCache/2));
  }
  let docBatch=Math.min(12*1024*1024,Math.max(2*1024*1024,Math.round(working*0.06)));
  if(tier==='constrained')docBatch=Math.min(docBatch,3*1024*1024);
  // Decode workers leave one core for the UI and the SQLite reader. More
  // workers mostly help text-heavy books; a 2GB phone gets one, and a page that
  // is already tight drops back to one until pressure falls.
  const cores=memoryCoreCount();
  let decodeWorkers=tier==='constrained'?1:tier==='roomy'?Math.min(3,Math.max(1,cores-1)):Math.min(2,Math.max(1,cores-1));
  if(pressure>MEM_HIGH_WATER)decodeWorkers=1;
  return {
    tier,heap:heap?{used,limit}:null,pressure,
    workingBytes:working,
    streamCacheBytes:streamCache,
    streamPageCacheBytes:pageCache,
    streamChunkCache:chunkCache,
    streamChunkBytes:MEM_STREAM_CHUNK,
    dbStreamBytes:dbStream,
    docBatchBytes:docBatch,
    maxLanes,
    decodeWorkers,
    tight:!!heap&&pressure>MEM_HIGH_WATER
  };
}

function memoryRegisterTrimmer(fn){
  if(typeof fn!=='function')return ()=>{};
  if(!memTrimmers)memTrimmers=new Set();
  memTrimmers.add(fn);
  return ()=>{if(memTrimmers)memTrimmers.delete(fn)};
}

function memoryTrimAll(){
  if(!memTrimmers)return 0;
  let n=0;
  for(const fn of [...memTrimmers]){try{fn();n++}catch(e){}}
  return n;
}

// Admission for a new lane. `extraBytes` is the caller's estimate of the work
// it is about to start; a tight page refuses new lanes but keeps the running
// one alive so nothing is lost.
function memoryCanStart(extraBytes){
  const b=memoryBudget();
  if(!b.heap)return true;
  const projected=(b.heap.used+Math.max(0,Number(extraBytes)||0))/b.heap.limit;
  if(projected>MEM_HIGH_WATER){memCounters.waits++;return false}
  return true;
}

// Called from an async import loop every N documents. It never aborts work; it
// trims caches and briefly yields so the browser can reclaim memory.
async function memoryCheckpoint(){
  const b=memoryBudget();
  if(b.heap&&b.pressure>MEM_PANIC_WATER){
    memCounters.pauses++;
    try{memoryTrimAll()}catch(e){}
    try{await new Promise(r=>setTimeout(r,120))}catch(e){}
  }
  return b;
}

function memoryStats(){
  const b=memoryBudget();
  return {
    tier:b.tier,
    heap:b.heap,
    pressure:Math.round(b.pressure*1000)/1000,
    workingBytes:b.workingBytes,
    streamCacheBytes:b.streamCacheBytes,
    streamPageCacheBytes:b.streamPageCacheBytes,
    streamChunkCache:b.streamChunkCache,
    dbStreamBytes:b.dbStreamBytes,
    docBatchBytes:b.docBatchBytes,
    maxLanes:b.maxLanes,
    decodeWorkers:b.decodeWorkers,
    tight:b.tight,
    trimmers:memTrimmers?memTrimmers.size:0,
    samples:memCounters.samples,
    peakUsed:memCounters.peakUsed,
    pauses:memCounters.pauses,
    waits:memCounters.waits
  };
}
