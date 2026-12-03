// Mapping between app books/notes and official Location/Note/UserMark rows.
// The official database stores a language-independent key symbol: periodicals use the
// root letters (w, g, mwb), everything else uses the unique English symbol
// (nwtsty, lfb, es25). The app's own `symbol` is localised, so never send it
// to an official Location.
function jwlPeriodicalRoot(book){
  if(!book)return '';
  const mp=(()=>{try{return book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  const type=String(book.publicationType||mp.publicationType||'').toLowerCase();
  const cats=[...(Array.isArray(book.categories)?book.categories:[]),...(Array.isArray(book.categoryCodes)?book.categoryCodes:[]),String(book.publicationCategorySymbol||'')].map(x=>String(x||'').toLowerCase());
  const english=String(book.uniqueEnglishSymbol||book.englishSymbol||mp.uniqueEnglishSymbol||mp.englishSymbol||'').toLowerCase();
  if(/meeting workbook/.test(type)||cats.includes('mwb')||/^mwb\d{2}$/.test(english))return 'mwb';
  if(/watchtower/.test(type)||cats.includes('w')||/^w\d{2}$/.test(english))return 'w';
  if(/awake/.test(type)||cats.includes('g')||/^g\d{2}$/.test(english))return 'g';
  return '';
}
function jwlOfficialKeySymbol(book){
  const root=jwlPeriodicalRoot(book);
  if(root)return root;
  const mp=(()=>{try{return book&&book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  return String(book&&(book.uniqueEnglishSymbol||book.englishSymbol)||mp.uniqueEnglishSymbol||mp.englishSymbol||book&&book.uniqueSymbol||book&&book.undatedSymbol||book&&book.symbol||'').trim();
}
function jwlBookSymbols(book){
  const mp=(()=>{try{return book&&book.manifestRaw&&book.manifestRaw.publication||{}}catch(e){return {}}})();
  const values=[jwlPeriodicalRoot(book),book&&book.symbol,book&&book.uniqueSymbol,book&&book.undatedSymbol,book&&book.englishSymbol,book&&book.uniqueEnglishSymbol,book&&keySymbolFor(book),mp.symbol,mp.uniqueSymbol,mp.undatedSymbol,mp.englishSymbol,mp.uniqueEnglishSymbol];
  return [...new Set(values.map(v=>String(v||'').trim().toLowerCase()).filter(Boolean))];
}
function jwlBookScore(book,loc){
  const l=jwlNaturalLocation(loc);
  if(!l.KeySymbol)return -1;
  const symbols=jwlBookSymbols(book);
  if(!symbols.includes(l.KeySymbol.trim().toLowerCase()))return -1;
  if(l.MepsLanguage!==null&&book&&book.lang!==undefined&&book.lang!==null&&Number(book.lang)!==Number(l.MepsLanguage))return -1;
  const issue=Number(l.IssueTagNumber||0);
  if(issue&&Number(book.issue||0)&&Number(book.issue)!==issue)return -1;
  let score=10;
  if(issue&&Number(book.issue||0)===issue)score+=8;
  else if(issue&&Number(book.year||0)===Math.floor(issue/10000))score+=3;
  if(l.BookNumber&&Number(book.chapterNumber||0))score+=1;
  return score;
}
function jwlChooseBook(books,loc){
  let best=null,bestScore=-1;
  for(const book of books){const s=jwlBookScore(book,loc);if(s>bestScore){best=book;bestScore=s}}
  return best;
}
async function jwlResolveLocation(loc,ctx){
  if(!loc)return {book:null,doc:null};
  const book=jwlChooseBook(ctx.books,loc);
  if(!book)return {book:null,doc:null};
  let doc=null;
  const l=jwlNaturalLocation(loc);
  if(l.DocumentId){
    const cached=ctx.docByMeps.get(l.DocumentId);
    const recs=cached||await findDocsByMeps(l.DocumentId);
    if(!cached)ctx.docByMeps.set(l.DocumentId,recs);
    const picked=recs.find(r=>String(r.bookId)===String(book.id))||recs[0]||null;
    doc=picked?{...picked,id:picked.docId}:null;
  }
  if(!doc&&l.BookNumber&&l.ChapterNumber){
    // A Bible is stored as 66 book documents plus chapter bodies. Chapters are
    // opened as synthetic docs named bible-<book>-<chapter>, so notes and
    // highlights must use that same doc id; its docs' chapterNumber is the book
    // number, not the chapter.
    const isBible=!!(book.hasBible||book.bibleData||book.bibleVersions||String(book.publicationType||'')==='Bible');
    if(isBible){
      const docId=`bible-${l.BookNumber}-${l.ChapterNumber}`;
      doc={id:docId,docId,mepsId:0,title:'',chapterNumber:l.ChapterNumber,bibleChapter:true};
    }else{
      let full=ctx.bookFull.get(book.id);
      if(!full){try{full=await loadBook(book.id);ctx.bookFull.set(book.id,full)}catch(e){ctx.bookFull.set(book.id,null)}}
      if(full&&Array.isArray(full.docs)){
        const picked=full.docs.find(d=>Number(d.chapterNumber)===Number(l.ChapterNumber))||null;
        doc=picked?{...picked,docId:picked.docId??picked.id}:null;
      }
    }
  }
  return {book,doc};
}
function jwlDocTextNode(html,pid){
  try{
    const parsed=new DOMParser().parseFromString(String(html||''),'text/html');
    let node=null;
    if(pid!==null&&pid!==undefined&&String(pid)!==''){
      try{node=parsed.querySelector('[data-pid="'+String(pid).replace(/"/g,'')+'"]')}catch(e){}
    }
    if(!node)return '';
    node.querySelectorAll('rt,rp,script,style,.pageNum').forEach(el=>el.remove());
    return String(node.textContent||'').replace(/\s+/g,' ').trim();
  }catch(e){return ''}
}
async function jwlDocBlockText(bookId,docId,pid){
  if(!bookId||!docId)return '';
  try{
    const doc=await getBookDoc(bookId,docId);
    return doc&&doc.html?jwlDocTextNode(doc.html,pid):'';
  }catch(e){return ''}
}
async function jwlRangeQuote(match,range){
  if(!match||!match.doc||Number(range.BlockType)!==1)return null;
  const text=await jwlDocBlockText(match.book&&match.book.id,match.doc.id,range.Identifier);
  if(!text)return null;
  const tokens=jwlTokensToRange(text,Number(range.StartToken||0),Number(range.EndToken||0),jwlLocaleFor(match.book));
  return {quote:tokens.quote,startOffset:tokens.startOffset,endOffset:tokens.endOffset};
}
