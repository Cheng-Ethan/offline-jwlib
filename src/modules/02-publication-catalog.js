// Publication classification, category paths and the category manager.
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
