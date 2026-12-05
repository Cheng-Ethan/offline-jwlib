// Settings, diagnostics panel and the shared dialog-escape handling.

function fmtMb(n){const v=Number(n||0);if(v>=1048576)return (v/1048576).toFixed(1)+'MB';if(v>=1024)return (v/1024).toFixed(1)+'KB';return v+'B'}
async function copyText(text){
  if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);return}
  const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();
}
function formatDiagnostics(d){
  const lines=[];
  lines.push(`应用 ${d.appVersion} · 数据库 ${d.dbName} v${d.dbVersion}`);
  if(d.storage)lines.push(`浏览器统计：已用 ${fmtMb(d.storage.usage)} / 配额 ${fmtMb(d.storage.quota)}${d.storage.persisted?' · 已持久化':' · 未持久化'}`);
  if(d.appStorage){
    const a=d.appStorage;
    lines.push(`应用内容：解析正文/媒体 ${fmtMb(a.parsed)} · 原始包 ${fmtMb(a.source)} · 笔记等 ${fmtMb(a.personal)} · 合计约 ${fmtMb(a.total)}`);
    if(a.temp&&a.temp.count)lines.push(`临时导入缓存：${fmtMb(a.temp.bytes)}（${a.temp.count} 块，可点“清理旧版本和残留数据”释放）`);
    if(d.storage&&Number(d.storage.usage||0)>Number(a.total||0)*1.15+2*1024*1024)lines.push(`（浏览器统计还含数据库索引、旧版本残留和压缩开销，通常高于内容合计；差值约 ${fmtMb(Number(d.storage.usage||0)-Number(a.total||0))}。）`);
  }
  if(d.vault)lines.push(`应用锁：${d.vault.enabled?'已启用':'未启用'} · ${d.vault.unlocked?'已解锁':'未解锁'} · ${d.vault.migrationDone?'加密迁移已完成':'加密迁移未完成'}`);
  if(d.cryptoMode)lines.push(`加密运算：${d.cryptoMode==='webcrypto'?'WebCrypto（快）':'JS 回退（慢）'}`);
  if(d.runtime){
    const rt=d.runtime;
    if(rt.heap)lines.push(`运行内存：JS 堆 ${fmtMb(rt.heap.used)} / 上限 ${fmtMb(rt.heap.limit)}${rt.deviceMemory?` · 设备 ${rt.deviceMemory}GB`:''}${rt.hardwareConcurrency?` · ${rt.hardwareConcurrency} 核`:''}`);
    const f=rt.features||{};
    lines.push(`运行能力：流式解压 ${f.decompressionStream?'原生':'pako 回退'} · 文件流 ${f.fileStream?'支持':'不支持'} · 持久化 ${f.storagePersist?'可用':'不可用'} · 保存对话框 ${f.savePicker?'支持':'回退下载'}`);
  }
  const srcs=(d.books||[]).map(b=>b.source).filter(Boolean);
  if(srcs.length)lines.push(`原始包：已加密 ${srcs.filter(s=>s.encrypted).length} · 明文 ${srcs.filter(s=>!s.encrypted).length}`);
  lines.push(`记录：元数据 ${d.counts.bookMeta} · 正文 ${d.counts.bookDocs} · 媒体 ${d.counts.bookAssets} · 辅助 ${d.counts.bookAux} · ${t('原始包')} ${d.counts.bookSources||0}`);
  lines.push(`迁移：${d.migration&&d.migration.done?'已完成':'未完成'}${d.migration&&d.migration.failed&&d.migration.failed.length?` · 失败 ${d.migration.failed.length}`:''}`);
  if(d.pinyin)lines.push(`拼音：开关 ${d.pinyin.enabled?'开':'关'} · 页面 ${d.pinyin.domRt} rt · 当前正文 ${d.pinyin.storedRt??'—'} rt · display ${d.pinyin.computedDisplay||'—'}`);
  if(d.cache){
    const c=d.cache.content||{},b=d.cache.books||{};
    lines.push(`缓存：正文 ${c.entries||0} 条 / ${fmtMb(c.bytes)}（命中 ${c.hits||0} · 未命中 ${c.misses||0} · 淘汰 ${c.evictions||0}） · 整本 ${b.entries||0} 本 / ${fmtMb(b.bytes)}${d.cache.bible?` · 圣经命中 ${d.cache.bible.hits||0} / 重读 ${d.cache.bible.reads||0}`:''}`);
  }
  const memBooks=(d.books||[]).filter(b=>b.importReport&&(b.importReport.memory||b.importReport.dbBytes));
  if(memBooks.length){
    lines.push('导入内存：');
    for(const b of memBooks.slice(0,12)){
      const r=b.importReport||{},m=r.memory||{};
      const parts=[r.streamDb?'按页读取':'整库读取',`数据库 ${fmtMb(r.dbBytes)}`,r.streamDb?'整库分配 0B':`整库分配 ${fmtMb(r.dbAllocatedBytes)}`];
      if(m.available)parts.push(`JS 堆峰值 ${fmtMb(m.peak)} / ${fmtMb(m.limit)}`);
      if(r.ms!=null)parts.push(`${Math.round(r.ms)}ms`);
      lines.push(`  ${b.title}：${parts.join(' · ')}`);
    }
    if(memBooks.length>12)lines.push(`  …另有 ${memBooks.length-12} 份`);
  }
  lines.push('出版物：');
  if(!d.books.length)lines.push('  （无）');
  for(const b of d.books.slice(0,30)){
    const failed=b.importReport&&Number(b.importReport.failedDocs||0);
    const enc=d.vault&&d.vault.enabled?(b.source?(b.source.kind==='unknown'?'[待确认] ':(b.source.encrypted?'[已加密] ':'[明文] ')):'[无原始包] '):'';
    lines.push(`  ${b.legacy?'[旧格式] ':''}${enc}${b.title} · ${b.docCount||0} 篇 · 解析 ${fmtMb(b.estimatedSize)}${b.source&&b.source.size?` · 原始包 ${fmtMb(b.source.size)}`:''}${b.hasBible?' · 圣经':''}${b.hasDatedText?' · 每日经文':''}${failed?` · 解码失败 ${failed}`:''}${Number(b.extractsMissingHtml||0)?` · 相关文章缺正文 ${b.extractsMissingHtml}`:''}`);
  }
  if(d.books.length>30)lines.push(`  …另有 ${d.books.length-30} 份`);
  const bibles=(d.books||[]).filter(b=>b.hasBible&&b.bibleCache);
  if(bibles.length){
    lines.push('圣经章节缓存：');
    for(const b of bibles){
      const c=b.bibleCache,state=c.state;
      const label=state==='ready'?`已建立 · ${c.chapters||0} 章 · ${fmtMb(c.bytes)}`
        :state==='source'?`按原始包读取 · ${c.chapters||0} 章${c.cached?` · 已缓存 ${c.cached} 章`:''}`
        :state==='unsplit'?`待拆分 · ${c.chapters||0} 章`
        :state==='partial'?`部分缺失 · 抽样 ${c.found||0}/${c.checked||0}`
        :state==='empty'?`缺少章节文件 · ${c.chapters||0} 章`
        :state==='stripped'?'本地正文已清理，需从原始包重建'
        :state==='error'?'检查失败：'+(c.error||''):'无经文数据';
      lines.push(`  ${b.title}：${label}${b.source?' · 有原始包':' · 无原始包'}`);
    }
  }
  const ev=(d.events||[]).slice(-8);
  lines.push('最近事件：');
  if(!ev.length)lines.push('  （无）');
  for(const e of ev)lines.push(`  ${String(e.at||'').slice(11,19)} ${e.level} ${e.message}`);
  const perf=d.perf;
  if(perf&&perf.rows&&perf.rows.length){
    lines.push(`性能（已记录 ${perf.total} 步，按最慢排序）：`);
    for(const r of perf.rows.slice(0,8))lines.push(`  ${r.name} · ${r.count} 次 · 平均 ${r.avg}ms · 最慢 ${r.max}ms`);
    const slow=(perf.slow||[]).slice(0,6);
    if(slow.length){
      lines.push('最慢的几步：');
      for(const s of slow){
        const extra=s.detail&&s.detail.tab?` · ${s.detail.tab}`:'';
        lines.push(`  ${new Date(s.at).toLocaleTimeString()} ${s.name} ${s.ms}ms${extra}`);
      }
    }
  }else{
    lines.push('性能：暂未记录');
  }
  return lines.join('\n');
}
// Reading & storage settings live in one dialog opened from the "more" menu.
// Every option is a full-width row with the control on the right, so the
// dialog stays aligned instead of turning into a row of unequal buttons.
function settingsItem(label,desc){
  const row=document.createElement('button');row.type='button';row.className='settings-row';
  const text=document.createElement('span');text.className='settings-row-text';
  const strong=document.createElement('strong');strong.textContent=t(label);
  const small=document.createElement('small');small.textContent=t(desc);small.hidden=!desc;
  text.append(strong,small);row.appendChild(text);
  return row;
}
function settingsGroup(parent,title){
  const group=document.createElement('section');group.className='settings-group';
  const h=document.createElement('h3');h.className='settings-group-title';h.textContent=t(title);
  const list=document.createElement('div');list.className='settings-list';
  group.append(h,list);parent.appendChild(group);return list;
}
function settingsToggleRow(list,label,desc,get,set){
  const row=settingsItem(label,desc);
  row.setAttribute('role','switch');
  const sw=document.createElement('span');sw.className='settings-switch';sw.setAttribute('aria-hidden','true');row.appendChild(sw);
  const sync=()=>row.setAttribute('aria-checked',get()?'true':'false');
  sync();
  row.onclick=async()=>{await set(!get());sync()};
  list.appendChild(row);return {row,sync};
}
function settingsActionRow(list,label,desc,onClick,value){
  const row=settingsItem(label,desc);
  const trail=document.createElement('span');trail.className='settings-row-value';
  if(value){const v=document.createElement('span');v.textContent=value;trail.appendChild(v)}
  trail.insertAdjacentHTML('beforeend',svgIcon('right',16));
  row.appendChild(trail);
  row.onclick=onClick;
  list.appendChild(row);return row;
}
function settingsSelectField(list,label,desc,options,value,onChange){
  const field=document.createElement('div');field.className='settings-field';
  const text=document.createElement('span');text.className='settings-row-text';
  const strong=document.createElement('strong');strong.textContent=t(label);
  const small=document.createElement('small');small.textContent=t(desc);small.hidden=!desc;
  text.append(strong,small);
  const select=document.createElement('select');select.className='settings-select';
  options.forEach(([v,labelText])=>{const o=document.createElement('option');o.value=v;o.textContent=labelText;if(String(v)===String(value))o.selected=true;select.appendChild(o)});
  select.onchange=()=>onChange(select.value);
  field.append(text,select);list.appendChild(field);return select;
}
function createSettingsPanel(){
  const wrap=document.createElement('div');
  const summary=document.createElement('div');summary.className='settings-summary';
  const sumText=document.createElement('div');sumText.className='settings-summary-main';
  const sumTitle=document.createElement('strong');sumTitle.textContent=t('本机存储');
  const sumSub=document.createElement('small');sumSub.textContent=t('正在读取…');
  sumText.append(sumTitle,sumSub);
  const meter=document.createElement('div');meter.className='settings-meter';const fill=document.createElement('span');meter.appendChild(fill);
  summary.append(sumText,meter);wrap.appendChild(summary);
  (async()=>{
    if(!navigator.storage||!navigator.storage.estimate){sumSub.textContent='—';meter.hidden=true;return}
    try{
      const est=await navigator.storage.estimate();
      const usage=Number(est.usage||0),quota=Number(est.quota||0);
      const persisted=navigator.storage.persisted?await navigator.storage.persisted():false;
      sumSub.textContent=`${t('已用')} ${fmtMb(usage)} / ${t('配额')} ${fmtMb(quota)} · ${t(persisted?'已持久化':'未持久化')}`;
      fill.style.width=(quota?Math.min(100,Math.max(1,usage/quota*100)):0)+'%';
    }catch(e){sumSub.textContent='—';meter.hidden=true}
  })();

  const appearance=settingsGroup(wrap,'外观');
  if(typeof addThemeSettings==='function')addThemeSettings(appearance);
  const reading=settingsGroup(wrap,'阅读显示');
  settingsToggleRow(reading,'拼音','在正文文字上方显示拼音。',()=>pronunciationOn,on=>{setPinyin(on)});
  const language=settingsGroup(wrap,'语言');
  const contentSel=settingsSelectField(language,'内容语言','只显示所选语言的资料。',[['all',t('全部语言')]],contentLangFilter,value=>setContentLangFilter(value));
  contentLanguageList().then(langs=>{
    contentSel.innerHTML='';
    const opts=[['all',t('全部语言')],...langs.map(item=>[String(item.lang),`${contentLangName(item.lang)} (${item.count})`])];
    opts.forEach(([v,labelText])=>{const o=document.createElement('option');o.value=v;o.textContent=labelText;if(String(v)===String(contentLangFilter))o.selected=true;contentSel.appendChild(o)});
  }).catch(()=>{});
  const segField=document.createElement('div');segField.className='settings-field';
  const segText=document.createElement('span');segText.className='settings-row-text';
  const segTitle=document.createElement('strong');segTitle.textContent=t('界面语言');
  segText.append(segTitle);
  const seg=document.createElement('div');seg.className='settings-seg';
  Object.entries(UI_LANGS).forEach(([code,info])=>{const b=document.createElement('button');b.type='button';b.textContent=info.name;b.setAttribute('aria-pressed',code===uiLang?'true':'false');b.onclick=()=>{setUiLang(code);refreshSettingsModal()};seg.appendChild(b)});
  segField.append(segText,seg);language.appendChild(segField);
  settingsActionRow(language,'导入语言包','为界面增加其他语言。',()=>{const f=$('languagePackInput');if(f)f.click()});

  const manage=settingsGroup(wrap,'资料管理');
  settingsActionRow(manage,'分类管理','重命名或删除自定义分类。',async e=>{await showCategoryManager(e.currentTarget)});
  settingsActionRow(manage,'清理旧版本和残留数据','删除旧版本和失败导入留下的数据。',async e=>{
    const row=e.currentTarget;
    if(!(await askConfirm(t('清理旧版本和残留数据'),t('清理旧版本、已删除出版物和失败导入留下的数据？当前书和笔记不受影响。'),t('清理'))))return;
    row.disabled=true;
    try{const removed=await cleanupOrphanedData();say(t('清理完成'),removed?`${t('已清理')} ${removed} ${t('条记录')}`:t('没有发现可清理的数据。'));await renderBooks()}catch(err){say(t('清理失败'),err.message||String(err))}finally{row.disabled=false}
  });

  const storage=settingsGroup(wrap,'存储与导入');
  const keep=settingsToggleRow(storage,'保留原始包以便分享','导入时保留原始文件，便于以后导出分享。',keepSourceEnabled,on=>{
    if(lockEnabled()){say(t('保留原始包以便分享'),t('应用锁启用期间必须保留原始包。'));return}
    setKeepSource(on);
    say(t('保留原始包以便分享'),on?t('开启后，导入的 PUB 会在应用内保留完整原始文件，便于以后逐字节导出 JWPUB。会占用更多空间。'):t('已关闭原始包保存；已保存的原始包不会被删除。'));
  });
  settingsToggleRow(storage,'从原始包读取正文（实验）','打开有原始包的出版物时直接读取原始文件。',sourceReadEnabled,on=>{
    setSourceRead(on);if(!on)closeSourceDbs();
    say(t('从原始包读取正文（实验）'),on?t('开启后，打开有原始包的出版物时，会直接从原始 SQLite 查询并解密当前文档；失败时回退到解析数据。'):t('实验功能已关闭。'));
  });
  settingsToggleRow(storage,'以原始包为主（实验）','新导入的资料只保留目录，正文按需读取。',sourceFirstEnabled,async on=>{
    if(lockEnabled()){say(t('以原始包为主（实验）'),t('应用锁启用期间始终以原始包为主。'));return}
    if(on){
      const ok=await askConfirm(t('以原始包为主（实验）'),t('开启后，新导入的出版物只保留目录/元数据，正文从原始包按需读取；旧书不受影响，重新导入后才会切换。已清理的正文不会自动恢复。'),t('开启'));
      if(!ok)return;
      setSourceFirst(true);
      if(!keepSourceEnabled())setKeepSource(true);
      keep.sync();
    }else setSourceFirst(false);
    say(t('以原始包为主（实验）'),sourceFirstEnabled()?t('已开启。重新导入出版物后生效。'):t('已关闭。已清理的正文需要重新导入才能恢复。'));
  });
  settingsActionRow(storage,'圣经章节缓存','检查状态，并从原始包重建缺失的按章缓存。',async ()=>{
    const metas=(await allBooks()).filter(m=>m.hasBible||m.bibleIndex);
    if(!metas.length){say('圣经章节缓存','还没有导入圣经。');return}
    const label=st=>st.state==='ready'?`已建立（${st.chapters||0} 章）`
      :st.state==='source'?`按原始包读取（${st.chapters||0} 章${st.cached?`，已缓存 ${st.cached}`:''}）`
      :st.state==='unsplit'?'待拆分'
      :st.state==='partial'?'部分缺失'
      :st.state==='empty'?'缺少章节文件'
      :st.state==='stripped'?'本地正文已清理'
      :'无经文数据';
    const lines=[];
    for(const m of metas){const st=await bibleCacheStatus(m);lines.push(`${m.displayTitle||m.title}：${label(st)}${sourceStateOf(m)==='none'?'（无原始包）':''}`)}
    const ok=await askConfirm('圣经章节缓存',`${lines.join('\n')}\n\n是否从原始包重建缺失的按章缓存？需要已解锁，且每本圣经必须有原始包。`,'重建');
    if(!ok)return;
    importBusy=true;
    try{
      const r=await repairMissingBibleChapters();
      const good=r.filter(x=>x.ok),bad=r.filter(x=>!x.ok);
      say('重建完成',`成功 ${good.length} 本${good.length?`：\n${good.map(x=>`${x.title}（${x.chapters} 章，${fmtMb(x.bytes)}）`).join('\n')}`:''}${bad.length?`\n\n未完成 ${bad.length} 本：\n${bad.map(x=>`${x.title}：${x.error}`).join('\n')}`:''}`);
      refreshSettingsModal();
    }catch(e){say('重建失败',e.message||String(e))}finally{importBusy=false}
  });

  const privacy=settingsGroup(wrap,'隐私');
  settingsActionRow(privacy,'应用锁','用密码保护本机资料。',()=>showLockSettings(),lockEnabled()?t('已启用'):t('未启用'));

  const note=document.createElement('p');note.className='settings-note';note.textContent=t('这些设置只保存在本机，关闭窗口后仍停留在刚才的页面。');
  wrap.appendChild(note);
  return wrap;
}
let settingsReturnFocus=null;
function openSettingsModal(){
  const m=$('settingsModal');if(!m)return;
  if(m.style.display!=='flex')settingsReturnFocus=document.activeElement;
  const body=$('settingsBody');
  if(body){body.innerHTML='';body.appendChild(createSettingsPanel())}
  m.style.display='flex';
  setTimeout(()=>focusSafely($('settingsOk')),0);
}
function refreshSettingsModal(){
  const m=$('settingsModal');if(!m||m.style.display!=='flex')return;
  const box=m.querySelector('.modalbox'),body=$('settingsBody');
  if(!box||!body)return;
  const top=box.scrollTop;
  body.innerHTML='';body.appendChild(createSettingsPanel());
  box.scrollTop=top;
}
function closeSettingsModal(){
  const m=$('settingsModal');if(m)m.style.display='none';
  restoreFocus(settingsReturnFocus);settingsReturnFocus=null;
  reopenMenuAfterDialog();
}
$('settingsClose').onclick=closeSettingsModal;
$('settingsOk').onclick=closeSettingsModal;
$('settingsModal').addEventListener('click',e=>{if(e.target===$('settingsModal'))closeSettingsModal()});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(higherDialogOpen())return;
  const m=$('settingsModal');if(m&&m.style.display==='flex'){e.preventDefault();e.stopPropagation();closeSettingsModal()}
},true);
let diagReturnFocus=null;
function renderDiagnostics(box,d){
  const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const grid=make('div','diag-grid');
  const card=(title,wide)=>{const c=make('section','diag-card'+(wide?' wide':''));c.appendChild(make('h4','',title));grid.appendChild(c);return c};
  const kv=(parent,label,value)=>{const row=make('div','diag-kv');row.append(make('span','',label),make('strong','',value));parent.appendChild(row);return row};
  const bar=(parent,ratio)=>{const b=make('div','diag-bar');const i=make('i','');i.style.width=Math.max(0,Math.min(100,(Number(ratio)||0)*100))+'%';b.appendChild(i);parent.appendChild(b)};
  const chips=(parent,list)=>{const box=make('div','diag-chips');for(const x of list){box.appendChild(make('span','diag-badge '+(x.ok?'ok':'warn'),x.text))}parent.appendChild(box)};
  const badgeList=items=>{const box=make('span','diag-badges');for(const b of items||[]){if(b)box.appendChild(make('span','diag-badge '+(b.kind||''),b.text))}return box};
  const table=(parent,headers,rows)=>{
    const wrap=make('div','diag-table-wrap');
    const t=make('table','diag-table');
    const thead=make('thead'),htr=make('tr');
    for(const h of headers)htr.appendChild(make('th',h.num?'num':'',h.label||h));
    thead.appendChild(htr);t.appendChild(thead);
    const tbody=make('tbody');
    for(const row of rows){
      const tr=make('tr');
      for(let i=0;i<row.length;i++){
        const cell=row[i],h=headers[i]||{};
        const td=make('td',h.num?'num':'');
        if(cell&&cell.node)td.appendChild(cell.node);
        else td.textContent=String(cell===undefined||cell===null?'':cell);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    t.appendChild(tbody);wrap.appendChild(t);parent.appendChild(wrap);return wrap;
  };

  const overview=card('概况');
  kv(overview,'应用版本',d.appVersion);
  kv(overview,'数据库',`${d.dbName} v${d.dbVersion}`);
  kv(overview,'加密运算',d.cryptoMode==='webcrypto'?'WebCrypto（快）':'JS 回退（慢）');
  kv(overview,'应用锁',d.vault?(d.vault.enabled?(d.vault.unlocked?'已启用 · 已解锁':'已启用 · 未解锁'):'未启用'):'—');
  kv(overview,'生成时间',String(d.generatedAt||'').replace('T',' ').slice(0,19));

  const storage=card('存储');
  if(d.storage){
    kv(storage,'浏览器统计',`${fmtMb(d.storage.usage)} / ${fmtMb(d.storage.quota)}`);
    if(d.storage.quota)bar(storage,Number(d.storage.usage||0)/Number(d.storage.quota||1));
    kv(storage,'持久化',d.storage.persisted?'已持久化':'未持久化');
  }
  if(d.appStorage){
    const a=d.appStorage;
    kv(storage,'应用内容合计',`约 ${fmtMb(a.total)}`);
    kv(storage,'解析正文/媒体',fmtMb(a.parsed));
    kv(storage,'原始包',fmtMb(a.source));
    kv(storage,'笔记等',fmtMb(a.personal));
    if(a.temp&&a.temp.count)kv(storage,'临时导入缓存',`${fmtMb(a.temp.bytes)} · ${a.temp.count} 块`);
  }

  const runtime=card('运行环境');
  if(d.runtime&&d.runtime.heap){
    kv(runtime,'JS 堆',`${fmtMb(d.runtime.heap.used)} / ${fmtMb(d.runtime.heap.limit)}`);
    if(d.runtime.heap.limit)bar(runtime,Number(d.runtime.heap.used||0)/Number(d.runtime.heap.limit||1));
  }
  if(d.runtime){
    kv(runtime,'设备内存',d.runtime.deviceMemory?`${d.runtime.deviceMemory} GB`:'—');
    kv(runtime,'CPU 核心',d.runtime.hardwareConcurrency?String(d.runtime.hardwareConcurrency):'—');
    const f=d.runtime.features||{};
    chips(runtime,[
      {text:`流式解压 ${f.decompressionStream?'原生':'pako'}`,ok:!!f.decompressionStream},
      {text:`文件流 ${f.fileStream?'支持':'不支持'}`,ok:!!f.fileStream},
      {text:`持久化 ${f.storagePersist?'可用':'不可用'}`,ok:!!f.storagePersist},
      {text:`保存对话框 ${f.savePicker?'支持':'回退'}`,ok:!!f.savePicker}
    ]);
  }

  const memBooks=(d.books||[]).filter(b=>b.importReport&&(b.importReport.memory||b.importReport.dbBytes));
  if(memBooks.length){
    const mem=card('导入内存（按页读取验证）',true);
    const rows=memBooks.map(b=>{
      const r=b.importReport||{},m=r.memory||{};
      const modeText=r.streamDb?('按页 · '+(r.dbCache==='memory'?'内存缓存':r.dbCache==='indexeddb'?'临时分块':'读取')+(r.dbInflate==='pako'?' · pako':'')):'整库读取';
      const mode={text:modeText,kind:r.streamDb?'ok':'warn'};
      const alloc=r.streamDb?'0B':(Number(r.dbAllocatedBytes||0)?fmtMb(r.dbAllocatedBytes):'未记录');
      const time=r.ms!=null?`${Math.round(r.ms)}ms${r.dbOpenMs?`（DB ${Math.round(r.dbOpenMs)}ms）`:''}`:'—';
      return [
        b.title||b.id||'—',
        {node:badgeList([mode])},
        `${fmtMb(r.dbBytes)} / ${alloc}`,
        m.available?`${fmtMb(m.peak)} / ${fmtMb(m.limit)}`:'—',
        time
      ];
    });
    table(mem,[{label:'资料'},{label:'模式'},{label:'数据库 / 整库分配'},{label:'JS 堆峰值'},{label:'耗时',num:true}],rows);
    mem.appendChild(make('p','diag-note','“整库分配”是导入器一次性申请的数据库缓冲区；按页读取应为 0B。JS 堆峰值来自浏览器统计，仅供参考。'));
  }

  const cache=card('缓存');
  if(d.cache){
    const c=d.cache.content||{},b=d.cache.books||{};
    kv(cache,'正文缓存',`${c.entries||0} 条 · ${fmtMb(c.bytes)}`);
    kv(cache,'命中/未命中',`${c.hits||0} / ${c.misses||0}`);
    kv(cache,'整本缓存',`${b.entries||0} 本 · ${fmtMb(b.bytes)}`);
    if(d.cache.bible)kv(cache,'圣经命中/重读',`${d.cache.bible.hits||0} / ${d.cache.bible.reads||0}`);
  }

  const books=card('出版物',true);
  if(!d.books||!d.books.length)books.appendChild(make('div','diag-note','（无）'));
  else{
    const rows=d.books.slice(0,60).map(b=>{
      const badges=[];
      if(b.legacy)badges.push({text:'旧格式',kind:'warn'});
      if(b.hasBible)badges.push({text:'圣经',kind:''});
      if(b.hasDatedText)badges.push({text:'每日经文',kind:''});
      if(b.importReport&&Number(b.importReport.failedDocs||0))badges.push({text:`解码失败 ${b.importReport.failedDocs}`,kind:'bad'});
      const source=b.source?(b.source.encrypted?'已加密':b.source.kind==='legacy'?'旧版':'明文'):'—';
      const size=`${b.docCount||0} 篇 · ${fmtMb(b.estimatedSize)}`;
      return [b.title||b.id||'—',size,source,{node:badgeList(badges)}];
    });
    table(books,[{label:'资料'},{label:'文档 / 大小'},{label:'原始包'},{label:'标记'}],rows);
    if(d.books.length>60)books.appendChild(make('div','diag-note',`…另有 ${d.books.length-60} 份`));
  }

  const bible=card('圣经章节缓存');
  const bibles=(d.books||[]).filter(b=>b.hasBible&&b.bibleCache);
  if(!bibles.length)bible.appendChild(make('div','diag-note','（无）'));
  else{
    const rows=bibles.map(b=>{
      const c=b.bibleCache;
      const label=c.state==='ready'?`已建立 · ${c.chapters||0} 章 · ${fmtMb(c.bytes)}`
        :c.state==='source'?`按原始包读取 · ${c.chapters||0} 章${c.cached?` · 已缓存 ${c.cached} 章`:''}`
        :c.state==='unsplit'?`待拆分 · ${c.chapters||0} 章`
        :c.state==='partial'?`部分缺失 · ${c.found||0}/${c.checked||0}`
        :c.state==='empty'?`缺少章节文件 · ${c.chapters||0} 章`
        :c.state==='stripped'?'正文已清理，需从原始包重建'
        :c.state==='error'?'检查失败：'+(c.error||''):'无经文数据';
      return [b.title||b.id,label];
    });
    table(bible,[{label:'圣经'},{label:'状态'}],rows);
  }

  const events=card('最近事件',true);
  const ev=(d.events||[]).slice(-14).reverse();
  if(!ev.length)events.appendChild(make('div','diag-note','（无）'));
  else{
    const rows=ev.map(e=>[String(e.at||'').slice(11,19),{node:badgeList([{text:String(e.level||'info'),kind:e.level==='error'?'bad':e.level==='warn'?'warn':'ok'}])},String(e.message||'')]);
    table(events,[{label:'时间'},{label:'级别'},{label:'内容'}],rows);
  }

  const perf=card('性能记录',true);
  const rows=d.perf&&Array.isArray(d.perf.rows)?d.perf.rows.slice(0,10):[];
  if(!rows.length)perf.appendChild(make('div','diag-note','（无）'));
  else table(perf,[{label:'步骤'},{label:'次数',num:true},{label:'平均',num:true},{label:'最高',num:true}],rows.map(r=>[r.name,`${r.count}`,`${r.avg}ms`,`${r.max}ms`]));

  box.appendChild(grid);
  box.appendChild(make('p','diag-note','排查卡顿：先点“重置计时”，回到出问题的栏目操作一次，再回来查看性能记录。'));
}
function createSystemDiagnosticsPanel(){
  const wrap=document.createElement('div');
  const diagBox=document.createElement('div');diagBox.className='diag-body';
  wrap.appendChild(diagBox);
  const diagActions=document.createElement('div');diagActions.className='manage-actions';
  const mkDiagBtn=(label,fn)=>{const b=document.createElement('button');b.className='mini-action';b.textContent=label;b.onclick=fn;return b};
  let lastDiag=null;
  const renderDiag=async()=>{
    diagBox.textContent=t('正在读取诊断信息…');
    try{
      lastDiag=await buildDiagnostics();
      diagBox.innerHTML='';
      renderDiagnostics(diagBox,lastDiag);
    }catch(e){diagBox.textContent=t('读取诊断信息失败：')+(e.message||e)}
  };
  diagActions.append(
    mkDiagBtn(t('刷新'),()=>renderDiag()),
    mkDiagBtn('重置计时',()=>{perfReset();renderDiag()}),
    mkDiagBtn('重建圣经章节缓存',async()=>{
      if(!(await askConfirm('重建圣经章节缓存','会从已保存的原始包重建缺失的按章缓存。需要已解锁，且每本圣经必须有原始包。继续？','重建')))return;
      diagBox.textContent='正在检查圣经…';
      try{
        const r=await repairMissingBibleChapters((done,total)=>{diagBox.textContent=`正在重建圣经章节缓存… ${done}/${total}`});
        await renderDiag();
        const ok=r.filter(x=>x.ok),bad=r.filter(x=>!x.ok);
        say('重建完成',`成功 ${ok.length} 本${ok.length?`：\n${ok.map(x=>`${x.title}（${x.chapters} 章，${fmtMb(x.bytes)}）`).join('\n')}`:''}${bad.length?`\n\n未完成 ${bad.length} 本：\n${bad.map(x=>`${x.title}：${x.error}`).join('\n')}`:''}`);
      }catch(e){say('重建失败',e.message||String(e));await renderDiag()}
    }),
    mkDiagBtn('预缓存全部圣经章节',async()=>{
      if(!(await askConfirm('预缓存全部圣经章节','会在后台逐章读取并按需缓存。阅读和打开弹窗时也会继续，可能占用一些 CPU。继续？','开始')))return;
      if(lockEnabled()&&!vaultKey){say('应用锁','请先解锁再预缓存。');return}
      scheduleBibleCache(0,true);
      say('预缓存圣经章节','已开始后台缓存。首页题头的叹号会显示进度，全部缓存完自动隐藏。');
    }),
    mkDiagBtn(t('拼音自检'),()=>{const d=pinyinDebug();say(t('拼音自检'),Object.entries(d).map(([k,v])=>`${k}: ${v===null?'—':v}`).join('\n'))}),
    mkDiagBtn(t('复制诊断'),async()=>{try{if(!lastDiag)lastDiag=await buildDiagnostics();await copyText(JSON.stringify(lastDiag,null,2));say(t('已复制'),'诊断信息已复制到剪贴板。')}catch(e){say(t('复制失败'),e.message||String(e))}}),
    mkDiagBtn(t('下载诊断'),async()=>{try{if(!lastDiag)lastDiag=await buildDiagnostics();download(new Blob([JSON.stringify(lastDiag,null,2)],{type:'application/json'}),'offline-library-diagnostics.json')}catch(e){say(t('导出失败'),e.message||String(e))}}),
    mkDiagBtn(t('按原始包清理现有书'),async()=>{if(!(await askConfirm(t('按原始包清理现有书'),t('会清空有原始包的书的解析正文、摘录、研究注释和圣经密文，之后从原始包读取。请先备份。继续？'),t('清理'))))return;try{const r=await stripAllSourceBooks();await renderDiag();say(t('清理完成'),`${t('已处理')} ${r.books} ${t('本出版物')}：${t('正文')} ${r.docs} · ${t('辅助')} ${r.aux} · ${t('圣经')} ${r.bible}`)}catch(e){say(t('清理失败'),e.message||String(e))}}),
    mkDiagBtn(t('清理旧版冗余'),async()=>{if(!(await askConfirm(t('清理旧版冗余'),'清理已被新版本取代的旧正文/媒体记录？不会删除当前版本。')))return;try{const n=await cleanOldGenerations();await renderDiag();say(t('清理完成'),`已检查 ${n} 份出版物。`)}catch(e){say(t('清理失败'),e.message||String(e))}})
  );
  wrap.appendChild(diagActions);
  renderDiag();
  return wrap;
}
function openSystemDiagnostics(){
  const m=$('diagModal');if(!m)return;
  if(m.style.display!=='flex')diagReturnFocus=document.activeElement;
  const body=$('diagBody');
  if(body){body.innerHTML='';body.appendChild(createSystemDiagnosticsPanel())}
  m.style.display='flex';
  setTimeout(()=>focusSafely($('diagOk')),0);
}
function closeSystemDiagnostics(){
  const m=$('diagModal');if(m)m.style.display='none';
  restoreFocus(diagReturnFocus);diagReturnFocus=null;
  reopenMenuAfterDialog();
}
$('diagClose').onclick=closeSystemDiagnostics;
$('diagOk').onclick=closeSystemDiagnostics;
$('diagModal').addEventListener('click',e=>{if(e.target===$('diagModal'))closeSystemDiagnostics()});
// Escape closes a settings-style dialog only when no smaller dialog (such as a
// confirmation or a notice) is sitting on top of it.
function higherDialogOpen(){
  return ['choiceModal','confirmModal','modal'].some(id=>{const el=$(id);return el&&el.style.display==='flex'});
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(higherDialogOpen())return;
  const m=$('diagModal');if(m&&m.style.display==='flex'){e.preventDefault();e.stopPropagation();closeSystemDiagnostics()}
},true);
