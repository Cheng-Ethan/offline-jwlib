const HL_SELECTOR='[data-pid],p,h1,h2,h3,h4,li,blockquote,.bible-verse';
let hlToolbarTimer=null,hlOutlineEls=[],annotationState=null,selectionGestureActive=false;
document.addEventListener('pointerdown',()=>{selectionGestureActive=true},true);
document.addEventListener('pointerup',()=>{selectionGestureActive=false},true);
document.addEventListener('pointercancel',()=>{selectionGestureActive=false},true);
document.addEventListener('touchstart',()=>{selectionGestureActive=true},{capture:true,passive:true});
document.addEventListener('touchend',()=>{selectionGestureActive=false},{capture:true,passive:true});
let contextActionState=null,verseActionState=null,verseActionTarget=null,verseActionTargets=[],blockActionState=null,blockActionTarget=null,contextToolbarRect=null,contextBarGuardUntil=0;
let readerSearchRunId=0,readerSearchTimer=null;
let readerSearchBook=null,readerSearchKind='publications',readerSearchTab='library',readerSearchReturn=null,readerSearchScope='all';
let readerSearchFilterCategory='all',readerSearchFilterLang='all',readerSearchFilterFavorite=false,readerSearchFilterSeq=0;
const bibleSearchCache=new Map();
const publicationSearchCache=new Map();
const READER_SEARCH_KEY='offlineLibraryRecentSearches';
const READER_SEARCH_SELECTED_KEY='offlineLibrarySearchSelectedBooks';
const READER_SEARCH_GROUP_LIMIT=5;
const READER_SEARCH_BOOK_LIMIT=40;
const READER_SEARCH_TOTAL_LIMIT=200;
const PUBLICATION_SEARCH_CACHE_MAX=4;
function loadReaderSearchSelected(){try{const v=JSON.parse(localStorage.getItem(READER_SEARCH_SELECTED_KEY)||'[]');return Array.isArray(v)?v.map(String):[]}catch(e){return[]}}
function saveReaderSearchSelected(list){try{localStorage.setItem(READER_SEARCH_SELECTED_KEY,JSON.stringify(list))}catch(e){}}
let readerSearchSelected=loadReaderSearchSelected();
function hlRoot(){return $('article').querySelector('.publication-content')||$('article')}
function hlBlocks(root){return [...(root||hlRoot()).querySelectorAll(HL_SELECTOR)].filter(el=>!el.closest('rt,rp,script,style'))}
function hlBlockForNode(node){const el=node&&node.nodeType===1?node:node&&node.parentElement;return el&&el.closest?el.closest(HL_SELECTOR):null}
function visibleTextNodes(block){
  const out=[],walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT,{acceptNode(n){if(!n.data)return NodeFilter.FILTER_REJECT;if(n.parentElement&&n.parentElement.closest('rt,rp,script,style,.hl-note-mark'))return NodeFilter.FILTER_REJECT;return NodeFilter.FILTER_ACCEPT;}});
  let n;while((n=walker.nextNode()))out.push(n);return out;
}
function visibleText(block){return visibleTextNodes(block).map(n=>n.data).join('')}
function plainTextFromRange(range){
  if(!range)return '';
  try{
    const frag=range.cloneContents();
    // Ruby annotations (pinyin) are readable on screen but must never be copied.
    frag.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
    const box=document.createElement('div');box.appendChild(frag);
    return String(box.innerText||box.textContent||'').replace(/[\u200b-\u200d]/g,'').trim();
  }catch(e){return String(range.toString()||'').replace(/[\u200b-\u200d]/g,'').trim()}
}
function wrapHighlight(block,start,end,id,color){
  if(!block||!(end>start))return false;
  const nodes=visibleTextNodes(block);const targets=[];let pos=0;
  for(const node of nodes){
    const a=Math.max(start,pos),b=Math.min(end,pos+node.data.length);
    if(b>a)targets.push({node,from:a-pos,to:b-pos});
    pos+=node.data.length;
  }
  if(!targets.length)return false;
  for(let i=targets.length-1;i>=0;i--){
    const {node,from,to}=targets[i];let target=node;
    if(to<target.data.length)target.splitText(to);
    if(from>0)target=target.splitText(from);
    const span=document.createElement('span');span.className='hl';span.dataset.hlId=id;span.style.backgroundColor=safeHighlightColor(color);span.style.borderRadius='3px';span.style.cursor='pointer';
    target.parentNode.insertBefore(span,target);span.appendChild(target);
  }
  return true;
}
function highlightBlockForSegment(seg,content,blocks){
  if(!seg)return null;
  content=content||hlRoot();
  if(!content)return null;
  if(seg.pid){
    try{const block=content.querySelector('[data-pid="'+CSS.escape(String(seg.pid))+'"]');if(block)return block}catch(e){}
  }
  if(Number.isFinite(Number(seg.blockIndex)))return (blocks||hlBlocks(content))[Number(seg.blockIndex)]||null;
  return null;
}
// A selection can cover several lines of one verse or several paragraphs.
// Work from the live range's text nodes instead of guessing block boundaries:
// every selected character is wrapped, and the same runs become the persisted
// per-block offsets used after reopening the publication.
function highlightTextRunsForRange(range){
  const content=hlRoot();if(!content||!range)return [];
  const runs=[];
  for(const node of visibleTextNodes(content)){
    let intersects=false;try{intersects=range.intersectsNode(node)}catch(e){}
    if(!intersects)continue;
    const parent=node.parentElement;
    if(parent&&parent.closest&&parent.closest('.hl,rt,rp,script,style,.hl-note-mark'))continue;
    let start=range.startContainer===node?range.startOffset:0;
    let end=range.endContainer===node?range.endOffset:node.data.length;
    start=Math.max(0,Math.min(start,node.data.length));
    end=Math.max(0,Math.min(end,node.data.length));
    if(end<=start)continue;
    const block=hlBlockForNode(node);if(!block)continue;
    runs.push({node,block,start,end,text:node.data.slice(start,end)});
  }
  return runs;
}
function wrapTextRun(run,id,color){
  if(!run||!run.node||!(run.end>run.start))return false;
  let target=run.node;
  if(run.end<target.data.length)target.splitText(run.end);
  if(run.start>0)target=target.splitText(run.start);
  const parent=target.parentNode;if(!parent)return false;
  const span=document.createElement('span');span.className='hl';span.dataset.hlId=id;span.style.backgroundColor=safeHighlightColor(color);span.style.borderRadius='3px';span.style.cursor='pointer';
  parent.insertBefore(span,target);span.appendChild(target);
  return true;
}
function highlightSegmentsFromRuns(runs){
  const content=hlRoot();if(!content)return [];
  const blocks=hlBlocks(content);
  const groups=new Map();
  for(const run of runs){
    const block=run.block,index=blocks.indexOf(block);
    if(index<0)continue;
    if(!groups.has(block))groups.set(block,{pid:block.getAttribute('data-pid')||'',blockIndex:index,runs:new Map()});
    groups.get(block).runs.set(run.node,run);
  }
  const segments=[];
  for(const [block,group] of groups){
    let pos=0,start=null,end=null,quote='';
    for(const node of visibleTextNodes(block)){
      const run=group.runs.get(node);
      if(run){if(start===null)start=pos+run.start;end=pos+run.end;quote+=run.text}
      pos+=node.data.length;
    }
    if(start===null||end===null||end<=start)continue;
    segments.push({pid:group.pid,blockIndex:group.blockIndex,startOffset:start,endOffset:end,quote});
  }
  return segments.sort((a,b)=>a.blockIndex-b.blockIndex||a.startOffset-b.startOffset);
}
function gutterHost(el){
  if(!el)return null;
  if(el.closest){
    const direct=el.closest('[data-pid],p,li,blockquote,.bible-verse');
    if(direct)return direct;
  }
  // Fall back to the nearest block ancestor, never an inline verse span: a
  // marker on an inline `.v` would sit in the middle of the paragraph.
  let node=el.parentElement;
  while(node){
    try{const display=getComputedStyle(node).display;if(display&&!/^inline/.test(display))return node}catch(e){}
    node=node.parentElement;
  }
  return el.parentElement;
}
function placeGutterMarker(host,btn,anchor){
  if(!host||!btn)return;
  host.classList.add('has-gutter-note');btn.classList.add('hl-gutter-note');
  let top=0;
  if(anchor){
    try{
      const hostRect=host.getBoundingClientRect();
      const rects=anchor.getClientRects?[...anchor.getClientRects()]:[];
      const r=(rects.length?rects[0]:anchor.getBoundingClientRect());
      if(r&&hostRect)top=Math.max(0,r.top-hostRect.top-(host.clientTop||0)+Math.max(0,(r.height-18)/2));
    }catch(e){}
  }
  // Keep markers on different lines from covering each other.
  const occupied=[...host.querySelectorAll('.hl-gutter-note')].map(el=>parseFloat(el.style.top)).filter(n=>Number.isFinite(n));
  while(occupied.some(v=>Math.abs(v-top)<20))top+=20;
  btn.style.top=Math.round(top)+'px';
  host.appendChild(btn);
}
function addNoteMarker(id){
  const content=hlRoot();if(!content)return;
  let spans=[];try{spans=[...content.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]')]}catch(e){}
  if(!spans.length)return;
  const first=spans[0],host=gutterHost(first);
  if(!host||host.querySelector('.hl-note-mark[data-hl-id="'+CSS.escape(String(id))+'"]'))return;
  const m=document.createElement('button');m.type='button';m.className='hl-note-mark';m.dataset.hlId=String(id);m.title=t('笔记');
  placeGutterMarker(host,m,first);
}
function addVerseNoteMarker(note){
  if(!note||note.kind!=='verse')return;
  const content=hlRoot();if(!content)return;
  const b=Number(note.bibleBook),c=Number(note.bibleChapter),v=Number(note.verseId);
  let verse=null;
  if(b&&c&&v){try{verse=content.querySelector('[id^="v'+b+'-'+c+'-'+v+'-"]')}catch(e){}}
  if(!verse)return;
  const host=gutterHost(verse);if(!host)return;
  if(host.querySelector('.hl-note-mark[data-note-id="'+CSS.escape(String(note.id))+'"]'))return;
  const m=document.createElement('button');m.type='button';m.className='hl-note-mark';m.dataset.noteId=String(note.id);m.title=note.title||t('笔记');
  placeGutterMarker(host,m,verse);
}
async function applyVerseNotesForDoc(bookId,docId){
  let notes=[];try{notes=await allNotesCached()}catch(e){return}
  for(const n of notes)if(n.kind==='verse'&&String(n.bookId)===String(bookId)&&String(n.docId)===String(docId))addVerseNoteMarker(n);
}
function addBlockNoteMarker(note){
  if(!note)return;
  const content=hlRoot();if(!content)return;
  let block=null;
  if(note.pid){try{block=content.querySelector('[data-pid="'+CSS.escape(String(note.pid))+'"]')}catch(e){}}
  if(!block&&Number.isFinite(Number(note.blockIndex)))block=hlBlocks(content)[Number(note.blockIndex)]||null;
  if(!block)return;
  const host=gutterHost(block);if(!host)return;
  if(host.querySelector('.hl-note-mark[data-note-id="'+CSS.escape(String(note.id))+'"]'))return;
  const m=document.createElement('button');m.type='button';m.className='hl-note-mark';m.dataset.noteId=String(note.id);m.title=note.title||t('笔记');
  placeGutterMarker(host,m,block);
}
async function applyBlockNotesForDoc(bookId,docId){
  let notes=[];try{notes=await allNotesCached()}catch(e){return}
  for(const n of notes)if(n.kind==='paragraph'&&String(n.bookId)===String(bookId)&&String(n.docId)===String(docId))addBlockNoteMarker(n);
}
async function openVerseNote(noteId){
  const note=await getOne('notes',noteId);if(!note)return;
  hideVerseActions();
  const h={id:'verse-note-'+note.id,bookId:note.bookId,docId:note.docId,seriesKey:note.seriesKey||seriesKeyFor(currentBook),mepsDocId:note.mepsDocId||'',pid:note.pid||'',quote:note.title||'',color:getDefaultHighlightColor(),noteId:note.id};
  const data=note.kind==='verse'
    ?{kind:'verse',verseId:String(note.verseId||''),bibleBook:note.bibleBook,bibleChapter:note.bibleChapter}
    :{kind:note.kind||'paragraph',pid:note.pid||''};
  await openAnnotationEditor(h,note,false,{virtual:true,data});
}
function removeNoteMarker(id){
  try{document.querySelectorAll('.hl-note-mark[data-hl-id="'+CSS.escape(String(id))+'"],.hl-note-mark[data-note-id="'+CSS.escape(String(id))+'"]').forEach(el=>el.remove())}catch(e){}
}
// Bible verses are split into several <p> lines, each with a span whose id is
// v<book>-<chapter>-<verse>-<line>. Official verse highlights store word ranges
// per verse, so join the lines, convert the word indexes and paint each line.
function verseLinesFor(content,book,chapter,verse){
  if(!content||!book||!chapter||!verse)return [];
  try{return [...content.querySelectorAll('[id^="v'+Number(book)+'-'+Number(chapter)+'-'+Number(verse)+'-"]')]}catch(e){return []}
}
function verseLineText(line,locale){
  const text=visibleText(line);
  // The verse number sits in .vl/.cl (or sup) before the content. Measure how
  // many leading word tokens it occupies so token index 0 points at the first
  // word of the verse, not at the number.
  let leadEnd=0,pos=0;
  for(const node of visibleTextNodes(line)){
    const parent=node.parentElement;
    const skipped=parent&&parent.closest&&parent.closest('.vl,.cl,sup');
    if(!skipped&&String(node.data||'').trim()){leadEnd=pos;break}
    pos+=node.data.length;
  }
  const skip=leadEnd>0?jwlWordSpans(text.slice(0,leadEnd),locale).length:0;
  return {line,text,skip};
}
function paintVerseRange(lines,range,id,color,locale){
  if(!lines||!lines.length)return false;
  const parts=lines.map(line=>verseLineText(line,locale));
  const whole=parts.map(p=>p.text).join('');
  if(!whole)return false;
  const allSpans=typeof jwlWordSpans==='function'?jwlWordSpans(whole,locale||''):[];
  const skip=parts[0]?Number(parts[0].skip||0):0;
  const spans=allSpans.slice(skip);
  let start=0,end=whole.length;
  if(spans.length){
    let a=Number(range.StartToken);
    let b=Number.isFinite(Number(range.EndToken))?Number(range.EndToken)-1:a;
    a=Math.max(0,Math.min(Number.isFinite(a)?a:0,spans.length-1));
    b=Math.max(a,Math.min(Number.isFinite(b)?b:spans.length-1,spans.length-1));
    start=spans[a].start;end=spans[b].end;
  }
  let cursor=0,painted=false;
  for(const part of parts){
    const lineStart=cursor,lineEnd=cursor+part.text.length;
    const from=Math.max(start,lineStart),to=Math.min(end,lineEnd);
    if(to>from)painted=wrapHighlight(part.line,from-lineStart,to-lineStart,id,color)||painted;
    cursor=lineEnd;
  }
  return painted;
}
async function applyHighlightsForDoc(bookId,docId){
  const content=hlRoot();if(!content)return;
  let list=[];try{list=await getHighlightsForDoc(String(bookId),String(docId))}catch(e){return}
  const blocks=hlBlocks(content);
  list.sort((a,b)=>Number(a.blockIndex||0)-Number(b.blockIndex||0)||Number(a.startOffset||0)-Number(b.startOffset||0));
  for(const h of list){
    if(Array.isArray(h.segments)&&h.segments.length){
      for(const seg of h.segments){
        const block=highlightBlockForSegment(seg,content,blocks);if(!block)continue;
        const text=visibleText(block);let start=Number(seg.startOffset||0),end=Number(seg.endOffset||0);
        if(!seg.quote||text.slice(start,end)!==seg.quote){
          const idx=seg.quote?text.indexOf(seg.quote,Math.max(0,start-30)): -1;
          const idx2=idx<0&&seg.quote?text.indexOf(seg.quote): -1;
          if(idx<0&&idx2<0)continue;
          start=idx>=0?idx:idx2;end=start+seg.quote.length;
        }
        wrapHighlight(block,start,end,h.id,h.color);
      }
      if(h.noteId){const n=await getOne('notes',h.noteId);if(n)addNoteMarker(h.id)}
      continue;
    }
    if(Array.isArray(h.jwlRanges)&&h.jwlRanges.some(r=>Number(r.BlockType)===2)){
      let painted=false;
      for(const r of h.jwlRanges){
        if(Number(r.BlockType)!==2)continue;
        const lines=verseLinesFor(content,h.bibleBook,h.bibleChapter,Number(r.Identifier));
        if(paintVerseRange(lines,r,h.id,h.color,h.jwlLocale))painted=true;
      }
      if(painted&&h.noteId)addNoteMarker(h.id);
      if(painted&&!h.pid&&!Number.isFinite(Number(h.blockIndex)))continue;
    }
    let block=null;
    if(h.pid){try{block=content.querySelector('[data-pid="'+CSS.escape(String(h.pid))+'"]')}catch(e){}}
    if(!block&&Number.isFinite(Number(h.blockIndex)))block=blocks[Number(h.blockIndex)];
    if(!block)continue;
    const text=visibleText(block);let start=Number(h.startOffset||0),end=Number(h.endOffset||0);
    if(!h.quote&&Array.isArray(h.jwlRanges)){
      const r=h.jwlRanges.find(x=>Number(x.BlockType)===1&&(!h.pid||String(x.Identifier)===String(h.pid))&&Number(x.EndToken)>Number(x.StartToken));
      if(r){
        const spans=typeof jwlWordSpans==='function'?jwlWordSpans(text,h.jwlLocale||''):[];
        if(spans.length){
          let a=Number(r.StartToken),b=Number.isFinite(Number(r.EndToken))?Number(r.EndToken)-1:a;
          a=Math.max(0,Math.min(Number.isFinite(a)?a:0,spans.length-1));
          b=Math.max(a,Math.min(Number.isFinite(b)?b:spans.length-1,spans.length-1));
          if(wrapHighlight(block,spans[a].start,spans[b].end,h.id,h.color)){
            if(h.noteId){const n=await getOne('notes',h.noteId);if(n)addNoteMarker(h.id)}
            continue;
          }
        }
      }
    }
    if(!h.quote||text.slice(start,end)!==h.quote){
      const idx=h.quote?text.indexOf(h.quote,Math.max(0,start-30)): -1;
      const idx2=idx<0&&h.quote?text.indexOf(h.quote): -1;
      if(idx<0&&idx2<0)continue;
      start=idx>=0?idx:idx2;end=start+h.quote.length;
    }
    wrapHighlight(block,start,end,h.id,h.color);
    if(h.noteId){const n=await getOne('notes',h.noteId);if(n)addNoteMarker(h.id)}
  }
}
async function crossLanguageNotesFor(book,doc){
  if(!book||!doc||!doc.mepsId)return [];
  const series=seriesKeyFor(book),all=await allBooks();
  const siblingIds=new Set(all.filter(b=>String(b.id)!==String(book.id)&&seriesKeyFor(b)===series).map(b=>String(b.id)));
  if(!siblingIds.size)return [];
  const out=[],seen=new Set();
  try{
    const docs=await findDocsByMeps(Number(doc.mepsId));
    for(const rec of docs){
      if(!siblingIds.has(String(rec.bookId)))continue;
      const hs=await getHighlightsForDoc(rec.bookId,rec.docId);
      for(const h of hs){
        if(!h.pid||!h.noteId)continue;
        const n=await getOne('notes',h.noteId);
        if(!n||n.kind==='answer')continue;
        if(seen.has(String(n.id)))continue;seen.add(String(n.id));
        out.push({note:n,pid:String(h.pid),bookId:rec.bookId});
      }
    }
  }catch(e){}
  try{
    const notes=await allNotesCached();
    for(const n of notes){
      if(!n.bookId||!siblingIds.has(String(n.bookId))||n.kind==='answer')continue;
      if(String(n.mepsDocId||'')!==String(doc.mepsId)||!n.pid)continue;
      if(seen.has(String(n.id)))continue;seen.add(String(n.id));
      out.push({note:n,pid:String(n.pid),bookId:n.bookId});
    }
  }catch(e){}
  return out;
}
async function applyCrossLanguageNotes(book,doc){
  const content=hlRoot();if(!content)return;
  const list=await crossLanguageNotesFor(book,doc);if(!list.length)return;
  for(const item of list){
    let block=null;
    try{block=content.querySelector('[data-pid="'+String(item.pid).replace(/"/g,'')+'"]')}catch(e){}
    if(!block)continue;
    const n=item.note;
    if(!n||(!n.text&&!n.title))continue;
    const btn=document.createElement('button');btn.type='button';btn.className='hl-note-mark hl-note-foreign';btn.title=t('其他语言笔记');
    btn.onclick=e=>{e.stopPropagation();e.preventDefault();const body=[n.title,n.text].filter(Boolean).join('\n\n')||t('（无正文）');say(t('其他语言笔记'),body)};
    placeGutterMarker(gutterHost(block)||block,btn,block);
  }
}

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
  if(sourceFirstEnabled()||sourceReadEnabled()){
    try{
      const sourceHtml=await sourceBibleChapterHtml(book.id,b,c);
      if(sourceHtml){const verses=versesFromChapterHtml(sourceHtml);if(verses.length)return verses}
    }catch(e){}
  }
  const key=`${b}:${c}`,idx=data.chapterIndex?.[key],row=idx!==undefined?data.chapterRows?.[idx]:null;
  let html='';
  if(row&&row.content){try{html=await decryptContent(bytes(row.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)})}catch(e){}}
  if(html){const verses=versesFromChapterHtml(html);if(verses.length)return verses}
  const ch=data.chapters?.[key];if(!ch)return [];
  const out=[];
  for(let id=Number(ch.firstVerseId);id<=Number(ch.lastVerseId);id++){
    const ri=data.verseIndex?.[id],vr=ri===undefined?null:data.verseRows?.[ri];if(!vr)continue;
    try{
      const text=await decryptContent(bytes(vr.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});
      const clean=plainText(text);
      const v=Number(String(vr.label||'').replace(/<[^>]+>/g,''))||(id-Number(ch.firstNumberedVerseId||ch.firstVerseId)+1);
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
function highlightLineRects(id){
  const spans=[...document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]')];
  const rects=[];
  for(const span of spans){
    try{for(const r of span.getClientRects())if(r.width>1&&r.height>1)rects.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom})}catch(e){}
  }
  rects.sort((a,b)=>a.top-b.top||a.left-b.left);
  const lines=[];
  for(const r of rects){
    let line=lines.find(l=>Math.abs(l.top-r.top)<4&&Math.abs(l.bottom-r.bottom)<6);
    if(!line){line={...r};lines.push(line)}
    else{line.left=Math.min(line.left,r.left);line.right=Math.max(line.right,r.right);line.top=Math.min(line.top,r.top);line.bottom=Math.max(line.bottom,r.bottom)}
  }
  lines.sort((a,b)=>a.top-b.top||a.left-b.left);
  const merged=[];
  for(const line of lines){
    const prev=merged[merged.length-1];
    if(prev&&Math.abs(prev.top-line.top)<5&&line.left<=prev.right+3&&line.right>=prev.left-3){
      prev.left=Math.min(prev.left,line.left);prev.right=Math.max(prev.right,line.right);
      prev.top=Math.min(prev.top,line.top);prev.bottom=Math.max(prev.bottom,line.bottom);
    }else merged.push({...line});
  }
  return merged;
}
function removeHighlightOutline(){
  for(const el of hlOutlineEls)el.remove();
  hlOutlineEls=[];
}
function showHighlightOutline(id){
  removeHighlightOutline();
  if(!id)return;
  const body=$('readerBody');
  const bodyRect=body?body.getBoundingClientRect():{top:0,bottom:window.innerHeight};
  const head=$('reader')&&$('reader').querySelector('.reader-head');
  const topLimit=head?head.getBoundingClientRect().bottom:0;
  for(const r of highlightLineRects(id)){
    const top=Math.max(r.top-2,topLimit),bottom=Math.min(r.bottom+2,bodyRect.bottom);
    if(bottom-top<6)continue;
    const box=document.createElement('div');
    box.className='hl-active-outline';
    box.style.left=(r.left-3)+'px';box.style.top=top+'px';
    box.style.width=(r.right-r.left+6)+'px';box.style.height=(bottom-top)+'px';
    document.body.appendChild(box);hlOutlineEls.push(box);
  }
}
function hideContextActions(){
  const bar=$('contextActions');
  if(bar){bar.classList.remove('show','mode-verse','mode-selection','mode-highlight','mode-block','colors-open');const ct=bar.querySelector('.ctx-color-toggle');if(ct)ct.setAttribute('aria-expanded','false');bar.querySelectorAll('[data-context-color]').forEach(b=>b.classList.remove('active'))}
  for(const el of verseActionTargets)if(el&&el.classList)el.classList.remove('verse-action-active');
  verseActionTargets=[];
  if(verseActionTarget&&verseActionTarget.classList)verseActionTarget.classList.remove('verse-action-active');
  if(blockActionTarget&&blockActionTarget.classList)blockActionTarget.classList.remove('block-action-active');
  removeHighlightOutline();
  document.querySelectorAll('.hl.context-highlight-active').forEach(el=>el.classList.remove('context-highlight-active'));
  contextActionState=null;verseActionTarget=null;verseActionState=null;blockActionState=null;blockActionTarget=null;contextToolbarRect=null;
}
function clearNativeArticleSelection(){
  try{
    const sel=window.getSelection();
    if(sel&&!sel.isCollapsed&&$('article')&&$('article').contains(sel.anchorNode))sel.removeAllRanges();
  }catch(e){}
}
function dismissRegionSelection(){
  hideContextActions();
  clearNativeArticleSelection();
}
function hideVerseActions(){hideContextActions()}
function hideHighlightToolbar(){hideContextActions()}
function currentArticleSelectionRange(fallback){
  try{
    const sel=window.getSelection();
    if(sel&&sel.rangeCount&&!sel.isCollapsed){
      const live=sel.getRangeAt(0);
      if($('article')&&$('article').contains(live.commonAncestorContainer))return live.cloneRange();
    }
  }catch(e){}
  return fallback;
}
function rangePlacementRect(range,fallback){
  let rects=[];try{rects=[...range.getClientRects()].filter(r=>r.width||r.height)}catch(e){}
  if(!rects.length)return fallback;
  const first=rects[0],last=rects[rects.length-1];
  let left=Infinity,right=-Infinity;
  rects.forEach(r=>{left=Math.min(left,r.left);right=Math.max(right,r.right)});
  return {top:first.top,bottom:last.bottom,left,width:right-left,height:last.height||first.height||24,lineHeight:last.height||first.height||24};
}
function placeSelectionToolbar(bar,rect){
  const w=bar.offsetWidth||180,h=bar.offsetHeight||44;
  const vb=viewportBox();
  const vw=vb.width,vh=vb.height,vx=vb.left,vy=vb.top;
  // Keep one line of space plus enough room for the native selection menu.
  // We cannot read the system menu's position, so reserve its height on the
  // chosen side: whether the system menu opens above or below the selection,
  // our bar then sits beyond it instead of underneath it.
  const line=Math.max(30,Math.min(48,(rect.lineHeight||rect.height||24)*1.3));
  // A one-line gap alone lands inside the native selection menu, so always
  // reserve a full menu height as well. This also covers touch-capable
  // laptops where `(pointer:coarse)` can still report false.
  const nativeMenu=88;
  const clear=line+nativeMenu;
  const minTop=vy+8,maxTop=Math.max(minTop,vy+vh-h-12);
  const above=rect.top-h-clear,below=rect.bottom+clear;
  const roomAbove=rect.top-minTop,roomBelow=maxTop-rect.bottom;
  let top;
  if(above>=minTop)top=above;
  else if(below+h<=maxTop)top=below;
  else top=roomAbove>=roomBelow?Math.max(minTop,above):Math.min(maxTop,below);
  const left=Math.max(vx+8,Math.min(rect.left+rect.width/2-w/2,vx+vw-w-8));
  bar.style.left=left+'px';bar.style.top=top+'px';
}
function showContextActions(state,rect){
  if(!state)return;
  hideContextActions();
  const bar=$('contextActions');if(!bar)return;
  contextActionState=state;
  bar.classList.add('show','mode-'+state.kind);
  if(state.kind==='verse'){
    verseActionState=state.ctx;
    verseActionTargets=verseElementsForContext(state.ctx);
    verseActionTarget=verseActionTargets[0]||state.ctx.el;
    for(const el of verseActionTargets)if(el&&el.classList)el.classList.add('verse-action-active');
  }else if(state.kind==='highlight'){
    showHighlightOutline(state.highlightId);
  }else if(state.kind==='block'){
    blockActionState=state;blockActionTarget=state.el;
    if(blockActionTarget&&blockActionTarget.classList)blockActionTarget.classList.add('block-action-active');
  }
  const activeColor=state.kind==='highlight'?safeHighlightColor(state.color):state.kind==='selection'?getDefaultHighlightColor():'';
  if(activeColor)bar.querySelectorAll('[data-context-color]').forEach(b=>b.classList.toggle('active',String(b.getAttribute('data-context-color')).toLowerCase()===activeColor));
  const infoBtn=bar.querySelector('[data-context-act="info"]');
  if(infoBtn){
    const key=state.kind==='block'?'段落信息':'经文信息';
    infoBtn.setAttribute('data-i18n-title',key);infoBtn.setAttribute('data-i18n-aria-label',key);
    infoBtn.title=t(key);infoBtn.setAttribute('aria-label',t(key));
  }
  if(!rect)rect={left:window.innerWidth/2,top:window.innerHeight/2,bottom:window.innerHeight/2,width:0,height:0};
  if(state.kind==='selection'&&state.range)rect=rangePlacementRect(state.range,rect);
  contextToolbarRect=rect;
  placeSelectionToolbar(bar,rect);
}
function scheduleHighlightToolbar(e){
  if(Date.now()<contextBarGuardUntil)return;
  if(e&&e.target&&e.target.closest&&e.target.closest('#contextActions'))return;
  if(hlToolbarTimer)clearTimeout(hlToolbarTimer);
  const auto=hasDefaultHighlightColor();
  const ended=!!(e&&/^(mouseup|touchend|pointerup|pointercancel)$/.test(String(e.type||'')));
  // While a finger/mouse is still down the range is still growing. Do not
  // auto-colour a partial selection; wait for the gesture to finish.
  if(auto&&selectionGestureActive&&!ended)return;
  hlToolbarTimer=setTimeout(()=>{
    if(Date.now()<contextBarGuardUntil)return;
    const sel=window.getSelection();
    if(!sel||!sel.rangeCount||sel.isCollapsed||!$('article')){
      if(contextActionState&&contextActionState.kind==='selection')hideContextActions();
      return;
    }
    const range=sel.getRangeAt(0);
    if(!$('article').contains(range.commonAncestorContainer)){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    const p=range.commonAncestorContainer.nodeType===1?range.commonAncestorContainer:range.commonAncestorContainer.parentElement;
    if(p&&p.closest&&p.closest('.hl')){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    const content=hlRoot();
    const existing=content?[...content.querySelectorAll('.hl')]:[];
    let overlaps=false;try{overlaps=existing.some(el=>range.intersectsNode(el))}catch(_e){}
    if(overlaps){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    const rect=range.getBoundingClientRect();if(!rect||(!rect.width&&!rect.height)){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    // Once the reader has a default colour, selecting text applies it
    // immediately. The colour icon stays collapsed for changing it later.
    if(hasDefaultHighlightColor()){createHighlightFromRange(range,getDefaultHighlightColor()).catch(()=>{});return}
    showContextActions({kind:'selection',range:range.cloneRange()},rect);
  },ended?200:(auto?1200:80));
}
async function showHighlightActions(el,id){
  if(!el||!id)return;
  let h=null;try{h=await getOne('highlights',id)}catch(e){}
  if(!h)return;
  showContextActions({kind:'highlight',highlightId:String(id),color:safeHighlightColor(h.color)},el.getBoundingClientRect());
}
async function updateHighlightColor(id,color){
  const h=await getOne('highlights',id);if(!h)return;
  h.color=color;await saveHighlight(h);
  document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]').forEach(el=>{el.style.backgroundColor=safeHighlightColor(color)});
}
async function clearHighlight(id){
  const h=await getOne('highlights',id);if(!h)return;
  if(h.noteId&&!(await askConfirm(t('清除颜色'),'清除这个高亮颜色？关联笔记会保留。')))return;
  try{await reqP(tx('highlights','readwrite').delete(id))}catch(e){}
  const spans=[...document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]')];
  for(const span of spans){
    const parent=span.parentNode;if(!parent)continue;
    while(span.firstChild)parent.insertBefore(span.firstChild,span);
    parent.removeChild(span);
  }
  removeNoteMarker(id);
}
async function createHighlightFromRange(range,color){
  if(!currentBook||currentIndex<0)return;
  const d=currentBook.docs[currentIndex];if(!d)return;
  const content=hlRoot();if(!content)return;
  const existing=[...content.querySelectorAll('.hl')];
  try{if(existing.some(el=>range.intersectsNode(el))){say('已有高亮','这个范围已经有高亮。');return}}catch(e){}
  const runs=highlightTextRunsForRange(range);
  if(!runs.length)return;
  const segments=highlightSegmentsFromRuns(runs);
  if(!segments.length)return;
  const first=segments[0],last=segments[segments.length-1];
  const quote=segments.map(s=>s.quote).join(' ').replace(/\s+/g,' ').trim();
  if(!quote)return;
  const h={id:'hl-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid:first.pid,blockIndex:first.blockIndex,startOffset:first.startOffset,endOffset:last.endOffset,quote,color:color||getDefaultHighlightColor(),noteId:null,createdAt:Date.now()};
  if(segments.length>1)h.segments=segments;
  try{await saveHighlight(h)}catch(e){say('保存失败',e&&e.message||String(e));return}
  for(const run of runs)wrapTextRun(run,h.id,h.color);
  hideHighlightToolbar();
  try{window.getSelection().removeAllRanges()}catch(e){}
  return h;
}
async function openAnnotationEditor(highlight,note,draft,extra){
  studyState.tags=await allTags();
  if(!note)note={id:noteIdForNew(),title:String(highlight.quote||'').slice(0,40)||'笔记',text:'',tagIds:[],bookId:highlight.bookId,docId:highlight.docId,seriesKey:highlight.seriesKey||'',mepsDocId:highlight.mepsDocId||'',pid:highlight.pid||'',highlightId:highlight.id,createdAt:Date.now(),updatedAt:Date.now()};
  annotationState={highlight,note,draft:!!draft,extra:extra||null,virtual:!!(extra&&extra.virtual),selectedTags:new Set(Array.isArray(note.tagIds)?note.tagIds:[])};
  $('annotationQuote').textContent=highlight.quote||'';
  $('annotationTitle').value=note.title||'';
  $('annotationText').value=note.text||'';
  editorTagPicker($('annotationTags'),annotationState.selectedTags,ids=>{annotationState.selectedTags=new Set(ids)});
  rememberPanelFocus($('annotationEditor'));$('annotationEditor').classList.add('show');setTimeout(()=>focusSafely($('annotationTitle')),0);
}
async function openHighlightNote(id){
  hideVerseActions();
  const h=await getOne('highlights',id);if(!h)return;
  let note=h.noteId?await getOne('notes',h.noteId):null;
  await openAnnotationEditor(h,note,!note);
}
function closeAnnotationEditor(){const p=$('annotationEditor');p.classList.remove('show');annotationState=null;restorePanelFocus(p)}
function annotationDirty(){
  if(!annotationState)return false;
  const note=annotationState.note||{};
  const title=String($('annotationTitle').value||'').trim();
  const text=String($('annotationText').value||'');
  const tags=[...(annotationState.selectedTags||[])].map(String).sort().join('|');
  const oldTags=(Array.isArray(note.tagIds)?note.tagIds:[]).map(String).sort().join('|');
  return title!==String(note.title||'').trim()||text!==String(note.text||'')||tags!==oldTags;
}
async function closeAnnotationEditorSaving(){
  if(annotationState&&annotationDirty()){try{await saveAnnotation();return}catch(e){}}
  closeAnnotationEditor();
}
async function saveAnnotation(){
  if(!annotationState)return;
  const {highlight,note,selectedTags}=annotationState;
  note.title=String($('annotationTitle').value||'').trim()||String(highlight.quote||'').slice(0,40)||'笔记';
  if(highlight){if(!note.seriesKey)note.seriesKey=highlight.seriesKey||seriesKeyFor(currentBook);if(!note.mepsDocId)note.mepsDocId=highlight.mepsDocId||'';if(!note.pid)note.pid=highlight.pid||'';}
  if(annotationState.extra&&annotationState.extra.data)Object.assign(note,annotationState.extra.data);
  note.text=String($('annotationText').value||'');
  note.tagIds=[...selectedTags];note.updatedAt=Date.now();
  await saveOne('notes',note);
  if(highlight&&!annotationState.virtual&&highlight.noteId!==note.id){highlight.noteId=note.id;await saveHighlight(highlight);addNoteMarker(highlight.id)}
  if(note.kind==='verse')await applyVerseNotesForDoc(note.bookId,note.docId);
  else if(note.kind==='paragraph')await applyBlockNotesForDoc(note.bookId,note.docId);
  closeAnnotationEditor();
}
async function deleteAnnotation(){
  if(!annotationState)return;
  const {highlight,note,draft}=annotationState;
  if(draft){closeAnnotationEditor();return}
  if(!(await askConfirm(t('删除'),'删除这条笔记？高亮会保留。')))return;
  try{await deleteNoteCascade(note.id)}catch(e){}
  removeNoteMarker(highlight.id);removeNoteMarker(note.id);
  closeAnnotationEditor();
}
function closeAnnotationsPanel(){const p=$('annotationsPanel');p.classList.remove('show');restorePanelFocus(p)}
async function openChapterNotes(){
  if(!currentBook||currentIndex<0)return;
  const d=currentBook.docs[currentIndex];if(!d)return;
  const list=await getHighlightsForDoc(currentBook.id,d.id);
  const box=$('annotationsList');box.innerHTML='';
  $('annotationsTitle').textContent=t('本章笔记');
  if(!list.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('本章还没有划线笔记。');box.appendChild(e)}
  else{
    const notes=await Promise.all(list.map(h=>h.noteId?getOne('notes',h.noteId):null));
    const rows=list.map((h,i)=>({h,n:notes[i]})).sort((a,b)=>Number(a.h.blockIndex||0)-Number(b.h.blockIndex||0)||Number(a.h.startOffset||0)-Number(b.h.startOffset||0));
    rows.forEach(({h,n})=>{
      const b=document.createElement('button');b.className='annotation-row';
      b.innerHTML=`<span><span class="annotation-dot" style="background:${safeHighlightColor(h.color)}"></span>${safeText(String(h.quote||'').slice(0,120))}</span><small>${safeText((n&&n.text)||(n&&n.title)||'')}</small>`;
      b.onclick=()=>{closeAnnotationsPanel();const el=$('article').querySelector('.hl[data-hl-id="'+String(h.id).replace(/"/g,'')+'"]');if(el)el.scrollIntoView({block:'center'});else{const blocks=hlBlocks(hlRoot());const block=blocks[Number(h.blockIndex||0)];if(block)block.scrollIntoView({block:'center'})}};
      box.appendChild(b);
    });
  }
  rememberPanelFocus($('annotationsPanel'));$('annotationsPanel').classList.add('show');setTimeout(()=>focusSafely($('annotationsClose')),0);
}
async function setupAnswerFields(bookId,docId){
  const article=$('article');if(!article)return;
  const fields=[...article.querySelectorAll('textarea, input[type="text"]')];
  if(!fields.length)return;
  const doc=currentBook&&currentBook.docs[currentIndex];
  const canonical={seriesKey:seriesKeyFor(currentBook),mepsDocId:String(doc&&doc.mepsId||'')};
  let notes=[];try{notes=await allNotesCached()}catch(e){}
  const map=new Map(notes.filter(n=>n.kind==='answer'&&String(n.bookId)===String(bookId)&&String(n.docId)===String(docId)).map(n=>[String(n.fieldKey),n]));
  // Official answers belong in the publication's answer boxes, not in the
  // Personal Study list. Match them by TextTag and document.
  const official=notes.filter(n=>n.jwlInputField&&(String(n.bookId)===String(bookId)||(n.jwlLocation&&String(n.jwlLocation.DocumentId||'')===String(canonical.mepsDocId))));
  const officialByTag=new Map(official.map(n=>[String(n.jwlTextTag||''),n]));
  fields.forEach((el,idx)=>{
    const key=el.id||el.name||('field-'+idx);
    const pidEl=el.closest&&el.closest('[data-pid]');const pid=pidEl?String(pidEl.getAttribute('data-pid')||''):'';
    const officialNote=officialByTag.get(String(key))||null;
    const saved=officialNote||map.get(String(key));if(saved&&typeof saved.text==='string')el.value=saved.text;
    el.placeholder='';el.removeAttribute('placeholder');el.removeAttribute('title');
    const fieldBox=el.closest&&(el.closest('.gen-field')||el.parentElement);
    if(fieldBox)fieldBox.querySelectorAll('label').forEach(l=>{l.style.display='none'});
    // Keep the answer box close to the question or prompt above it. The
    // previous block often carries the publication's normal bottom margin.
    const prompt=fieldBox&&fieldBox.previousElementSibling;
    if(prompt&&!prompt.querySelector('textarea,input,select')&&String(prompt.textContent||'').trim())prompt.classList.add('answer-prompt');
    const grow=()=>{
      if(el.tagName!=='TEXTAREA')return;
      el.rows=1;
      el.style.minHeight='0';
      el.style.height='auto';
      const cs=getComputedStyle(el);
      const border=(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0);
      const line=(parseFloat(cs.lineHeight)||0)||(parseFloat(cs.fontSize)||16)*1.4;
      const pad=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0);
      // Start at exactly one line; grow to fit the saved or typed answer.
      const base=Math.ceil(line+pad+border);
      el.style.height=Math.max(base,Math.ceil(Number(el.scrollHeight||0)+border))+'px';
      el.style.minHeight=base+'px';
      el.style.overflowY='hidden';
    };
    grow();requestAnimationFrame(grow);setTimeout(grow,300);
    let timer=null;
    el.addEventListener('input',()=>{
      grow();clearTimeout(timer);
      timer=setTimeout(async()=>{
        try{
          if(officialNote){officialNote.text=el.value;officialNote.updatedAt=Date.now();await saveOne('notes',officialNote)}
          else await saveOne('notes',{id:'answer:'+bookId+':'+docId+':'+key,kind:'answer',bookId:String(bookId),docId:String(docId),seriesKey:canonical.seriesKey,mepsDocId:canonical.mepsDocId,pid,fieldKey:String(key),text:el.value,updatedAt:Date.now()})
        }catch(e){}
      },400);
    });
  });
}
