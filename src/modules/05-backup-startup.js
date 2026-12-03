// Startup, About, app lock screens and the final boot sequence. This file
// closes the shared IIFE, so it must stay last in project.json.
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();const t=setTimeout(()=>URL.revokeObjectURL(u),600000);try{if(t&&t.unref)t.unref()}catch(e){}}
const APP_UPDATE_NOTES=[
  '3.2.0 · 备份与恢复独立图标/关闭子面板回到原菜单',
  '3.1.0 · 高亮颜色更亮更柔和/记住上次颜色',
  '3.0.0 · 官方笔记导入导出/自动日夜主题',
  '2.9.0 · 设置弹窗统一/关于入口/使用说明分节/隐藏空加密提示',
  '2.8.0 · 应用锁数字键盘/返回来源/栏目界面精简',
  '2.7 · 分层缓存省内存/沉浸阅读/弹窗完整可见/原始包加密状态',
  '2.1.0 · 应用锁/恢复码/加密备份 · 挖掘宝石/检索手册精简导入/摘录按需解密',
  '2.0.1 · 安全加固/恢复顺序/构建检查/分享修复',
  '2.0 · 原始包分享/重新导入/备份 v2/搜索范围分组/source-first',
  '1.0 · 统一阅读器题头/栏目位置恢复/相关链接浮窗/笔记标记/每日经文分页',
  '0.14 · 界面一致性/统一图标与菜单/使用说明/无障碍',
  '0.13 · 圣经/出版物全文搜索/最近搜索/搜索结果返回',
  '0.12 · 圣经串珠/经文信息/单节复制/经文笔记',
  '0.11 · 可收起笔记编辑器/撤销重做/栏目位置恢复',
  '0.10 · 稳定分类 ID/自定义分类/分类管理',
  '0.9 · 界面与内容语言分离/语言版本切换/跨语言笔记',
  '0.8 · 个人研读/标签/高亮笔记/稳定 ID/流式备份恢复',
  '0.7 · 多语言界面/拼音/滑动翻页/聚会周切换',
  '0.6 · 五栏目导航/首页每日经文/圣经分步浏览',
  '0.5 · 拆分存储/解析容错/诊断与自动测试',
  '0.4 · 桌面三栏阅读/多种阅读样式/注释支持',
  '0.3 · 模块化源码/批量导入/阅读历史/备份'
];
async function showAbout(){
  try{
    const d=await buildDiagnostics();
    const storage=d.storage?`${fmtMb(d.storage.usage)} / ${fmtMb(d.storage.quota)}`:'—';
    const lines=[
      `${t('应用版本')}：${d.appVersion}`,
      `${t('数据库版本')}：${d.dbName} v${d.dbVersion}`,
      `${t('存储')}：${storage}`,
      `${t('出版物')}：${d.books.length} · ${t('笔记')}：${d.counts.notes} · ${t('划线')}：${d.counts.highlights??'—'}`,
      '',
      `${t('更新记录')}：`,
      ...APP_UPDATE_NOTES,
      '',
      t('离线应用不会联网检查更新；更新时请用新的单 HTML 文件替换，并先导出备份。')
    ];
    modalReturnToMenu=true;say(t('关于'),lines.join('\n'));
  }catch(e){modalReturnToMenu=true;say(t('关于'),e.message||String(e))}
}
let appBooted=false;
function focusLockPassword(){
  const pw=$('lockPassword');
  if(!pw||pw.hidden)return;
  try{pw.focus({preventScroll:true});const n=String(pw.value||'').length;pw.setSelectionRange(n,n)}catch(e){}
}
function setLockKeypadMode(keyboard){
  const pw=$('lockPassword'),pad=$('lockKeypad'),toggle=$('lockKeyboardToggle');
  if(!pw)return;
  const useKeyboard=!!keyboard;
  pw.setAttribute('inputmode',useKeyboard?'text':'none');
  if(pad)pad.hidden=useKeyboard;
  if(toggle){toggle.hidden=pw.hidden;toggle.textContent=t(useKeyboard?'使用数字键盘':'使用键盘输入')}
  if(!pw.hidden)focusLockPassword();
}
function showLockScreen(message=''){
  const screen=$('lockScreen');if(!screen)return;
  screen.hidden=false;screen.style.display='flex';
  const err=$('lockError');if(err)err.textContent=message||'';
  const pw=$('lockPassword'),rc=$('lockRecovery');
  if(pw){pw.hidden=false;pw.value=''}
  if(rc){rc.hidden=true;rc.value=''}
  // Default to the on-screen numeric keypad and put the caret in the password
  // field, so a numeric password needs no extra tap or system keyboard.
  setLockKeypadMode(false);
  requestAnimationFrame(focusLockPassword);
  setTimeout(focusLockPassword,80);
  setTimeout(focusLockPassword,350);
}
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
    const s=$('lockScreen'),pw=$('lockPassword');
    if(s&&!s.hidden&&pw&&!pw.hidden)focusLockPassword();
  }
});
window.addEventListener('pageshow',()=>{
  const s=$('lockScreen'),pw=$('lockPassword');
  if(s&&!s.hidden&&pw&&!pw.hidden)focusLockPassword();
});
function hideLockScreen(){const screen=$('lockScreen');if(screen){screen.hidden=true;screen.style.display='none'}}
function lockNow(){
  if(!lockEnabled()||importBusy)return;
  clearVaultKey();
  try{closeSourceDbs()}catch(e){}
  try{document.getElementById('vaultPanel')?.remove();document.getElementById('exportPanel')?.remove()}catch(e){}
  try{clearRecentReaderSearches()}catch(e){}
  bookLoadCache.clear();
  try{bibleTextCache.clear();bibleChapterMemCache.clear()}catch(e){}
  try{sourceDocCache.clear()}catch(e){}
  try{lockSourceState.clear()}catch(e){}
  try{invalidateNotesCache()}catch(e){}
  currentBook=null;currentIndex=0;
  readerUpStack=[];
  studyState={books:[],tags:[],notes:[],query:'',tagFilter:new Set()};
  try{CUSTOM_CATEGORIES.clear()}catch(e){}
  try{publicationSearchCache.clear();bibleSearchCache.clear();readerLangCache={key:'',at:0,list:[]}}catch(e){}
  annotationState=null;noteEditorState=null;contextActionState=null;verseActionState=null;blockActionState=null;
  try{clearUrls()}catch(e){}
  try{$('article').innerHTML='';$('annotationsList').innerHTML='';$('historyList').innerHTML='';$('readerSearchResults').innerHTML='';$('readerSearchRecent').innerHTML='';$('readerSearchInput').value='';$('annotationText').value='';$('annotationTitle').value='';$('annotationQuote').textContent=''}catch(e){}
  try{setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid'}catch(e){}
  showLockScreen();
}
async function resetAllAppData(){
  clearVaultKey();
  try{closeSourceDbs()}catch(e){}
  try{if(sourceDbPromise){const sdb=await sourceDbPromise;if(sdb)sdb.close()}}catch(e){}
  try{idb&&idb.close()}catch(e){}
  await new Promise(res=>{const r=indexedDB.deleteDatabase(DB_NAME);r.onsuccess=r.onerror=r.onblocked=()=>res()});
  await new Promise(res=>{const r=indexedDB.deleteDatabase(SOURCE_DB_NAME);r.onsuccess=r.onerror=r.onblocked=()=>res()});
  try{for(const k of Object.keys(localStorage))if(k.startsWith('offlineLibrary'))localStorage.removeItem(k)}catch(e){}
  location.reload();
}
function enterAppFromLock(){
  const endPerf=perfStart('解锁');
  return Promise.resolve(enterAppFromLockCore()).then(
    r=>{endPerf();return r},
    e=>{endPerf({ok:0});throw e}
  );
}
async function enterAppFromLockCore(){
  try{
    await openDB();
    if(!(await vaultMigrationDoneFlag())){
      const hint=$('lockHint');if(hint)hint.textContent=t('正在完成加密…');
      const err=$('lockError');if(err)err.textContent='';
      const btn=$('lockUnlock');if(btn)btn.disabled=true;
      await finishVaultEncryption();
      invalidateLockPlainCache();
    }
  }catch(e){
    const err=$('lockError');if(err)err.textContent=e.message||String(e);
    const btn=$('lockUnlock');if(btn)btn.disabled=false;
    return;
  }
  if(lockEnabled()&&vaultKey)await refreshLockSourceStates();
  hideLockScreen();
  bibleRepairPromise=null;
  scheduleBibleRepair();
  const btn=$('lockUnlock');if(btn)btn.disabled=false;
  if(!appBooted){await bootApp();return}
  try{await loadReaderCache();await renderBooks();updateLockIndicators(true)}catch(e){say(t('无法解锁'),e.message||String(e))}
}
function bindLockUI(){
  const unlock=$('lockUnlock'),recovery=$('lockUseRecovery'),reset=$('lockReset');
  if(!unlock)return;
  unlock.onclick=async()=>{
    const err=$('lockError');if(err)err.textContent='';
    const pw=$('lockPassword'),rc=$('lockRecovery');
    const usingRecovery=rc&&!rc.hidden;
    const secret=usingRecovery?rc.value:pw.value;
    try{
      if(usingRecovery)await unlockVaultWithRecovery(secret);else await unlockVaultWithPassword(secret);
    }catch(e){
      if(err)err.textContent=t('密码或恢复码不正确');
      return;
    }
    try{
      await enterAppFromLock();
    }catch(e){
      // The password was correct; show the real failure instead of blaming it.
      if(err)err.textContent=e.message||String(e);
    }
  };
  if(recovery)recovery.onclick=()=>{
    const pw=$('lockPassword'),rc=$('lockRecovery'),hint=$('lockHint'),pad=$('lockKeypad'),toggle=$('lockKeyboardToggle');
    const usingRecovery=rc&&rc.hidden;
    if(rc)rc.hidden=!usingRecovery;
    if(pw)pw.hidden=usingRecovery;
    if(pad)pad.hidden=usingRecovery;
    if(toggle)toggle.hidden=usingRecovery;
    if(hint)hint.textContent=usingRecovery?t('输入恢复码继续'):t('输入密码继续');
    if(usingRecovery){try{rc.focus()}catch(e){}}
    else setLockKeypadMode(false);
  };
  const keypad=$('lockKeypad');
  if(keypad)keypad.addEventListener('click',e=>{
    const b=e.target&&e.target.closest?e.target.closest('[data-lock-key]'):null;if(!b)return;
    const pw=$('lockPassword');if(!pw||pw.hidden)return;
    const key=b.getAttribute('data-lock-key');
    if(key==='clear')pw.value='';
    else if(key==='back')pw.value=String(pw.value||'').slice(0,-1);
    else pw.value=String(pw.value||'')+key;
    try{pw.focus({preventScroll:true});const n=String(pw.value||'').length;pw.setSelectionRange(n,n)}catch(e){}
  });
  const keyToggle=$('lockKeyboardToggle');
  if(keyToggle)keyToggle.onclick=()=>{
    const pw=$('lockPassword');if(!pw)return;
    setLockKeypadMode(pw.getAttribute('inputmode')!=='text');
  };
  if(reset)reset.onclick=async()=>{
    if(!(await askConfirm(t('忘记密码'),t('没有恢复码时只能清空全部出版物、笔记和设置。请先确认已经备份。继续？'),t('清空'))))return;
    if(!(await askConfirm(t('清空全部数据'),t('这会删除本机所有图书馆数据，无法撤销。'),t('清空'))))return;
    await resetAllAppData();
  };
  for(const id of ['lockPassword','lockRecovery']){const el=$(id);if(el)el.addEventListener('keydown',e=>{if(e.key==='Enter')unlock.click()})}
  const warnBtn=$('lockWarnBtn');if(warnBtn)warnBtn.onclick=()=>showPlaintextBooksPanel();
}
async function enableVault(password,timeout,onProgress){
  if(lockEnabled()&&!vaultKey)throw new Error(t('应用锁已启用，请先解锁'));
  // Capture what will stay plaintext *before* the lock exists. Books that
  // already have a full package will be encrypted by `finishVaultEncryption`.
  const plaintext=(await auditPlaintextBooks(true)).filter(b=>b.reason!=='plaintext');
  let recovery=null;
  if(!lockEnabled())recovery=await createVaultLock(password,timeout);
  await setVaultMigrationDone(false);
  // Keep new imports sealed: source-first plus forced source retention.
  setSourceFirst(true);setKeepSource(true);
  await finishVaultEncryption(onProgress);
  clearRecentReaderSearches();
  closeSourceDbs();
  return {recovery,plaintext};
}
function showVaultPanel(html,onReady){
  document.getElementById('vaultPanel')?.remove();
  const panel=document.createElement('div');panel.id='vaultPanel';
  panel.className='vv-overlay';
  panel.style.cssText='z-index:200001;background:rgba(0,0,0,.38)';
  panel.onclick=e=>{if(e.target===panel&&!panel.dataset.busy)panel.remove()};
  const box=document.createElement('div');box.className='vv-box';box.style.cssText='background:#fff;color:#172026;border-radius:16px;padding:22px;max-width:440px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.28);font:14px/1.55 system-ui,-apple-system,sans-serif';
  box.innerHTML=html;panel.appendChild(box);document.body.appendChild(panel);
  if(onReady)onReady(box,panel);
}
function showRecoveryCode(code){
  showVaultPanel(`<h2 style="margin:0 0 8px">${t('保存恢复码')}</h2><div class="status">${t('恢复码只显示一次，请离线保存。忘记密码时用它重置并保留数据。')}</div><div class="lock-recovery-code">${safeText(code)}</div><div class="modal-actions"><button class="btn secondary" id="vaultCopy">${t('复制')}</button><button class="btn" id="vaultDone">${t('我已保存')}</button></div>`,(box,panel)=>{
    box.querySelector('#vaultCopy').onclick=async()=>{try{await copyText(code);say(t('已复制'),t('恢复码已复制到剪贴板。'))}catch(e){}};
    box.querySelector('#vaultDone').onclick=()=>panel.remove();
  });
}
function lockReasonLabel(reason){
  if(reason==='no-source')return t('没有原始包');
  if(reason==='legacy')return t('旧格式原始包');
  if(reason==='lost')return t('原始包已丢失');
  if(reason==='unknown')return t('状态未确认');
  return t('尚未加密');
}
let lockPlainCache={at:0,list:[]};
async function getPlaintextBooks(force){
  if(!lockEnabled())return [];
  if(!force&&Date.now()-lockPlainCache.at<5000)return lockPlainCache.list;
  const list=await auditPlaintextBooks(true);
  lockPlainCache={at:Date.now(),list};
  return list;
}
function invalidateLockPlainCache(){lockPlainCache={at:0,list:[]}}
async function showPlaintextBooksPanel(){
  const list=await getPlaintextBooks(true);
  const books=await allBooks();
  const map=new Map(books.map(b=>[String(b.id),b]));
  const rows=list.length
    ?list.map(b=>`<li class="lock-plain-item"><span>${safeText(b.title)}<small>${safeText(lockReasonLabel(b.reason))}</small></span><button class="btn secondary" data-reimport="${safeText(b.id)}">${t('重新导入')}</button></li>`).join('')
    :`<li class="sub">${t('全部出版物都已加密。')}</li>`;
  const plainCount=list.filter(b=>b.reason==='plaintext').length;
  const unknownCount=list.filter(b=>b.reason==='unknown').length;
  const canEncrypt=plainCount>0||unknownCount>0;
  const status=unknownCount
    ?`${unknownCount} ${t('本原始包的加密状态尚未确认。点“加密现有原始包”会逐本检查：已加密的只记录状态，明文的会原地加密，不需要重新导入。')}`
    :plainCount
      ?t('这些书的原始包目前以明文保存，可直接加密，不需要重新导入。')
      :t('这些书没有可加密的原始包，正文仍是明文。重新导入后会自动加密。');
  showVaultPanel(`<h2 style="margin:0 0 8px">${t('未加密的出版物')}</h2><div class="status">${status}</div><ul class="lock-plain-list">${rows}</ul><div class="modal-actions">${canEncrypt?`<button class="btn" id="lockPlainEncrypt">${t('加密现有原始包')}</button>`:''}<button class="btn secondary" id="lockPlainClose">${t('关闭')}</button></div>`,(box,panel)=>{
    box.querySelector('#lockPlainClose').onclick=()=>panel.remove();
    const enc=box.querySelector('#lockPlainEncrypt');
    if(enc)enc.onclick=async()=>{
      if(!vaultKey){say(t('应用锁'),t('请先解锁后再加密。'));return}
      enc.disabled=true;const old=enc.textContent;
      try{
        const r=await encryptExistingSources((n,total)=>{enc.textContent=`${t('正在加密')} ${n}/${total}`});
        invalidateLockPlainCache();panel.remove();await refreshLockSourceStates();updateLockIndicators(true);
        say(t('应用锁'),`${t('已加密')} ${r.encrypted} ${t('个原始包')}${r.encrypted?'':`（${t('其余已确认')}）`}${r.skipped.length?`，${t('跳过')} ${r.skipped.length} ${t('个旧格式原始包')}`:''}。`);
      }catch(e){enc.textContent=old;say(t('应用锁'),e.message||String(e))}
      finally{enc.disabled=false}
    };
    box.querySelectorAll('[data-reimport]').forEach(btn=>{
      btn.onclick=()=>{
        const book=map.get(btn.getAttribute('data-reimport'));if(!book)return;
        panel.remove();updatePublication(book);
      };
    });
  });
}
async function updateLockIndicators(force){
  try{
    const badge=$('lockWarnBtn'),countEl=$('lockWarnCount'),banner=$('lockBanner');
    if(lockEnabled()){
      const list=await getPlaintextBooks(force);
      if(badge)badge.hidden=!list.length;
      if(countEl)countEl.textContent=String(list.length);
      if(banner)banner.hidden=true;
      return;
    }
    if(badge)badge.hidden=true;
    if(!banner)return;
    const show=lockSkipped()||lockAttention();
    banner.hidden=!show;
    if(!show)return;
    banner.innerHTML=`<span>${t('应用锁未启用，数据仍为明文。')}</span><span class="lock-banner-actions"><button class="btn secondary" id="lockBannerEnable">${t('启用')}</button><button class="btn ghost" id="lockBannerDismiss">${t('知道了')}</button></span>`;
    const en=banner.querySelector('#lockBannerEnable');if(en)en.onclick=()=>showLockSetup(false);
    const dis=banner.querySelector('#lockBannerDismiss');if(dis)dis.onclick=()=>{setLockAttention(false);setLockSkipped(true);banner.hidden=true};
  }catch(e){}
}
async function showLockSetup(firstRun=false){
  const all=await auditPlaintextBooks(true);
  const plain=lockEnabled()?all:all.filter(b=>b.reason!=='plaintext');
  const warn=plain.length?`<div class="lock-plain-warn"><div>${t('这些出版物没有可加密的原始包，启用后正文仍是明文，可正常阅读，但不受密码保护。')}</div><ul>${plain.slice(0,8).map(b=>`<li>${safeText(b.title)}<small>${safeText(lockReasonLabel(b.reason))}</small></li>`).join('')}${plain.length>8?`<li>…</li>`:''}</ul><label class="lock-ack"><input type="checkbox" id="vaultAck"> <span>${t('我了解这些书不会被加密')}</span></label></div>`:'';
  showVaultPanel(`<h2 style="margin:0 0 8px">${t('设置应用密码')}</h2><div class="status">${t('密码至少 6 位。启用后数据会加密，请先导出备份。')}</div><input class="lock-input" id="vaultPw" type="password" autocomplete="new-password" placeholder="${t('密码')}" style="margin:8px 0"><input class="lock-input" id="vaultPw2" type="password" autocomplete="new-password" placeholder="${t('再次输入密码')}" style="margin:8px 0"><label class="sub" style="display:flex;gap:8px;align-items:center">${t('后台自动锁定')} <select id="vaultTimeout"><option value="5">5 ${t('分钟')}</option><option value="15">15 ${t('分钟')}</option><option value="30">30 ${t('分钟')}</option><option value="60">60 ${t('分钟')}</option></select></label>${warn}<div class="lock-error" id="vaultErr" role="alert"></div><div class="sub" id="vaultProgress"></div><div class="modal-actions"><button class="btn secondary" id="vaultCancel">${t('暂不启用')}</button><button class="btn" id="vaultCreate"${warn?' disabled':''}>${t('启用应用锁')}</button></div>`,(box,panel)=>{
    const ack=box.querySelector('#vaultAck'),create=box.querySelector('#vaultCreate'),cancel=box.querySelector('#vaultCancel');
    if(ack)ack.onchange=()=>{create.disabled=!ack.checked};
    cancel.onclick=()=>{if(panel.dataset.busy)return;panel.remove();setLockSkipped(true);setLockAttention(false);updateLockIndicators(true)};
    create.onclick=async()=>{
      const pw=box.querySelector('#vaultPw').value,pw2=box.querySelector('#vaultPw2').value,err=box.querySelector('#vaultErr'),progress=box.querySelector('#vaultProgress');
      if(!pw||pw.length<6){err.textContent=t('密码至少需要 6 位');return}
      if(pw!==pw2){err.textContent=t('两次密码不一致');return}
      if(warn&&ack&&!ack.checked){err.textContent=t('请先确认未加密的出版物');return}
      panel.dataset.busy='1';create.disabled=true;cancel.disabled=true;err.textContent='';
      try{
        const timeout=Number(box.querySelector('#vaultTimeout').value)||5;
        const result=await enableVault(pw,timeout,(n,total)=>{if(progress)progress.textContent=`${t('正在加密')} ${n}/${total}`});
        panel.dataset.busy='';panel.remove();
        setLockSkipped(false);setLockAttention(false);invalidateLockPlainCache();
        if(result.recovery)showRecoveryCode(result.recovery);else say(t('应用锁'),t('应用锁已启用。请用密码解锁后重新生成恢复码。'));
        await refreshLockSourceStates();updateLockIndicators(true);await renderBooks();
      }catch(e){
        panel.dataset.busy='';create.disabled=!!(warn&&ack&&!ack.checked);cancel.disabled=false;
        err.textContent=e.message||String(e);setLockAttention(true);updateLockIndicators(true);
      }
    };
  });
}
try{Object.assign(I18N.en,{'加密未加密的原始包':'Encrypt stored packages','加密现有原始包':'Encrypt stored packages','待确认':'Unconfirmed','状态未确认':'Status not confirmed yet','其余已确认':'the rest were already confirmed','本原始包的加密状态尚未确认。点“加密现有原始包”会逐本检查：已加密的只记录状态，明文的会原地加密，不需要重新导入。':'packages have not been checked yet. "Encrypt stored packages" checks them one by one: encrypted ones are only recorded, plaintext ones are encrypted in place — no re-import needed.','这些书的原始包目前以明文保存，可直接加密，不需要重新导入。':'These stored packages are currently plaintext and can be encrypted directly; re-importing is not needed.','请先解锁后再加密。':'Unlock first, then encrypt.','加密完成':'Encryption complete','已加密':'Encrypted','未加密':'Not encrypted','旧包未加密':'Legacy package, not encrypted','原始包丢失':'Package missing','无原始包':'No package','个原始包':'packages','个旧格式原始包':'legacy packages'})}catch(e){}
async function showLockSettings(){
  if(!lockEnabled()){showLockSetup(false);return}
  const plain=await getPlaintextBooks(true);
  const plainNeedsEncrypt=plain.some(b=>b.reason==='plaintext');
  const meta=lockMeta()||{};
  const opts=[5,15,30,60].map(m=>`<option value="${m}"${Number(meta.timeout||5)===m?' selected':''}>${m} ${t('分钟')}</option>`).join('');
  showVaultPanel(`<h2 style="margin:0 0 8px">${t('应用锁')}</h2><div class="status">${t('数据已加密。密码和恢复码只保存在本机。')}</div><label class="sub lock-row">${t('后台自动锁定')}<select id="vaultTimeout2">${opts}</select></label><button class="btn secondary lock-full" id="vaultPlainList">${t('未加密的出版物')}${plain.length?' ('+plain.length+')':''}</button>${plainNeedsEncrypt?`<button class="btn secondary lock-full" id="vaultEncryptPlain">${t('加密未加密的原始包')}</button>`:''}<div class="modal-actions" style="flex-direction:column"><button class="btn secondary" id="vaultChangePw">${t('更改密码')}</button><button class="btn secondary" id="vaultNewRecovery">${t('重新生成恢复码')}</button><button class="btn secondary" id="vaultLockNow">${t('立即锁定')}</button><button class="btn ghost" id="vaultClose">${t('关闭')}</button></div>`,(box,panel)=>{
    box.querySelector('#vaultClose').onclick=()=>panel.remove();
    const timeout=box.querySelector('#vaultTimeout2');
    if(timeout)timeout.onchange=async()=>{try{await setVaultTimeout(Number(timeout.value));say(t('应用锁'),t('后台锁定时间已更新。'))}catch(e){say(t('应用锁'),e.message||String(e))}};
    box.querySelector('#vaultPlainList').onclick=()=>showPlaintextBooksPanel();
    const encBtn=box.querySelector('#vaultEncryptPlain');
    if(encBtn)encBtn.onclick=async()=>{
      if(!vaultKey){say(t('应用锁'),t('请先解锁后再加密。'));return}
      encBtn.disabled=true;const old=encBtn.textContent;
      try{
        const r=await encryptExistingSources((n,total)=>{encBtn.textContent=`${t('正在加密')} ${n}/${total}`});
        invalidateLockPlainCache();await refreshLockSourceStates();await updateLockIndicators(true);
        encBtn.textContent=t('加密完成');
        say(t('应用锁'),`${t('已加密')} ${r.encrypted} ${t('个原始包')}${r.skipped.length?`，${t('跳过')} ${r.skipped.length} ${t('个旧格式原始包')}`:''}。`);
      }catch(e){encBtn.textContent=old;say(t('应用锁'),e.message||String(e))}
      finally{encBtn.disabled=false}
    };
    box.querySelector('#vaultLockNow').onclick=()=>{panel.remove();lockNow()};
    box.querySelector('#vaultChangePw').onclick=async()=>{
      const cur=prompt(t('当前密码'));if(cur===null)return;
      const pw=prompt(t('新密码（至少 6 位）'));if(!pw)return;
      const pw2=prompt(t('再次输入新密码'));if(pw!==pw2){say(t('更改密码'),t('两次密码不一致'));return}
      try{await changeVaultPassword(cur,pw);say(t('更改密码'),t('密码已更改。'))}catch(e){say(t('更改密码'),e.message||String(e))}
    };
    box.querySelector('#vaultNewRecovery').onclick=async()=>{
      const cur=prompt(t('当前密码'));if(cur===null)return;
      if(!(await askConfirm(t('重新生成恢复码'),t('旧恢复码将立即失效。继续？'),t('继续'))))return;
      try{const code=await regenerateVaultRecovery(cur);panel.remove();showRecoveryCode(code)}catch(e){say(t('重新生成恢复码'),e.message||String(e))}
    };
  });
}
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
    try{sessionStorage.removeItem('offlineLibraryDbRecoveryAt');sessionStorage.removeItem('offlineLibraryDbRecoveryCount')}catch(e){}
    updateLockIndicators(true);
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
});
(async()=>{
  applyI18n();bindLockUI();
  if(!lockMeta())await ensureLockMetaLoaded();
  if(lockEnabled())clearRecentReaderSearches();
  if(lockEnabled()&&!vaultKey){showLockScreen();return}
  await bootApp();
})();
})();
