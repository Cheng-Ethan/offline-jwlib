// Daily-text publication helpers: date keys, labels and series detection.
function isDailyTextPublication(b){
  if(!b)return false;
  const mp=(()=>{try{return b.manifestRaw&&b.manifestRaw.publication||{}}catch(e){return {}}})();
  const path=Array.isArray(b.categoryPath)?b.categoryPath:[];
  const code=String(b.publicationCategorySymbol||(Array.isArray(b.categoryCodes)?b.categoryCodes[0]:'')||mp.publicationCategorySymbol||'').toLowerCase();
  const sym=String(b.uniqueEnglishSymbol||b.englishSymbol||b.uniqueSymbol||b.symbol||mp.uniqueEnglishSymbol||mp.englishSymbol||mp.uniqueSymbol||mp.symbol||'').toLowerCase();
  const type=String(b.publicationType||mp.publicationType||'').toLowerCase();
  const title=String(b.displayTitle||b.title||mp.displayTitle||mp.title||'').toLowerCase();
  return path[0]==='daily'||String(b.categoryId||'')==='daily'||code==='es'||/^es\d/.test(sym)||/daily.?text|examining the scriptures|每日经文|天天查考圣经/.test(type+' '+title);
}

function dailyDateKey(offset,year){
  const n=Number(offset);
  if(!Number.isFinite(n))return 0;
  if(n>19000101)return n;
  const d=new Date(Date.UTC(Number(year)||new Date().getFullYear(),0,1));
  d.setUTCDate(d.getUTCDate()+n);
  return d.getUTCFullYear()*10000+(d.getUTCMonth()+1)*100+d.getUTCDate();
}

function dailyDateLabel(key){
  const s=String(key||'');
  return /^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`:'';
}

function dailyMonthLabel(key){
  const s=String(key||'');
  return /^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}`:'';
}

function normalizeDailyBook(book){
  if(!book||!Array.isArray(book.dailyDocs)||!book.dailyDocs.length)return book;
  const year=Number(book.year)||new Date().getFullYear();
  const dated=[];
  for(const d of book.docs||[]){
    if(!d.datedText)continue;
    const key=dailyDateKey(d.dateOffset,year);
    if(!key)continue;
    d.dateKey=key;
    d.title=dailyDateLabel(key)||d.title;
    dated.push(d);
  }
  for(const dd of book.dailyDocs){
    const key=dailyDateKey(dd.dateOffset,year);
    if(key){dd.dateKey=key;dd.title=dailyDateLabel(key)||dd.title}
  }
  const toc=Array.isArray(book.toc)?book.toc.filter(t=>!t.datedText&&!String(t.nodeId||'').startsWith('dated-')&&!String(t.docId||'').startsWith('dated-')):[];
  if(toc.some(t=>t.docId!==null&&t.docId!==undefined)){
    book.toc=toc;
    return book;
  }
  const months=new Map();
  for(const d of dated){
    const month=Math.floor(d.dateKey/100);
    if(!months.has(month))months.set(month,d);
  }
  book.toc=[...months.entries()].sort((a,b)=>a[0]-b[0]).map(([month,d])=>({nodeId:`dated-month-${month}`,parentId:'-1',docId:d.id,title:dailyMonthLabel(d.dateKey),depth:0,group:false,datedMonth:true}));
  return book;
}
