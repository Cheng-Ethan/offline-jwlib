// Unified backup/restore panel: one place for personal data, the hybrid
// library package and the official-notes exchange.
let backupUiReturnFocus=null;
let backupUiTab='export';
let backupUiFile=null;
let backupUiInfo=null;
let backupUiPassword='';
let backupUiNeedsPassword=false;
let backupUiInspecting=false;
let backupUiHeader=null;
let backupUiHead=null;

function closeBackupPanel(restoreMenu){
  const m=$('backupModal');if(m)m.style.display='none';
  restoreFocus(backupUiReturnFocus);backupUiReturnFocus=null;
  backupUiFile=null;backupUiInfo=null;backupUiPassword='';backupUiNeedsPassword=false;backupUiInspecting=false;backupUiHeader=null;backupUiHead=null;
  if(restoreMenu!==false)reopenMenuAfterDialog();
}
function openBackupPanel(tab){
  const m=$('backupModal');if(!m)return;
  if(m.style.display!=='flex')backupUiReturnFocus=document.activeElement;
  backupUiTab=tab==='restore'?'restore':'export';backupUiFile=null;backupUiInfo=null;backupUiPassword='';backupUiNeedsPassword=false;backupUiInspecting=false;backupUiHeader=null;backupUiHead=null;
  m.style.display='flex';
  renderBackupPanel();
}
function backupPanelTabs(active){
  const tabs=document.createElement('div');tabs.className='settings-seg backup-tabs';
  for(const [key,label] of [['export','备份'],['restore','恢复']]){
    const b=document.createElement('button');b.type='button';b.textContent=t(label);b.setAttribute('aria-pressed',key===active?'true':'false');
    b.onclick=()=>{backupUiTab=key;renderBackupPanel()};
    tabs.appendChild(b);
  }
  return tabs;
}
function backupUiOption(parent,opts){
  const row=document.createElement('label');row.className='settings-row backup-option';
  const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!opts.checked;cb.disabled=!!opts.disabled;
  const text=document.createElement('span');text.className='settings-row-text';
  const strong=document.createElement('strong');strong.textContent=t(opts.label);
  const small=document.createElement('small');small.textContent=t(opts.desc||'');small.hidden=!opts.desc;
  text.append(strong,small);
  row.append(cb,text);
  if(opts.onChange)cb.onchange=()=>opts.onChange(cb.checked);
  parent.appendChild(row);
  return {row,cb};
}
function backupUiSection(parent,title){
  const group=document.createElement('section');group.className='settings-group';
  const h=document.createElement('h3');h.className='settings-group-title';h.textContent=t(title);
  const list=document.createElement('div');list.className='settings-list';
  group.append(h,list);parent.appendChild(group);return list;
}
function backupUiPasswordRow(parent,label,placeholder){
  const field=document.createElement('div');field.className='settings-field backup-password';
  const text=document.createElement('span');text.className='settings-row-text';
  const strong=document.createElement('strong');strong.textContent=t(label);
  const small=document.createElement('small');small.textContent=t('只用于这个备份文件，和应用锁密码无关；忘记后无法恢复。');
  text.append(strong,small);
  const input=document.createElement('input');input.type='password';input.className='settings-select';input.autocomplete='new-password';input.placeholder=t(placeholder);
  field.append(text,input);parent.appendChild(field);return input;
}
function backupUiActions(parent,primaryLabel,onPrimary,secondary){
  const actions=document.createElement('div');actions.className='backup-actions';
  if(secondary){const s=document.createElement('button');s.type='button';s.className='btn secondary';s.textContent=t(secondary.label);s.onclick=secondary.onClick;actions.appendChild(s)}
  const go=document.createElement('button');go.type='button';go.className='btn';go.textContent=t(primaryLabel);go.onclick=onPrimary;
  actions.appendChild(go);parent.appendChild(actions);return go;
}
function renderBackupPanel(){
  const body=$('backupBody');if(!body)return;
  body.innerHTML='';
  body.appendChild(backupPanelTabs(backupUiTab));
  if(backupUiTab==='export')renderBackupExport(body);
  else renderBackupRestore(body);
}
function renderBackupExport(body){
  const intro=document.createElement('p');intro.className='sub backup-intro';
  intro.textContent=t('选择要包含的内容。备份会边写边压缩；设置密码后，备份文件和笔记都会加密。');
  body.appendChild(intro);
  const content=backupUiSection(body,'备份内容');
  const personal=backupUiOption(content,{label:'个人数据',desc:'笔记、标签、划线、书签、历史、分类、研读答案、播放列表和界面设置',checked:true,onChange:()=>refreshEstimate()});
  const books=backupUiOption(content,{label:'出版物',desc:'正文、图片和辅助数据',checked:true,onChange:v=>{if(!v)source.cb.checked=false;source.cb.disabled=!v;refreshEstimate()}});
  const source=backupUiOption(content,{label:'原始 PUB 包',desc:'有原始包的书优先存原始包，恢复时重新导入；没有原始包的书存解析内容',checked:true,onChange:()=>refreshEstimate()});
  const estimate=document.createElement('div');estimate.className='backup-estimate';estimate.textContent=t('正在估算大小…');body.appendChild(estimate);
  const security=backupUiSection(body,'备份密码');
  const encrypt=backupUiOption(security,{label:'加密这个备份',desc:'推荐。密码只用于备份文件，和应用锁密码无关',checked:true,onChange:v=>{pwWrap.hidden=!v;confirmWrap.hidden=!v;refreshEstimate()}});
  const pwWrap=document.createElement('div');pwWrap.className='backup-password-wrap';
  const pw=backupUiPasswordRow(pwWrap,'备份密码','至少 6 位');
  security.appendChild(pwWrap);
  const confirmWrap=document.createElement('div');confirmWrap.className='backup-password-wrap';
  const pw2=backupUiPasswordRow(confirmWrap,'再次输入密码','确认备份密码');
  security.appendChild(confirmWrap);
  const warn=document.createElement('p');warn.className='settings-note';warn.textContent=t('不加密时，任何拿到文件的人都能看到笔记和资料。分享给他人时，请只提供备份密码，不要提供应用锁密码。');
  body.appendChild(warn);
  const official=backupUiSection(body,'与官方应用交换');
  const officialRow=document.createElement('div');officialRow.className='backup-official-row';
  const officialBtn=document.createElement('button');officialBtn.type='button';officialBtn.className='btn secondary';officialBtn.textContent=t('导出为官方格式…');
  officialBtn.onclick=()=>{closeBackupPanel(false);jwlExportDialog()};
  officialRow.appendChild(officialBtn);official.appendChild(officialRow);
  const go=backupUiActions(body,'开始备份',async()=>{
    const wantsEncrypt=encrypt.cb.checked;
    const password=wantsEncrypt?String(pw.value||''):'';
    if(wantsEncrypt&&password.length<6){say(t('请设置备份密码'),t('备份密码至少需要 6 位。'));return}
    if(wantsEncrypt&&password!==String(pw2.value||'')){say(t('两次密码不一致'),t('请重新输入相同的备份密码。'));return}
    if(!wantsEncrypt&&!(await askConfirm(t('不加密备份'),t('不加密时，任何拿到文件的人都能看到笔记和资料。确定继续？'),t('继续'))))return;
    if(!personal.cb.checked&&!books.cb.checked){say(t('没有可备份的内容'),t('请至少勾选个人数据或出版物。'));return}
    let ck=null;try{ck=await readBackupCheckpoint()}catch(e){}
    if(ck){
      const choice=await askChoice(t('上次备份未完成'),t('可以继续上次备份，也可以放弃它并开始新的备份。放弃会删除未完成的临时文件。'),[
        {label:'继续上次备份',value:'resume'},
        {label:'放弃并重新开始',value:'new',ghost:true},
        {label:'取消',value:null,ghost:true}
      ]);
      if(choice==='resume'){closeBackupPanel(false);resumeInterruptedBackup();return}
      if(choice!=='new')return;
      await discardBackupCheckpoint();
    }
    const opts={personal:personal.cb.checked,books:books.cb.checked,sources:books.cb.checked&&source.cb.checked,password};
    closeBackupPanel(false);
    runBackgroundJob({type:'backup',label:'备份'},progress=>exportBackup({...opts,background:true,onProgress:progress}))
      .catch(err=>{if(!(err&&err.cancelled))say(t('备份失败'),err&&err.message||String(err))});
  });
  pwWrap.hidden=!encrypt.cb.checked;confirmWrap.hidden=!encrypt.cb.checked;
  let estimateToken=0;
  async function refreshEstimate(){
    const token=++estimateToken;
    estimate.textContent=t('正在估算大小…');
    try{
      const e=await backupEstimate({books:books.cb.checked,sources:books.cb.checked&&source.cb.checked});
      if(token!==estimateToken)return;
      const parts=[];
      if(personal.cb.checked)parts.push(t('个人数据体积很小'));
      if(books.cb.checked)parts.push(`${e.count} ${t('份出版物')}${source.cb.checked?` · ${t('原始包')} ${fmtMb(e.sourceBytes)}`:''}`);
      estimate.textContent=`${t('预计')}：${fmtMb(e.est)}${parts.length?`（${parts.join('，')}）`:''}`;
    }catch(err){estimate.textContent=t('无法估算大小')}
  }
  refreshEstimate();
  setTimeout(()=>{try{focusSafely(pw)}catch(e){}},0);
}
function renderBackupRestore(body){
  const intro=document.createElement('p');intro.className='sub backup-intro';
  intro.textContent=t('选择本应用的备份包，或导入官方应用的 .jwlibrary 笔记。选择后可以先看清内容，再决定恢复哪些部分。');
  body.appendChild(intro);
  readRestoreCheckpoint().then(ck=>{
    if(!ck||!Array.isArray(ck.books)||!ck.books.length)return;
    const note=document.createElement('div');note.className='backup-resume-note';
    note.textContent=t('上次恢复还没有完成。重新选择同一个备份文件后，已完成的书会自动跳过。');
    body.insertBefore(note,intro.nextSibling);
  }).catch(()=>{});
  const fileBox=document.createElement('div');fileBox.className='backup-file-box';
  const fileText=document.createElement('div');fileText.className='backup-file-text';
  fileText.textContent=backupUiFile?backupUiFile.name:t('还没有选择文件');
  const pick=document.createElement('button');pick.type='button';pick.className='btn secondary';pick.textContent=t('选择备份文件…');
  pick.onclick=async()=>{
    const files=await pickLocalFiles({multiple:false});
    const f=files[0];if(!f)return;
    backupUiFile=f;backupUiInfo=null;backupUiPassword='';backupUiNeedsPassword=false;backupUiInspecting=false;backupUiHeader=null;backupUiHead=null;
    renderBackupPanel();
  };
  fileBox.append(fileText,pick);body.appendChild(fileBox);
  if(!backupUiFile)return;
  const status=document.createElement('div');status.className='backup-status';body.appendChild(status);
  const summary=document.createElement('div');summary.className='backup-summary';body.appendChild(summary);
  let personalCb=null,booksCb=null;
  async function inspectBackupFile(f){
    status.textContent=t('正在读取文件…');
    try{
      let head=null;
      try{const size=Math.min(Number(f.size||0),64*1024);head=new Uint8Array(await f.slice(0,size).arrayBuffer())}catch(err){}
      const isNew=!!head&&new TextDecoder().decode(head.subarray(0,Math.min(head.length,BACKUP_PKG_MAGIC.length)))===BACKUP_PKG_MAGIC;
      if(isNew){
        const header=await readBackupPackageHeader(f,head);
        backupUiHeader=header;backupUiHead=head;
        backupUiNeedsPassword=!!header.encrypted;
        if(header.encrypted){
          status.textContent=t('这个备份已加密，请输入备份密码。');
          renderRestorePassword(body,status,f);
          return;
        }
        const info=await restoreBackupPackageSummary(f,'',header,head);
        backupUiInfo=info;backupUiPassword='';
        renderRestoreSummary(body,status,summary,f,info);
        return;
      }
      const zip=await looksLikeZip(f,head);
      if(zip){
        status.textContent=t('这是官方 .jwlibrary 备份。');
        const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent=t('导入官方笔记…');
        btn.onclick=()=>{closeBackupPanel(false);jwlImportFlow(f)};
        summary.appendChild(btn);
        return;
      }
      status.textContent=t('这是旧版备份；将使用兼容模式恢复。');
      const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent=t('恢复旧版备份…');
      btn.onclick=async()=>{
        let head='';try{head=await f.slice(0,4096).text()}catch(e){}
        const mode=/"format"\s*:\s*"offline-library-notes-v1"/.test(head)?'notes':'library';
        closeBackupPanel(false);
        await restoreLegacyBackupFile(f,mode);
      };
      summary.appendChild(btn);
    }catch(err){
      status.textContent=err&&err.message||String(err);
    }
  }
  function renderRestorePassword(parent,statusEl,f){
    const pw=backupUiPasswordRow(parent,'备份密码','输入备份密码');
    const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent=t('读取备份内容');
    btn.onclick=async()=>{
      const password=String(pw.value||'');
      if(!password){statusEl.textContent=t('请输入备份密码。');return}
      statusEl.textContent=t('正在解锁备份…');
      try{
        const info=await restoreBackupPackageSummary(f,password,backupUiHeader,backupUiHead);
        backupUiInfo=info;backupUiPassword=password;backupUiNeedsPassword=false;
        renderBackupPanel();
      }catch(err){statusEl.textContent=err&&err.message||String(err)}
    };
    parent.appendChild(btn);
    setTimeout(()=>{try{focusSafely(pw)}catch(e){}},0);
  }
  function renderRestoreSummary(parent,statusEl,summaryEl,f,info){
    statusEl.textContent=t('文件已读取。');
    summaryEl.innerHTML='';
    const p=document.createElement('p');p.className='backup-summary-line';
    p.textContent=`${t('包含')}：${info.books} ${t('本出版物')}（${info.sources} ${t('个原始包')}，${info.parsed} ${t('份解析内容')}）${info.personal?` · ${t('个人数据')}`:''} · ${fmtMb(info.bytes)}`;
    summaryEl.appendChild(p);
    const list=backupUiSection(parent,'恢复内容');
    const personal=backupUiOption(list,{label:'个人数据',desc:'笔记、标签、划线、书签、历史、分类、研读答案、播放列表和设置',checked:info.personal,disabled:!info.personal});
    const books=backupUiOption(list,{label:'出版物',desc:'按备份里的方式恢复：有原始包就重新导入，没有就写回解析内容',checked:info.books>0,disabled:info.books===0});
    const actions=backupUiActions(parent,'开始恢复',async()=>{
      if(!personal.cb.checked&&!books.cb.checked){say(t('没有选择内容'),t('请至少勾选个人数据或出版物。'));return}
      const lines=[];
      if(books.cb.checked)lines.push(`恢复 ${info.books} 本出版物${info.sources?`（其中 ${info.sources} 本使用原始包，正文按需读取）`:''}`);
      if(personal.cb.checked)lines.push('恢复笔记、标签、划线、书签、历史、分类和设置');
      lines.push('恢复会按记录 ID 覆盖/合并本机数据，不会清空其他书。');
      if(!(await askConfirm(t('开始恢复'),lines.join('\n'),t('恢复'))))return;
      const password=backupUiPassword;
      closeBackupPanel(false);
      runBackgroundJob({type:'restore',label:'恢复'},progress=>restoreBackupPackage(f,password,{personal:personal.cb.checked,books:books.cb.checked},null,{background:true,onProgress:progress}))
        .then(r=>{
          modalReturnToMenu=true;
          say(t('恢复完成'),`恢复出版物 ${r.bookCount} 本${r.resumedCount?`（其中 ${r.resumedCount} 本为上次续传）`:''}${r.sourceCount?`（含原始包 ${r.sourceCount} 个）`:''}、解析内容 ${r.parsedCount} 份${r.personal?'、笔记和设置已恢复':''}。${r.failed&&r.failed.length?`\n\n失败 ${r.failed.length} 本：\n${r.failed.join('\n')}`:''}`);
          logDiag('info','恢复新版备份',{books:r.bookCount,sources:r.sourceCount,parsed:r.parsedCount,resumed:r.resumedCount,failed:r.failed.length});
        })
        .catch(err=>{
          if(err&&err.cancelled)return;
          modalReturnToMenu=true;
          say(t('恢复失败'),err&&err.message||String(err));
          logDiag('error','恢复新版备份失败',{message:err&&err.message||String(err)});
        });
    });
  }
  if(backupUiNeedsPassword){
    status.textContent=t('这个备份已加密，请输入备份密码。');
    renderRestorePassword(body,status,backupUiFile);
  }else if(backupUiInfo){
    status.textContent=t('文件已读取。');
    renderRestoreSummary(body,status,summary,backupUiFile,backupUiInfo);
  }else if(backupUiFile&&!backupUiInspecting){
    backupUiInspecting=true;
    inspectBackupFile(backupUiFile).finally(()=>{backupUiInspecting=false});
  }
}
async function looksLikeZip(file,head){
  try{const u=head&&head.length>=4?head:new Uint8Array(await file.slice(0,4).arrayBuffer());return u[0]===0x50&&u[1]===0x4b&&(u[2]===3||u[2]===5||u[2]===7)}catch(e){return false}
}
function pickLocalFiles(opts={}){
  return new Promise(resolve=>{
    const input=document.createElement('input');input.type='file';
    if(opts.multiple)input.multiple=true;
    input.style.display='none';
    input.dataset.localPicker=opts.kind||'file';
    let done=false;
    const finish=v=>{if(done)return;done=true;input.remove();resolve(v||[])};
    input.onchange=()=>finish([...(input.files||[])]);
    input.addEventListener('cancel',()=>finish([]));
    document.body.appendChild(input);
    input.click();
  });
}
$('backupClose').onclick=()=>closeBackupPanel();
$('backupModal').addEventListener('click',e=>{if(e.target===$('backupModal'))closeBackupPanel()});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(higherDialogOpen())return;
  const m=$('backupModal');if(m&&m.style.display==='flex'){e.preventDefault();e.stopPropagation();closeBackupPanel()}
},true);
