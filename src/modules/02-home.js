// Section rendering: library, home, Bible home and book lists.

let renderQueue=Promise.resolve();
function showSectionError(e){
  try{
    const dash=$('sectionDashboard');if(!dash)return;
    // The error belongs to the section page; do not leave a dead reader on top.
    try{setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid'}catch(err){}
    dash.innerHTML='';dash.style.display='block';
    const panel=sectionPanel(t('栏目加载失败'),'');
    const p=document.createElement('p');p.className='section-empty';p.textContent=String(e&&e.message||e||'');
    const retry=document.createElement('button');retry.type='button';retry.className='btn';retry.textContent=t('重试');
    retry.onclick=()=>{try{location.reload()}catch(err){}};
    panel.append(p,retry);dash.appendChild(panel);
    $('libraryTitle').textContent=t('栏目加载失败');
  }catch(err){}
}
function renderSection(filter){
  const next=()=>{
    const endPerf=perfStart('渲染栏目页',{tab:primarySection});
    return Promise.resolve(doRenderSection(filter)).then(
      r=>{endPerf();return r},
      e=>{endPerf({ok:0});throw e}
    );
  };
  renderQueue=renderQueue.then(next,next).catch(e=>{console.error('render section failed',e);showSectionError(e)});
  return renderQueue;
}
async function doRenderSection(filter){
  const all=await allBooks();await loadCustomCategories();
  const books=primarySection==='library'?all:all.filter(bookInContentFilter);
  const q=String(filter!==undefined&&filter!==null?filter:'').trim().toLowerCase();
  const nonLibrary=primarySection!=='library';
  $('sectionDashboard').style.display=nonLibrary?'block':'none';const _lsb=$('librarySearchBtn');if(_lsb)_lsb.style.display=nonLibrary?'none':'';
  if(nonLibrary){
    $('sectionDashboard').innerHTML='';try{$('contentLangBar').style.display='none'}catch(e){}
    $('categories').innerHTML='';$('books').innerHTML='';$('breadcrumbs').style.display='none';
    $('empty').style.display='none';$('count').textContent='';$('listHeading').textContent='';
  }
  if(primarySection==='history')renderContentLangBar();
  if(primarySection==='home')return renderHome(books);
  if(primarySection==='bible')return renderBibleHome(all);
  if(primarySection==='meetings')return renderMeetings(books);
  if(primarySection==='study')return renderStudy(books);
  if(primarySection==='history'){ $('libraryTitle').textContent=t('阅读历史');$('librarySubtitle').textContent=t('点击任意记录直接回到上次阅读的文章和位置。');return renderHistory(books); }
  return renderLibrary(books,q);
}
async function renderLibrary(books,q){
  books=books.filter(b=>{try{categoryPath(b);estimateBookSize(b);return true}catch(e){logDiag('warn','跳过无法分类的出版物',{id:b&&b.id,message:e&&e.message||String(e)});return false}});
  const addCards=list=>list.forEach(b=>{try{addBookCard(b)}catch(e){logDiag('warn','跳过无法显示的出版物',{id:b&&b.id,message:e&&e.message||String(e)})}});
  const _lsb=$('librarySearchBtn');if(_lsb)_lsb.style.display='';
  $('sectionDashboard').style.display='none';
  const _clb=$('contentLangBar');if(_clb)_clb.style.display='none';
  const visible=books.filter(b=>bookMatches(b,q));
  $('libraryTitle').textContent=t('多媒体图书馆');
  $('librarySubtitle').textContent='';
  clearLibraryLists();$('breadcrumbs').innerHTML='';$('breadcrumbs').style.display='none';
  if(q){
    $('listHeading').textContent=t('搜索结果');addCards(visible);
  }else{
    const trail=categoryTrail.slice();
    if(trail.length){
      $('breadcrumbs').style.display='flex';
      const all=document.createElement('button');all.textContent=t('全部类别');all.onclick=()=>{categoryTrail=[];renderSection()};$('breadcrumbs').appendChild(all);
      trail.forEach((name,i)=>{const sep=document.createElement('span');sep.textContent='›';$('breadcrumbs').appendChild(sep);const btn=document.createElement('button');btn.textContent=catLabel(name);btn.onclick=()=>{categoryTrail=trail.slice(0,i+1);renderSection()};$('breadcrumbs').appendChild(btn)});
    }
    const counts=categoryCounts(visible,trail);const order=['bible','books','magazines','brochures','meetings','reference','daily','songs','other','uncategorized'];const names=[...counts.keys()].sort((a,b)=>{const ai=order.indexOf(a),bi=order.indexOf(b);return (ai<0?999:ai)-(bi<0?999:bi)||String(catLabel(a)).localeCompare(String(catLabel(b)),uiLocale())});
    names.forEach(name=>addCategoryCard(name,counts.get(name),trail));
    const direct=visible.filter(b=>{const p=categoryPath(b);return p.length===trail.length&&trail.every((x,i)=>p[i]===x)});
    addCards(direct);
    $('listHeading').textContent=trail.length?catLabel(trail[trail.length-1]):t('按类别浏览');
  }
  const totalShown=$('books').children.length+$('categories').children.length;
  $('count').textContent=`${totalShown} ${t('项')}`;
  const empty=totalShown===0;$('empty').style.display=empty?'block':'none';
  if(empty){$('empty').innerHTML=books.length?t('没有找到匹配的出版物。'):t('这里还没有出版物。')+'<br>'+t('点击右上角「更多」，从您的设备选择 PUB 文件。')}
}
function toggleHomePanel(panel,toggle,kind,build){
  const open=!panel.classList.contains('home-focus');
  panel.classList.toggle('home-focus',open);
  if(kind==='favorites')panel.classList.toggle('favorites-expanded',open);
  if(kind==='recent'){panel.classList.toggle('recent-expanded',open);if(open&&build)build()}
  const head=panel.querySelector('.section-panel-head');
  if(head)head.setAttribute('aria-expanded',String(open));
  toggle.textContent=open?'«':'»';toggle.setAttribute('aria-expanded',String(open));
}
async function renderHome(books){
  dailyHomeDirty=false;
  $('libraryTitle').textContent=t('首页');
$('librarySubtitle').textContent=t('今日经文、收藏和最近导入。');
  const today=new Date();const dateLabel=today.toLocaleDateString(uiLocale(),{year:'numeric',month:'long',day:'numeric',weekday:'long'});
  const daily=await findTodayDaily(books);
  const dailyPanel=sectionPanel(t('今日经文'),'');
  if(daily){
    const d=await getBookDoc(daily.book.id,daily.doc.id);
    let dailyHtml=d?d.html:'';
    if(!dailyHtml&&d&&d.datedTextId){
      try{dailyHtml=await sourceDatedTextHtml(daily.book.id,d.datedTextId)}catch(e){}
    }
    const summary=d?extractDailyVerse(dailyHtml):{date:'',verse:''};
    const card=document.createElement('div');card.className='daily-card';
    card.title=t('点击阅读今天全文');
    card.setAttribute('role','link');card.tabIndex=0;
    const open=()=>openDocInBook(daily.book,daily.doc.id);
    card.onclick=open;card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}};
    const title=document.createElement('div');title.className='daily-title';title.textContent=(summary.date||dateLabel).replace(/(日)(星期)/,'$1 $2');
    const p=document.createElement('p');p.className='daily-text';p.textContent=summary.verse||t('点击阅读今天的经文。');
    card.append(title,p);dailyPanel.appendChild(card);
  }else{
    const e=document.createElement('div');e.className='section-empty';e.innerHTML='<strong>'+t('今天没有可用的每日经文')+'</strong><p>'+t('请导入包含今天日期的每日经文 PUB（例如当年度的“天天查考圣经”）。')+'</p>';dailyPanel.appendChild(e);
  }
  const fav=books.filter(b=>b.favorite).sort((a,b)=>String(a.displayTitle||a.title).localeCompare(String(b.displayTitle||b.title),'zh-CN'));
  let pendingFav=[];
  try{const sys=await getAllUser('system');pendingFav=(sys||[]).filter(x=>x.kind==='jwlFavorite'&&!x.bookId)}catch(e){}
  const favPanel=sectionPanel(t('收藏'),(fav.length+pendingFav.length)?`${fav.length+pendingFav.length} ${t('份')}`:t('收藏的出版物会显示在这里'));
  if(fav.length||pendingFav.length)favPanel.classList.add('collapsible-panel');
  if(fav.length||pendingFav.length){
    const scroll=document.createElement('div');scroll.className='favorite-scroll';
    const grid=document.createElement('div');grid.className='grid';
    fav.forEach(b=>grid.appendChild(makeBookCard(b)));
    pendingFav.forEach(item=>{
      const card=document.createElement('div');card.className='book book-compact favorite-pending';
      const main=document.createElement('div');main.className='book-main';
      const cover=document.createElement('div');cover.className='cover';cover.innerHTML=svgIcon('book',20);
      const block=document.createElement('div');block.className='book-title-block';
      const title=document.createElement('h3');title.textContent=(item.jwlLocation&&item.jwlLocation.KeySymbol)||item.tagName||t('收藏');
      block.append(title);main.append(cover,block);card.appendChild(main);grid.appendChild(card);
    });
    scroll.appendChild(grid);favPanel.appendChild(scroll);
    if(pendingFav.length){const hint=document.createElement('p');hint.className='sub favorite-hint';hint.textContent=t('灰色名称是尚未导入的资料。');favPanel.appendChild(hint)}
    const head=favPanel.querySelector('.section-panel-head');
    if(head){const toggle=document.createElement('button');toggle.type='button';toggle.className='section-link-toggle';toggle.textContent='»';toggle.setAttribute('aria-expanded','false');
      toggle.onclick=e=>{e.stopPropagation();toggleHomePanel(favPanel,toggle,'favorites')};
      head.onclick=()=>toggleHomePanel(favPanel,toggle,'favorites');
      head.appendChild(toggle);}
  }
  if(!fav.length&&!pendingFav.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('还没有收藏。在出版物卡片上点击“收藏”即可加入这里。');favPanel.appendChild(e)}
  const recent=books.filter(b=>b.importedAt).sort((a,b)=>Number(b.importedAt)-Number(a.importedAt));
  const recentPanel=sectionPanel(t('最新导入'),recent.length?`${recent.length} ${t('份')}`:t('还没有资料'));
  if(recent.length){
    recentPanel.classList.add('collapsible-panel');
    const scroll=document.createElement('div');scroll.className='recent-scroll';
    const grid=document.createElement('div');grid.className='grid';scroll.appendChild(grid);
    const build=limit=>{
      const target=Math.min(Number(limit)||recent.length,recent.length);
      for(let i=grid.children.length;i<target;i++)grid.appendChild(makeBookCard(recent[i]));
    };
    build(2);
    recentPanel.appendChild(scroll);
    const head=recentPanel.querySelector('.section-panel-head');
    if(head){const toggle=document.createElement('button');toggle.type='button';toggle.className='section-link-toggle';toggle.textContent='»';toggle.setAttribute('aria-expanded','false');
      toggle.onclick=e=>{e.stopPropagation();toggleHomePanel(recentPanel,toggle,'recent',()=>build())};
      head.onclick=()=>toggleHomePanel(recentPanel,toggle,'recent',()=>build());
      head.appendChild(toggle);}
  }
  else{const e=document.createElement('div');e.className='section-empty';e.innerHTML='<strong>'+t('还没有资料')+'</strong><p>'+t('导入 PUB 后会显示在这里。')+'</p>';recentPanel.appendChild(e)}
}
let bibleHeaderMenuClose=null;
function closeBibleHeaderMenus(){
  if(bibleHeaderMenuClose){const f=bibleHeaderMenuClose;bibleHeaderMenuClose=null;try{f()}catch(e){}}
  for(const id of ['bibleVersionPop','bibleHomeMenu']){const el=document.getElementById(id);if(el)el.remove()}
}
function attachBibleMenuClose(menu,anchor){
  let armed=false;
  const close=()=>{
    menu.remove();bibleHeaderMenuClose=null;
    document.removeEventListener('click',onDoc,true);
    document.removeEventListener('keydown',onKey,true);
  };
  const onDoc=e=>{if(!armed)return;if(menu.contains(e.target)||anchor.contains(e.target))return;close()};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}};
  setTimeout(()=>{armed=true;document.addEventListener('click',onDoc,true);document.addEventListener('keydown',onKey,true)},0);
  bibleHeaderMenuClose=close;
}
function openBibleVersionPop(anchor,versions,onPick,onMove){
  closeBibleHeaderMenus();
  const menu=document.createElement('div');menu.id='bibleVersionPop';menu.className='book-action-menu bible-version-pop';menu.setAttribute('role','menu');
  const render=()=>{
    menu.innerHTML='';
    const title=document.createElement('div');title.className='book-action-title';title.textContent=t('语言版本');menu.appendChild(title);
    versions.forEach((v,idx)=>{
      const row=document.createElement('div');row.className='bible-version-row';
      const b=document.createElement('button');b.type='button';b.className='bible-version-item'+(String(v.id)===String(currentBibleId)?' active':'');b.textContent=`${v.displayTitle||v.title} · ${langLabel(v.lang)}`;
      if(idx===0){const tag=document.createElement('span');tag.className='bible-version-tag';tag.textContent=t('首选');b.appendChild(tag)}
      b.onclick=()=>{const chosen=v;closeBibleHeaderMenus();onPick(chosen)};
      row.appendChild(b);
      const move=dir=>{const j=idx+dir;if(j<0||j>=versions.length)return;[versions[idx],versions[j]]=[versions[j],versions[idx]];onMove(versions.slice());render();positionBookMenu(menu,anchor)};
      const up=document.createElement('button');up.type='button';up.className='bible-order-btn';up.innerHTML=svgIcon('up',14);up.disabled=idx===0;up.title=t('上移');up.setAttribute('aria-label',t('上移'));up.onclick=e=>{e.stopPropagation();move(-1)};
      const down=document.createElement('button');down.type='button';down.className='bible-order-btn';down.innerHTML=svgIcon('down',14);down.disabled=idx===versions.length-1;down.title=t('下移');down.setAttribute('aria-label',t('下移'));down.onclick=e=>{e.stopPropagation();move(1)};
      row.append(up,down);menu.appendChild(row);
    });
  };
  render();document.body.appendChild(menu);positionBookMenu(menu,anchor);attachBibleMenuClose(menu,anchor);
}
function openBibleActionsMenu(anchor,versions,target){
  closeBibleHeaderMenus();
  const menu=document.createElement('div');menu.id='bibleHomeMenu';menu.className='book-action-menu bible-home-menu';menu.setAttribute('role','menu');
  const close=()=>closeBibleHeaderMenus();
  const add=(label,fn,icon)=>{const b=document.createElement('button');b.type='button';b.className='book-action';b.innerHTML=svgIcon(icon,18)+'<span></span>';b.lastChild.textContent=t(label);b.onclick=()=>{close();fn()};menu.appendChild(b);return b};
  add('重新导入当前译本',()=>updatePublication(target),'download');
  add('分享 / 保存当前译本…',()=>openShareMenu(target,anchor),'upload');
  const reading=document.createElement('div');reading.className='book-action-title';reading.textContent=t('阅读显示');menu.appendChild(reading);
  const fontRow=document.createElement('div');fontRow.className='book-action bible-font-row';
  const fontLabel=document.createElement('span');fontLabel.className='bible-font-label';fontLabel.textContent=t('字号');
  const minus=document.createElement('button');minus.type='button';minus.className='bible-font-btn';minus.textContent='A−';minus.title=t('缩小字号');minus.setAttribute('aria-label',t('缩小字号'));
  const value=document.createElement('span');value.className='bible-font-value';value.textContent=String(fontSize);
  const plus=document.createElement('button');plus.type='button';plus.className='bible-font-btn';plus.textContent='A+';plus.title=t('放大字号');plus.setAttribute('aria-label',t('放大字号'));
  minus.onclick=()=>{adjustReaderFontSize(-1);value.textContent=String(fontSize)};
  plus.onclick=()=>{adjustReaderFontSize(1);value.textContent=String(fontSize)};
  fontRow.append(fontLabel,minus,value,plus);menu.appendChild(fontRow);
  const pinyin=document.createElement('button');pinyin.type='button';pinyin.className='book-action bible-pinyin-row';pinyin.setAttribute('data-pinyin-toggle','');pinyin.setAttribute('aria-pressed',pronunciationOn?'true':'false');
  pinyin.innerHTML=svgIcon('language',18)+'<span class="bible-pinyin-label">'+t('拼音')+'</span><span class="bible-pinyin-note">'+t('正文生效')+'</span><span class="settings-switch" aria-hidden="true"></span>';
  pinyin.onclick=()=>{setPinyin(!pronunciationOn);pinyin.setAttribute('aria-pressed',pronunciationOn?'true':'false')};
  menu.appendChild(pinyin);
  document.body.appendChild(menu);positionBookMenu(menu,anchor);attachBibleMenuClose(menu,anchor);
}
async function renderBibleHome(books){
  $('libraryTitle').textContent=t('圣经');$('librarySubtitle').textContent='';
  const versions=orderedBibles(books);
  if(!versions.length){
    const panel=sectionPanel('','',{hideTitle:true});
    const e=document.createElement('div');e.className='section-empty';e.innerHTML='<strong>'+t('还没有导入圣经')+'</strong><p>'+t('支持《新世界译本》等 PUB。')+'</p>';panel.appendChild(e);return;
  }
  let saved=null;try{saved=localStorage.getItem('offlineLibraryBibleId')}catch(e){}
  let target=versions.find(v=>v.id===currentBibleId)||versions.find(v=>v.id===saved)||versions[0];
  currentBibleId=target.id;
  const panel=sectionPanel('','',{hideTitle:true});
  panel.classList.add('bible-home-panel');
  const head=panel.querySelector('.section-panel-head');
  head.classList.add('bible-panel-head');
  const currentTarget=()=>versions.find(v=>String(v.id)===String(currentBibleId))||target;
  const trigger=document.createElement('button');trigger.type='button';trigger.className='bible-version-trigger';trigger.setAttribute('aria-haspopup','menu');trigger.title=t('切换语言版本');trigger.setAttribute('aria-label',t('切换语言版本'));
  const triggerName=document.createElement('span');triggerName.className='bible-version-name';triggerName.textContent=`${target.displayTitle||target.title} · ${langLabel(target.lang)}`;
  const triggerChevron=document.createElement('span');triggerChevron.className='bible-version-chevron';triggerChevron.innerHTML=svgIcon('down',16);
  trigger.append(triggerName,triggerChevron);
  trigger.onclick=e=>{e.stopPropagation();if(document.getElementById('bibleVersionPop')){closeBibleHeaderMenus();return}openBibleVersionPop(trigger,versions,v=>{currentBibleId=v.id;try{localStorage.setItem('offlineLibraryBibleId',v.id)}catch(err){};bibleSelectedBook=null;bibleSection='正文';renderSection()},ordered=>saveBibleOrderIds(ordered.map(x=>x.id)))};
  head.appendChild(trigger);
  const searchBtn=document.createElement('button');searchBtn.className='section-help-btn bible-search-btn';searchBtn.title=t('搜索');searchBtn.setAttribute('aria-label',t('搜索'));searchBtn.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.2 4.2"/></svg>';
  searchBtn.onclick=e=>{e.stopPropagation();openReaderSearch({kind:'bible',bookId:currentTarget().id,tab:'bible'})};
  head.appendChild(searchBtn);
  const menuBtn=document.createElement('button');menuBtn.className='section-help-btn';menuBtn.innerHTML=svgIcon('more',18);menuBtn.title=t('圣经选项');menuBtn.setAttribute('aria-label',t('圣经选项'));menuBtn.setAttribute('aria-haspopup','menu');
  menuBtn.onclick=e=>{e.stopPropagation();if(document.getElementById('bibleHomeMenu')){closeBibleHeaderMenus();return}openBibleActionsMenu(menuBtn,versions,currentTarget())};
  head.appendChild(menuBtn);
  const full=await loadBibleIndexBook(target.id);
  if(!full){say('无法打开圣经','找不到该出版物的数据。');return;}
  const structure=full.bibleStructure||null;
  const available=new Set(['正文']);
  let tabs=[];
  if(structure){
    if(Array.isArray(structure.tabs)&&structure.tabs.length){
      tabs=[...new Set(structure.tabs.map(x=>bibleTabKey(x.title)).filter(Boolean))];
    }
    if(Array.isArray(structure.intro)&&structure.intro.length)available.add('简介');
    if(Array.isArray(structure.search)&&structure.search.length)available.add('检索');
    for(const [k,label] of [['appendixA','附录A'],['appendixB','附录B'],['appendixC','附录C']])if(Array.isArray(structure[k])&&structure[k].length)available.add(label);
  }else{
    const roots=full.toc.filter(t=>t.depth===0&&normBibleTitle(t.title)).map(t=>bibleTabKey(t.title));
    for(const t of roots)if(BIBLE_TABS.includes(t))available.add(t);
  }
  if(!tabs.length)tabs=BIBLE_TABS.filter(t=>available.has(t));
  tabs=tabs.filter(t=>t==='正文'||available.has(t)||!BIBLE_TABS.includes(t));
  tabs=['正文',...tabs.filter(t=>t!=='正文')];
  if(!tabs.includes(bibleSection))bibleSection='正文';
  const bar=document.createElement('div');bar.className='bible-tabs';
  tabs.forEach(tb=>{const b=document.createElement('button');b.className='bible-tab'+(tb===bibleSection?' active':'');b.textContent=t(tb);b.onclick=()=>{bibleSection=tb;bibleSelectedBook=null;renderSection()};bar.appendChild(b)});
  panel.appendChild(bar);
  if(bibleSection==='正文')renderBibleBooks(panel,full);
  else renderBibleDocs(panel,full,bibleSection);
}
function renderBibleBooks(panel,full){
  const data=full.bibleData||{};const names=data.bookNames||{};
  const chapterKeys=Object.keys(data.chapterIndex&&Object.keys(data.chapterIndex).length?data.chapterIndex:(data.chapters||{}));
  const byBook=new Map();
  for(const k of chapterKeys){const parts=k.split(':');const bn=Number(parts[0]),ch=Number(parts[1]);if(!Number.isFinite(bn)||!Number.isFinite(ch))continue;if(!byBook.has(bn))byBook.set(bn,[]);if(!byBook.get(bn).includes(ch))byBook.get(bn).push(ch)}
  const bookNumbers=[...new Set(Object.keys(names).map(Number).concat([...byBook.keys()]))].filter(n=>Number.isFinite(n)&&n>0&&n<=66).sort((a,b)=>a-b);
  if(!bookNumbers.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('这个译本没有提供经卷目录。');panel.appendChild(e);return;}
  if(bibleSelectedBook){
    const bn=Number(bibleSelectedBook);
    const chs=(byBook.get(bn)||[]).sort((a,b)=>a-b);
    const back=document.createElement('button');back.className='btn secondary';back.innerHTML=svgIcon('left',16)+' '+t('全部经卷');back.onclick=()=>{bibleSelectedBook=null;renderSection()};panel.appendChild(back);
    const h=document.createElement('h3');h.className='bible-group-title bible-book-title';h.textContent=`${names[bn]||('第'+bn+'卷')} · ${bookAbbr(bn,full.lang)} · ${t('共')} ${chs.length} ${t('章')}`;panel.appendChild(h);
    const info=(full.bibleStructure&&full.bibleStructure.books||[]).find(x=>Number(x.num)===bn);
    if(info&&(info.introDocId||info.outlineDocId)){
      const acts=document.createElement('div');acts.className='section-card-actions';
      if(info.introDocId){const b=document.createElement('button');b.className='btn secondary';b.textContent=t('本书简介');b.onclick=()=>openDocInBook(full,info.introDocId,'','bible');acts.appendChild(b)}
      if(info.outlineDocId){const b=document.createElement('button');b.className='btn secondary';b.textContent=t('内容大纲');b.onclick=()=>openDocInBook(full,info.outlineDocId,'','bible');acts.appendChild(b)}
      panel.appendChild(acts);
    }
    if(!chs.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('这个译本没有提供章节正文。');panel.appendChild(e)}
    else{
      const grid=document.createElement('div');grid.className='chapter-grid';
      chs.forEach(ch=>{const b=document.createElement('button');b.className='chapter-btn';b.textContent=ch;b.onclick=()=>openBibleChapterReader(full.id,bn,ch,0,'bible');grid.appendChild(b)});
      panel.appendChild(grid);
    }
    return;
  }
  const makeGroup=(title,list)=>{
    if(!list.length)return;
    const h=document.createElement('h3');h.className='bible-group-title';h.textContent=title;
    const grid=document.createElement('div');grid.className='bible-book-grid';
    list.forEach(bn=>{const btn=document.createElement('button');btn.className='bible-book group-'+bookGroupKey(bn);btn.innerHTML=`<strong>${safeText(bookAbbr(bn,full.lang))}</strong><small>${safeText(names[bn]||('第'+bn+'卷'))}</small>`;btn.onclick=()=>{bibleSelectedBook=bn;renderSection()};grid.appendChild(btn)});
    panel.append(h,grid);
  };
  makeGroup(t('希伯来语及阿拉米语经卷'),bookNumbers.filter(n=>n<=39));
  makeGroup(t('希腊语经卷'),bookNumbers.filter(n=>n>39));
}

