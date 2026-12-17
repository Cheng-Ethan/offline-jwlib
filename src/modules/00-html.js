// HTML sanitising, asset lookup and small value helpers.
// cleanHtml is the single place that decides what may reach innerHTML.
function safeText(v){return String(v??'').replace(/[<>]/g,'')}

function cleanInlineHtml(raw){try{return cleanHtml(String(raw||''),{}).body}catch(e){return safeText(raw)}}

function rows(db,table){try{const q=db.exec('SELECT * FROM "'+table.replace(/"/g,'""')+'"');if(!q.length)return [];const cols=q[0].columns;return q[0].values.map(vals=>Object.fromEntries(cols.map((c,i)=>[c,vals[i]])))}catch(e){return []}}

// BibleVerse and Commentary rows carry compressed content blobs, so
// `SELECT *` copies an entire publication (tens of megabytes) into JS just to
// find one row. On a phone that peak memory is what kills the page and sends
// the user back to the app-lock screen. Ask SQLite for the single row instead.
const sourceSchemaCache=new WeakMap();

function sourceColumns(db,table){
  try{
    if(db&&db.stream&&typeof db.columnNames==='function')return db.columnNames(table);
    let cache=sourceSchemaCache.get(db);
    if(!cache){cache=new Map();sourceSchemaCache.set(db,cache)}
    if(cache.has(table))return cache.get(table);
    const q=db.exec('PRAGMA table_info("'+String(table).replace(/"/g,'""')+'")');
    const cols=q.length?q[0].values.map(v=>String(v[1])):[];
    cache.set(table,cols);
    return cols;
  }catch(e){return []}
}

function sourceColumn(db,table,names){
  const cols=sourceColumns(db,table);
  for(const n of names){const hit=cols.find(c=>c.toLowerCase()===String(n).toLowerCase());if(hit)return hit}
  return '';
}

function sourceRowsWhere(db,sql,params){
  const out=[];let stmt=null;
  try{
    stmt=db.prepare(sql);
    if(params&&params.length)stmt.bind(params);
    while(stmt.step())out.push(stmt.getAsObject());
  }catch(e){}
  finally{try{stmt&&stmt.free()}catch(e){}}
  return out;
}

function sourceRowById(db,table,idNames,id){
  const col=sourceColumn(db,table,idNames);
  if(!col)return null;
  const value=/^\d+$/.test(String(id))?Number(id):String(id);
  const row=sourceRowsWhere(db,'SELECT * FROM "'+table+'" WHERE "'+col+'"=? LIMIT 1',[value])[0];
  if(row)return row;
  // Some databases store numeric ids as text with leading zeros.
  return sourceRowsWhere(db,'SELECT * FROM "'+table+'" WHERE CAST("'+col+'" AS TEXT)=? LIMIT 1',[String(id)])[0]||null;
}

async function sourceRowsWhereAsync(db,sql,params){
  if(!(db&&db.stream))return sourceRowsWhere(db,sql,params);
  const out=[];let stmt=null;
  try{
    stmt=await db.prepareAsync(sql);
    if(params&&params.length)stmt.bind(params);
    while(await stmt.step())out.push(stmt.getAsObject());
  }catch(e){}
  finally{try{stmt&&stmt.free()}catch(e){}}
  return out;
}
async function sourceRowByIdAsync(db,table,idNames,id){
  const col=sourceColumn(db,table,idNames);
  if(!col)return null;
  const value=/^\d+$/.test(String(id))?Number(id):String(id);
  if(db&&db.stream&&typeof db.rowById==='function'){
    try{const fast=await db.rowById(table,col,value);if(fast)return fast}catch(e){}
  }
  const row=(await sourceRowsWhereAsync(db,'SELECT * FROM "'+table+'" WHERE "'+col+'"=? LIMIT 1',[value]))[0];
  if(row)return row;
  return (await sourceRowsWhereAsync(db,'SELECT * FROM "'+table+'" WHERE CAST("'+col+'" AS TEXT)=? LIMIT 1',[String(id)]))[0]||null;
}

function pick(o,names,def=null){
  for(const n of names){if(o&&o[n]!==undefined&&o[n]!==null)return o[n]}
  if(o){const keys=Object.keys(o);for(const n of names){const k=keys.find(x=>x.toLowerCase()===String(n).toLowerCase());if(k&&o[k]!==undefined&&o[k]!==null)return o[k]}}
  return def;
}

function bytes(v){if(v instanceof Uint8Array)return v;if(v instanceof ArrayBuffer)return new Uint8Array(v);if(Array.isArray(v))return new Uint8Array(v);if(v&&typeof v==='object'){const ks=Object.keys(v);if(ks.length&&ks.every(k=>/^\d+$/.test(k))){ks.sort((a,b)=>Number(a)-Number(b));return new Uint8Array(ks.map(k=>Number(v[k])&255));}}return null}

function mime(name){const e=(name.split('.').pop()||'').toLowerCase();return ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',pdf:'application/pdf',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'})[e]||'application/octet-stream'}

function sortOrder(o,fallback=0){
  const v=pick(o,['ViewOrder','SortOrder','Ordinal','Position','Order','Sequence','DisplayOrder','SortIndex','Index'],null);
  if(v===null||v===undefined||v==='')return fallback;
  const n=Number(v);
  return Number.isFinite(n)?n:fallback;
}

function normId(v){return String(v??'').trim()}

function normMepsId(v){return String(v??'').trim().replace(/^0+(?=\d)/,'')}

// JW Chinese ruby markup puts U+200B between word groups. Zero-width marks are
// invisible and must disappear rather than become a space, or phrases such as
// "不计较" turn into "不 计较" and stop matching in search.
function normalizeText(value){
  return String(value||'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim();
}
function plainText(html){
  try{
    const doc=new DOMParser().parseFromString(String(html||''),'text/html');
    doc.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
    return normalizeText(doc.body?doc.body.textContent:'');
  }catch(e){return normalizeText(String(html||'').replace(/<[^>]+>/g,' '))}
}

function resourceKey(v){return String(v||'').replace(/^jwpub-media:\/\//i,'').replace(/[?#].*$/,'').replace(/\\/g,'/').replace(/^\.\//,'').toLowerCase()}

function lookupAsset(assetMap,raw){const k=resourceKey(raw);if(!k)return null;if(assetMap[k])return assetMap[k];const base=k.split('/').pop();return assetMap['$base:'+base]||null}

function rewriteCssUrls(css,assetMap){return String(css||'').replace(/@import\s+(?:url\()?\s*["']?[^;"')]+["']?\s*\)?[^;]*;?/gi,'').replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi,(all,q,u)=>{const v=u.trim();if(!v||/^(data:|blob:|#)/i.test(v))return /^https?:|^\/\//i.test(v)?'none':'none';const mapped=lookupAsset(assetMap,v);return mapped?`url("${mapped}")`:'none';});}

function cleanHtml(raw,assetMap){
  const doc=new DOMParser().parseFromString(raw,'text/html');
  doc.querySelectorAll('script,iframe,object,embed,base,meta[http-equiv],link[rel="stylesheet"],link[rel="preload"],source[src^="http"],img[src^="http"],img[src^="//"]').forEach(n=>n.remove());
  doc.querySelectorAll('video,audio').forEach(n=>{
    const figure=doc.createElement('figure');figure.className='offline-media-placeholder';
    const poster=n.getAttribute('data-image')||n.getAttribute('poster')||'';
    if(poster){const img=doc.createElement('img');img.setAttribute('src',poster);img.setAttribute('alt','');figure.appendChild(img)}
    const caption=doc.createElement('figcaption');
    caption.textContent=n.tagName.toLowerCase()==='video'?'此内容是视频；离线单文件版本不保存视频文件。':'此内容是音频；离线单文件版本不保存音频文件。';
    figure.appendChild(caption);n.replaceWith(figure);
  });
  doc.querySelectorAll('form').forEach(f=>['action','method','target'].forEach(a=>f.removeAttribute(a)));
  doc.querySelectorAll('*').forEach(el=>{
    [...el.attributes].forEach(a=>{
      const n=a.name.toLowerCase(),v=a.value.trim();
      if(n.startsWith('on')||n==='srcdoc')el.removeAttribute(a.name);
      if((n==='href'||n==='src'||n==='xlink:href')&&/^javascript:/i.test(v))el.removeAttribute(a.name);
      if(n==='style')el.setAttribute('style',rewriteCssUrls(v,assetMap));
    });
  });
  const rewriteSrc=(el,attr)=>{const rawSrc=el.getAttribute(attr)||'';if(!rawSrc)return;const mapped=lookupAsset(assetMap,rawSrc);if(mapped)el.setAttribute(attr,mapped);else if(!/^(data:|blob:|#)/i.test(rawSrc))el.removeAttribute(attr);};
  doc.querySelectorAll('[src]').forEach(el=>rewriteSrc(el,'src'));
  doc.querySelectorAll('[srcset]').forEach(el=>{const parts=(el.getAttribute('srcset')||'').split(',').map(x=>{const m=x.trim().match(/^(\S+)(\s+.*)?$/);if(!m)return '';const u=lookupAsset(assetMap,m[1]);return u?u+(m[2]||''):''}).filter(Boolean);if(parts.length)el.setAttribute('srcset',parts.join(', '));else el.removeAttribute('srcset')});
  // Lazy-loaded images keep the real file in data-src/data-original instead of
  // src. Map those to src as well, or the image is removed below as "missing".
  doc.querySelectorAll('img:not([src]),[data-src],[data-original],[data-lazy],[data-image]').forEach(el=>{
    if(el.getAttribute('src'))return;
    for(const attr of ['data-src','data-original','data-lazy','data-image']){
      const raw=el.getAttribute(attr)||'';
      const mapped=raw?lookupAsset(assetMap,raw):null;
      if(mapped){el.setAttribute('src',mapped);return}
    }
  });
  // A publication can cite an image from another publication (for example a
  // link preview) without bundling that file. Leaving the <img> in place makes
  // the browser draw a broken-image box with only its alt text, so drop the
  // element and any figure that is now empty.
  doc.querySelectorAll('img').forEach(img=>{
    if(img.getAttribute('src')||img.getAttribute('srcset'))return;
    const figure=img.closest('figure');
    img.remove();
    if(figure&&!figure.querySelector('img,picture,video,audio,figcaption'))figure.remove();
  });
  doc.querySelectorAll('source').forEach(s=>{if(!s.getAttribute('src')&&!s.getAttribute('srcset'))s.remove()});
  doc.querySelectorAll('picture').forEach(pic=>{if(!pic.querySelector('img,source'))pic.remove()});
  doc.querySelectorAll('style').forEach(st=>{st.textContent=rewriteCssUrls(st.textContent,assetMap)});
  // Keep only local fragment links, mapped packaged assets, or recognized JWPUB anchors.
  // Non-anchor SVG/use/image hrefs must never retain a remote URL.
  const linkedElements=new Set([...doc.querySelectorAll('[href]')]);doc.querySelectorAll('*').forEach(el=>{if(el.hasAttribute('xlink:href'))linkedElements.add(el)});
  [...linkedElements].forEach(el=>{
    const attr=el.hasAttribute('href')?'href':'xlink:href',h=(el.getAttribute(attr)||'').trim();
    if(el.tagName.toLowerCase()==='a'){
      if(/^jwpub:\/\//i.test(h)){el.dataset.jwlink=h;el.removeAttribute(attr);el.setAttribute('role','link');el.style.cursor='pointer';}
      // Some publications store the canonical address without the jwpub://
      // scheme (for example "p/CHS:102026003/"). Treat it as an internal link
      // instead of stripping the href.
      else if(/^\/?p\//i.test(h)){const v=h.replace(/^\/p\//i,'p/');el.dataset.jwlink='jwpub://'+v;el.removeAttribute(attr);el.setAttribute('role','link');el.style.cursor='pointer';}
      else if(/^https?:\/\//i.test(h)||/^\/\//.test(h)){el.dataset.externalLink=h;el.removeAttribute(attr);el.setAttribute('role','link');el.style.cursor='pointer';}
      else if(!h.startsWith('#'))el.removeAttribute(attr);
    }else if(h.startsWith('#')){ /* same-document SVG or footnote target */ }
    else {const mapped=lookupAsset(assetMap,h);if(mapped)el.setAttribute(attr,mapped);else el.removeAttribute(attr)}
  });
  const styles=[...doc.querySelectorAll('style')].map(s=>s.textContent).join('\n');
  const body=doc.body?doc.body.innerHTML:raw;
  return {body,styles};
}

function assetNamesInHtml(html){
  const set=new Set();
  const text=String(html||'');
  const add=v=>{
    v=String(v||'').trim();
    if(!v||/^(data:|blob:|https?:|\/\/|#)/i.test(v))return;
    set.add(v.replace(/^jwpub-media:\/\//i,''));
  };
  const re=/jwpub-media:\/\/([^"\'\s)<>]+)/gi;
  let m;
  while((m=re.exec(text)))add(m[1]);
  // Some publications use ordinary relative filenames in img/src or srcset
  // instead of jwpub-media:// URLs. Collect them too, otherwise the packaged
  // image is never loaded and cleanHtml removes the src.
  text.replace(/\b(?:src|poster|data-src|data-image|data-original|data-lazy|data-url)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,(all,a,b,c)=>{add(a||b||c);return all});
  text.replace(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,(all,a,b,c)=>{
    String(a||b||c||'').split(',').forEach(part=>{const u=part.trim().split(/\s+/)[0];if(u)add(u)});
    return all;
  });
  text.replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi,(all,q,u)=>{add(u);return all});
  return [...set];
}

async function loadAssetsForHtml(bookId,gen,html,hasSource){
  const out=[];
  for(const name of assetNamesInHtml(html)){
    let blob=null;
    if(hasSource){
      // The original package is the authoritative image location. Read the
      // exact file named by the article; no local bookkeeping is involved.
      try{blob=await sourceAssetBlob(bookId,name)}catch(e){}
    }else{
      try{const rec=await reqP(tx('bookAssets').get(`${bookId}:${gen}:${name}`));if(rec)blob=rec.blob}catch(e){}
      if(!blob){try{const rec=await reqP(tx('bookAssets').get(`${bookId}:${gen}:${name.toLowerCase()}`));if(rec)blob=rec.blob}catch(e){}}
    }
    if(blob)out.push({name,blob});
  }
  return out;
}
