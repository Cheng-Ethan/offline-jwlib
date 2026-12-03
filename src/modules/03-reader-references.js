// Cross-reference panels: block info, Bible reference lists and verse actions.
function bibleBookNumForNode(el){
  try{
    const v=el&&el.closest?el.closest('.v'):null;
    if(v){const ctx=verseContext(v);if(ctx)return ctx.bookNum}
    const d=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
    const m=String(d&&d.id||'').match(/^bible-(\d+)-(\d+)$/);
    if(m)return Number(m[1]);
  }catch(e){}
  return 0;
}
async function showBlockInfo(block){
  if(!block)return;
  try{
    const scope=hlRoot()||$('article');const sections=[];const seenFn=new Set(),bibleState={loaded:new Map(),metas:null};
    [...block.querySelectorAll('.fn[data-fnid]')].slice(0,20).forEach(node=>{
      const id=String(node.getAttribute('data-fnid')||'');if(!id||seenFn.has(id))return;seenFn.add(id);
      const target=footnoteTarget(scope,id)||footnoteTarget($('article'),id);
      sections.push({label:(node.dataset.fnSymbol||'*')+' '+t('脚注'),html:target?footnoteBodyHtml(target):'<p class="xref-empty">'+t('没有找到对应的脚注正文。')+'</p>'});
    });
    // Bible cross-reference markers ("串珠") keep their references in the
    // publication's block index, not in an anchor. Resolve them here so a
    // paragraph shows the same reference label plus verse text as a verse does.
    const data=currentBook&&currentBook.bibleData||null;
    const bookNum=bibleBookNumForNode(block);
    const seenXref=new Set();
    for(const node of [...block.querySelectorAll('.m[data-mid]')].slice(0,8)){
      const mid=String(node.getAttribute('data-mid')||'');if(!mid||seenXref.has(mid))continue;seenXref.add(mid);
      const refs=sortBibleRefItems(bookNum&&data?(data.blockRefs||{})[`${bookNum}:${mid}`]||[]:[]);
      if(!refs.length)continue;
      const shown=refs.slice(0,8);
      let out='';
      for(let i=0;i<shown.length;i++){
        const item=shown[i];
        const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
        const found=await localBibleRange(range,bibleState);
        const label=xrefLabel({data:found?found.book.bibleData:data||{}},item);
        out+=`<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a data-jwlink="${String(xrefHref({data:found?found.book.bibleData:data||{}},item)).replace(/"/g,'&quot;')}">${safeText(label)}</a></p>${found?found.html:'<p class="xref-empty">'+t('本地没有对应经文正文')+'</p>'}</div>`;
      }
      sections.push({label:t('相关经文')+`（${refs.length}）`,html:out});
    }
    const links=[...block.querySelectorAll('a[data-jwlink]')].slice(0,12),seenLinks=new Set();
    for(const a of links){
      if(a.closest('.m[data-mid],.fn'))continue;
      const href=String(a.dataset.jwlink||'');if(!href||seenLinks.has(href))continue;seenLinks.add(href);
      const section=await publicationLinkSection(a,bibleState);
      if(section)sections.push(section);
    }
    [...block.querySelectorAll('a[data-external-link]')].slice(0,5).forEach(a=>{
      const label=linkLabelText(a,t('相关链接'));
      sections.push({label:t('相关链接'),html:`<p>${safeText(label)}</p><p class="xref-empty">${t('这是一个外部网页链接，当前离线阅读器不会尝试联网打开。')}</p>`});
    });
    if(!sections.length){say(t('段落信息'),t('这一段没有可显示的脚注或相关链接。'));return}
    const html=sections.map(x=>`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(x.label)}</p>${x.html}</div>`).join('');
    await showLinkPopover(t('段落信息'),html,currentBook,block);
  }catch(e){
    try{console.warn('paragraph info failed',e)}catch(_e){}
    say(t('段落信息'),t('无法读取这一段的信息。'));
  }
}
async function doBlockAction(act){
  const state=blockActionState;if(!state||!state.el)return;
  const block=state.el,quote=blockText(block);
  hideContextActions();
  if(act==='info'){await showBlockInfo(block);return}
  if(act==='copy'){
    if(!quote)return;
    try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(quote);else await copyText(quote);say(t('已复制'),quote.slice(0,160))}catch(e){say(t('复制失败'),e.message||String(e))}
    return;
  }
  if(act==='note'){
    if(!quote)return;
    const d=currentBook&&currentBook.docs[currentIndex];if(!d)return;
    const pid=block.getAttribute('data-pid')||'',blockIndex=hlBlocks(hlRoot()).indexOf(block);
    const h={id:'block-note-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid,blockIndex,quote:quote.slice(0,600),color:getDefaultHighlightColor(),noteId:null,createdAt:Date.now()};
    const note={id:noteIdForNew(),title:quote.slice(0,40)||t('段落笔记'),text:'',tagIds:[],bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid,blockIndex,kind:'paragraph',createdAt:Date.now(),updatedAt:Date.now()};
    await openAnnotationEditor(h,note,true,{virtual:true,data:{kind:'paragraph',pid}});
  }
}
function bibleRefSortKey(item){
  return [Number(item&&item.b)||0,Number(item&&item.c)||0,Number(item&&item.v)||0,Number(item&&item.ec)||Number(item&&item.c)||0,Number(item&&item.e)||Number(item&&item.v)||0];
}
function sortBibleRefItems(items){
  return (Array.isArray(items)?items.slice():[]).sort((a,b)=>{
    const x=bibleRefSortKey(a),y=bibleRefSortKey(b);
    for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];
    return 0;
  });
}
function xrefNumberHtml(index){
  return `<span class="xref-num" aria-hidden="true">${Number(index)+1}</span>`;
}
function xrefLabel(ctx,item){
  if(!item)return '';
  const end=Number(item.ec)!==Number(item.c)?`–${item.ec}:${item.e}`:Number(item.e)!==Number(item.v)?`–${item.e}`:'';
  return `${chineseBibleBookName(ctx.data,item.b)} ${item.c}:${item.v}${end}`;
}
function xrefHref(ctx,item){
  const ver=String((ctx.data.versionCodes||[])[0]||'NWTR');
  const end=Number(item.ec)!==Number(item.c)||Number(item.e)!==Number(item.v)?`-${item.b}:${Number(item.ec)||item.c}:${item.e}`:'';
  return `jwpub://b/${ver}/${item.b}:${item.c}:${item.v}${end}`;
}
function verseTextForCopy(el){
  try{
    const region=el&&el.closest?el.closest('.v,.bible-verse')||el:el;
    const ctx=verseContext(region);
    const regions=ctx?verseElementsForContext(ctx):(region?[region]:[]);
    const parts=[];
    for(const node of regions){
      const clone=node.cloneNode(true);
      clone.querySelectorAll('rt,rp,sup,.tt,.cl,.m,.fn,.vl,.fcc').forEach(n=>n.remove());
      const text=String(clone.innerText||clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
      if(text)parts.push(text);
    }
    return parts.join(' ').replace(/\s+/g,' ').trim();
  }catch(e){return String(el&&el.textContent||'').trim()}
}
async function showBibleRefList(items,anchor,title,markerLabel){
  const data=currentBook&&currentBook.bibleData||{};
  const ordered=sortBibleRefItems(items);
  if(!ordered.length){say(title,t('没有找到相关经文。'));return}
  const shown=ordered.slice(0,20);
  const out=shown.map((item,i)=>{
    const label=xrefLabel({data},item),href=xrefHref({data},item);
    return `<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a href="${String(href).replace(/"/g,'&quot;')}">${safeText(label)}</a></p><div class="xref-content" data-xref-index="${i}"><p class="xref-empty">${t('正在读取…')}</p></div></div>`;
  });
  if(ordered.length>20)out.push(`<p class="xref-more">${t('仅显示前 20 条')}</p>`);
  const label=(markerLabel?markerLabel+' · ':'')+title+`（${ordered.length}）`;
  const html=`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(label)}</p>${out.join('')}</div>`;
  const body=await showLinkPopover(title,html,currentBook,anchor);
  for(let i=0;i<shown.length;i++){
    if(!body||!body.isConnected||!linkPanelOpen())return;
    const item=shown[i];
    const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
    let content='';
    try{const r=await bibleRangeHtml(currentBook,range);content=r.html||''}catch(e){}
    const box=body.querySelector('[data-xref-index="'+i+'"]');
    if(box){box.innerHTML=content||`<p class="xref-empty">${t('没有找到经文正文。')}</p>`;applyPinyinDom(box)}
    await new Promise(r=>setTimeout(r,0));
  }
}
async function showBibleBlockRefs(el,mid){
  const data=currentBook&&currentBook.bibleData||{};
  const v=el.closest&&el.closest('.v');
  let bookNum=0;
  if(v){const ctx=verseContext(v);if(ctx)bookNum=ctx.bookNum}
  if(!bookNum){const d=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];const m=String(d&&d.id||'').match(/^bible-(\d+)-(\d+)$/);if(m)bookNum=Number(m[1])}
  if(!bookNum){say(t('相关经文'),t('无法确定当前经卷。'));return}
  const refs=(data.blockRefs||{})[`${bookNum}:${String(mid)}`];
  if(!refs){say(t('相关经文'),t('这份圣经没有串珠索引，请重新导入该圣经 PUB。'));return}
  const markerLabel=String(el.dataset.fnSymbol||el.textContent||'').replace(/\s+/g,' ').trim();
  await showBibleRefList(refs,el,t('相关经文'),markerLabel);
}
async function showBibleVerseRefs(el){
  const region=el&&el.closest?el.closest('.bible-verse,.v')||el:el;
  const ctx=verseContext(region);
  if(!ctx){
    // Some editions wrap verse numbers differently. Never leave the tap with
    // no response: fall back to the paragraph information panel instead.
    await showBlockInfo(el&&el.closest?el.closest('p,li,blockquote,[data-pid]')||el:el);
    return;
  }
  // A verse may be drawn as several .v spans. Read markers and links from all
  // of them so the open-book panel describes the whole verse.
  const regions=verseElementsForContext(ctx);
  const scope=(regions[0]||region).closest('.publication-content')||$('article');
  const sections=[],fillers=[],seenFn=new Set(),seenXref=new Set(),seenLinks=new Set();
  const bibleState={loaded:new Map(),metas:null};
  for(const part of regions){
    for(const node of part.querySelectorAll('.fn[data-fnid],.m[data-mid]')){
      if(node.classList.contains('fn')){
        const id=String(node.getAttribute('data-fnid')||'');if(!id||seenFn.has(id))continue;seenFn.add(id);
        const target=footnoteTarget(scope,id);
        sections.push({label:(node.dataset.fnSymbol||'*')+' '+t('脚注'),html:target?footnoteBodyHtml(target):'<p class="xref-empty">'+t('没有找到对应的脚注正文。')+'</p>'});
      }else{
        const mid=String(node.getAttribute('data-mid')||'');if(!mid||seenXref.has(mid))continue;seenXref.add(mid);
        const refs=sortBibleRefItems((ctx.data.blockRefs||{})[`${ctx.bookNum}:${mid}`]||[]);
        if(!refs.length)continue;
        const markerLabel=String(node.dataset.fnSymbol||String(node.textContent||'')).replace(/\s+/g,' ').trim();
        const label=(markerLabel?markerLabel+' · ':'')+t('相关经文')+`（${refs.length}）`;
        const idx=sections.length;sections.push({label,html:`<div data-verse-ref="${idx}"><p class="xref-empty">${t('正在读取…')}</p></div>`});
        fillers.push({idx,refs});
      }
    }
  }
  // A citation row carries both its source verse and its margin block, so the
  // margin markers above already list every reference of this verse. Only add
  // verse-level references that no marker covered, never a duplicate block.
  const refKey=x=>`${x.b}:${x.c}:${x.v}-${Number(x.ec)||x.c}:${Number(x.e)||x.v}`;
  const shownRefs=new Set();fillers.forEach(f=>f.refs.forEach(x=>shownRefs.add(refKey(x))));
  const verseRefs=sortBibleRefItems(((ctx.data.crossRefs||{})[ctx.key]||[]).filter(x=>!shownRefs.has(refKey(x))));
  if(verseRefs.length){const idx=sections.length;sections.push({label:t('相关经文')+`（${verseRefs.length}）`,html:`<div data-verse-ref="${idx}"><p class="xref-empty">${t('正在读取…')}</p></div>`});fillers.push({idx,refs:verseRefs});}
  // Links written directly in this verse: Bible references and cited articles.
  const verseLinks=[],externalLinks=[];
  for(const part of regions){
    verseLinks.push(...part.querySelectorAll('a[data-jwlink]'));
    externalLinks.push(...part.querySelectorAll('a[data-external-link]'));
  }
  for(const a of verseLinks.slice(0,12)){
    if(a.closest('.m[data-mid],.fn'))continue;
    const href=String(a.dataset.jwlink||'');if(!href||seenLinks.has(href))continue;seenLinks.add(href);
    const section=await publicationLinkSection(a,bibleState);
    if(section)sections.push(section);
  }
  for(const a of externalLinks.slice(0,5)){
    const label=linkLabelText(a,t('相关链接'));
    sections.push({label:t('相关链接'),html:`<p>${safeText(label)}</p><p class="xref-empty">${t('这是一个外部网页链接，当前离线阅读器不会尝试联网打开。')}</p>`});
  }
  if(!sections.length){say(t('经文信息'),t('这一节没有可显示的脚注或相关经文。'));return}
  const data=ctx.data;
  const html=sections.map(x=>`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(x.label)}</p>${x.html}</div>`).join('');
  const tab=readerSessionTab||readerOriginSection||primarySection||'bible';
  const titleAction=async()=>{closeLinkPopover();await openBibleChapterReader(currentBook.id,ctx.bookNum,ctx.chapter,ctx.verseNum,tab)};
  const titleText=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.verseNum}`;
  const body=await showLinkPopover(titleText,html,currentBook,regions[0]||region,'',{onTitleClick:titleAction});
  for(const fill of fillers){
    if(!body||!body.isConnected||!linkPanelOpen())return;
    const ordered=sortBibleRefItems(fill.refs),shown=ordered.slice(0,20);
    let out='';
    for(let i=0;i<shown.length;i++){
      const item=shown[i];
      const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
      let content='';try{const r=await bibleRangeHtml(currentBook,range);content=r.html||''}catch(e){}
      // These links are inserted after showLinkPopover has sanitised the panel,
      // so write data-jwlink directly to keep them routed by the offline reader.
      out+=`<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a data-jwlink="${String(xrefHref({data},item)).replace(/"/g,'&quot;')}" role="link" style="cursor:pointer">${safeText(xrefLabel({data},item))}</a></p>${content||'<p class="xref-empty">'+t('没有找到经文正文。')+'</p>'}</div>`;
      await new Promise(r=>setTimeout(r,0));
    }
    if(ordered.length>20)out+=`<p class="xref-more">${t('仅显示前 20 条')}</p>`;
    const box=body.querySelector('[data-verse-ref="'+fill.idx+'"]');if(box){box.innerHTML=out||`<p class="xref-empty">${t('没有找到相关经文。')}</p>`;applyPinyinDom(box)}
  }
}
