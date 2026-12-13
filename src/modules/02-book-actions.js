// Library cards, covers and per-book action/share/export menus.
let bookMenuOpenedAt=0,langMenuOpenedAt=0;
function closeBookActions(){const m=document.getElementById('bookActionMenu');if(m)m.remove()}
function positionBookMenu(menu,anchor){
  const rect=anchor.getBoundingClientRect();
  const w=Math.min(220,menu.offsetWidth||180);
  let left=Math.max(8,Math.min(rect.right-w,window.innerWidth-w-8));
  let top=rect.bottom+6;
  if(top+240>window.innerHeight)top=Math.max(8,rect.top-246);
  menu.style.left=left+'px';menu.style.top=top+'px';clampToViewport(menu);
}
function openBookActions(book,anchor){
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const add=(label,fn,cls,icon)=>{const b=document.createElement('button');b.className='book-action '+(cls||'');b.innerHTML=svgIcon(icon||'right',18)+'<span></span>';b.lastChild.textContent=label;b.onclick=e=>{e.stopPropagation();closeBookActions();fn()};menu.appendChild(b)};
  add(book.favorite?t('取消收藏'):t('收藏该出版物'),async()=>{const meta=await getBookMeta(book.id);if(!meta)return;meta.favorite=!meta.favorite;await saveBookMeta(meta);renderSection()},'',book.favorite?'starOn':'star');
  add(t('移动分类'),()=>openCategoryPicker(book,anchor),'','folder');
  add(t('重新导入'),()=>updatePublication(book),'','download');
  if(book.indexingError&&book.hasSource&&!book.indexing)add(t('重新整理'),()=>reindexPublication(book),'','refresh');
  add(t('分享'),()=>openShareMenu(book,anchor),'','upload');
  add(t('删除'),async()=>{if(!(await askConfirm(t('删除'),`确定删除《${book.displayTitle||book.title}》及其关联笔记、书签和阅读记录吗？`)))return;await deletePublication(book);renderSection()},'delete','trash');
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}
function openShareMenu(book,anchor){
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const add=(label,fn,icon)=>{const b=document.createElement('button');b.className='book-action';b.innerHTML=svgIcon(icon||'right',18)+'<span></span>';b.lastChild.textContent=label;b.onclick=e=>{e.stopPropagation();closeBookActions();fn()};menu.appendChild(b)};
  if(book.hasSource){
    add(t('导出 / 分享原始 JWPUB…'),()=>openExportMenu(book,anchor),'download');
    if(!lockEnabled())add(t('删除原始包（释放空间）'),()=>removeBookSource(book),'trash');
  }else if(book.derived){
    const tip=document.createElement('div');tip.className='book-action-title';tip.textContent=t('这本《检索手册》是离线重建版，导入时没有保留原始 JWPUB。应用不会重建 JWPUB：官方应用会校验文件哈希和数据库结构。如需分享，请选择官方原始文件补充原始包。');menu.appendChild(tip);
    add(t('补充原始包…'),()=>supplementBookSource(book),'upload');
  }else add(t('重新导入以启用分享…'),()=>promptReimportForShare(book),'upload');
  add(t('返回'),()=>openBookActions(book,anchor),'left');
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}
async function supplementBookSource(book){
  const files=await pickLocalFiles({multiple:false,kind:'pub'});
  const f=files[0];if(!f)return;
  try{
    say(t('正在检查文件'),t('正在读取出版物信息…'),true);await tick();
    let info=await readJwpubManifestIdentity(f);
    if(!info)info=await readJwpubIdentity(f);
    if(!samePublicationIdentity(book,info))throw new Error(t('这不是同一本出版物，无法补充原始包。'));
    await saveBookSource(book.id,{file:f,name:f.name,size:f.size});
    const meta=await getBookMeta(book.id);
    if(meta){meta.derived=false;await saveBookMeta(meta)}
    say(t('补充原始包'),t('已补充原始包，现在可以导出分享。'));
    try{renderSection()}catch(e){}
  }catch(err){say(t('补充原始包失败'),err.message||String(err))}
}
// A failed parse keeps the saved package, so retrying must not ask the user to
// pick the file again. Re-enqueue the book as a parse-only item.
async function reindexPublication(book){
  try{
    const meta=await getBookMeta(book.id);
    if(!meta)return;
    if(!meta.hasSource){say(t('重新整理失败'),t('这本出版物没有已保存的原始包，请重新导入。'));return}
    if(meta.indexing){say(t('重新整理'),t('这本出版物正在整理，请稍候。'));return}
    meta.indexing=true;meta.indexingError='';meta.indexingAttempts=0;meta.indexingStartedAt=Date.now();
    await saveBookMeta(meta);
    try{
      await enqueueImportBook({
        bookId:meta.id,
        title:meta.displayTitle||meta.title||'',
        needsSource:true,
        sourceBacked:true,
        size:Number(meta.sourceSize||0),
        // A fresh generation makes the save overwrite/clean the records of the
        // interrupted attempt instead of leaving stale documents behind.
        gen:Date.now(),
        heavy:true,
        attempts:0,
        lastError:'',
        batchId:'reindex:'+Date.now(),
        batch:1,
        batchFinal:true,
        createdAt:Date.now()
      });
    }catch(err){
      meta.indexing=false;meta.indexingError=String(err&&err.message||err);
      await saveBookMeta(meta).catch(()=>{});
      throw err;
    }
    say(t('重新整理'),t('已加入整理队列，可以继续阅读其他资料。'));
    try{renderSection()}catch(e){}
  }catch(err){say(t('重新整理失败'),err.message||String(err))}
}
async function removeBookSource(book){  if(lockEnabled()){say(t('删除原始包（释放空间）'),t('应用锁启用期间不能删除原始包；原始包是加密的数据来源。'));return}
  if(!(await askConfirm(t('删除原始包（释放空间）'),t('删除后这本出版物将不能导出分享，阅读和检索仍然可用。确定删除吗？'))))return;
  await deleteBookSource(book.id);
  const meta=await getBookMeta(book.id);
  if(meta){meta.hasSource=false;meta.derived=/^index$/i.test(String(meta.publicationType||''));await saveBookMeta(meta)}
  say(t('删除原始包（释放空间）'),t('原始包已删除，现在不能导出分享。'));
  try{renderSection()}catch(e){}
}
function openExportMenu(book,anchor){
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const add=(label,fn,icon)=>{const b=document.createElement('button');b.className='book-action';b.innerHTML=svgIcon(icon||'right',18)+'<span></span>';b.lastChild.textContent=label;b.onclick=e=>{e.stopPropagation();closeBookActions();fn()};menu.appendChild(b)};
  // The export panel is a child of this menu level: closing or cancelling it
  // returns here instead of leaving the user with no menu.
  const exportFrom=(mode)=>()=>{
    setMenuReturn(()=>{if(document.contains(anchor))openExportMenu(book,anchor)});
    exportBookJwpub(book,mode);
  };
  add(t('分享 / 保存（原文件名）'),exportFrom('original'),'share');
  add(t('分享 / 保存（易读名称）'),exportFrom('readable'),'share');
  add(t('返回'),()=>openShareMenu(book,anchor),'left');
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}
function samePublicationIdentity(book,info){
  if(!book||!info)return false;
  const ids=new Set([String(book.id),String(idFor(book))]);
  if(ids.has(String(info.id)))return true;
  if(String(info.lang||'')!==String(book.lang||''))return false;
  if(Number(info.year||0)!==Number(book.year||0))return false;
  if(Number(info.issue||0)!==Number(book.issue||0))return false;
  const symbols=[book.symbol,book.uniqueSymbol,book.uniqueEnglishSymbol,book.englishSymbol].filter(Boolean).map(String);
  return symbols.includes(String(info.symbol||''))||symbols.includes(String(info.uniqueEnglishSymbol||''));
}
async function updatePublication(book){
  const files=await pickLocalFiles({multiple:false,kind:'pub'});
  const f=files[0];if(!f)return;
  try{
    say(t('正在检查文件'),t('正在读取出版物信息…'),true);await tick();
    let info=await readJwpubManifestIdentity(f);
    if(!info)info=await readJwpubIdentity(f);
    const targetTitle=String(book.displayTitle||book.title||'');
    const fileTitle=String(info.displayTitle||info.title||info.fileName||'');
    const currentFile=String(book.originalFilename||book.sourceName||book.manifestName||'');
    const selectedFile=String(info.fileName||f.name||'');
    if(!samePublicationIdentity(book,info)){
      try{$('modal').style.display='none'}catch(e){}
      say(t('文件不匹配'),`${t('当前资料')}：${targetTitle}\n${t('当前文件')}：${currentFile||'—'}\n\n${t('所选资料')}：${fileTitle}\n${t('所选文件')}：${selectedFile||'—'}\n\n${t('请选择同一出版物的 JWPUB 文件。')}`);
      return;
    }
    try{$('modal').style.display='none'}catch(e){}
    const nameNote=fileTitle&&fileTitle!==targetTitle?`${t('所选文件名称为')}《${fileTitle}》，${t('与当前资料')}《${targetTitle}》${t('名称不同，但出版物 ID 一致。')}\n\n`:'';
    const fileNote=`${t('当前文件')}：${currentFile||'—'}\n${t('所选文件')}：${selectedFile||'—'}\n\n`;
    if(!(await askConfirm(t('重新导入'),`${nameNote}${fileNote}${t('将用所选文件重新导入')}《${targetTitle}》。${t('笔记、标签、划线、书签和阅读历史会保留。')}`,t('重新导入'))))return;
    await importFiles([f],{overwriteNames:new Set([f.name])});
    invalidateLockPlainCache();updateLockIndicators(true);
    if($('reader').style.display==='block'&&currentBook&&String(currentBook.id)===String(book.id)){
      const oldDocId=currentBook.docs&&currentBook.docs[currentIndex]&&currentBook.docs[currentIndex].id;
      const fresh=await loadBook(book.id);
      if(fresh){
        currentBook=fresh;
        const ix=fresh.docs?fresh.docs.findIndex(d=>String(d.id)===String(oldDocId)):-1;
        currentIndex=ix>=0?ix:0;
        await showDoc();
        buildToc();
      }
    }
  }catch(err){try{$('modal').style.display='none'}catch(e){};say(t('重新导入失败'),err.message||String(err))}
}
function promptReimportForShare(book){
  // Reuse the identity-checked re-import flow so an unrelated file cannot be
  // accepted just because the user wanted to enable sharing.
  updatePublication(book);
}
async function openCategoryPicker(book,anchor){
  closeBookActions();await loadCustomCategories();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu category-picker';
  const title=document.createElement('div');title.className='book-action-title';title.textContent=t('移动到分类');menu.appendChild(title);
  const cur=categoryPath(book)[0];
  const move=async id=>{const meta=await getBookMeta(book.id);if(!meta)return;meta.categoryId=id;meta.categoryPath=[id];meta.categorySource='manual';await saveBookMeta(meta);closeBookActions();renderSection()};
  categoryMenuItems().forEach(item=>{
    const b=document.createElement('button');b.className='book-action'+(cur===item.id?' active':'');b.innerHTML=svgIcon(cur===item.id?'check':'folder',18)+'<span></span>';b.lastChild.textContent=item.label;
    b.onclick=async e=>{e.stopPropagation();await move(item.id)};menu.appendChild(b);
  });
  const mk=document.createElement('button');mk.className='book-action';mk.innerHTML=svgIcon('plus',18)+'<span></span>';mk.lastChild.textContent=t('新建分类…');
  mk.onclick=async e=>{e.stopPropagation();const name=prompt(t('新分类名称'));const id=await createCustomCategory(name);if(id)await move(id);else closeBookActions()};
  menu.appendChild(mk);
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}
const bookCoverCache=new Map();
function coverAssetName(book){
  try{
    const imgs=book&&book.manifestRaw&&book.manifestRaw.publication&&book.manifestRaw.publication.images;
    if(!Array.isArray(imgs))return '';
    const hit=imgs.find(x=>String(x&&x.type||'').toLowerCase()==='c')||imgs.find(x=>/_cvr|cover/i.test(String(x&&x.fileName||'')));
    return hit?String(hit.fileName||''):'';
  }catch(e){return ''}
}
async function bookCoverUrl(book){
  const name=coverAssetName(book);if(!name)return '';
  const key=String(book.id)+':'+String(name),ck=String(book.id)+':'+String(book.gen||'')+':'+name;
  if(bookCoverCache.has(ck))return bookCoverCache.get(ck);
  const pending=(async()=>{
    let rec=null;
    try{rec=await reqP(tx('bookAssets').get(`${book.id}:${book.gen}:${name}`))}catch(e){}
    if(!rec){try{rec=await reqP(tx('bookAssets').get(`${book.id}:${book.gen}:${name.toLowerCase()}`))}catch(e){}}
    let blob=rec&&rec.blob;
    if(!blob&&(sourceBackedOf(book)||book.hasSource||sourceFirstEnabled()||sourceReadEnabled())){try{blob=await sourceAssetBlob(book.id,name)}catch(e){}}
    if(!blob)return '';
    try{return URL.createObjectURL(blob)}catch(e){return ''}
  })();
  bookCoverCache.set(ck,pending);return pending;
}
function applyBookCover(book,cover){
  bookCoverUrl(book).then(url=>{
    if(!url||!cover||!cover.isConnected)return;
    const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=url;img.onerror=()=>{cover.innerHTML=svgIcon('book',20)};
    cover.innerHTML='';cover.appendChild(img);
  }).catch(()=>{});
}
function makeBookCard(b){
  const el=document.createElement('div');el.className='book book-compact';el.tabIndex=0;
  const main=document.createElement('div');main.className='book-main';
  const cover=document.createElement('div');cover.className='cover';cover.innerHTML=svgIcon('book',20);applyBookCover(b,cover);
  const block=document.createElement('div');block.className='book-title-block';
  const h=document.createElement('h3');h.textContent=b.displayTitle||b.title||t('未命名出版物');
  const file=document.createElement('small');file.className='source-file';file.textContent=langLabel(b.lang)+' · '+sourceFileName(b.originalFilename||b.manifestName||t('原始文件未知'))+(b.indexing?' · '+t('正在整理…'):b.indexingError?' · '+t('整理失败'):'')+(b.derived&&!b.hasSource?' · '+t('离线重建'):'');
  block.append(h,file);
  const lockState=lockStateOf(b),lockLabel=lockState?lockSourceStateLabel(lockState):null;
  if(lockLabel){const badge=document.createElement('small');badge.className='book-lock-state '+lockLabel.cls;badge.textContent=lockLabel.text;block.appendChild(badge)}main.append(cover,block);
  const more=document.createElement('button');more.className='book-more';more.innerHTML=svgIcon('more',18);more.title=t('更多操作');more.setAttribute('aria-label',t('更多操作'));
  more.onclick=e=>{e.stopPropagation();openBookActions(b,more)};
  const open=()=>openBook(b.id);
  el.onclick=open;el.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();open()}};
  el.append(main,more);
  return el;
}
function addBookCard(b){$('books').appendChild(makeBookCard(b))}
function appendBookGrid(container,list){
  if(!list.length)return;
  const grid=document.createElement('div');grid.className='grid';
  list.forEach(b=>grid.appendChild(makeBookCard(b)));
  container.appendChild(grid);
}
