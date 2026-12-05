// One visible background task at a time (backup or restore). The import queue
// has its own two lanes; this status is for user-started long jobs.
const BACKGROUND_JOB_ID='backgroundJobV1';
let backgroundJob=null,backgroundJobSaveAt=0,backgroundJobSaveTimer=null;
async function readBackgroundJob(){
  if(backgroundJob)return backgroundJob;
  try{const rec=await reqP(tx('system').get(BACKGROUND_JOB_ID));backgroundJob=rec||null}catch(e){backgroundJob=null}
  return backgroundJob;
}
async function persistBackgroundJob(){
  if(!backgroundJob)return;
  try{await reqP(tx('system','readwrite').put({id:BACKGROUND_JOB_ID,...backgroundJob}))}catch(e){}
}
function scheduleBackgroundJobSave(){
  if(backgroundJobSaveTimer)return;
  const wait=Math.max(0,400-(Date.now()-backgroundJobSaveAt));
  backgroundJobSaveTimer=setTimeout(()=>{backgroundJobSaveTimer=null;backgroundJobSaveAt=Date.now();persistBackgroundJob()},wait);
}
async function updateBackgroundJobProgress(patch){
  if(!backgroundJob)return;
  Object.assign(backgroundJob,patch||{});
  scheduleBackgroundJobSave();
  try{updateLockIndicators(true)}catch(e){}
}
async function clearBackgroundJob(){
  backgroundJob=null;
  try{await reqP(tx('system','readwrite').delete(BACKGROUND_JOB_ID))}catch(e){}
  try{updateLockIndicators(true)}catch(e){}
}
async function markInterruptedBackgroundJob(){
  const job=await readBackgroundJob();
  if(!job||job.status!=='running')return job;
  job.status='interrupted';job.error='应用被关闭或系统中断';
  await persistBackgroundJob();
  return job;
}
async function runBackgroundJob(job,fn){
  backgroundJob={...job,status:'running',stage:'准备中',current:0,total:0,startedAt:Date.now()};
  await persistBackgroundJob();
  try{updateLockIndicators(true)}catch(e){}
  try{
    const result=await fn(updateBackgroundJobProgress);
    backgroundJob.status='done';backgroundJob.stage='已完成';backgroundJob.finishedAt=Date.now();
    await persistBackgroundJob();
    return result;
  }catch(e){
    backgroundJob.status='failed';backgroundJob.stage='失败';backgroundJob.error=String(e&&e.message||e||'');backgroundJob.finishedAt=Date.now();
    await persistBackgroundJob();
    throw e;
  }finally{
    try{updateLockIndicators(true)}catch(e){}
    setTimeout(()=>{if(backgroundJob&&backgroundJob.status!=='running')clearBackgroundJob()},8000);
  }
}
function backgroundJobLabel(job){
  if(!job)return '';
  return job.type==='backup'?'备份':job.type==='restore'?'恢复':job.type==='import'?'导入':'任务';
}
function showBackgroundJobStatus(){
  readBackgroundJob().then(job=>{
    if(!job){say(t('后台任务'),'没有正在运行的任务。');return}
    const total=Number(job.total||0),current=Number(job.current||0);
    const pct=total?Math.round(current/total*100):0;
    const hint=job.status==='interrupted'?(job.type==='restore'?'请重新选择同一个备份继续；已完成的书会自动跳过。':'备份输出无法保留，请重新开始备份。'):'';
    say(t('后台任务'),`${backgroundJobLabel(job)}：${job.status==='running'?'进行中':job.status==='done'?'已完成':job.status==='failed'?'失败':'已中断'}\n${job.stage||''}${total?`\n${current} / ${total}（${pct}%）`:''}${job.error?`\n\n${job.error}`:''}${hint?`\n\n${hint}`:''}`);
  }).catch(()=>say(t('后台任务'),'读取任务状态失败。'));
}
