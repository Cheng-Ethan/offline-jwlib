// Highlights and notes: wrapping ranges, gutter markers and cross-language
// note application. State that search and the toolbar share is declared here.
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
    let pos=0,current=null;
    for(const node of visibleTextNodes(block)){
      const run=group.runs.get(node);
      if(run){
        const start=pos+run.start,end=pos+run.end;
        // The selection may cross text that is already highlighted. Keep those
        // unhighlighted islands as separate segments so reloading the document
        // never re-paints the existing highlight as part of the new one.
        if(current&&current.endOffset===start){current.endOffset=end;current.quote+=run.text}
        else{
          if(current)segments.push(current);
          current={pid:group.pid,blockIndex:group.blockIndex,startOffset:start,endOffset:end,quote:run.text};
        }
      }
      pos+=node.data.length;
    }
    if(current)segments.push(current);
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
