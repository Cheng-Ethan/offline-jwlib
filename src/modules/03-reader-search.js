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
  const value=String(text||''),at=value.toLowerCase().indexOf(String(q||'').toLowerCase());
  if(at<0)return value.slice(0,100)+(value.length>100?'…':'');
  const start=Math.max(0,at-28),end=Math.min(value.length,at+Math.max(56,String(q||'').length+28));
  return (start>0?'…':'')+value.slice(start,end)+(end<value.length?'…':'');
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
        const title=document.createElement('strong');title.textContent=hit.label||group.title;
        const snippet=document.createElement('span');snippet.textContent=readerSearchSnippet(hit.text,q);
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
  const q=String(raw||'').trim();const box=$('readerSearchResults');if(!box)return;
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
function publicationSearchKey(meta){return String(meta.id)+':'+String(meta.gen||'')}
async function publicationSearchRecord(meta){
  const key=publicationSearchKey(meta);
  let rec=publicationSearchCache.get(key);
  if(rec){publicationSearchCache.delete(key);publicationSearchCache.set(key,rec);return rec}
  const book=await loadBook(meta.id);
  if(!book)return null;
  const docs=[];
  for(const d of book.docs||[]){
    let html=String(d&&d.html||'');
    if(!html&&d.cipher)html=await decryptBookCipher(book,d.cipher);
    else if(!html)html=await ensureDocHtml(book,d);
    const blocks=[];
      const doc=new DOMParser().parseFromString(html,'text/html');
      doc.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
      const hasPid=!!doc.querySelector('[data-pid]');
      const nodes=hasPid?[...doc.querySelectorAll('[data-pid]')]:[...doc.querySelectorAll('p,li,h1,h2,h3,blockquote')];
      for(const node of nodes){
        const text=(node.textContent||'').replace(/[\s\u200b-\u200d]+/g,' ').trim();
        if(text)blocks.push({pid:node.getAttribute('data-pid')||'',text});
      }
    docs.push({docId:d.id,title:d.title||'',blocks});
  }
  rec={meta,docs};publicationSearchCache.set(key,rec);
  while(publicationSearchCache.size>PUBLICATION_SEARCH_CACHE_MAX)publicationSearchCache.delete(publicationSearchCache.keys().next().value);
  return rec;
}
async function searchAllPublicationsForReader(run,q,status){
  const metas=await searchScopeMetas();if(run!==readerSearchRunId)return;
  const lower=q.toLowerCase(),hits=[],seen=new Set();
  let truncated=false;
  if(!metas.length){
    if(readerSearchScope==='selected'){
      readerSearchStatus($('readerSearchResults'),t('还没有选择出版物。'));
      renderReaderSearchScope();
      return;
    }
  }
  for(let i=0;i<metas.length;i++){
    if(run!==readerSearchRunId)return;
    const meta=metas[i],bookTitle=String(meta.displayTitle||meta.title||'');
    status.textContent=`${t('搜索中…')} ${i+1}/${metas.length}`;
    const rec=await publicationSearchRecord(meta);
    if(!rec){await new Promise(r=>setTimeout(r,0));continue}
    let bookHits=0;
    for(const d of rec.docs){
      const docTitle=String(d.title||'');
      if(docTitle&&docTitle.toLowerCase().includes(lower)){
        const key=meta.id+':'+d.docId+':title';
        if(!seen.has(key)){seen.add(key);hits.push({bookId:meta.id,docId:d.docId,pid:'',label:docTitle,text:docTitle,groupKey:meta.id,groupTitle:bookTitle});bookHits++}
      }
      for(const block of d.blocks){
        if(!block.text.toLowerCase().includes(lower))continue;
        const key=meta.id+':'+d.docId+':'+(block.pid||block.text.slice(0,40));
        if(seen.has(key))continue;seen.add(key);
        hits.push({bookId:meta.id,docId:d.docId,pid:block.pid,label:docTitle||bookTitle,text:block.text,groupKey:meta.id,groupTitle:bookTitle});
        bookHits++;
        if(bookHits>=READER_SEARCH_BOOK_LIMIT){truncated=true;break}
      }
      if(bookHits>=READER_SEARCH_BOOK_LIMIT)break;
    }
    if(hits.length>=READER_SEARCH_TOTAL_LIMIT){truncated=true;break}
    await new Promise(r=>setTimeout(r,0));
  }
  if(run!==readerSearchRunId)return;
  renderReaderSearchHits(q,hits,async hit=>{
    const book=await loadBook(hit.bookId);if(!book)return;
    const docId=hit.docId||(book.docs&&book.docs[0]&&book.docs[0].id);
    if(docId!==undefined&&docId!==null)await openDocInBook(book,docId,hit.pid?'#p'+hit.pid:'',readerSearchTab);
    else await openBook(book.id);
  });
  if(truncated){
    const box=$('readerSearchResults');
    if(box){const note=document.createElement('div');note.className='reader-search-status';note.textContent=t('结果较多，已显示前面的部分。可以缩小搜索范围。');box.appendChild(note)}
  }
}
async function searchBibleForReader(run,q,status){
  const book=readerSearchBook;if(!book||!book.bibleData)return;
  const cache=await ensureBibleSearchIndex(book,run,status);
  if(run!==readerSearchRunId)return;
  const data=book.bibleData,lower=q.toLowerCase(),hits=[];
  const keys=[...cache.keys()].sort((a,b)=>{const x=a.split(':').map(Number),y=b.split(':').map(Number);return x[0]-y[0]||x[1]-y[1]});
  for(const key of keys){
    if(run!==readerSearchRunId)return;
    const parts=key.split(':'),b=Number(parts[0]),c=Number(parts[1]);
    const groupTitle=`${chineseBibleBookName(data,b)} ${c}`;
    let chapterHits=0;
    for(const verse of cache.get(key)||[]){
      if(!verse.text.toLowerCase().includes(lower))continue;
      hits.push({b,c,v:verse.v,text:verse.text,label:`${c}:${verse.v}`,groupKey:key,groupTitle});
      chapterHits++;
      if(chapterHits>=READER_SEARCH_BOOK_LIMIT)break;
    }
    if(hits.length>=READER_SEARCH_TOTAL_LIMIT)break;
  }
  renderReaderSearchHits(q,hits,hit=>openBibleChapterReader(book.id,hit.b,hit.c,hit.v,readerSearchTab||'bible'));
}
async function ensureBibleSearchIndex(book,run,status){
  const data=book&&book.bibleData;if(!data)return new Map();
  const cacheKey=String(book.id)+':'+String(book.gen||'');
  let cache=bibleSearchCache.get(cacheKey);
  if(!cache){cache=new Map();bibleSearchCache.set(cacheKey,cache)}
  const allKeys=Object.keys(data.chapterIndex&&Object.keys(data.chapterIndex).length?data.chapterIndex:(data.chapters||{}));
  const todo=allKeys.filter(k=>!cache.has(k));
  if(todo.length)status.textContent=t('正在准备经文索引…')+` 0/${todo.length}`;
  let done=0;
  for(const key of todo){
    if(run!==readerSearchRunId)return cache;
    const parts=key.split(':'),b=Number(parts[0]),c=Number(parts[1]);
    let verses=[];try{verses=await bibleVersesForSearch(book,data,b,c)}catch(e){}
    cache.set(key,verses);done++;
    if(done%20===0||done===todo.length){
      if(run!==readerSearchRunId)return cache;
      status.textContent=t('正在准备经文索引…')+` ${done}/${todo.length}`;
      await new Promise(r=>setTimeout(r,0));
    }
  }
  if(run===readerSearchRunId)status.textContent=t('搜索中…');
  return cache;
}
async function bibleVersesForSearch(book,data,b,c){
  const key=`${b}:${c}`;
  const payload=await bibleChapterPayload(book.id,book.gen,data,b,c);
  let html='';
  if(payload.chapterContent){try{html=await decryptContent(bytes(payload.chapterContent),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)})}catch(e){}}
  if(html){const verses=versesFromChapterHtml(html);if(verses.length)return verses}
  if(sourceFirstEnabled()||sourceReadEnabled()){
    try{
      const sourceHtml=await sourceBibleChapterHtml(book.id,b,c);
      if(sourceHtml){const verses=versesFromChapterHtml(sourceHtml);if(verses.length)return verses}
    }catch(e){}
  }
  const ch=data.chapters?.[key];if(!ch)return [];
  const out=[];
  for(const vr of payload.verses){
    if(!vr.content)continue;
    try{
      const text=await decryptContent(bytes(vr.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});
      const clean=plainText(text);
      const v=Number(String(vr.label||'').replace(/<[^>]+>/g,''))||(Number(vr.id)-Number(ch.firstNumberedVerseId||ch.firstVerseId)+1);
      if(clean)out.push({v,text:clean});
    }catch(e){}
  }
  return out;
}
function versesFromChapterHtml(html){
  const doc=new DOMParser().parseFromString(String(html||''),'text/html');
  const nodes=[...doc.querySelectorAll('.v')];
  const out=[];
  if(!nodes.length){
    doc.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,script,style').forEach(n=>n.remove());
    const text=(doc.body?doc.body.textContent:'').replace(/[\s\u200b-\u200d]+/g,' ').trim();
    if(text)out.push({v:1,text});
    return out;
  }
  const byVerse=new Map();
  for(const node of nodes){
    const m=/^v\d+-\d+-(\d+)/.exec(node.id||'');
    let num=m?Number(m[1]):0;
    if(!num){const label=node.querySelector('.vl,.cl');const n=parseInt(String(label&&label.textContent||''),10);if(Number.isFinite(n))num=n}
    node.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,script,style').forEach(n=>n.remove());
    const text=(node.textContent||'').replace(/[\s\u200b-\u200d]+/g,' ').trim();
    if(!num||!text)continue;
    if(!byVerse.has(num))byVerse.set(num,[]);
    byVerse.get(num).push(text);
  }
  for(const [v,parts] of byVerse)out.push({v,text:parts.join(' ')});
  return out;
}
