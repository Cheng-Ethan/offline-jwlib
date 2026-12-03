// Publication classification, library cards, covers and per-book actions.

const CATEGORY_META={
  bible:{icon:'book',desc:'圣经译本和参考圣经'},books:{icon:'books',desc:'完整书籍和学习书籍'},
  magazines:{icon:'magazine',desc:'守望台、警醒！及其他期刊'},
  'magazines.watchtower':{icon:'magazine',desc:'守望台'},'magazines.watchtower.study':{icon:'magazine',desc:'守望台研读版'},'magazines.watchtower.public':{icon:'magazine',desc:'守望台公众版'},'magazines.awake':{icon:'magazine',desc:'警醒！'},'magazines.other':{icon:'magazine',desc:'其他杂志'},
  brochures:{icon:'file',desc:'册子、小册子和单张'},'brochures.tracts':{icon:'file',desc:'单张和邀请函'},'brochures.booklets':{icon:'file',desc:'册子'},
  meetings:{icon:'calendar',desc:'聚会工作手册和节目'},reference:{icon:'search',desc:'研究指南、索引及工具书'},daily:{icon:'sun',desc:'每日经文出版物'},songs:{icon:'music',desc:'诗歌和歌曲资料'},
  other:{icon:'folder',desc:'其他出版物'},uncategorized:{icon:'help',desc:'尚未归类的出版物'}
};

