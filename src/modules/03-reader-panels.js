// Footnote/concordance markers, footnote bodies and the reader heading.
function readerKind(book){const p=categoryPath(book);if(book?.bibleData||book?.hasBible||p[0]==='bible')return 'bible';if(p[0]==='magazines')return 'magazine';if(p[0]==='meetings')return 'meeting';if(p[0]==='daily')return 'daily';if(p[0]==='brochures')return 'brochure';if(p[0]==='books')return 'book';return 'general'}
function markerTextNode(el){
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let node=null;
  while((node=walker.nextNode())){
    if(String(node.nodeValue||'').trim())return node;
  }
  return null;
}
function applyBibleCrossRefMarkers(root,book){
  if(!root||!book||!book.bibleData)return;
  const data=book.bibleData;
  root.querySelectorAll('.m[data-mid]').forEach(el=>{
    el.querySelectorAll('.tt').forEach(n=>n.remove());el.removeAttribute('style');
    const v=el.closest('.v');const ctx=v?verseContext(v):null;
    const bookNum=ctx?ctx.bookNum:0,mid=String(el.getAttribute('data-mid')||'');
    if(bookNum&&((data.blockRefs||{})[`${bookNum}:${mid}`]||[]).length){el.classList.add('xref-marker');el.title=t('相关经文')}
  });
  root.querySelectorAll('.v').forEach(v=>{const ctx=verseContext(v);if(ctx&&((data.crossRefs||{})[ctx.key]||[]).length)v.querySelectorAll('.cl').forEach(el=>el.classList.add('verse-xref'))});
}
function applyFootnoteMarkers(root){
  if(!root)return;
  // Footnotes in JWPUB are lettered a/b/c. Use only monochrome text symbols:
  // glyphs such as U+2733 or U+271D can be rendered as coloured emoji on iOS
  // and Android, which is why some markers looked like green/purple boxes.
  // Numbering restarts for each verse so the symbols follow the inline order.
  const symbols=['*','†','‡','§','‖','¶','#'];
  const groups=new Map();
  root.querySelectorAll('.fn[data-fnid]').forEach(el=>{
    el.querySelectorAll('.tt').forEach(n=>n.remove());el.removeAttribute('style');
    const groupEl=el.closest('.v,.bible-verse')||root;
    const groupKey=groupEl.id||groupEl.getAttribute&&groupEl.getAttribute('data-bible-verse')||'root';
    let group=groups.get(groupKey);
    if(!group){group={byId:new Map(),next:0};groups.set(groupKey,group)}
    const id=String(el.getAttribute('data-fnid')||'');
    let sym=group.byId.get(id);
    if(!sym){sym=symbols[group.next%symbols.length];group.next++;group.byId.set(id,sym)}
    const node=markerTextNode(el);
    if(node)node.nodeValue=node.nodeValue.replace(/^(\s*)\S/, (m,ws)=>ws+sym);
    else el.insertBefore(document.createTextNode(sym),el.firstChild);
    el.dataset.fnSymbol=sym;el.title=t('脚注');
  });
}
function footnoteTarget(root,id){
  if(!root)return null;
  let nodes=[];try{nodes=[...root.querySelectorAll('[data-fnid="'+CSS.escape(String(id))+'"]')]}catch(e){}
  return nodes.find(el=>!el.classList.contains('fn'))||null;
}
function footnoteBodyHtml(target){
  if(!target)return '';
  const clone=target.cloneNode(true);
  clone.querySelectorAll('.fn-symbol,.tt').forEach(n=>n.remove());
  return clone.innerHTML;
}
async function showFootnote(el){
  const id=String(el&&el.getAttribute('data-fnid')||'');
  if(!id)return;
  const scope=el.closest('.publication-content')||$('article');
  let target=footnoteTarget(scope,id);
  // A footnote marker inside a link preview may point back to the article's
  // footnote block outside the popover.
  if(!target&&scope!==$('article'))target=footnoteTarget($('article'),id);
  if(!target){say(t('脚注'),t('没有找到对应的脚注正文。'));return}
  const symbol=String(el.dataset&&el.dataset.fnSymbol||'*');
  const html=`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(symbol+' '+t('脚注'))}</p>${footnoteBodyHtml(target)}</div>`;
  await showLinkPopover(t('脚注'),html,currentBook,el);
}
function setReaderHeading(d){
  const box=$('readerTitle');if(!box)return;
  const pub=String(currentBook&&(currentBook.displayTitle||currentBook.title)||'').trim();
  const doc=String(d&&d.title||'').trim();
  box.textContent='';
  const docEl=document.createElement('span');docEl.className='reader-title-doc';docEl.textContent=doc||pub||t('出版物');
  if(pub&&doc&&pub!==doc){
    const pubEl=document.createElement('span');pubEl.className='reader-title-book';pubEl.textContent=pub;
    box.append(pubEl,docEl);
  }else box.appendChild(docEl);
  box.title=[pub,doc].filter(Boolean).join(' · ');
}
