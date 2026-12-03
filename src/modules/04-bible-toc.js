// Bible table of contents: book/chapter numbers, labels and TOC rendering.
let bibleTocBook=0;
function bibleTocBookNumbers(){
  if(!currentBook)return [];
  const nums=new Set();
  const names=(currentBook.bibleData&&currentBook.bibleData.bookNames)||{};
  for(const k of Object.keys(names)){const n=Number(k);if(n>=1&&n<=66)nums.add(n)}
  const info=(currentBook.bibleStructure&&currentBook.bibleStructure.books)||[];
  info.forEach(b=>{const n=Number(b&&b.num);if(n>=1&&n<=66)nums.add(n)});
  const data=currentBook.bibleData||{};
  const keys=new Set([...Object.keys(data.chapterIndex||{}),...Object.keys(data.chapters||{})]);
  for(const k of keys){const n=Number(String(k).split(':')[0]);if(n>=1&&n<=66)nums.add(n)}
  if(!nums.size)for(let n=1;n<=66;n++)nums.add(n);
  return [...nums].sort((a,b)=>a-b);
}
function bibleTocBookName(bookNum){
  const names=(currentBook&&currentBook.bibleData&&currentBook.bibleData.bookNames)||{};
  if(names[bookNum])return names[bookNum];
  const info=((currentBook&&currentBook.bibleStructure&&currentBook.bibleStructure.books)||[]).find(b=>Number(b&&b.num)===Number(bookNum));
  return (info&&info.name)||chineseBibleBookName(currentBook&&currentBook.bibleData||{},bookNum);
}
function bibleTocChapters(bookNum){
  const data=(currentBook&&currentBook.bibleData)||{};
  const chapters=new Set();
  const keys=new Set([...Object.keys(data.chapterIndex||{}),...Object.keys(data.chapters||{})]);
  for(const k of keys){
    const p=String(k).split(':');
    if(Number(p[0])===Number(bookNum)&&Number(p[1])>0)chapters.add(Number(p[1]));
  }
  if(chapters.size)return [...chapters].sort((a,b)=>a-b);
  const max=Math.max(1,bibleChapterMax(bookNum)),list=[];
  for(let ch=1;ch<=max;ch++)list.push(ch);
  return list;
}
function bibleTocContext(){
  if(!currentBook||!(currentBook.bibleData||currentBook.bibleStructure))return null;
  const doc=currentBook.docs&&currentBook.docs[currentIndex];
  const m=/^bible-(\d+)-(\d+)$/.exec(String(doc&&doc.id||''));
  if(m)return {book:Number(m[1]),chapter:Number(m[2])};
  // Book introductions and outlines keep their book number on the document.
  const bn=Number(doc&&doc.chapterNumber||0);
  if(bn>=1&&bn<=66)return {book:bn,chapter:0};
  return {book:0,chapter:0};
}
function bibleTocItem(container,label,{active=false,onclick=null,className=''}={}){
  const el=document.createElement(className==='group'?'div':'button');
  el.className='tocitem'+(className?' '+className:'')+(active?' active':'');
  if(el.tagName==='BUTTON')el.type='button';
  el.textContent=label;
  if(onclick)el.onclick=onclick;
  container.appendChild(el);
  return el;
}
function renderBibleToc(container,ctx){
  container.innerHTML='';
  const numbers=bibleTocBookNumbers();
  if(!ctx)ctx={book:0,chapter:0};
  const level=bibleTocBook===0||!numbers.includes(bibleTocBook)?'books':'chapters';
  if(level==='books'){
    const head=document.createElement('div');head.className='toc-level-head';
    const title=document.createElement('strong');title.className='toc-level-title';title.textContent=t('全部经卷');head.appendChild(title);
    container.appendChild(head);
    const addGroup=(label,list)=>{
      if(!list.length)return;
      bibleTocItem(container,label,{className:'group'});
      list.forEach(bn=>bibleTocItem(container,bibleTocBookName(bn),{active:Number(ctx.book)===bn,className:'toc-book-link',onclick:()=>{bibleTocBook=bn;buildToc({keepLevel:true})}}));
    };
    addGroup(t('希伯来语及阿拉米语经卷'),numbers.filter(n=>n<=39));
    addGroup(t('希腊语经卷'),numbers.filter(n=>n>39));
    return;
  }
  const bn=Number(bibleTocBook),chapters=bibleTocChapters(bn),info=((currentBook.bibleStructure&&currentBook.bibleStructure.books)||[]).find(x=>Number(x.num)===bn)||null;
  const head=document.createElement('div');head.className='toc-level-head';
  const back=document.createElement('button');back.type='button';back.className='toc-level-back';back.textContent='‹ '+t('全部经卷');
  back.onclick=()=>{bibleTocBook=0;buildToc({keepLevel:true})};
  const title=document.createElement('strong');title.className='toc-level-title';title.textContent=bibleTocBookName(bn);
  head.append(back,title);container.appendChild(head);
  if(info&&info.introDocId)bibleTocItem(container,t('本书简介'),{className:'toc-book-link',onclick:()=>{const b=currentBook;$('drawer').style.display='none';openDocInBook(b,info.introDocId,'',readerSessionTab||readerOriginSection||primarySection||'bible')}});
  if(info&&info.outlineDocId)bibleTocItem(container,t('内容大纲'),{className:'toc-book-link',onclick:()=>{const b=currentBook;$('drawer').style.display='none';openDocInBook(b,info.outlineDocId,'',readerSessionTab||readerOriginSection||primarySection||'bible')}});
  const grid=document.createElement('div');grid.className='toc-chapter-grid';
  chapters.forEach(ch=>{
    const b=document.createElement('button');b.type='button';b.className='toc-chapter-btn'+(Number(ctx.book)===bn&&Number(ctx.chapter)===ch?' active':'');b.textContent=ch;
    b.onclick=()=>{const id=currentBook.id,origin=readerSessionTab||readerOriginSection||primarySection||'bible';$('drawer').style.display='none';openBibleChapterReader(id,bn,ch,0,origin)};
    grid.appendChild(b);
  });
  container.appendChild(grid);
}
function buildToc(opts={}){
  const box=$('tocList'),desktop=$('desktopTocList');box.innerHTML='';if(desktop)desktop.innerHTML='';
  const bibleCtx=currentBook?bibleTocContext():null;
  if(bibleCtx){
    if(!opts.keepLevel)bibleTocBook=bibleCtx.book||0;
    renderBibleToc(box,bibleCtx);
    if(desktop)renderBibleToc(desktop,bibleCtx);
    return;
  }
  (currentBook.toc||[]).forEach(item=>{
    const el=document.createElement('div');
    el.className='tocitem '+(item.group?'group':'')+(!item.group&&normId(item.docId)===normId(currentBook.docs[currentIndex]?.id)?' active':'');
    el.style.paddingLeft=(10+(item.depth||0)*16)+'px';el.textContent=item.title;
    const activate=()=>{
      if(!item.group){const ix=currentBook.docs.findIndex(d=>d.id===item.docId);if(ix>=0){pushReaderHistory(historyTab());if(ix!==currentIndex)pushReaderUpToc();currentIndex=ix;showDoc();buildToc();$('drawer').style.display='none'}}
    };
    if(!item.group)el.onclick=activate;
    box.appendChild(el);
    if(desktop){const copy=el.cloneNode(true);copy.onclick=el.onclick;desktop.appendChild(copy)}
  });
}
