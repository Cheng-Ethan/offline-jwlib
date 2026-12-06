// One visible background task at a time (backup or restore). The import queue
// has its own two lanes; this status is for user-started long jobs.
const BACKGROUND_JOB_ID='backgroundJobV1';
let backgroundJob=null,backgroundJobSaveAt=0,backgroundJobSaveTimer=null;
let backgroundJobCancelRequested=false,jobCardHidden=false,jobCard=null,jobCardRefs=null;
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
  if(!jobCardHidden)renderJobCard();
}
async function clearBackgroundJob(){
  backgroundJob=null;
  try{await reqP(tx('system','readwrite').delete(BACKGROUND_JOB_ID))}catch(e){}
  try{updateLockIndicators(true)}catch(e){}
  hideJobCard();
}
async function markInterruptedBackgroundJob(){
  const job=await readBackgroundJob();
  if(!job||job.status!=='running')return job;
  job.status='interrupted';job.error='应用被关闭或系统中断';
  await persistBackgroundJob();
  return job;
}
function backgroundJobCancelled(){return backgroundJobCancelRequested}
async function requestBackgroundJobCancel(){
  if(!backgroundJob||backgroundJob.status!=='running')return;
  const ok=await askConfirm(t('停止并放弃'),t('当前任务的进度会被清除，未完成的备份文件也会删除。'),t('停止并放弃'));
  if(!ok||!backgroundJob||backgroundJob.status!=='running')return;
  backgroundJobCancelRequested=true;
  backgroundJob.stage='正在停止并清理…';
  scheduleBackgroundJobSave();
  try{updateLockIndicators(true)}catch(e){}
  renderJobCard();
}
function backgroundJobCanCancel(job){
  return !!job&&job.status==='running'&&(job.type==='backup'||job.type==='restore');
}
async function runBackgroundJob(job,fn){
  backgroundJobCancelRequested=false;jobCardHidden=false;
  backgroundJob={...job,status:'running',stage:'准备中',current:0,total:0,recent:[],startedAt:Date.now()};
  await persistBackgroundJob();
  try{updateLockIndicators(true)}catch(e){}
  showJobCard();
  try{
    const result=await fn(updateBackgroundJobProgress);
    if(!backgroundJob)return result;
    backgroundJob.status='done';backgroundJob.stage='已完成';backgroundJob.finishedAt=Date.now();
    await persistBackgroundJob();
    renderJobCard();
    return result;
  }catch(e){
    const cancelled=!!(e&&e.cancelled)||backgroundJobCancelRequested;
    backgroundJob.status=cancelled?'cancelled':'failed';
    backgroundJob.stage=cancelled?'已取消':'失败';
    backgroundJob.error=String(e&&e.message||e||'');
    backgroundJob.finishedAt=Date.now();
    await persistBackgroundJob();
    renderJobCard();
    throw e;
  }finally{
    try{updateLockIndicators(true)}catch(e){}
    setTimeout(()=>{if(backgroundJob&&backgroundJob.status!=='running')clearBackgroundJob()},12000);
  }
}
function backgroundJobLabel(job){
  if(!job)return '';
  return job.type==='backup'?'备份':job.type==='restore'?'恢复':job.type==='import'?'导入':'任务';
}
function jobStatusText(job){
  if(!job)return '';
  if(job.status==='running')return t('进行中');
  if(job.status==='done')return t('已完成');
  if(job.status==='failed')return t('失败');
  if(job.status==='cancelled')return t('已取消');
  return t('已中断');
}
function ensureJobCard(){
  if(jobCard&&document.body.contains(jobCard))return jobCard;
  const card=document.createElement('div');card.id='backgroundJobCard';
  card.style.cssText='position:fixed;left:12px;right:12px;bottom:calc(86px + env(safe-area-inset-bottom));z-index:48;max-width:520px;margin:0 auto;background:var(--paper,#fff);color:var(--ink,#172026);border:1px solid var(--line,#d8dee4);border-radius:14px;padding:13px 14px;box-shadow:0 12px 36px rgba(20,40,50,.22);font:13px/1.45 system-ui,-apple-system,sans-serif';
  const top=document.createElement('div');top.style.cssText='display:flex;align-items:center;gap:8px;margin-bottom:4px';
  const title=document.createElement('strong');title.style.cssText='font-size:14px;flex:1;min-width:0';
  const hide=document.createElement('button');hide.type='button';hide.className='iconbtn';hide.style.cssText='padding:2px 7px;min-width:30px;min-height:30px';hide.title=t('隐藏进度');hide.textContent='×';hide.onclick=()=>{jobCardHidden=true;hideJobCard()};
  top.append(title,hide);
  const stage=document.createElement('div');stage.style.cssText='color:var(--muted,#5d7079);font-size:12px;white-space:pre-wrap;margin-bottom:7px';
  const bar=document.createElement('div');bar.style.cssText='height:5px;border-radius:99px;background:var(--green2,#e7efea);overflow:hidden;margin-bottom:7px';
  const fill=document.createElement('div');fill.style.cssText='height:100%;width:0;background:var(--green,#35684b);transition:width .2s';
  bar.appendChild(fill);
  const stats=document.createElement('div');stats.style.cssText='font-size:12px;color:var(--muted,#5d7079);margin-bottom:6px;white-space:pre-wrap';
  const recent=document.createElement('div');recent.style.cssText='font-size:12px;color:var(--muted,#5d7079);margin-bottom:8px;white-space:pre-wrap';
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap';
  card.append(top,stage,bar,stats,recent,actions);
  document.body.appendChild(card);
  jobCard=card;jobCardRefs={title,stage,fill,stats,recent,actions};
  return card;
}
function renderJobCard(){
  if(!backgroundJob||jobCardHidden)return;
  ensureJobCard();
  const refs=jobCardRefs,job=backgroundJob;
  const total=Number(job.total||0),current=Number(job.current||0);
  const pct=job.bytesTotal>0?Math.min(100,Math.round(Number(job.bytesDone||0)/Number(job.bytesTotal)*100)):(total?Math.min(99,Math.round(current/total*100)):0);
  refs.title.textContent=`${backgroundJobLabel(job)} · ${jobStatusText(job)}`;
  let stage=job.stage||'';
  if(job.title&&job.status==='running')stage=`${job.title}\n${stage}`;
  if(job.error&&job.status!=='cancelled'&&job.status!=='running')stage=`${stage}\n${job.error}`;
  if(job.status==='interrupted')stage=`${stage}\n${job.type==='restore'?'重新选择同一个备份后，已完成的书会自动跳过。':'可以选择继续上次备份，或放弃并删除未完成的文件。'}`;
  refs.stage.textContent=stage;
  refs.fill.style.width=pct+'%';
  let stats='';
  if(total)stats+=`${t('第')} ${current} / ${total} ${t('份资料')}`;
  if(job.bytesTotal>0)stats+=`${stats?' · ':''}${fmtMb(job.bytesDone||0)} / ${fmtMb(job.bytesTotal)}（${pct}%）`;
  else if(job.bytesDone>0)stats+=`${stats?' · ':''}${fmtMb(job.bytesDone)}`;
  refs.stats.textContent=stats;
  const list=Array.isArray(job.recent)?job.recent:[];
  refs.recent.textContent=list.length?`${t('已完成')}：${list.join('、')}`:'';
  refs.actions.innerHTML='';
  const btn=(label,fn,secondary)=>{const b=document.createElement('button');b.type='button';b.className='btn'+(secondary?' secondary':'');b.style.cssText='padding:7px 11px;font-size:12px';b.textContent=t(label);b.onclick=fn;refs.actions.appendChild(b)};
  if(backgroundJobCanCancel(job))btn('停止并放弃',()=>requestBackgroundJobCancel(),true);
  else if(job.status==='interrupted'&&job.type==='backup')btn('继续上次备份',()=>resumeInterruptedBackup(),false);
  else if(job.status==='interrupted'&&job.type==='restore')btn('重新选择备份',()=>{hideJobCard();openBackupPanel('restore')},false);
  if(job.status==='interrupted')btn('放弃',()=>discardInterruptedJob(),true);
  if(job.status!=='running'&&job.status!=='interrupted')btn('关闭',()=>{hideJobCard()},true);
  jobCard.style.display='block';
}
function showJobCard(){
  jobCardHidden=false;
  if(backgroundJob)renderJobCard();
}
function hideJobCard(){
  if(jobCard)jobCard.style.display='none';
}
function showBackgroundJobStatus(){
  readBackgroundJob().then(job=>{
    if(!job){say(t('后台任务'),'没有正在运行的任务。');return}
    if(job.status==='done'||job.status==='cancelled'||job.status==='failed'){
      const total=Number(job.total||0),current=Number(job.current||0);
      const pct=total?Math.round(current/total*100):0;
      say(t('后台任务'),`${backgroundJobLabel(job)}：${jobStatusText(job)}\n${job.stage||''}${total?`\n${current} / ${total}（${pct}%）`:''}${job.error&&job.status==='failed'?`\n\n${job.error}`:''}`);
      return;
    }
    showJobCard();
  }).catch(()=>say(t('后台任务'),'读取任务状态失败。'));
}
async function discardInterruptedJob(){
  const job=backgroundJob||await readBackgroundJob();
  const type=job&&job.type||'backup';
  const ok=await askConfirm(t('放弃未完成的任务'),t('未完成的临时文件和断点会被删除，之后启动不会再提示。'),t('放弃'));
  if(!ok)return;
  if(type==='restore'){
    try{await clearRestoreCheckpoint()}catch(e){}
  }else{
    try{await discardBackupCheckpoint()}catch(e){}
  }
  await clearBackgroundJob();
  try{updateLockIndicators(true)}catch(e){}
  say(t('已放弃'),t('未完成的临时文件已清理。'));
}
async function resumeInterruptedBackup(){
  let ck=null;try{ck=await readBackupCheckpoint()}catch(e){}
  if(!ck){say(t('无法继续'),t('没有找到未完成的备份文件。'));return}
  let password='';
  if(ck.header&&ck.header.encrypted){
    password=prompt(t('输入上次备份的密码'));
    if(password===null)return;
  }
  hideJobCard();
  runBackgroundJob({type:'backup',label:'备份'},progress=>exportBackup({...ck.options,resume:true,password,background:true,onProgress:progress}))
    .catch(err=>{if(!(err&&err.cancelled))say(t('备份失败'),err&&err.message||String(err))});
}
async function offerUnfinishedJobs(){
  let ck=null;try{ck=await readBackupCheckpoint()}catch(e){}
  let job=null;try{job=await readBackgroundJob()}catch(e){}
  if(ck){
    backgroundJob={...job,type:'backup',status:'interrupted',stage:job&&job.stage?job.stage:'上次备份未完成',current:Number(ck.books&&ck.books.length||0),total:Number(ck.total||0),recent:job&&job.recent||[],bytesDone:Number(ck.bytes||0)};
    renderJobCard();
    return;
  }
  if(job&&job.status==='interrupted'){
    backgroundJob=job;
    renderJobCard();
  }
}
