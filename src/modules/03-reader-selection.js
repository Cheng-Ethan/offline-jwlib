// Turning a tap into a verse or paragraph: point geometry, region lookup and
// the small action bars. No link routing.
function verseLocationForId(data,id){
  if(!data||!data.chapters)return null;
  for(const [key,ch] of Object.entries(data.chapters)){
    const first=Number(ch.firstVerseId),last=Number(ch.lastVerseId);
    if(id>=first&&id<=last){const p=key.split(':'),label=Number(String(data.verseRows?.[data.verseIndex?.[id]]?.label||'').trim());return {b:Number(p[0]),c:Number(p[1]),v:label||(id-Number(ch.firstNumberedVerseId||first)+1)}}
  }
  return null;
}
function verseContext(el){
  if(!el||!currentBook||currentIndex<0)return null;
  const d=currentBook.docs[currentIndex];if(!d)return null;
  const data=currentBook.bibleData||{};
  const docMatch=String(d.id||'').match(/^bible-(\d+)-(\d+)$/);
  let bookNum=docMatch?Number(docMatch[1]):Number(d.chapterNumber||0),chapter=docMatch?Number(docMatch[2]):0,verseNum=0;
  const vm=String(el.id||'').match(/^v(\d+)-(\d+)-(\d+)/);
  if(vm){bookNum=Number(vm[1]);chapter=Number(vm[2]);verseNum=Number(vm[3])}
  else{
    const id=Number(el.getAttribute('data-bible-verse')||0);
    if(id){const loc=verseLocationForId(data,id);if(loc){bookNum=loc.b;chapter=loc.c;verseNum=loc.v}}
  }
  if(!bookNum||!chapter||!verseNum)return null;
  const ri=data.verseIndex?.[Number(el.getAttribute('data-bible-verse')||0)],row=ri===undefined?null:data.verseRows?.[ri];
  const label=String(verseNum);
  return {el,d,data,bookNum,chapter,verseNum,label,key:`${bookNum}:${chapter}:${verseNum}`};
}
function verseNodeMatchesContext(node,ctx){
  if(!node||!ctx)return false;
  const wanted=`${ctx.bookNum}:${ctx.chapter}:${ctx.verseNum}`;
  const raw=node.getAttribute&&node.getAttribute('data-bible-verse');
  if(raw&&(node.classList&&node.classList.contains('bible-verse'))){
    const loc=verseLocationForId(ctx.data,Number(raw));
    return !!loc&&`${loc.b}:${loc.c}:${loc.v}`===wanted;
  }
  const m=String(node.id||'').match(/^v(\d+)-(\d+)-(\d+)(?:[^\d]|$)/);
  if(m)return `${Number(m[1])}:${Number(m[2])}:${Number(m[3])}`===wanted;
  if(raw){
    const loc=verseLocationForId(ctx.data,Number(raw));
    return !!loc&&`${loc.b}:${loc.c}:${loc.v}`===wanted;
  }
  return false;
}
// A verse can be split into several .v spans (poetry, line-by-line layout).
// Selecting any line must mark and read the whole verse, not that line alone.
function verseElementsForContext(ctx){
  const fallback=ctx&&ctx.el?[ctx.el]:[];
  if(!ctx)return fallback;
  const scope=ctx.el&&ctx.el.closest?ctx.el.closest('.publication-content')||hlRoot()||$('article'):hlRoot()||$('article');
  if(!scope)return fallback;
  const out=[];
  scope.querySelectorAll('.v,.bible-verse').forEach(node=>{if(verseNodeMatchesContext(node,ctx))out.push(node)});
  return out.length?out:fallback;
}
function showVerseActions(el,rect){
  const region=el&&el.closest?el.closest('.bible-verse,.v')||el:el;
  const ctx=verseContext(region);if(!ctx)return;
  showContextActions({kind:'verse',ctx},rect||region.getBoundingClientRect());
}
function blockActionCandidate(target){
  const el=target&&target.nodeType===1?target:(target&&target.parentElement);
  if(!el||!el.closest)return null;
  if(el.closest('a,button,input,textarea,select,.hl,.hl-note-mark,.fn,.m[data-mid]'))return null;
  const block=el.closest('p,li,blockquote,h1,h2,h3,h4,[data-pid]');
  if(!block||!hlRoot().contains(block))return null;
  if(block.closest('.v,.bible-verse'))return null;
  if(block.matches('[data-pid],li,blockquote')&&block.querySelector('p,li,blockquote,[data-pid]'))return null;
  if(!visibleText(block).trim())return null;
  return block;
}
function pointInsideRect(x,y,rect,pad){
  if(!rect)return false;
  const p=Number.isFinite(pad)?pad:1;
  return x>=rect.left-p&&x<=rect.right+p&&y>=rect.top-p&&y<=rect.bottom+p;
}
function caretRangeAtPoint(x,y){
  try{
    if(document.caretRangeFromPoint)return document.caretRangeFromPoint(x,y);
    if(document.caretPositionFromPoint){
      const pos=document.caretPositionFromPoint(x,y);
      if(pos&&pos.offsetNode){const range=document.createRange();range.setStart(pos.offsetNode,pos.offset);range.collapse(true);return range}
    }
  }catch(e){}
  return null;
}
function elementFromNode(node){return node&&(node.nodeType===1?node:node.parentElement)||null}
function nearestVerseIn(host,y){
  let best=null,bestDistance=Infinity;
  for(const verse of host.querySelectorAll('.v,.bible-verse')){
    for(const rect of verse.getClientRects()){
      if(!rect.width&&!rect.height)continue;
      const distance=y<rect.top?rect.top-y:(y>rect.bottom?y-rect.bottom:0);
      if(distance<bestDistance){bestDistance=distance;best=verse}
    }
  }
  return best;
}
function verseAtPoint(x,y){
  const range=caretRangeAtPoint(x,y);
  const el=elementFromNode(range&&range.startContainer);
  const verse=el&&el.closest?el.closest('.v,.bible-verse'):null;
  if(verse&&verseContext(verse)){
    const host=verse.closest('p,li,blockquote,.bible-verse')||verse;
    // The caret can sit on a verse while the finger is in the blank part of
    // its line; accept the verse as long as the tap is inside its block box.
    if(pointInsideRect(x,y,host.getBoundingClientRect(),3))return verse;
  }
  const host=el&&el.closest?el.closest('p,li,blockquote,.bible-verse'):null;
  if(host&&pointInsideRect(x,y,host.getBoundingClientRect(),3)){
    const near=nearestVerseIn(host,y);
    if(near&&verseContext(near))return near;
  }
  return null;
}
function blockAtPoint(x,y){
  const range=caretRangeAtPoint(x,y);
  const el=elementFromNode(range&&range.startContainer);
  if(!el||!el.closest)return null;
  const verse=el.closest('.v,.bible-verse');
  if(verse&&verseContext(verse))return null;
  const block=el.closest('p,li,blockquote,h1,h2,h3,h4,[data-pid]');
  if(!block||!hlRoot().contains(block))return null;
  if(!pointInsideRect(x,y,block.getBoundingClientRect(),3))return null;
  if(block.closest('a,.hl,.hl-note-mark,.fn,.m[data-mid],.vl'))return null;
  if(!visibleText(block).trim())return null;
  if(block.matches('[data-pid],li,blockquote')&&block.querySelector('p,li,blockquote,[data-pid]'))return null;
  return block;
}
function regionAtPoint(e){
  const x=Number(e.clientX),y=Number(e.clientY);
  if(Number.isFinite(x)&&Number.isFinite(y)&&(x||y)){
    const verse=verseAtPoint(x,y);
    if(verse)return {kind:'verse',el:verse};
    const block=blockAtPoint(x,y);
    return block?{kind:'block',el:block}:null;
  }
  const verse=e.target&&e.target.closest?e.target.closest('.bible-verse,.v'):null;
  if(verse&&verseContext(verse))return {kind:'verse',el:verse};
  const block=blockActionCandidate(e.target);
  return block?{kind:'block',el:block}:null;
}
function pointLineRect(x,y,fallback){
  try{
    let range=null;
    if(document.caretRangeFromPoint)range=document.caretRangeFromPoint(x,y);
    else if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);if(p){range=document.createRange();range.setStart(p.offsetNode,p.offset);range.collapse(true)}}
    if(range){
      const rects=[...range.getClientRects()].filter(r=>r.width||r.height);
      const r=rects[0]||range.getBoundingClientRect();
      if(r&&(r.width||r.height))return {top:r.top,bottom:r.bottom,left:r.left,width:r.width,height:r.height,lineHeight:r.height||24};
    }
  }catch(e){}
  return fallback;
}
function showBlockActions(el,rect){
  if(!el)return;
  const fallback=el.getBoundingClientRect();
  showContextActions({kind:'block',el},rect||{top:fallback.top,bottom:Math.min(fallback.bottom,fallback.top+32),left:fallback.left,width:fallback.width,height:Math.min(fallback.height,32),lineHeight:24});
}
function blockText(block){
  try{
    const clone=block.cloneNode(true);
    clone.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,.hl-note-mark').forEach(n=>n.remove());
    return String(clone.innerText||clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
  }catch(e){return visibleText(block).replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim()}
}
function plainTextFromHtml(html){
  try{
    const d=document.createElement('div');d.innerHTML=String(html||'');
    d.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
    return String(d.innerText||d.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
  }catch(e){return stripHtmlText(html)}
}