function renderBibleDocs(panel,full,section){
  const structure=full.bibleStructure||null;
  if(structure){
    const map={'简介':structure.intro,'检索':structure.search,'附录A':structure.appendixA,'附录B':structure.appendixB,'附录C':structure.appendixC};
    const docs=Array.isArray(map[section])?map[section]:[];
    if(docs.length){
      const list=document.createElement('div');list.className='bible-doc-list';
      docs.forEach(item=>{const b=document.createElement('button');b.className='bible-doc-item';b.textContent=item.title||'文档';b.onclick=()=>openDocInBook(full,item.docId,'','bible');list.appendChild(b)});
      panel.appendChild(list);return;
    }
  }
  const start=full.toc.findIndex(t=>t.depth===0&&bibleTabKey(t.title)===section);
  const items=[];
  if(start>=0){const root=full.toc[start];if(root.docId!==null)items.push(root);for(let i=start+1;i<full.toc.length&&full.toc[i].depth>0;i++){if(full.toc[i].docId!==null)items.push(full.toc[i])}}
  if(!items.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('这个栏目没有可显示的内容。');panel.appendChild(e);return}
  const list=document.createElement('div');list.className='bible-doc-list';
  items.forEach(item=>{const b=document.createElement('button');b.className='bible-doc-item';b.textContent=item.title||'文档';b.onclick=()=>openDocInBook(full,item.docId,'','bible');list.appendChild(b)});
  panel.appendChild(list);
}
