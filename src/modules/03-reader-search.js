// Reader search: recent queries, scope/filter pickers, publication and Bible
// searching, and the result list.
function loadReaderSearchSelected(){try{const v=JSON.parse(localStorage.getItem(READER_SEARCH_SELECTED_KEY)||'[]');return Array.isArray(v)?v.map(String):[]}catch(e){return[]}}
function saveReaderSearchSelected(list){try{localStorage.setItem(READER_SEARCH_SELECTED_KEY,JSON.stringify(list))}catch(e){}}

// With the app lock on, recent searches stay in memory only: localStorage is
// readable without the password, and search terms often quote private notes.
let readerSearchMemory=[];
function recentReaderSearches(){
  if(lockEnabled())return readerSearchMemory.slice(0,5);
  try{const list=JSON.parse(localStorage.getItem(READER_SEARCH_KEY)||'[]');return Array.isArray(list)?list.filter(x=>typeof x==='string'&&x.trim()).slice(0,5):[]}catch(e){return[]}
}
function rememberReaderSearch(q){
  q=String(q||'').trim().slice(0,80);if(!q)return;
  if(lockEnabled()){
    readerSearchMemory=[q,...readerSearchMemory.filter(x=>x!==q)].slice(0,5);
    try{localStorage.removeItem(READER_SEARCH_KEY)}catch(e){}
    renderReaderSearchRecent();
    return;
  }
  const list=[q,...recentReaderSearches().filter(x=>x!==q)].slice(0,5);
  try{localStorage.setItem(READER_SEARCH_KEY,JSON.stringify(list))}catch(e){}
  renderReaderSearchRecent();
}
function clearRecentReaderSearches(){
  readerSearchMemory=[];
  try{localStorage.removeItem(READER_SEARCH_KEY)}catch(e){}
  try{const box=$('readerSearchRecent');if(box){box.innerHTML='';box.style.display='none'}}catch(e){}
}
function renderReaderSearchRecent(){
  const box=$('readerSearchRecent');if(!box)return;
  const list=recentReaderSearches();box.innerHTML='';
  if(!list.length){box.style.display='none';return}
  const label=document.createElement('div');label.className='reader-search-label';label.textContent=t('最近搜索');box.appendChild(label);
  const chips=document.createElement('div');chips.className='reader-search-chips';
  list.forEach(q=>{const b=document.createElement('button');b.type='button';b.className='reader-search-chip';b.textContent=q;b.onclick=()=>{const input=$('readerSearchInput');if(input)input.value=q;runReaderSearch(q,true)};chips.appendChild(b)});
  box.appendChild(chips);box.style.display='block';
}
function readerSearchScopeOptions(){
  const out=[];
  if(readerSearchKind==='publications'&&readerSearchBook&&!readerSearchBook.bibleData)out.push('publication');
  out.push('selected','all');
  return out;
}
function readerSearchScopeLabel(id){
  if(id==='publication')return t('当前出版物');
  if(id==='selected')return readerSearchSelected.length?`${t('所选出版物')} (${readerSearchSelected.length})`:t('所选出版物');
  return t('全部出版物');
}
function readerSearchFiltersActive(){
  return readerSearchFilterCategory!=='all'||readerSearchFilterLang!=='all'||readerSearchFilterFavorite;
}
function setReaderSearchFilter(kind,value){
  if(kind==='category')readerSearchFilterCategory=String(value||'all');
  else if(kind==='lang')readerSearchFilterLang=String(value||'all');
  else if(kind==='favorite')readerSearchFilterFavorite=!!value;
  refreshReaderSearchAfterFilters();
}
function refreshReaderSearchAfterFilters(){
  const input=$('readerSearchInput');
  const q=input?String(input.value||'').trim():'';
  if(q)runReaderSearch(q,false);
  else renderReaderSearchFilteredBooks();
}
async function renderReaderSearchFilters(box){
  if(readerSearchKind!=='publications'||!box)return;
  const seq=++readerSearchFilterSeq;
  let metas=[];
  try{metas=(await allBooks()).filter(m=>!m.hasBible)}catch(e){}
  if(seq!==readerSearchFilterSeq||box!==$('readerSearchScope')||readerSearchKind!=='publications')return;
  const catCounts=new Map(),langCounts=new Map();
  for(const m of metas){
    const cid=String(m.categoryId||categoryPath(m)[0]||'uncategorized');
    catCounts.set(cid,(catCounts.get(cid)||0)+1);
    const lid=String(Number(m.lang)||0);
    langCounts.set(lid,(langCounts.get(lid)||0)+1);
  }
  if(readerSearchFilterCategory!=='all'&&!catCounts.has(readerSearchFilterCategory))readerSearchFilterCategory='all';
  if(readerSearchFilterLang!=='all'&&!langCounts.has(readerSearchFilterLang))readerSearchFilterLang='all';
  const cats=[...catCounts.keys()].sort((a,b)=>{
    const ai=BOOK_CATEGORIES.indexOf(a),bi=BOOK_CATEGORIES.indexOf(b);
    return (ai<0?999:ai)-(bi<0?999:bi)||String(catLabel(a)).localeCompare(String(catLabel(b)),uiLocale());
  });
  const langs=[...langCounts.entries()].sort((a,b)=>Number(a[0])-Number(b[0]));
  const row=document.createElement('div');row.className='reader-search-filters';
  const addSelect=(labelText,value,items,kind)=>{
    const label=document.createElement('label');label.className='reader-search-filter';
    const sel=document.createElement('select');sel.className='reader-search-filter-select';
    sel.setAttribute('aria-label',labelText);
    for(const [v,text] of items){const o=document.createElement('option');o.value=v;o.textContent=text;if(v===value)o.selected=true;sel.appendChild(o)}
    sel.onchange=()=>{setReaderSearchFilter(kind,sel.value);renderReaderSearchScope()};
    label.appendChild(sel);row.appendChild(label);
  };
  addSelect(t('类别'),readerSearchFilterCategory,[['all',t('全部类别')],...cats.map(id=>[id,`${catLabel(id)} (${catCounts.get(id)})`])],'category');
  addSelect(t('语言'),readerSearchFilterLang,[['all',t('全部语言')],...langs.map(([id,n])=>[id,`${contentLangName(Number(id))} (${n})`])],'lang');
  const fav=document.createElement('button');fav.type='button';fav.className='reader-search-filter-toggle'+(readerSearchFilterFavorite?' active':'');
  fav.textContent=t('只看收藏');fav.setAttribute('aria-pressed',readerSearchFilterFavorite?'true':'false');
  fav.onclick=()=>{setReaderSearchFilter('favorite',!readerSearchFilterFavorite);renderReaderSearchScope()};
  row.appendChild(fav);
  if(readerSearchFiltersActive()){
    const reset=document.createElement('button');reset.type='button';reset.className='reader-search-scope-link';
    reset.textContent=t('重置筛选');
    reset.onclick=()=>{readerSearchFilterCategory='all';readerSearchFilterLang='all';readerSearchFilterFavorite=false;renderReaderSearchScope();refreshReaderSearchAfterFilters()};
    row.appendChild(reset);
  }
  box.appendChild(row);
}
function renderReaderSearchScope(){
  const box=$('readerSearchScope');if(!box)return;
  box.innerHTML='';
  if(readerSearchKind==='bible'){
    const label=document.createElement('div');label.className='reader-search-scope-static';
    label.textContent=`${t('搜索范围')}：${t('圣经')}${readerSearchBook?' · '+String(readerSearchBook.displayTitle||readerSearchBook.title||''):''}`;
    box.appendChild(label);return;
  }
  const options=readerSearchScopeOptions();
  if(!options.includes(readerSearchScope))readerSearchScope=options[0]||'all';
  const row=document.createElement('div');row.className='reader-search-scope-chips';
  for(const id of options){
    const b=document.createElement('button');b.type='button';
    b.className='reader-search-scope-chip'+(readerSearchScope===id?' active':'');
    b.textContent=readerSearchScopeLabel(id);
    b.setAttribute('aria-pressed',readerSearchScope===id?'true':'false');
    b.onclick=()=>{
      if(id==='selected'&&readerSearchScope!=='selected'){
        readerSearchScope='selected';renderReaderSearchScope();openReaderSearchPicker();return;
      }
      if(id===readerSearchScope)return;
      readerSearchScope=id;renderReaderSearchScope();
      const q=$('readerSearchInput')?String($('readerSearchInput').value||'').trim():'';
      if(q)runReaderSearch(q,false);
      else if(readerSearchFiltersActive())renderReaderSearchFilteredBooks();
    };
    row.appendChild(b);
  }
  box.appendChild(row);
  if(readerSearchScope==='selected'){
    const hint=document.createElement('div');hint.className='reader-search-scope-hint';
    if(!readerSearchSelected.length){
      hint.textContent=t('还没有选择出版物。');
    }else{
      hint.textContent=`${t('已选择')} ${readerSearchSelected.length} ${t('本出版物')} `;
    }
    const edit=document.createElement('button');edit.type='button';edit.className='reader-search-scope-link';
    edit.textContent=t('选择出版物…');edit.onclick=openReaderSearchPicker;hint.appendChild(edit);
    box.appendChild(hint);
  }
  renderReaderSearchFilters(box);
}
async function renderReaderSearchFilteredBooks(){
  if(readerSearchKind!=='publications')return;
  const box=$('readerSearchResults');if(!box)return;
  if(!readerSearchFiltersActive()){box.innerHTML='';return}
  const run=++readerSearchRunId;
  const metas=await searchScopeMetas();
  if(run!==readerSearchRunId||box!==$('readerSearchResults')||!readerSearchFiltersActive())return;
  const input=$('readerSearchInput');
  if(input&&String(input.value||'').trim())return;
  box.innerHTML='';
  if(!metas.length){readerSearchStatus(box,t('没有匹配的出版物'));return}
  const summary=document.createElement('div');summary.className='reader-search-summary';
  summary.textContent=`${t('共')} ${metas.length} ${t('本出版物')}`;box.appendChild(summary);
  const list=document.createElement('div');list.className='reader-search-book-list';
  for(const meta of metas){
    const b=document.createElement('button');b.type='button';b.className='reader-search-result';
    const title=document.createElement('strong');title.textContent=String(meta.displayTitle||meta.title||meta.symbol||meta.id);
    const sub=document.createElement('span');sub.textContent=`${catLabel(String(meta.categoryId||categoryPath(meta)[0]||'uncategorized'))} · ${contentLangName(Number(meta.lang)||0)}`;
    b.append(title,sub);
    b.onclick=async()=>{prepareReaderSearchReturn('');closeReaderSearch();try{await openBook(meta.id)}catch(e){}};
    list.appendChild(b);
  }
  box.appendChild(list);
}
function publicationSearchRank(meta){
  const path=categoryPath(meta),top=String(path[0]||'uncategorized');
  const idx=BOOK_CATEGORIES.indexOf(top);
  return String(idx<0?BOOK_CATEGORIES.length:idx).padStart(2,'0')+'|'+path.join('/')+'|'+String(meta.displayTitle||meta.title||meta.symbol||'');
}
function sortPublicationSearchOrder(list){
  return list.slice().sort((a,b)=>publicationSearchRank(a).localeCompare(publicationSearchRank(b),'zh-Hans-CN'));
}
async function searchScopeMetas(){
  const all=(await allBooks()).filter(m=>!m.hasBible);
  let list;
  if(readerSearchScope==='publication'&&readerSearchBook)list=all.filter(m=>String(m.id)===String(readerSearchBook.id));
  else if(readerSearchScope==='selected'){
    const set=new Set(readerSearchSelected.map(String));list=all.filter(m=>set.has(String(m.id)));
  }else list=all;
  if(readerSearchFilterFavorite)list=list.filter(m=>m.favorite);
  if(readerSearchFilterCategory!=='all')list=list.filter(m=>String(m.categoryId||categoryPath(m)[0]||'uncategorized')===readerSearchFilterCategory);
  if(readerSearchFilterLang!=='all')list=list.filter(m=>String(Number(m.lang)||0)===readerSearchFilterLang);
  return sortPublicationSearchOrder(list);
}
async function openReaderSearchPicker(){
  const box=$('readerSearchResults');if(!box)return;
  box.innerHTML='';
  const metas=sortPublicationSearchOrder((await allBooks()).filter(m=>!m.hasBible));
  const chosen=new Set(readerSearchSelected.map(String));
  const wrap=document.createElement('div');wrap.className='reader-search-picker';
  const head=document.createElement('div');head.className='reader-search-picker-head';
  head.textContent=t('选择要搜索的出版物');
  wrap.appendChild(head);
  if(!metas.length){
    const empty=document.createElement('div');empty.className='reader-search-status';empty.textContent=t('还没有导入出版物。');wrap.appendChild(empty);
  }
  for(const meta of metas){
    const label=document.createElement('label');label.className='reader-search-picker-row';
    const input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(String(meta.id));
    input.onchange=()=>{if(input.checked)chosen.add(String(meta.id));else chosen.delete(String(meta.id));count.textContent=`${t('已选择')} ${chosen.size} ${t('本出版物')}`};
    const text=document.createElement('span');text.className='reader-search-picker-text';
    const title=document.createElement('strong');title.textContent=String(meta.displayTitle||meta.title||meta.symbol||meta.id);
    const sub=document.createElement('small');sub.textContent=catLabel(String(categoryPath(meta)[0]||'uncategorized'));
    text.append(title,sub);label.append(input,text);wrap.appendChild(label);
  }
  const foot=document.createElement('div');foot.className='reader-search-picker-foot';
  const count=document.createElement('span');count.className='reader-search-picker-count';count.textContent=`${t('已选择')} ${chosen.size} ${t('本出版物')}`;
  const all=document.createElement('button');all.type='button';all.className='reader-search-scope-link';all.textContent=t('全选');all.onclick=()=>{for(const m of metas)chosen.add(String(m.id));wrap.querySelectorAll('input[type=checkbox]').forEach(x=>x.checked=true);count.textContent=`${t('已选择')} ${chosen.size} ${t('本出版物')}`};
  const none=document.createElement('button');none.type='button';none.className='reader-search-scope-link';none.textContent=t('清空');none.onclick=()=>{chosen.clear();wrap.querySelectorAll('input[type=checkbox]').forEach(x=>x.checked=false);count.textContent=`${t('已选择')} 0 ${t('本出版物')}`};
  const done=document.createElement('button');done.type='button';done.className='btn secondary reader-search-picker-done';done.textContent=t('完成');
  done.onclick=()=>{
    readerSearchSelected=[...chosen];
    saveReaderSearchSelected(readerSearchSelected);
    renderReaderSearchScope();
    const q=$('readerSearchInput')?String($('readerSearchInput').value||'').trim():'';
    if(q)runReaderSearch(q,false);else box.innerHTML='';
  };
  foot.append(count,all,none,done);wrap.appendChild(foot);
  box.appendChild(wrap);
}
async function openReaderSearch(opts={}){
  const panel=$('readerSearchPanel');if(!panel)return;
  readerSearchReturn=null;
  let kind=opts.kind,book=opts.book||null,tab=opts.tab||primarySection||'library';
  const readerOpen=$('reader').style.display==='block';
  if(!kind){
    if(readerOpen&&currentBook){book=currentBook;kind=currentBook.bibleData?'bible':'publications';tab=readerSessionTab||readerOriginSection||primarySection||'library'}
    else if(primarySection==='bible'){kind='bible';tab='bible'}
    else{kind='publications';tab=primarySection||'library'}
  }
  if(kind==='bible'&&!book){
    const id=opts.bookId||currentBibleId;
    if(id){try{book=await loadBookAuxOnly(id)}catch(e){}}
  }
  readerSearchKind=kind==='bible'?'bible':'publications';
  readerSearchBook=book||null;
  readerSearchTab=tab;
  rememberPanelFocus(panel);panel.classList.add('show');
  const options=readerSearchScopeOptions();
  if(!options.includes(readerSearchScope))readerSearchScope=options[0]||'all';
  renderReaderSearchScope();
  const results=$('readerSearchResults');if(results)results.innerHTML='';
  const input=$('readerSearchInput');if(input)input.value='';
  renderReaderSearchRecent();
  if(readerSearchKind==='publications'&&readerSearchFiltersActive())renderReaderSearchFilteredBooks();
  requestAnimationFrame(()=>{try{$('readerSearchInput').focus()}catch(e){}});
}
async function restoreReaderSearch(state){
  if(!state)return;
  if(state.filters){
    readerSearchFilterCategory=String(state.filters.category||'all');
    readerSearchFilterLang=String(state.filters.lang||'all');
    readerSearchFilterFavorite=!!state.filters.favorite;
  }
  await openReaderSearch({kind:state.kind,bookId:state.bookId,tab:state.tab});
  if(state.scope&&readerSearchScopeOptions().includes(state.scope)){readerSearchScope=state.scope;renderReaderSearchScope()}
  const input=$('readerSearchInput');if(input)input.value=state.query||'';
  if(state.query)await runReaderSearch(state.query,false);
  else if(readerSearchFiltersActive())await renderReaderSearchFilteredBooks();
}
function closeReaderSearch(){
  readerSearchRunId++;if(readerSearchTimer){clearTimeout(readerSearchTimer);readerSearchTimer=null}
  const panel=$('readerSearchPanel');if(panel){panel.classList.remove('show');restorePanelFocus(panel)}
}
function prepareReaderSearchReturn(q){
  readerSearchReturn={
    kind:readerSearchKind,
    query:String(q||''),
    tab:readerSearchTab,
    bookId:readerSearchBook&&readerSearchBook.id,
    scope:readerSearchScope,
    filters:{category:readerSearchFilterCategory,lang:readerSearchFilterLang,favorite:readerSearchFilterFavorite}
  };
}
function readerSearchStatus(box,text){
  const d=document.createElement('div');d.className='reader-search-status';d.textContent=text;box.appendChild(d);return d;
}
function readerSearchSnippet(text,q){
  const value=String(text||''),needle=normalizeText(q).toLowerCase();
  const at=value.toLowerCase().indexOf(needle);
  if(at<0)return value.slice(0,100)+(value.length>100?'…':'');
  const start=Math.max(0,at-28),end=Math.min(value.length,at+Math.max(56,needle.length+28));
  return (start>0?'…':'')+value.slice(start,end)+(end<value.length?'…':'');
}
function appendReaderSearchHighlight(container,text,q){
  const value=String(text||''),needle=normalizeText(q).toLowerCase();
  if(!needle){container.appendChild(document.createTextNode(value));return}
  const lower=value.toLowerCase();let pos=0;
  while(pos<value.length){
    const at=lower.indexOf(needle,pos);
    if(at<0)break;
    if(at>pos)container.appendChild(document.createTextNode(value.slice(pos,at)));
    const mark=document.createElement('mark');mark.className='reader-search-mark';
    mark.textContent=value.slice(at,at+needle.length);
    container.appendChild(mark);
    pos=at+needle.length;
  }
  if(pos<value.length)container.appendChild(document.createTextNode(value.slice(pos)));
}
// Keep one highlighted target after jumping from search results. It uses the
// same soft paragraph/verse treatment as tapping text in the reader, but stays
// visible after the jump scroll instead of closing with the context bar.
let readerSearchRevealEls=[],readerSearchRevealTimer=null,readerSearchRevealCancel=null;
function clearReaderSearchReveal(){
  if(readerSearchRevealTimer){clearTimeout(readerSearchRevealTimer);readerSearchRevealTimer=null}
  if(readerSearchRevealCancel){document.removeEventListener('pointerdown',readerSearchRevealCancel,true);readerSearchRevealCancel=null}
  for(const el of readerSearchRevealEls)if(el&&el.classList)el.classList.remove('search-reveal-active');
  readerSearchRevealEls=[];
}
function revealReaderSearchTargets(targets,showActions){
  clearReaderSearchReveal();
  const list=(Array.isArray(targets)?targets:[targets]).filter(el=>el&&el.classList);
  if(!list.length)return false;
  readerSearchRevealEls=list;
  for(const el of list)el.classList.add('search-reveal-active');
  // Cancel a delayed history-scroll restore so it cannot pull the reader away
  // from the search hit a few hundred milliseconds after opening.
  try{if(typeof cancelReaderPositionRestore==='function')cancelReaderPositionRestore()}catch(e){}
  requestAnimationFrame(()=>{
    try{list[0].scrollIntoView({block:'center'})}catch(e){}
    if(typeof showActions!=='function')return;
    // Wait for the jump scroll to finish before opening the action bar: the
    // reader hides it on every scroll so it does not float over moving text.
    const cancel=()=>{
      document.removeEventListener('pointerdown',cancel,true);
      if(readerSearchRevealCancel===cancel)readerSearchRevealCancel=null;
      if(readerSearchRevealTimer){clearTimeout(readerSearchRevealTimer);readerSearchRevealTimer=null}
    };
    readerSearchRevealCancel=cancel;
    document.addEventListener('pointerdown',cancel,true);
    readerSearchRevealTimer=setTimeout(()=>{
      readerSearchRevealTimer=null;
      if(readerSearchRevealCancel===cancel){document.removeEventListener('pointerdown',cancel,true);readerSearchRevealCancel=null}
      if(list.every(el=>el&&el.isConnected!==false))try{showActions()}catch(e){}
    },180);
  });
  return true;
}
function readerSearchPublicationTarget(hit){
  const root=$('article');if(!root)return null;
  if(hit&&hit.pid){try{const el=root.querySelector('[data-pid="'+CSS.escape(String(hit.pid))+'"]');if(el)return el}catch(e){}}
  const quote=normalizeText(hit&&hit.text||'').slice(0,80);if(!quote)return null;
  const nodes=root.querySelectorAll('[data-pid],p,li,h1,h2,h3,h4,blockquote');
  for(const node of nodes){
    const text=normalizeText(typeof visibleText==='function'?visibleText(node):node.textContent);
    if(text.slice(0,80)===quote)return node;
  }
  return null;
}
function readerSearchBibleTargets(bookNum,chapter,verseNum){
  const root=$('article');if(!root)return [];
  const data=(currentBook&&currentBook.bibleData)||{};
  let first=null;
  try{first=root.querySelector(`[id^="v${bookNum}-${chapter}-${verseNum}-"]`)}catch(e){}
  if(!first){try{first=root.querySelector(`#v${bookNum}-${chapter}-${verseNum}`)}catch(e){}}
  if(!first){
    let id=null;
    try{if(typeof resolveBibleVerseId==='function')id=resolveBibleVerseId(data,bookNum,chapter,verseNum)}catch(e){}
    if(id!==undefined&&id!==null){
      try{first=root.querySelector(`.v[data-bible-verse="${Number(id)}"],.bible-verse[data-bible-verse="${Number(id)}"]`)}catch(e){}
    }
  }
  if(!first&&typeof verseNodeMatchesContext==='function'){
    const ctx={data,bookNum,chapter,verseNum};
    for(const node of root.querySelectorAll('.v,.bible-verse')){
      if(verseNodeMatchesContext(node,ctx)){first=node;break}
    }
  }
  if(!first)return [];
  const ctx={el:first,data,bookNum,chapter,verseNum};
  try{if(typeof verseElementsForContext==='function')return verseElementsForContext(ctx)}catch(e){}
  return [first];
}
function renderReaderSearchHits(q,hits,openResult){
  const box=$('readerSearchResults');if(!box)return;box.innerHTML='';
  if(!hits.length){readerSearchStatus(box,t('没有找到匹配结果'));return}
  const groups=new Map();
  for(const hit of hits){
    const key=hit.groupKey!==undefined?String(hit.groupKey):String(hit.bookId||'');
    let group=groups.get(key);
    if(!group){group={title:hit.groupTitle||hit.label||'',hits:[]};groups.set(key,group)}
    group.hits.push(hit);
  }
  const summary=document.createElement('div');summary.className='reader-search-summary';
  summary.textContent=`${t('共')} ${hits.length} ${t('条结果')} · ${groups.size} ${readerSearchKind==='bible'?t('章'):t('本出版物')}`;
  box.appendChild(summary);
  for(const group of groups.values()){
    const section=document.createElement('section');section.className='reader-search-group';
    const head=document.createElement('div');head.className='reader-search-group-head';
    const name=document.createElement('strong');name.textContent=group.title;
    const count=document.createElement('span');count.textContent=`${group.hits.length} ${t('条')}`;
    head.append(name,count);section.appendChild(head);
    const list=document.createElement('div');list.className='reader-search-group-list';
    const renderRange=(from,to)=>{
      for(const hit of group.hits.slice(from,to)){
        const b=document.createElement('button');b.type='button';b.className='reader-search-result';
        const title=document.createElement('strong');
        appendReaderSearchHighlight(title,hit.label||group.title,q);
        const snippet=document.createElement('span');
        appendReaderSearchHighlight(snippet,readerSearchSnippet(hit.text,q),q);
        b.append(title,snippet);
        b.onclick=async()=>{
          rememberReaderSearch(q);prepareReaderSearchReturn(q);closeReaderSearch();
          try{await openResult(hit)}catch(e){}
        };
        list.appendChild(b);
      }
    };
    renderRange(0,READER_SEARCH_GROUP_LIMIT);
    section.appendChild(list);
    if(group.hits.length>READER_SEARCH_GROUP_LIMIT){
      const rest=group.hits.length-READER_SEARCH_GROUP_LIMIT;
      const more=document.createElement('button');more.type='button';more.className='reader-search-more';
      more.textContent=`${t('展开其余')} ${rest} ${t('条')}`;
      more.onclick=()=>{
        renderRange(READER_SEARCH_GROUP_LIMIT,group.hits.length);
        more.remove();
      };
      section.appendChild(more);
    }
    box.appendChild(section);
  }
}
async function runReaderSearch(raw,remember){
  const q=normalizeText(raw);const box=$('readerSearchResults');if(!box)return;
  renderReaderSearchRecent();
  if(!q){
    if(readerSearchKind==='publications'&&readerSearchFiltersActive())await renderReaderSearchFilteredBooks();
    else box.innerHTML='';
    return;
  }
  if(remember)rememberReaderSearch(q);
  const run=++readerSearchRunId;
  box.innerHTML='';const status=readerSearchStatus(box,t('搜索中…'));
  try{
    if(readerSearchKind==='bible'&&readerSearchBook&&readerSearchBook.bibleData)await searchBibleForReader(run,q,status);
    else await searchAllPublicationsForReader(run,q,status);
  }catch(e){
    if(run===readerSearchRunId){box.innerHTML='';readerSearchStatus(box,e&&e.message||String(e))}
  }
}
