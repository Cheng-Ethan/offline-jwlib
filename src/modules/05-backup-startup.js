// Startup and final boot. This file closes the shared IIFE, so it must stay
// last in project.json.
let appBooted=false;

function bootNavigationInfo(){
  try{
    const nav=(typeof performance!=='undefined'&&performance.getEntriesByType)?performance.getEntriesByType('navigation')[0]:null;
    const count=Number(sessionStorage.getItem('offlineLibraryBootCount')||0)+1;
    sessionStorage.setItem('offlineLibraryBootCount',String(count));
    return {type:nav&&nav.type?nav.type:'',count};
  }catch(e){return {count:0}}
}
async function bootApp(){
  installViewportFit();
  const bootInfo=bootNavigationInfo();
  logDiag('info','打开页面',bootInfo);
  const endBoot=perfStart('启动');
  watchLongTasks();
  try{
    applyI18n();
    let step=perfStart('启动：数据库与迁移');
    await openDB();await ensureMigrated();await ensureCategoryIds();
    try{await markInterruptedBackgroundJob()}catch(e){}
    try{await cleanupRestoreTemps()}catch(e){}
    try{await ensureBibleHtmlCacheVersion()}catch(e){}
    // One-time, non-blocking: split existing Bibles into per-chapter assets so
    // scripture popups stop reading the whole Bible every time.
    scheduleBibleSplit();
    scheduleBibleRepair();
    step();
    if(lockEnabled()&&vaultKey)await refreshLockSourceStates();
    if(lockEnabled()&&vaultKey){try{await sealLockedNames()}catch(e){logDiag('warn','加密遗留文件名失败',{message:e&&e.message||String(e)})}}
    step=perfStart('启动：读取阅读位置');
    await loadReaderCache();
    step();
    step=perfStart('启动：渲染书库');
    await renderBooks();
    step();
    const startTab=readerCacheTab||'home';
    step=perfStart('启动：首屏',{tab:startTab});
    if(startTab!=='home')await setPrimaryNav(startTab,{});
    else if(sectionViews.home)await activateTab('home',false,{});
    step();
    appBooted=true;
    try{setTimeout(()=>warmBibleSourceDb(),2000)}catch(e){}
    try{scheduleImportQueue(800)}catch(e){}
    try{sessionStorage.removeItem('offlineLibraryDbRecoveryAt');sessionStorage.removeItem('offlineLibraryDbRecoveryCount')}catch(e){}
    updateLockIndicators(true);
    try{offerUnfinishedJobs()}catch(e){}
    // Never block the first screen with the app-lock setup. A new project or a
    // cleared store starts with no lock; an auto-opened modal made the whole
    // library look frozen. Use the non-blocking banner instead; the modal opens
    // only when the user taps its "启用" button.
    if(!lockEnabled()&&!lockSkipped()){
      setLockAttention(true);
      updateLockIndicators(true);
    }
  }catch(e){say('本地存储不可用','当前浏览器或容器未允许本地存储，无法保存图书：'+e.message)}
  finally{endBoot()}
}
window.addEventListener('pagehide',()=>{saveReaderCache().catch(()=>{});closeSourceDbs();if(lockEnabled()&&vaultKey)lockHiddenAt=Date.now()});
window.addEventListener('pageshow',()=>{
  if(lockEnabled()&&vaultKey&&lockHiddenAt){
    const mins=Number((lockMeta()||{}).timeout||5);
    if(!importBusy&&Date.now()-lockHiddenAt>=mins*60000)lockNow();
    if(!importBusy)lockHiddenAt=0;
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){
    saveReaderCache().catch(()=>{});
    if(lockEnabled()&&vaultKey)lockHiddenAt=Date.now();
    return;
  }
  if(lockEnabled()&&vaultKey&&lockHiddenAt){
    const mins=Number((lockMeta()||{}).timeout||5);
    if(!importBusy&&Date.now()-lockHiddenAt>=mins*60000)lockNow();
    if(!importBusy)lockHiddenAt=0;
  }
  try{setTimeout(()=>warmBibleSourceDb(),2000)}catch(e){}
  try{scheduleImportQueue(1000)}catch(e){}
});
(async()=>{
  applyI18n();bindLockUI();
  if(!lockMeta())await ensureLockMetaLoaded();
  if(lockEnabled())clearRecentReaderSearches();
  if(lockEnabled()&&!vaultKey){showLockScreen();return}
  await bootApp();
})();
})();
