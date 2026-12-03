// Tabs, language menus and Bible book/chapter helpers.

const BOOK_ABBR=['创','出','利','民','申','书','士','得','撒上','撒下','王上','王下','代上','代下','拉','尼','斯','伯','诗','箴','传','歌','赛','耶','哀','结','但','何','珥','摩','俄','拿','弥','鸿','哈','番','该','亚','玛','太','可','路','约','徒','罗','林前','林后','加','弗','腓','西','帖前','帖后','提前','提后','多','门','来','雅','彼前','彼后','约一','约二','约三','犹','启'];
const BOOK_ABBR_EN=['Gen','Ex','Lev','Num','Deut','Josh','Judg','Ruth','1Sam','2Sam','1Kgs','2Kgs','1Chr','2Chr','Ezra','Neh','Esth','Job','Ps','Prov','Eccl','Song','Isa','Jer','Lam','Ezek','Dan','Hos','Joel','Amos','Obad','Jonah','Mic','Nah','Hab','Zeph','Hag','Zech','Mal','Matt','Mark','Luke','John','Acts','Rom','1Cor','2Cor','Gal','Eph','Phil','Col','1Thess','2Thess','1Tim','2Tim','Titus','Phlm','Heb','Jas','1Pet','2Pet','1John','2John','3John','Jude','Rev'];
const BOOK_ABBR_JA=['創','出','レビ','民','申','ヨシュ','士','ルツ','サム一','サム二','王一','王二','代一','代二','エズ','ネヘ','エス','ヨブ','詩','箴','伝','歌','イザ','エレ','哀','エゼ','ダニ','ホセ','ヨエ','アモ','オバ','ヨナ','ミカ','ナホ','ハバ','ゼパ','ハガ','ゼカ','マラ','マタ','マル','ルカ','ヨハ','使','ロマ','コリ一','コリ二','ガラ','エフェ','フィリ','コロ','テサ一','テサ二','テモ一','テモ二','テト','フィレ','ヘブ','ヤコ','ペテ一','ペテ二','ヨハ一','ヨハ二','ヨハ三','ユダ','啓'];
function bookAbbr(n,bookLang){const l=Number(bookLang);const code=l===0?'en':l===7?'ja':l===279?'zh':(uiLang==='en'||uiLang==='ko'?'en':uiLang==='ja'?'ja':'zh');const arr=code==='en'?BOOK_ABBR_EN:code==='ja'?BOOK_ABBR_JA:BOOK_ABBR;return arr[n-1]||String(n)}
const BIBLE_GROUPS=[{key:'torah',label:'摩西五经',from:1,to:5},{key:'history',label:'历史书',from:6,to:17},{key:'poetry',label:'诗歌智慧书',from:18,to:22},{key:'major',label:'大先知书',from:23,to:27},{key:'minor',label:'小先知书',from:28,to:39},{key:'gospels',label:'福音书',from:40,to:43},{key:'acts',label:'使徒行传',from:44,to:44},{key:'paul',label:'保罗书信',from:45,to:58},{key:'general',label:'一般书信',from:59,to:65},{key:'revelation',label:'启示录',from:66,to:66}];
function bookGroupKey(n){const g=BIBLE_GROUPS.find(x=>n>=x.from&&n<=x.to);return g?g.key:'other'}
const BIBLE_TABS=['简介','正文','检索','附录A','附录B','附录C'];
const BIBLE_TAB_ALIASES={
  introduction:'简介',intro:'简介',紹介:'简介',소개:'简介',
  text:'正文',本文:'正文',본문:'正文',
  index:'检索',索引:'检索',색인:'检索',
  'appendix a':'附录A','appendix b':'附录B','appendix c':'附录C',
  '付録a':'附录A','付録b':'附录B','付録c':'附录C',
  '부록 a':'附录A','부록 b':'附录B','부록 c':'附录C'
};
function normBibleTitle(v){return String(v||'').replace(/[\u200b\u200c\u200d]/g,'').trim()}
function bibleTabKey(v){const s=normBibleTitle(v);if(BIBLE_TABS.includes(s))return s;const k=BIBLE_TAB_ALIASES[s.toLowerCase()];return k||s}
function stripHtmlText(html){try{const d=document.createElement('div');d.innerHTML=String(html||'');return (d.textContent||'').replace(/\s+/g,' ').trim()}catch(e){return String(html||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}}
function extractDailyVerse(html){
  try{
    const doc=new DOMParser().parseFromString(String(html||''),'text/html');
    doc.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
    const clean=v=>String(v||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
    const date=clean((doc.querySelector('header h2,header h1')||{}).textContent);
    const theme=doc.querySelector('.themeScrp');
    let verse=theme?clean(theme.textContent):'';
    if(!verse){const p=doc.querySelector('.bodyTxt p,p');verse=clean(p&&p.textContent)}
    return {date,verse};
  }catch(e){return {date:'',verse:''}}
}

function langLabel(n){return contentLangName(n)}
function orderedBibles(books){
  const bibles=books.filter(b=>b.hasBible);
  let ids=[];try{ids=JSON.parse(localStorage.getItem('offlineLibraryBibleOrder')||'[]')}catch(e){}
  const map=new Map(bibles.map(b=>[b.id,b]));const out=[];
  for(const id of ids){const b=map.get(id);if(b){out.push(b);map.delete(id)}}
  const rest=[...map.values()].sort((a,b)=>Number(b.year||0)-Number(a.year||0)||String(a.displayTitle||a.title).localeCompare(String(b.displayTitle||b.title),'zh-CN'));
  return out.concat(rest);
}
function saveBibleOrderIds(ids){try{localStorage.setItem('offlineLibraryBibleOrder',JSON.stringify(ids))}catch(e){}}

function dateKey(d){return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate()}
function dateOffsetKey(offset,year){const n=Number(offset);if(!Number.isFinite(n))return 0;if(n>19000101)return n;const d=new Date(Date.UTC(Number(year)||new Date().getFullYear(),0,1));d.setUTCDate(d.getUTCDate()+n);return d.getUTCFullYear()*10000+(d.getUTCMonth()+1)*100+d.getUTCDate()}
let dailyHomeDirty=false;
function preferredDailyBookId(){try{return String(localStorage.getItem('offlineLibraryDailyBookId')||'')}catch(e){return ''}}
function rememberDailyBook(id){
  const key=String(id||'');if(!key)return;
  const previous=preferredDailyBookId();
  try{localStorage.setItem('offlineLibraryDailyBookId',key)}catch(e){}
  if(previous!==key)dailyHomeDirty=true;
}
async function findTodayDaily(books){
  const today=new Date(),key=dateKey(today);
  const candidates=books.filter(b=>isDailyTextPublication(b)&&Array.isArray(b.dailyDocs)&&b.dailyDocs.length);
  const preferred=preferredDailyBookId();
  if(preferred){const at=candidates.findIndex(b=>String(b.id)===preferred);if(at>0)candidates.unshift(candidates.splice(at,1)[0])}
  for(const b of candidates){
    const list=b.dailyDocs;
    let doc=list.find(x=>Number(x.dateKey)===key)||list.find(x=>{const a=Number(x.dateOffset),z=Number(x.lastDateOffset??x.dateOffset);return a>19000101&&key>=a&&key<=z});
    if(!doc){
      const y=Number(b.year)||today.getFullYear();
      const off=Math.floor((Date.UTC(today.getFullYear(),today.getMonth(),today.getDate())-Date.UTC(y,0,1))/86400000);
      doc=list.find(x=>{const a=Number(x.dateOffset),z=Number(x.lastDateOffset??x.dateOffset);return a<=10000000&&off>=a&&off<=z});
    }
    if(doc)return {book:b,doc};
  }
  return null;
}
const navScroll={home:0,bible:0,library:0,meetings:0,study:0,history:0};
let navTapTab=null,navTapAt=0;
function activateTabCore(tab,reset,opts={}){
  const epoch=++tabEpoch;
  const prev=primarySection;
  const hadOpenEditor=!!(noteEditorState&&!noteEditorState.minimized);
  if(hadOpenEditor)minimizeNoteEditor(prev===tab);
  const readerOpen=$('reader').style.display==='block';
  // A hidden reader has no active tab. Leaving a stale session here is what
  // allowed a later back arrow to look up another tab's reading history.
  if(!readerOpen){readerSessionTab=null;readerOriginSection=null;}
  const readerTab=readerSessionTab||readerNavSection;
  if(readerOpen&&!reset&&tab===readerTab&&!opts.skipRestore){document.querySelectorAll('#bottomNav button').forEach(x=>x.classList.toggle('active',x.dataset.primary===(tab==='history'?'study':tab)));return Promise.resolve()}
  if(prev===tab&&!reset&&!readerOpen&&!opts.forceRender){
    if(tab==='home'&&dailyHomeDirty)return renderSection();
    if(!opts.skipRestore&&!hadOpenEditor&&sectionViews[tab])return restoreSectionView(tab).then(ok=>{if(epoch!==tabEpoch)return;return ok?undefined:renderSection().then(()=>{if(epoch===tabEpoch)window.scrollTo(0,navScroll[tab]||0)})});
    // A section with no saved article must still render. Returning here left a
    // stale home page on screen when the active tab matched primarySection.
    return renderSection();
  }
  if(prev!==tab&&!readerOpen)navScroll[prev]=window.scrollY||document.documentElement.scrollTop||0;
  if(reset)resetSectionState(tab);
  const willRestore=!reset&&!opts.skipRestore&&!!sectionViews[tab];
  if(readerOpen){
    const sourceTab=readerSessionTab||readerOriginSection||readerNavSection||primarySection;
    storeReaderView(sourceTab,true);cancelReaderPositionRestore();
    hideVerseActions();closeLinkPopover();clearUrls();bibleMode=false;setBibleToolbar(false);readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerReturnTarget=null;readerSearchReturn=null;readerUpStack=[];
    // Hide the old tab's article immediately. Keeping it visible while the
    // target tab's article loaded made the old article look like part of the
    // new tab and confused both the back history and the reading position.
    setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
  }
  primarySection=tab;
  scheduleReaderCacheSave();
  const isHome=tab==='home';
  const topBar=document.querySelector('.top');if(topBar)topBar.style.display=isHome?'flex':'none';
  document.body.classList.toggle('section-mode',!isHome);
  const activeTab=tab==='history'?'study':tab;
  document.querySelectorAll('#bottomNav button').forEach(x=>x.classList.toggle('active',x.dataset.primary===activeTab));
  document.querySelectorAll('[data-reader-primary]').forEach(x=>x.classList.toggle('active',x.dataset.readerPrimary===activeTab));
  if(willRestore){
    return restoreSectionView(tab).then(ok=>{
      if(epoch!==tabEpoch)return;
      if(ok)return;
      readerSessionTab=null;readerOriginSection=null;readerReturnTarget=null;readerReturnSection=null;
      setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
      return renderSection().then(()=>{if(epoch===tabEpoch)window.scrollTo(0,navScroll[tab]||0)});
    });
  }
  return renderSection().then(()=>{if(epoch===tabEpoch)window.scrollTo(0,reset?0:(navScroll[tab]||0))});
}
function activateTab(tab,reset,opts={}){
  // Measures what the user actually waits for: switching a tab until its page
  // (or the restored article) is on screen. The inner marks show which part.
  const endPerf=perfStart('切换栏目',{tab,from:primarySection});
  let op;
  try{op=activateTabCore(tab,reset,opts)}
  catch(e){endPerf({tab,ok:0});throw e}
  return Promise.resolve(op).then(
    r=>{endPerf({tab});return r},
    e=>{endPerf({tab,ok:0});throw e}
  );
}
function setPrimaryNav(tab,opts){return activateTab(tab,false,opts||{})}
function onNavTap(tab){
  const now=Date.now();
  const readerOpen=$('reader').style.display==='block';
  const readerTab=readerSessionTab||readerNavSection;
  // Tapping the tab you are already reading used to do nothing. If that article
  // is blank or broken the user had no way back to the section page, so a tap
  // on the active tab now returns to the section (double tap still resets it).
  if(readerOpen&&readerTab===tab){activateTab(tab,true);return}
  if(navTapTab===tab&&now-navTapAt<320){navTapTab=null;navTapAt=0;activateTab(tab,true);return}
  navTapTab=tab;navTapAt=now;
  // Enter immediately. Waiting to distinguish a double tap made a single tap
  // feel unresponsive and often caused a second tap to reset the section.
  activateTab(tab,false);
}
function resetSectionState(tab){
  try{delete sectionViews[tab]}catch(e){}
  try{clearReaderHistory(tab)}catch(e){}
  scheduleReaderCacheSave();
  if(tab==='bible'){bibleSelectedBook=null;bibleSection='正文';}
  else if(tab==='library'){categoryTrail=[];}
  else if(tab==='meetings'){meetingBookId=null;meetingWeekDocId=null;meetingsExpanded=true;}
}
function closeLangMenu(){const m=document.getElementById('langMenu');if(m)m.remove()}
function setUiLang(code){
  if(!UI_LANGS[code])return;
  uiLang=code;
  try{localStorage.setItem('offlineLibraryUiLang',code)}catch(e){}
  closeLangMenu();closeContentLangMenu();closeCategoryManager();
  applyI18n();
  try{if(typeof applySidebarState==='function')applySidebarState();if(typeof applyTocState==='function')applyTocState()}catch(e){}
  if(typeof renderSection==='function'){try{renderSection()}catch(e){console.error('switch language render failed',e)}}
}
function showLangMenu(anchor){
  closeLangMenu();
  const menu=document.createElement('div');menu.id='langMenu';menu.className='book-action-menu';
  Object.entries(UI_LANGS).forEach(([code,info])=>{
    const b=document.createElement('button');b.className='book-action'+(code===uiLang?' active':'');b.textContent=info.name;
    b.onclick=e=>{e.stopPropagation();setUiLang(code)};
    menu.appendChild(b);
  });
  const add=document.createElement('button');add.className='book-action';add.innerHTML=svgIcon('plus',18);add.title=t('导入语言包');add.setAttribute('aria-label',t('导入语言包'));
  add.onclick=e=>{e.stopPropagation();closeLangMenu();const f=$('languagePackInput');if(f)f.click()};menu.appendChild(add);
  const rect=anchor.getBoundingClientRect();menu.style.left=Math.max(8,rect.right-160)+'px';menu.style.top=(rect.bottom+6)+'px';
  document.body.appendChild(menu);clampToViewport(menu);langMenuOpenedAt=Date.now();
}
async function contentLanguageList(){
  const all=await allBooks(),map=new Map();
  for(const b of all){const k=String(Number(b.lang)||0);if(!map.has(k))map.set(k,{lang:Number(b.lang)||0,count:0});map.get(k).count++}
  return [...map.values()].sort((a,b)=>a.lang-b.lang);
}
function closeContentLangMenu(){const m=document.getElementById('contentLangMenu');if(m)m.remove()}
function setContentLangFilter(value){
  contentLangFilter=value==='all'?'all':String(Number(value));
  try{localStorage.setItem('offlineLibraryContentLang',contentLangFilter)}catch(e){}
  closeContentLangMenu();
  renderSection();
}
async function showContentLangMenu(anchor){
  closeContentLangMenu();
  const langs=await contentLanguageList();
  const menu=document.createElement('div');menu.id='contentLangMenu';menu.className='book-action-menu';
  const all=document.createElement('button');all.className='book-action'+(contentLangFilter==='all'?' active':'');all.textContent=t('全部语言');all.onclick=e=>{e.stopPropagation();setContentLangFilter('all')};menu.appendChild(all);
  langs.forEach(item=>{
    const b=document.createElement('button');b.className='book-action'+(String(item.lang)===String(contentLangFilter)?' active':'');b.textContent=`${contentLangName(item.lang)} (${item.count})`;
    b.onclick=e=>{e.stopPropagation();setContentLangFilter(item.lang)};menu.appendChild(b);
  });
  const rect=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-220))+'px';menu.style.top=(rect.bottom+6)+'px';
  document.body.appendChild(menu);clampToViewport(menu);
}
async function renderContentLangBar(){
  const bar=$('contentLangBar');if(!bar)return;
  const langs=await contentLanguageList();bar.innerHTML='';
  if(!langs.length){bar.style.display='none';return}
  bar.style.display='flex';
  const add=(label,value)=>{
    const b=document.createElement('button');b.type='button';b.className='content-lang-chip'+(String(contentLangFilter)===String(value)?' active':'');
    b.textContent=label;b.onclick=()=>setContentLangFilter(value);bar.appendChild(b);
  };
  add(t('全部语言'),'all');
  langs.forEach(item=>add(`${contentLangName(item.lang)} ${item.count}`,item.lang));
}
function sectionPanel(title,desc,opts={}){
  const box=document.createElement('section');box.className='section-panel';
  const head=document.createElement('div');head.className='section-panel-head';
  if(!opts.hideTitle){const h=document.createElement('h2');h.textContent=t(title);head.appendChild(h)}
  const p=document.createElement('p');p.className='sub section-help-text';p.textContent=t(desc||'');
  if(desc&&!opts.showDesc){
    p.style.display='none';
    const btn=document.createElement('button');btn.className='section-help-btn';btn.textContent='i';btn.title=t('更多信息');btn.setAttribute('aria-label',t('更多信息'));
    btn.onclick=e=>{e.stopPropagation();p.style.display=p.style.display==='none'?'block':'none'};
    head.appendChild(btn);
  }
  box.appendChild(head);
  if(desc)box.appendChild(p);
  $('sectionDashboard').appendChild(box);return box;
}
