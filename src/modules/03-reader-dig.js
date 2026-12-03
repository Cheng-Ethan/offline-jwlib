// Index ("挖掘宝石") extract lookup and the verse/paragraph dig viewer.
function digRefFromLabel(label){
  const m=/jwpub:\/\/b\/[^/]+\/(\d+):(\d+):(\d+)/i.exec(String(label||''));
  return m?`${Number(m[1])}:${Number(m[2])}:${Number(m[3])}`:'';
}
function digEscapeAttr(v){return String(v??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function digPlain(v){return String(v??'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}
function sliceIndexEntry(html,begin,end){
  const b=html.indexOf(`data-pid="${begin}"`);
  if(b<0)return '';
  const start=html.indexOf('</p>',b);
  if(start<0)return '';
  const e=end>begin?html.indexOf(`data-pid="${end}"`):-1;
  const stop=e>start?html.lastIndexOf('<p',e):html.length;
  return html.slice(start+4,stop>start+4?stop:html.length);
}
function digBodyFromSlice(slice,bookId){
  const wrap=document.createElement('div');
  wrap.innerHTML=slice;
  const refs=[];
  for(const a of wrap.querySelectorAll('a[href^="jwpub://p/"]')){
    const href=String(a.getAttribute('href')||'');
    if(!href)continue;
    const block=a.closest('div')||a.closest('p');
    let caption='';
    if(block&&block.nextElementSibling)caption=String(block.nextElementSibling.textContent||'').replace(/\s+/g,' ').trim();
    // Reference titles are publication titles, not reading text. Drop ruby
    // annotations here so some rows do not suddenly show pinyin while others
    // do not, independently of the reader's pinyin setting.
    const clone=a.cloneNode(true);
    clone.querySelectorAll('rt,rp').forEach(n=>n.remove());
    refs.push({href,inner:clone.innerHTML,titleText:digPlain(clone.textContent),caption});
  }
  let out='';
  if(!refs.length)out+=`<p class="xref-empty">${t('这一节没有可显示的参考资料。')}</p>`;
  refs.forEach(r=>{
    const attrs=`href="${digEscapeAttr(r.href)}" data-dig-book="${digEscapeAttr(bookId)}" data-dig-link="${digEscapeAttr(r.href)}" data-dig-title="${digEscapeAttr(r.titleText)}" data-dig-caption="${digEscapeAttr(r.caption)}"`;
    out+=`<div class="dig-ref"><a ${attrs}>${r.inner}</a>${r.caption?`<div class="dig-caption">${safeText(r.caption)}</div>`:''}</div>`;
  });
  return out;
}
async function findIndexBook(){
  const books=await allBooks();
  const lang=Number(currentBook&&currentBook.lang)||0;
  return books.filter(b=>Number(b.verseIndexCount)>0||/^index$/i.test(String(b.publicationType||'')))
    .sort((a,b)=>(Number(b.lang===lang)-Number(a.lang===lang))||(Number(b.year||0)-Number(a.year||0))||(Number(b.importedAt||0)-Number(a.importedAt||0)))[0]||null;
}
async function showBibleVerseDig(ctx){
  const book=await findIndexBook();
  if(!book){say(t('挖掘宝石'),t('还没有导入《检索手册》。导入后，点这里就能挖掘这节经文的参考资料。'));return}
  const aux=await getBookAux(book.id,book.gen)||{};
  const title=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.verseNum} · ${t('《检索手册》· 经文索引')}`;
  let body='';
  const entry=aux.verseIndex&&aux.verseIndex[ctx.key];
  if(entry&&entry.length>=3){
    try{
      const doc=await getBookDoc(book.id,entry[0]);
      const html=doc?await ensureDocHtml({...book,...aux},doc):'';
      if(html)body=digBodyFromSlice(sliceIndexEntry(html,Number(entry[1]),Number(entry[2])),book.id);
    }catch(e){logDiag('warn','读取检索手册条目失败',{bookId:book.id,message:e&&e.message||String(e)})}
  }
  if(!body&&Array.isArray(aux.commentaries)){
    const legacy=aux.commentaries.find(c=>c&&c.kind==='verse'&&digRefFromLabel(c.label)===ctx.key);
    if(legacy&&legacy.html)body=digBodyFromSlice(legacy.html,book.id);
  }
  if(!body){
    await showLinkPopover(title,`<p class="xref-empty">${t('这一节在《检索手册》中没有相关条目。')}</p>`,book,ctx.el);
    return;
  }
  const titleAction=entry?async()=>{closeLinkPopover();await openDocInBook(book,entry[0],'#p'+Number(entry[1]),readerSessionTab||readerOriginSection||primarySection||'bible')}:null;
  await showLinkPopover(title,body,book,ctx.el,'',{onTitleClick:titleAction});
}
async function showIndexExtract(book,link,title,caption,anchorEl){
  if(!book||!link)return false;
  const aux=(book.extractIndex&&book.contentKey)?book:(await getBookAux(book.id,book.gen)||{});
  const key=String(link||'').replace(/^jwpub:\/\//i,'').split('$p/')[0];
  const loc=aux.extractIndex&&aux.extractIndex[key];
  if(!loc||!Array.isArray(loc))return false;
  const pack=await getBookAsset(book.id,book.gen,`extract/${String(loc[0]).padStart(4,'0')}`);
  if(!pack||!pack.blob)return false;
  let cipher=null;
  try{cipher=new Uint8Array(await pack.blob.slice(Number(loc[1]),Number(loc[1])+Number(loc[2])).arrayBuffer())}catch(e){return false}
  const ki=bookContentKey({...book,...aux});
  if(!ki||!cipher)return false;
  let html='';
  try{html=(await decryptContentAny(cipher,ki)).html||''}catch(e){return false}
  if(!html)return false;
  const label=String(title||caption||t('参考摘录'));
  await showLinkPopover(label,`${caption?`<p class="dig-source-line">${safeText(caption)}</p>`:''}${html}`,book,anchorEl);
  return true;
}
async function openDigReference(a){
  if(!a)return false;
  const bookId=String(a.dataset.digBook||'');
  const link=String(a.dataset.digLink||'');
  const title=String(a.dataset.digTitle||'');
  const caption=String(a.dataset.digCaption||'');
  const book=bookId?(await allBooks()).find(b=>String(b.id)===bookId):null;
  const pub=parsePublicationLink(link);
  const targets=pub&&pub.targets&&pub.targets.length?pub.targets:(pub?[pub]:[]);
  for(const target of targets){
    try{
      const hits=await findDocsByMeps(Number(target.docId));
      if(!hits||!hits.length)continue;
      let openable=null;
      for(const hit of hits){
        const doc=await getBookDoc(hit.bookId,hit.docId);
        // Source-first books have no parsed body; opening them from here would
        // load a multi-hundred-MB SQLite file and can crash the tab (and drop
        // the lock screen). Use the packaged excerpt instead.
        if(doc&&(doc.html||doc.cipher)){openable={hit,doc};break}
      }
      if(openable){
        const full=await loadBook(openable.hit.bookId);
        const doc=full&&full.docs&&full.docs.find(d=>String(d.id)===String(openable.doc.id));
        if(full&&doc){await openDocInPopover(full,doc,a,target.paragraph?`p${target.paragraph}`:'');return true}
      }
    }catch(e){}
  }
  if(book&&await showIndexExtract(book,link,title,caption,a))return true;
  say(t('参考摘录'),`${caption?caption+'\n\n':''}${t('本地没有保存这条参考摘录的正文。')}`);
  return false;
}
async function tryIndexExtract(book,href,anchorEl){
  if(!book||!/^index$/i.test(String(book.publicationType||'')))return false;
  const first=String(href||'').replace(/^jwpub:\/\/p\//i,'p/').split('$p/')[0];
  return showIndexExtract(book,first,'',linkLabelText(anchorEl,t('参考摘录')),anchorEl);
}
async function doVerseAction(act){
  const ctx=verseActionState;if(!ctx)return;hideVerseActions();
  if(act==='xref'){
    if(!ctx.data.crossRefs&&!ctx.data.blockRefs){say(t('相关经文'),t('这份圣经是在旧版本导入的，没有串珠索引。请重新导入该圣经 PUB。'));return}
    await showBibleVerseRefs(ctx.el);
    return;
  }
  if(act==='note'){
    const label=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.label||''}`.trim();
    const quote=verseTextForCopy(ctx.el);
    const h={id:'verse-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(ctx.d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(ctx.d.mepsId||''),pid:'',quote,color:getDefaultHighlightColor(),noteId:null,createdAt:Date.now()};
    const note={id:noteIdForNew(),title:label,text:'',tagIds:[],bookId:String(currentBook.id),docId:String(ctx.d.id),verseId:String(ctx.verseNum),bibleBook:ctx.bookNum,bibleChapter:ctx.chapter,kind:'verse',createdAt:Date.now(),updatedAt:Date.now()};
    await openAnnotationEditor(h,note,true,{virtual:true,data:{kind:'verse',verseId:String(ctx.verseNum),bibleBook:ctx.bookNum,bibleChapter:ctx.chapter}});return;
  }
  if(act==='copy'){
    const text=verseTextForCopy(ctx.el);
    try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(text);else await copyText(text);say(t('已复制'),t('经文已复制。'))}catch(e){say(t('复制失败'),e.message||String(e))}
  }
}
