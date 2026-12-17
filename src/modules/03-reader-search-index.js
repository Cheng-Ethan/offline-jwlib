// Search index side: publication records, publication/Bible search and the
// chapter verse index used by reader search.
function publicationSearchKey(meta){return String(meta.id)+':'+String(meta.gen||'')}
async function publicationSearchRecord(meta){
  const key=publicationSearchKey(meta);
  let rec=publicationSearchCache.get(key);
  if(rec){publicationSearchCache.delete(key);publicationSearchCache.set(key,rec);return rec}
  const book=await loadBook(meta.id);
  if(!book)return null;
  const docs=[];
  for(const d of book.docs||[]){
    let html=String(d&&d.html||'');
    if(!html&&d.cipher)html=await decryptBookCipher(book,d.cipher);
    else if(!html)html=await ensureDocHtml(book,d);
    const blocks=[];
      const doc=new DOMParser().parseFromString(html,'text/html');
      doc.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
      const hasPid=!!doc.querySelector('[data-pid]');
      const nodes=hasPid?[...doc.querySelectorAll('[data-pid]')]:[...doc.querySelectorAll('p,li,h1,h2,h3,blockquote')];
      for(const node of nodes){
        const text=normalizeText(node.textContent);
        if(text)blocks.push({pid:node.getAttribute('data-pid')||'',text});
      }
    docs.push({docId:d.id,title:d.title||'',blocks});
  }
  rec={meta,docs};publicationSearchCache.set(key,rec);
  while(publicationSearchCache.size>PUBLICATION_SEARCH_CACHE_MAX)publicationSearchCache.delete(publicationSearchCache.keys().next().value);
  return rec;
}
async function searchAllPublicationsForReader(run,q,status){
  const metas=await searchScopeMetas();if(run!==readerSearchRunId)return;
  const lower=normalizeText(q).toLowerCase(),hits=[],seen=new Set();
  let truncated=false;
  if(!metas.length){
    if(readerSearchScope==='selected'){
      readerSearchStatus($('readerSearchResults'),t('还没有选择出版物。'));
      renderReaderSearchScope();
      return;
    }
  }
  for(let i=0;i<metas.length;i++){
    if(run!==readerSearchRunId)return;
    const meta=metas[i],bookTitle=String(meta.displayTitle||meta.title||'');
    status.textContent=`${t('搜索中…')} ${i+1}/${metas.length}`;
    const rec=await publicationSearchRecord(meta);
    if(!rec){await new Promise(r=>setTimeout(r,0));continue}
    let bookHits=0;
    for(const d of rec.docs){
      const docTitle=String(d.title||''),docTitleKey=normalizeText(docTitle).toLowerCase();
      if(docTitleKey&&docTitleKey.includes(lower)){
        const key=meta.id+':'+d.docId+':title';
        if(!seen.has(key)){seen.add(key);hits.push({bookId:meta.id,docId:d.docId,pid:'',label:docTitle,text:docTitle,groupKey:meta.id,groupTitle:bookTitle});bookHits++}
      }
      for(const block of d.blocks){
        if(!block.text.toLowerCase().includes(lower))continue;
        const key=meta.id+':'+d.docId+':'+(block.pid||block.text.slice(0,40));
        if(seen.has(key))continue;seen.add(key);
        hits.push({bookId:meta.id,docId:d.docId,pid:block.pid,label:docTitle||bookTitle,text:block.text,groupKey:meta.id,groupTitle:bookTitle});
        bookHits++;
        if(bookHits>=READER_SEARCH_BOOK_LIMIT){truncated=true;break}
      }
      if(bookHits>=READER_SEARCH_BOOK_LIMIT)break;
    }
    if(hits.length>=READER_SEARCH_TOTAL_LIMIT){truncated=true;break}
    await new Promise(r=>setTimeout(r,0));
  }
  if(run!==readerSearchRunId)return;
  renderReaderSearchHits(q,hits,async hit=>{
    const book=await loadBook(hit.bookId);if(!book)return;
    const docId=hit.docId||(book.docs&&book.docs[0]&&book.docs[0].id);
    let opened=false;
    if(docId!==undefined&&docId!==null)opened=await openDocInBook(book,docId,hit.pid?'#p'+hit.pid:'',readerSearchTab);
    else opened=await openBook(book.id);
    if(opened){
      const target=readerSearchPublicationTarget(hit);
      if(target)revealReaderSearchTargets(target,()=>showBlockActions(target));
    }
  });
  if(truncated){
    const box=$('readerSearchResults');
    if(box){const note=document.createElement('div');note.className='reader-search-status';note.textContent=t('结果较多，已显示前面的部分。可以缩小搜索范围。');box.appendChild(note)}
  }
}
async function searchBibleForReader(run,q,status){
  const book=readerSearchBook;if(!book||!book.bibleData)return;
  const cache=await ensureBibleSearchIndex(book,run,status);
  if(run!==readerSearchRunId)return;
  const data=book.bibleData,lower=normalizeText(q).toLowerCase(),hits=[];
  const keys=[...cache.keys()].sort((a,b)=>{const x=a.split(':').map(Number),y=b.split(':').map(Number);return x[0]-y[0]||x[1]-y[1]});
  for(const key of keys){
    if(run!==readerSearchRunId)return;
    const parts=key.split(':'),b=Number(parts[0]),c=Number(parts[1]);
    const groupTitle=`${chineseBibleBookName(data,b)} ${c}`;
    let chapterHits=0;
    for(const verse of cache.get(key)||[]){
      if(!verse.text.toLowerCase().includes(lower))continue;
      hits.push({b,c,v:verse.v,text:verse.text,label:`${c}:${verse.v}`,groupKey:key,groupTitle});
      chapterHits++;
      if(chapterHits>=READER_SEARCH_BOOK_LIMIT)break;
    }
    if(hits.length>=READER_SEARCH_TOTAL_LIMIT)break;
  }
  renderReaderSearchHits(q,hits,async hit=>{
    const opened=await openBibleChapterReader(book.id,hit.b,hit.c,hit.v,readerSearchTab||'bible');
    if(opened){
      const targets=readerSearchBibleTargets(hit.b,hit.c,hit.v);
      if(targets.length)revealReaderSearchTargets(targets,()=>showVerseActions(targets[0]));
    }
  });
}
async function ensureBibleSearchIndex(book,run,status){
  const data=book&&book.bibleData;if(!data)return new Map();
  const cacheKey=String(book.id)+':'+String(book.gen||'');
  let cache=bibleSearchCache.get(cacheKey);
  if(!cache){cache=new Map();bibleSearchCache.set(cacheKey,cache)}
  const allKeys=Object.keys(data.chapterIndex&&Object.keys(data.chapterIndex).length?data.chapterIndex:(data.chapters||{}));
  const todo=allKeys.filter(k=>!cache.has(k));
  if(todo.length)status.textContent=t('正在准备经文索引…')+` 0/${todo.length}`;
  let done=0;
  for(const key of todo){
    if(run!==readerSearchRunId)return cache;
    const parts=key.split(':'),b=Number(parts[0]),c=Number(parts[1]);
    let verses=[];try{verses=await bibleVersesForSearch(book,data,b,c)}catch(e){}
    cache.set(key,verses);done++;
    if(done%20===0||done===todo.length){
      if(run!==readerSearchRunId)return cache;
      status.textContent=t('正在准备经文索引…')+` ${done}/${todo.length}`;
      await new Promise(r=>setTimeout(r,0));
    }
  }
  if(run===readerSearchRunId)status.textContent=t('搜索中…');
  return cache;
}
async function bibleVersesForSearch(book,data,b,c){
  const key=`${b}:${c}`;
  const payload=await bibleChapterPayload(book.id,book.gen,data,b,c);
  let html='';
  if(payload.chapterContent){try{html=await decryptContent(bytes(payload.chapterContent),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)})}catch(e){}}
  if(html){const verses=versesFromChapterHtml(html);if(verses.length)return verses}
  if(sourceBackedOf(book)||sourceFirstEnabled()||sourceReadEnabled()||data.sourceOnly){
    try{
      const sourceHtml=await sourceBibleChapterHtml(book.id,b,c);
      if(sourceHtml){const verses=versesFromChapterHtml(sourceHtml);if(verses.length)return verses}
    }catch(e){}
  }
  const ch=data.chapters?.[key];if(!ch)return [];
  const out=[];
  for(const vr of payload.verses){
    if(!vr.content)continue;
    try{
      const text=await decryptContent(bytes(vr.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});
      const clean=plainText(text);
      const v=Number(String(vr.label||'').replace(/<[^>]+>/g,''))||(Number(vr.id)-Number(ch.firstNumberedVerseId||ch.firstVerseId)+1);
      if(clean)out.push({v,text:clean});
    }catch(e){}
  }
  return out;
}
function versesFromChapterHtml(html){
  const doc=new DOMParser().parseFromString(String(html||''),'text/html');
  const nodes=[...doc.querySelectorAll('.v')];
  const out=[];
  if(!nodes.length){
    doc.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,script,style').forEach(n=>n.remove());
    const text=normalizeText(doc.body?doc.body.textContent:'');
    if(text)out.push({v:1,text});
    return out;
  }
  const byVerse=new Map();
  for(const node of nodes){
    const m=/^v\d+-\d+-(\d+)/.exec(node.id||'');
    let num=m?Number(m[1]):0;
    if(!num){const label=node.querySelector('.vl,.cl');const n=parseInt(String(label&&label.textContent||''),10);if(Number.isFinite(n))num=n}
    node.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,script,style').forEach(n=>n.remove());
    const text=normalizeText(node.textContent);
    if(!num||!text)continue;
    if(!byVerse.has(num))byVerse.set(num,[]);
    byVerse.get(num).push(text);
  }
  for(const [v,parts] of byVerse)out.push({v,text:parts.join(' ')});
  return out;
}