function flattenMeta(v){if(v==null)return '';if(Array.isArray(v))return v.map(flattenMeta).join(' ');if(typeof v==='object')return Object.values(v).map(flattenMeta).join(' ');return String(v)}
function categoryPathFromLeaf(leaf){
  const id=String(leaf||'uncategorized');
  const parts=id.split('.');
  return parts.length>1?[parts[0],id]:[id];
}
function configRuleMatches(rule,fields){
  const match=rule&&rule.match;if(!match||typeof match!=='object')return false;
  for(const [key,patterns] of Object.entries(match)){
    if(key==='hasBible'){if(fields.hasBible)return true;continue}
    const value=String(fields[key]||'');
    if(!value)continue;
    const list=Array.isArray(patterns)?patterns:[patterns];
    for(const p of list){
      let ok=false;
      try{ok=new RegExp(String(p),'i').test(value)}catch(e){ok=value.toLowerCase().includes(String(p).toLowerCase())}
      if(ok)return true;
    }
  }
  return false;
}
function configuredCategory(b){
  const cfg=typeof window!=='undefined'&&window.__CATEGORY_CONFIG__;
  if(!cfg||!Array.isArray(cfg.rules)||!cfg.rules.length)return null;
  const mp=b.manifestRaw?.publication||{};
  const fields={
    uniqueEnglishSymbol:b.uniqueEnglishSymbol||mp.uniqueEnglishSymbol||'',
    englishSymbol:b.englishSymbol||mp.englishSymbol||'',
    symbol:b.symbol||mp.symbol||'',
    publicationType:b.publicationType||mp.publicationType||'',
    publicationCategorySymbol:b.publicationCategorySymbol||mp.publicationCategorySymbol||'',
    categoryCodes:[...(Array.isArray(b.categoryCodes)?b.categoryCodes:[]),...(Array.isArray(mp.categories)?mp.categories:[])].join(' '),
    categories:flattenMeta(b.categories||mp.categories||[]),
    attributes:flattenMeta(b.attributes||mp.attributes||[]),
    title:[b.displayTitle,b.title,mp.displayTitle,mp.title].filter(Boolean).join(' '),
    hasBible:!!(b.bibleData||b.hasBible)
  };
  for(const rule of [...cfg.rules].sort((a,b)=>Number(a.priority||0)-Number(b.priority||0))){
    if(configRuleMatches(rule,fields))return categoryPathFromLeaf(rule.category);
  }
  return ['uncategorized'];
}
function classifyPublication(b){
  const configured=configuredCategory(b);if(configured)return configured;
  const code=String(b.publicationCategorySymbol||(Array.isArray(b.categoryCodes)?b.categoryCodes[0]:'')||'').toLowerCase();
  if(code==='es')return ['daily'];
  if(code==='bi')return ['bible'];
  if(code==='g')return ['magazines','magazines.awake'];
  if(code==='w')return ['magazines','magazines.watchtower'];
  if(code==='mwb')return ['meetings'];
  if(/^sj/.test(code))return ['songs'];
  if(/^(dx|it|rs|rsg)$/.test(code))return ['reference'];
  if(code==='bk')return ['books'];
  if(code==='br')return ['brochures','brochures.booklets'];
  if(code==='tr')return ['brochures','brochures.tracts'];
  const mp=b.manifestRaw?.publication||{};
  const type=String(b.publicationType||mp.publicationType||'').toLowerCase();
  const sym=String(b.uniqueEnglishSymbol||b.englishSymbol||b.symbol||'').toLowerCase();
  const title=String(b.displayTitle||b.title||'').toLowerCase();
  const extras=flattenMeta([b.categories,b.attributes,mp.type,mp.shortTitle,mp.referenceTitle,mp.undatedReferenceTitle]).toLowerCase();
  const all=[type,sym,title,extras].join(' ');
  if(/daily.?text|examining the scriptures|每日经文|天天查考圣经/.test(all)||/^es\d/.test(sym))return ['daily'];
  if(b.bibleData||b.hasBible||/^(nwt|nwtsty|bi12|bi10|rbi8|by|bible)/.test(sym)||/^bible/.test(type))return ['bible'];
  if(/watchtower|awake|magazine|杂志|守望台|警醒/.test(all)||/^(w|g)\d/.test(sym)){
    let sub='magazines.other';
    if(/awake|警醒/.test(all)||/^g/.test(sym))sub='magazines.awake';
    else if(/watchtower|守望台/.test(all)||/^w/.test(sym)){
      if(/study|研读/.test(all)||(/^w/.test(sym)&&!/^wp/.test(sym)))sub='magazines.watchtower.study';
      else if(/public|公众/.test(all)||/^wp/.test(sym))sub='magazines.watchtower.public';
      else sub='magazines.watchtower';
    }
    return ['magazines',sub];
  }
  if(/tract|invitation|单张|传单|邀请函/.test(all)||/tract|inv/.test(type))return ['brochures','brochures.tracts'];
  if(/brochure|booklet|册子|小册子/.test(all)||/brochure/.test(type))return ['brochures','brochures.booklets'];
  if(/program|meeting|workbook|assembly|convention|聚会|工作手册|大会|节目/.test(all)||/^(mwb|th|ca|co|mem)/.test(sym))return ['meetings'];
  if(/research guide|index|encyclopedia|insight|索引|研究指南|洞悉/.test(all)||/^(dx|it|rs|rsg)/.test(sym))return ['reference'];
  if(/song|sing out|诗歌|唱诗/.test(all))return ['songs'];
  if(/book|书籍/.test(type)||/books?/.test(extras))return ['books'];
  return ['uncategorized'];
}
const LEGACY_CATEGORY_MAP={
  '圣经':'bible','书籍':'books','杂志':'magazines','册子和单张':'brochures','聚会资料':'meetings','索引和参考资料':'reference','每日经文':'daily','诗歌':'songs','其他':'other','未分类':'uncategorized',
  '守望台':'magazines.watchtower','守望台 · 研读版':'magazines.watchtower.study','守望台 · 公众版':'magazines.watchtower.public','警醒！':'magazines.awake','其他杂志':'magazines.other',
  '单张和邀请函':'brochures.tracts','册子':'brochures.booklets'
};
function categoryPath(b){
  let p;
  if(b&&b.categoryId)p=[String(b.categoryId)];
  else if(Array.isArray(b&&b.categoryPath)&&b.categoryPath.length)p=b.categoryPath.slice();
  else p=classifyPublication(b);
  return p.map(x=>LEGACY_CATEGORY_MAP[x]||String(x));
}
function estimateBookSize(b){if(Number(b.estimatedSize))return Number(b.estimatedSize);let n=0;for(const d of b.docs||[])n+=(d.html||'').length*2;for(const a of b.assets||[])n+=Number(a.blob?.size||0);const verseRows=Array.isArray(b.bibleData?.verseRows)?b.bibleData.verseRows:[];for(const v of verseRows)n+=Number(v.content?.byteLength||v.content?.length||0);return n}
function bookMatches(b,q){if(!q)return true;const cats=Array.isArray(b.categories)?b.categories:[];const attrs=Array.isArray(b.attributes)?b.attributes:[];return [b.title,b.displayTitle,b.shortTitle,b.symbol,b.publicationType,...cats,...attrs,...categoryPath(b),...categoryPath(b).map(catLabel)].join(' ').toLowerCase().includes(q)}
function categoryCounts(books,prefix){const m=new Map();for(const b of books){const p=categoryPath(b);if(p.length<=prefix.length||!prefix.every((x,i)=>p[i]===x))continue;const key=p[prefix.length];m.set(key,(m.get(key)||0)+1)}return m}
function clearLibraryLists(){ $('categories').innerHTML='';$('books').innerHTML=''; }
function addCategoryCard(name,count,prefix){const meta=CATEGORY_META[name]||{icon:'folder',desc:'按此分类浏览'};const el=document.createElement('button');el.className='category-card';el.innerHTML=`<span class="category-icon">${svgIcon(meta.icon,22)}</span><span><strong>${safeText(catLabel(name))}</strong><small>${count} ${t('本')} · ${safeText(t(meta.desc))}</small></span>`;el.onclick=()=>{categoryTrail=[...prefix,name];renderBooks()};$('categories').appendChild(el)}
const BOOK_CATEGORIES=['bible','books','magazines','brochures','meetings','reference','daily','songs','other','uncategorized'];
async function ensureCategoryIds(){
  let flag=null;try{flag=await getOne('system','categoryIdsV1')}catch(e){}
  if(flag&&flag.done)return;
  let changed=0;
  try{
    const metas=await allBooks();
    for(const m of metas){
      if(m.categoryId)continue;
      if(!Array.isArray(m.categoryPath)||!m.categoryPath.length)continue;
      const meta=await getBookMeta(m.id);if(!meta)continue;
      const path=meta.categoryPath.map(x=>LEGACY_CATEGORY_MAP[x]||String(x));
      meta.categoryId=path[0];meta.categoryPath=path;meta.categorySource=meta.categorySource||'legacy';
      await saveBookMeta(meta);changed++;
    }
  }catch(e){}
  try{await reqP(tx('system','readwrite').put({id:'categoryIdsV1',done:true,at:Date.now(),changed}))}catch(e){}
}
async function loadCustomCategories(){
  try{const rows=await getAllUser('categories');CUSTOM_CATEGORIES=new Map(rows.map(r=>[String(r.id),r]))}catch(e){CUSTOM_CATEGORIES=new Map()}
  return CUSTOM_CATEGORIES;
}
async function createCustomCategory(name){
  const clean=String(name||'').trim();if(!clean)return '';
  const id='custom-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6);
  const cat={id,name:clean,builtIn:false,createdAt:Date.now()};
  await saveOne('categories',cat);CUSTOM_CATEGORIES.set(id,cat);return id;
}
function categoryMenuItems(){
  const out=BOOK_CATEGORIES.map(id=>({id,label:catLabel(id)}));
  for(const c of CUSTOM_CATEGORIES.values())if(!out.some(x=>x.id===c.id))out.push({id:String(c.id),label:c.name||String(c.id)});
  return out;
}
function closeCategoryManager(){const m=document.getElementById('categoryManagerMenu');if(m)m.remove()}
async function showCategoryManager(anchor){
  closeCategoryManager();await loadCustomCategories();
  const all=await allBooks();
  const menu=document.createElement('div');menu.id='categoryManagerMenu';menu.className='book-action-menu category-manager';
  const title=document.createElement('div');title.className='book-action-title';title.textContent=t('分类管理');menu.appendChild(title);
  const customs=[...CUSTOM_CATEGORIES.values()];
  if(!customs.length){const e=document.createElement('div');e.className='book-action';e.textContent=t('还没有自定义分类。');menu.appendChild(e)}
  for(const c of customs){
    const count=all.filter(b=>String(b.categoryId||categoryPath(b)[0])===String(c.id)).length;
    const row=document.createElement('div');row.className='category-manage-row';
    const name=document.createElement('button');name.className='book-action category-manage-name';name.textContent=`${c.name} (${count})`;
    name.onclick=async e=>{e.stopPropagation();const v=prompt(t('重命名分类'),c.name);if(v===null)return;const clean=String(v).trim();if(!clean)return;const updated={...c,name:clean};await saveOne('categories',updated);CUSTOM_CATEGORIES.set(String(c.id),updated);closeCategoryManager();renderSection()};
    const del=document.createElement('button');del.className='category-manage-del';del.innerHTML=svgIcon('close',16);del.title=t('删除分类');del.setAttribute('aria-label',t('删除分类'));
    del.onclick=async e=>{e.stopPropagation();if(!(await askConfirm(t('删除分类'),t('删除分类')+'：'+c.name+'？')))return;
      for(const b of all){if(String(b.categoryId||categoryPath(b)[0])!==String(c.id))continue;const meta=await getBookMeta(b.id);if(!meta)continue;meta.categoryId='uncategorized';meta.categoryPath=['uncategorized'];meta.categorySource='manual';await saveBookMeta(meta)}
      try{await reqP(tx('categories','readwrite').delete(c.id))}catch(err){}CUSTOM_CATEGORIES.delete(String(c.id));closeCategoryManager();renderSection();
    };
    row.append(name,del);menu.appendChild(row);
  }
  const re=document.createElement('button');re.className='book-action';re.innerHTML=svgIcon('search',18)+'<span></span>';re.lastChild.textContent=t('重新自动分类未手动归类的出版物');
  re.onclick=async e=>{e.stopPropagation();if(!(await askConfirm(t('重新自动分类未手动归类的出版物'),t('重新自动分类未手动归类的出版物')+'？')))return;
    const metas=await allBooks();let n=0;
    for(const b of metas){if(b.categorySource==='manual')continue;const meta=await getBookMeta(b.id);if(!meta)continue;const path=classifyPublication(meta);meta.categoryId=path[0];meta.categoryPath=path;meta.categorySource='auto';await saveBookMeta(meta);n++}
    closeCategoryManager();renderSection();say(t('分类管理'),t('已重新分类')+' '+n+' '+t('项'));
  };menu.appendChild(re);
  const rect=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(rect.right-240,window.innerWidth-260))+'px';menu.style.top=Math.max(8,Math.min(rect.bottom+6,window.innerHeight-320))+'px';
  document.body.appendChild(menu);clampToViewport(menu);
}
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
function supplementBookSource(book){
  const input=document.createElement('input');
  input.type='file';input.accept='.jwpub,.pub,application/zip';input.style.display='none';
  document.body.appendChild(input);
  input.onchange=async()=>{
    const f=input.files&&input.files[0];if(!f){input.remove();return}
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
    finally{input.remove()}
  };
  input.click();
}
async function removeBookSource(book){
  if(lockEnabled()){say(t('删除原始包（释放空间）'),t('应用锁启用期间不能删除原始包；原始包是加密的数据来源。'));return}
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
function updatePublication(book){
  const input=document.createElement('input');
  input.type='file';input.accept='.jwpub,.pub,application/zip';input.style.display='none';
  document.body.appendChild(input);
  input.onchange=async()=>{
    const f=input.files&&input.files[0];if(!f){input.remove();return}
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
    finally{input.remove()}
  };
  input.click();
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
    if(!blob&&(sourceFirstEnabled()||sourceReadEnabled())){try{blob=await sourceAssetBlob(book.id,name)}catch(e){}}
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
  const file=document.createElement('small');file.className='source-file';file.textContent=langLabel(b.lang)+' · '+sourceFileName(b.originalFilename||b.manifestName||t('原始文件未知'))+(b.derived&&!b.hasSource?' · '+t('离线重建'):'');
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
