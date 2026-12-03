// Link previews: local Bible ranges, publication extract previews and the
// language hint used when an exact match is not available.
async function localBibleRange(range,state){
  if(!range)return null;
  state=state||{loaded:new Map(),metas:null};
  const tryBook=async b=>{
    if(!b||!b.bibleData)return null;
    try{const r=await bibleRangeHtml(b,range);if(r.html)return {book:b,html:r.html}}catch(e){}
    return null;
  };
  const currentHit=await tryBook(currentBook);
  if(currentHit)return currentHit;
  if(!state.metas){
    const saved=currentBibleId||(()=>{try{return localStorage.getItem('offlineLibraryBibleId')}catch(e){return ''}})();
    state.metas=orderedBibles(await allBooks());
    state.metas.sort((a,b)=>{
      const rank=x=>String(x.id)===String(saved)?0:(currentBook&&Number(x.lang)===Number(currentBook.lang)?1:2);
      return rank(a)-rank(b);
    });
  }
  for(const m of state.metas){
    if(currentBook&&String(m.id)===String(currentBook.id))continue;
    const key=String(m.id);
    let full=state.loaded.get(key);
    if(full===undefined){full=await loadBook(m.id);state.loaded.set(key,full)}
    const hit=await tryBook(full);
    if(hit)return hit;
  }
  return null;
}
function publicationPreviewBlocks(root,from,to){
  if(!root||to<=from)return [];
  const inRange=el=>{
    const pid=Number(el.getAttribute&&el.getAttribute('data-pid'));
    return Number.isFinite(pid)&&pid>=from&&pid<=to;
  };
  return [...root.querySelectorAll('[data-pid]')].filter(inRange).filter(el=>{
    const parent=el.parentElement&&el.parentElement.closest('[data-pid]');
    return !(parent&&inRange(parent));
  });
}
function publicationPreviewHtml(raw,paragraph,lastParagraph){
  const box=document.createElement('div');box.innerHTML=String(raw||'');
  let target=null;
  const p=Number(paragraph)||0,last=Math.max(p,Number(lastParagraph)||p);
  if(p){
    try{target=box.querySelector('[data-pid="'+p+'"],[data-pnum="'+p+'"],[id="p'+p+'"],[id="par'+p+'"]')}catch(e){}
  }
  if(!target)target=[...box.querySelectorAll('p,li,blockquote,h1,h2,h3,h4')].find(el=>visibleText(el).trim())||null;
  if(!target)target=[...box.querySelectorAll('[data-pid]')].find(el=>visibleText(el).trim())||null;
  if(!target)return '';
  if(target.matches&&target.matches('[data-pid]')){
    const blocks=[...target.querySelectorAll('p,li,blockquote')];
    if(blocks.length===1)target=blocks[0];
  }
  // A paragraph inside a box is only half the box. Preview the whole box so
  // its title, frame and supporting paragraphs do not turn into bare text.
  const boxed=target.closest&&target.closest('.boxSupplement,.blockTeach');
  let clone=null;
  if(boxed&&box.contains(boxed))clone=boxed.cloneNode(true);
  if(!clone&&last>p){
    const blocks=publicationPreviewBlocks(box,p,last);
    if(blocks.length>1){clone=document.createElement('div');blocks.forEach(el=>clone.appendChild(el.cloneNode(true)))}
  }
  if(!clone)clone=target.cloneNode(true);
  // An article preview is a compact excerpt: remove media and marker glyphs.
  clone.querySelectorAll('script,style,img,picture,video,audio,figure,iframe,object,embed,.fn,.m,.vl,.cl,.tt,rt,rp').forEach(n=>n.remove());
  // Keep the publication's own class names so boxes, subheadings, italics and
  // scripture/cross-reference links keep their typography in the excerpt.
  // Inline colours and duplicate ids still belong to the article itself.
  [clone,...clone.querySelectorAll('*')].forEach(n=>{n.removeAttribute('style');n.removeAttribute('id')});
  if(visibleText(clone).length>800){
    let total=0;
    for(const child of [...clone.children]){
      const length=visibleText(child).length;
      if(total+length>800){child.remove();continue}
      total+=length;
    }
  }
  let html='';
  try{html=cleanHtml(clone.outerHTML,{}).body||''}catch(e){html=''}
  if(!html)return '';
  const probe=document.createElement('div');probe.innerHTML=html;
  return visibleText(probe).trim()?html:'';
}
const publicationLangCache=new Map();
async function publicationBookLang(bookId){
  const key=String(bookId);
  if(publicationLangCache.has(key))return publicationLangCache.get(key);
  let lang='';
  try{const meta=await getBookMeta(bookId);lang=String(meta&&meta.lang!==undefined?meta.lang:'')}catch(e){}
  publicationLangCache.set(key,lang);
  return lang;
}
function uiContentLangHint(){
  // Only the indexes that are unambiguous in this build; other UI languages
  // fall back to the current publication's language.
  const map={en:0,zh:279,ja:7};
  return map[uiLang]===undefined?null:map[uiLang];
}
async function preferredPublicationHit(hits){
  if(!hits||!hits.length)return null;
  const currentLang=currentBook&&currentBook.lang!==undefined?String(currentBook.lang):'';
  const uiHint=uiContentLangHint();
  let best=hits[0],bestScore=-Infinity;
  for(const hit of hits){
    const lang=await publicationBookLang(hit.bookId);
    let score=0;
    if(currentBook&&String(hit.bookId)===String(currentBook.id))score+=100;
    if(currentLang&&lang===currentLang)score+=40;
    if(contentLangFilter!=='all'&&lang===String(contentLangFilter))score+=20;
    if(uiHint!==null&&lang===String(uiHint))score+=10;
    if(score>bestScore){bestScore=score;best=hit}
  }
  return best;
}
async function publicationLinkPreview(href){
  const pub=parsePublicationLink(href);if(!pub)return null;
  for(const target of (pub.targets&&pub.targets.length?pub.targets:[pub])){
    const hits=await findDocsByMeps(target.docId);if(!hits.length)continue;
    const hit=await preferredPublicationHit(hits);if(!hit)continue;
    const doc=await getBookDoc(hit.bookId,hit.docId);if(!doc)continue;
    const docMeta=await getBookMeta(hit.bookId)||{};
    const docAux=await getBookAux(hit.bookId,docMeta.gen)||{};
    const docHtml=await ensureDocHtml({...docMeta,...docAux},doc);
    const html=publicationPreviewHtml(docHtml,target.paragraph,target.lastParagraph);
    if(html)return {label:doc.title||'',html,text:plainTextFromHtml(html).slice(0,500)};
  }
  return null;
}
function linkLabelText(a,fallback){
  try{
    const clone=a&&a.cloneNode?a.cloneNode(true):null;
    if(clone){
      clone.querySelectorAll('rt,rp,.tt').forEach(n=>n.remove());
      const text=String(clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
      if(text)return text;
    }
  }catch(e){}
  return String(fallback||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
}
async function publicationLinkSection(a,bibleState){
  const href=String(a&&a.dataset&&a.dataset.jwlink||'');
  if(!href)return null;
  const fallback=linkLabelText(a,t('相关链接'))||t('相关链接');
  const bible=parseBibleLink(href);
  if(bible){
    const range={book:bible.book,chapter:bible.chapter,verse:bible.verse,endChapter:bible.endChapter,endVerse:bible.endVerse};
    const found=await localBibleRange(range,bibleState);
    const labelData=found?found.book.bibleData:null;
    const label=labelData?bibleRangeTitle(labelData,range):`${bible.book}:${bible.chapter}:${bible.verse}`;
    return {label:t('相关经文'),html:`<div class="verse-ref-target"><p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(label)}</a></p>${found?found.html:'<p class="xref-empty">'+t('本地没有对应经文正文')+'</p>'}</div>`};
  }
  const preview=await publicationLinkPreview(href);
  if(preview){
    // The link name is plain text; pinyin belongs only in the excerpt body and
    // must follow the pronunciation toggle.
    const linkName=plainTextFromHtml(preview.label||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim()||fallback;
    return {label:t('相关链接'),html:`<div class="verse-ref-target"><p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(linkName)}</a></p><div class="linked-article-preview">${preview.html}</div></div>`};
  }
  return {label:t('相关链接'),html:`<p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(fallback)}</a></p>`};
}
