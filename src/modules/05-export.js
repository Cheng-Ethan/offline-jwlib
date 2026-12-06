// Export panels and original JWPUB download helpers.
function isMobileWebView(){
  try{
    const ua=navigator.userAgent||'';
    if(/iPad|iPhone|iPod|Android/i.test(ua))return true;
    if(Number(navigator.maxTouchPoints||0)>1&&/Macintosh|Mac OS X/i.test(ua))return true;
    return Number(navigator.maxTouchPoints||0)>1&&!/Windows|Linux/i.test(ua);
  }catch(e){return false}
}
function closeExportPanel(restoreMenu){
  const p=document.getElementById('exportPanel');if(p)p.remove();
  // Replacing an existing panel or tearing down for lockdown must not reopen
  // the menu underneath; only a user close/cancel does.
  if(restoreMenu!==false)reopenMenuAfterDialog();
}
async function saveBlobAsFile(blob,name){
  if(typeof window.showSaveFilePicker==='function'){
    try{
      const handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:'JWPUB',accept:{'application/octet-stream':['.jwpub']}}]});
      const writable=await handle.createWritable();
      await writable.write(blob);await writable.close();return true;
    }catch(e){if(e&&e.name==='AbortError')return true}
  }
  if(isMobileWebView())return false;
  download(blob,name);return true;
}
async function showBackupSavePanel(file,name,info){
  playUiSound('success');
  const mobile=isMobileWebView();
  const large=Number(file.size||0)>BACKUP_DIRECT_SHARE_MAX;
  const panel=document.createElement('div');panel.id='backupSavePanel';panel.className='vv-overlay';
  panel.style.cssText='z-index:100001;background:rgba(0,0,0,.35)';
  const box=document.createElement('div');box.className='vv-box';box.style.cssText='background:#fff;color:#172026;border-radius:14px;padding:18px;max-width:460px;width:100%;box-shadow:0 16px 48px rgba(0,0,0,.28);font:14px/1.5 system-ui,-apple-system,sans-serif';
  const title=document.createElement('div');title.style.cssText='font-weight:700;font-size:16px;margin-bottom:8px';title.textContent=t(large?'备份已写入文件':'备份文件已生成');
  const fileLabel=document.createElement('div');fileLabel.style.cssText='font-size:12px;color:#5d7079;word-break:break-all;margin-bottom:8px';fileLabel.textContent=name;
  const sizeLabel=document.createElement('div');sizeLabel.style.cssText='font-size:12px;color:#5d7079;margin-bottom:12px';sizeLabel.textContent=`${fmtMb(Number(file.size||0))} · ${info&&info.encrypted?t('已加密'):t('未加密')}`;
  const hint=document.createElement('div');hint.style.cssText='font-size:12px;color:#5d7079;line-height:1.55;margin-bottom:14px';
  hint.textContent=large
    ?t('备份较大，请先保存到文件，再从“文件”App 手动分享给其他设备。不要在分享面板里直接发送这个文件，否则手机可能因内存不足退出。')
    :(mobile?t('在分享面板选择“存储到文件”，也可以直接发给其他设备。'):t('保存到文件后，请把备份和密码分开保管。'));
  const actions=document.createElement('div');actions.style.cssText='display:flex;flex-direction:column;gap:8px';
  const close=()=>{panel.remove();reopenMenuAfterDialog()};
  const mk=(label,fn,secondary)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:11px 14px;border-radius:10px;border:1px solid '+(secondary?'#d8dee4':'#172026')+';background:'+(secondary?'#fff':'#172026')+';color:'+(secondary?'#172026':'#fff')+';font:inherit;font-weight:650';b.onclick=fn;actions.appendChild(b);return b};
  const fileObj=typeof File==='function'?(file instanceof File?file:new File([file],name,{type:'application/octet-stream'})):null;
  const saveDirect=async()=>{
    close();
    logDiag('info','备份准备保存到文件',{name,bytes:Number(file.size||0),large:large?1:0});
    const ok=await saveBlobAsFile(file,name);
    if(!ok){
      try{download(file,name);logDiag('info','备份改用浏览器下载',{name,bytes:Number(file.size||0)})}
      catch(e){say(t('无法保存'),t('当前容器无法保存大文件，请改用桌面浏览器。'))}
    }
    logDiag('info','备份已交给系统保存',{name,bytes:Number(file.size||0)});
    if(large)say(t('请稍候'),t('文件正在交给系统保存。保存完成后，请到“文件”App 查看，再从那里手动分享。'));
  };
  if(large){
    mk(t('保存到文件…'),saveDirect);
  }else if(mobile){
    mk(t('分享 / 保存…'),async()=>{
      let can=false;try{can=!!(fileObj&&navigator.canShare&&navigator.share&&navigator.canShare({files:[fileObj]}))}catch(e){}
      if(can){
        close();
        logDiag('info','备份准备分享',{name,bytes:Number(file.size||0)});
        try{await navigator.share({files:[fileObj]});logDiag('info','备份分享完成',{name})}
        catch(e){if(e&&e.name!=='AbortError')say(t('无法直接分享'),t('当前容器无法分享文件，请改用桌面浏览器保存。'))}
        return;
      }
      await saveDirect();
    });
  }else{
    mk(t('保存到文件…'),saveDirect);
  }
  mk(t('关闭'),close,true);
  panel.onclick=e=>{if(e.target===panel)close()};
  box.append(title,fileLabel,sizeLabel,hint,actions);panel.appendChild(box);document.body.appendChild(panel);
  setTimeout(()=>{try{actions.lastChild.focus()}catch(e){}},0);
  logDiag('info','备份文件等待保存',{name,bytes:Number(file.size||0),encrypted:!!(info&&info.encrypted),large:large?1:0});
}
function showExportPanel(blob,name,book,exact){
  playUiSound('success');
  closeExportPanel(false);
  const mobileShare=isMobileWebView();
  const panel=document.createElement('div');panel.id='exportPanel';
  panel.className='vv-overlay';
  panel.style.cssText='z-index:100001;background:rgba(0,0,0,.35)';
  panel.onclick=e=>{if(e.target===panel)closeExportPanel()};
  const box=document.createElement('div');box.className='vv-box';box.style.cssText='background:#fff;color:#172026;border-radius:14px;padding:18px;max-width:440px;width:100%;box-shadow:0 16px 48px rgba(0,0,0,.28);font:14px/1.5 system-ui,-apple-system,sans-serif';
  const title=document.createElement('div');title.style.cssText='font-weight:700;font-size:16px;margin-bottom:8px';title.textContent=t('分享 / 保存');
  const fileLabel=document.createElement('div');fileLabel.style.cssText='font-size:12px;color:#5d7079;word-break:break-all;margin-bottom:12px';fileLabel.textContent=name;
  const hint=document.createElement('div');hint.style.cssText='font-size:12px;color:#5d7079;line-height:1.5;margin-bottom:14px';hint.textContent=mobileShare?t('在分享面板选择“存储到文件”，再从“文件”App 分享给官方应用。'):'';
  const actions=document.createElement('div');actions.style.cssText='display:flex;flex-direction:column;gap:8px';
  const mk=(label,fn,secondary)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:11px 14px;border-radius:10px;border:1px solid '+(secondary?'#d8dee4':'#172026')+';background:'+(secondary?'#fff':'#172026')+';color:'+(secondary?'#172026':'#fff')+';font:inherit;font-weight:650';b.onclick=fn;actions.appendChild(b);return b};
  if(mobileShare){
    mk(t('分享 / 保存…'),async()=>{
      if(typeof File!=='function'){closeExportPanel();say(t('无法直接分享'),t('当前容器无法分享文件，请改用桌面浏览器保存，或从文件 App 分享。'));return}
      const fileObj=new File([blob],name,{type:'application/octet-stream'});
      let can=false;try{can=!!(navigator.canShare&&navigator.share&&navigator.canShare({files:[fileObj]}))}catch(e){}
      if(can){
        const p=navigator.share({files:[fileObj]});
        closeExportPanel();
        try{await p;logDiag('info','分享原始 JWPUB',{id:book.id,size:blob.size,name,exact:!!exact})}
        catch(e){if(e&&e.name!=='AbortError')say(t('无法直接分享'),t('当前容器无法分享文件，请改用桌面浏览器保存，或从文件 App 分享。'))}
        return;
      }
      closeExportPanel();
      const ok=await saveBlobAsFile(blob,name);
      if(!ok)say(t('无法直接分享'),t('当前容器无法分享文件，请改用桌面浏览器保存，或从文件 App 分享。'));
    });
  }else{
    mk(t('保存到文件…'),async()=>{closeExportPanel();await saveBlobAsFile(blob,name);logDiag('info','保存原始 JWPUB',{id:book.id,size:blob.size,name,exact:!!exact})});
  }
  mk(t('取消'),closeExportPanel,true);
  box.append(title,fileLabel,hint,actions);panel.appendChild(box);document.body.appendChild(panel);
}
function exportBookFileName(book,src,mode){
  const original=String((src&&src.name)||book.originalFilename||book.manifestName||'').trim();
  const readable=String(book.displayTitle||book.title||'').trim();
  let base=mode==='readable'?(readable||original):(original||readable);
  base=base.replace(/\.(jwpub|pub)$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]+/g,'_').trim()||'publication';
  return base+'.jwpub';
}
async function exportBookJwpub(book,mode='original'){
  try{
    const src=await getBookSource(book.id);
    if(!src){modalReturnToMenu=true;say(t('导出失败'),t('没有保存原始包。请重新导入原 PUB。'));return}
    const name=exportBookFileName(book,src,mode);
    if(src.jwpub){
      const exact=src.jwpub instanceof Blob?src.jwpub:new Blob([src.jwpub]);
      showExportPanel(exact,name,book,true);
      return;
    }
    say(t('正在生成 JWPUB'),t('正在打包…'),true);await tick();
    let lastPaint=0;
    const progress=(name,done,total)=>{
      const now=Date.now();if(now-lastPaint<250)return;lastPaint=now;
      try{if($('modal').style.display==='flex')$('modalText').textContent=`${t('正在打包')}：${name}\n${fmtMb(done)} / ${fmtMb(total)}`}catch(e){}
    };
    if(!src.manifestBytes)throw new Error('原始包缺少 manifest.json，无法重新打包。');
    const manifestData=src.manifestBytes instanceof Blob?src.manifestBytes:new Blob([src.manifestBytes]);
    let contentsBlob=src.innerZip||null;
    if(contentsBlob&&!(contentsBlob instanceof Blob))contentsBlob=new Blob([contentsBlob]);
    if(!contentsBlob){
      if(!src.db)throw new Error('原始包缺少 SQLite 和内层文件。');
      const dbBlob=src.db instanceof Blob?src.db:new Blob([src.db]);
      const innerEntries=[{name:src.dbName||'publication.db',blob:dbBlob}];
      for(const f of src.files||[]){if(f&&f.name)innerEntries.push({name:f.name,blob:f.blob instanceof Blob?f.blob:new Blob([f.blob])})}
      contentsBlob=await jwlBuildStoredZip(innerEntries,progress);
    }
    const outerEntries=[{name:'manifest.json',blob:manifestData},{name:'contents',blob:contentsBlob}];
    for(const f of src.outerFiles||[]){if(f&&f.name&&f.name!=='manifest.json'&&f.name!=='contents')outerEntries.push({name:f.name,blob:f.blob instanceof Blob?f.blob:new Blob([f.blob])})}
    const blob=await jwlBuildStoredZip(outerEntries,progress);
    try{$('modal').style.display='none'}catch(e){}
    showExportPanel(blob,name,book,false);
  }catch(err){modalReturnToMenu=true;say(t('导出失败'),err.message||String(err));logDiag('error','导出原始 JWPUB 失败',{id:book.id,message:err.message||String(err)})}
}
