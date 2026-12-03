// Text, date, locale and location-key helpers for official backups, plus the
// shared size/colour constants.
// ZIP central-directory copying and the small sql.js helpers used by official
// .jwlibrary import/export.

const JWL_MAX_ARCHIVE_BYTES=520*1024*1024;
const JWL_MAX_DB_BYTES=260*1024*1024;
const JWL_MAX_MANIFEST_BYTES=64*1024;
const JWL_MAX_MEMBERS=12000;
const JWL_SCHEMA_MIN=14;
const JWL_SCHEMA_MAX=16;
const JWL_REQUIRED_TABLES=['Note','Location','UserMark','BlockRange','Tag','TagMap'];
const JWL_COLOR_TO_INDEX={'#d9d9d9':0,'#ffea8f':1,'#bdf6ad':2,'#b4d9ff':3,'#ffadc6':4,'#ffcba3':5,'#edbdff':6,'#ffe66f':1,'#a6f29a':2,'#94cbff':3,'#ff9fba':4,'#ffc08c':5,'#dfa6ff':6,'#ffe892':1,'#bff2b3':2,'#b5d8ff':3,'#ffb1c6':4,'#ffcfa8':5,'#e8bcff':6,'#ffe066':1,'#a8e6a3':2,'#9cc9f5':3,'#ff9c9c':4,'#ffc17a':5,'#d7a6ff':6,'#ffe58a':1,'#b7e4c7':2,'#bcd9f2':3,'#f4b6b6':4};
const JWL_INDEX_TO_COLOR={0:'#d9d9d9',1:'#ffea8f',2:'#bdf6ad',3:'#b4d9ff',4:'#ffadc6',5:'#ffcba3',6:'#edbdff'};

function jwlHex(u8){
  let s='';
  for(let i=0;i<u8.length;i++)s+=u8[i].toString(16).padStart(2,'0');
  return s;
}
function jwlUuidBytes(u8){
  const b=new Uint8Array(u8.subarray(0,16));
  b[6]=(b[6]&0x0f)|0x40;
  b[8]=(b[8]&0x3f)|0x80;
  const h=jwlHex(b);
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
async function jwlStableGuid(seed){
  const digest=await sha256Digest(new TextEncoder().encode('offline-library:jwl:'+String(seed)));
  return jwlUuidBytes(digest);
}
function jwlParseTime(v){
  if(v===null||v===undefined||v==='')return 0;
  const n=Number(v);
  if(Number.isFinite(n)&&n>100000000000)return n;
  const ms=Date.parse(String(v));
  return Number.isFinite(ms)?ms:0;
}
function jwlIsoDate(ms){
  const d=new Date(Number(ms)||Date.now());
  return d.toISOString().replace(/\.\d{3}Z$/,'Z');
}
// iOS writes local ISO timestamps with a numeric offset (for example
// 2026-12-02T13:47:26+0800), while Android writes UTC with Z. Keep whichever
// style the supplied base uses.
function jwlIsoLocal(d){
  const pad=n=>String(n).padStart(2,'0');
  const off=-d.getTimezoneOffset();
  const sign=off>=0?'+':'-';
  const abs=Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs/60))}${pad(abs%60)}`;
}
function jwlDateInBaseStyle(baseValue,ms){
  const base=String(baseValue||'');
  const date=new Date(Number(ms)||Date.now());
  if(base.includes('T')&&/[+-]\d{2}:?\d{2}$/.test(base))return jwlIsoLocal(date);
  return jwlIsoDate(date);
}
function jwlCleanText(v){return String(v??'').replace(/\r\n?/g,'\n').trim()}
function jwlTextKey(v){return jwlCleanText(v).toLowerCase().replace(/\s+/g,' ')}
function jwlColorFromIndex(i){return JWL_INDEX_TO_COLOR[Number(i)]||'#ffea8f'}
function jwlColorIndex(color){return JWL_COLOR_TO_INDEX[String(color||'').toLowerCase()]||1}

// The official database numbers word tokens, not whitespace-separated chunks:
// Chinese and Japanese verses have many words without spaces. Intl.Segmenter
// gives the same kind of language-aware segmentation in modern browsers.
const JWL_LOCALE_BY_LANG={0:'en',1:'es',2:'de',3:'fr',4:'it',5:'pt',6:'nl',7:'ja',8:'ko',9:'ru',11:'pl',279:'zh'};
function jwlLocaleFor(book){
  if(!book)return '';
  return JWL_LOCALE_BY_LANG[Number(book.lang)]||'';
}
const JWL_SEGMENTERS={};
function jwlWordSpans(text,locale){
  const s=String(text??'');
  const out=[];
  try{
    if(typeof Intl!=='undefined'&&Intl.Segmenter){
      const key=locale||'';
      const segmenter=JWL_SEGMENTERS[key]||(JWL_SEGMENTERS[key]=new Intl.Segmenter(locale||undefined,{granularity:'word'}));
      for(const part of segmenter.segment(s)){
        if(!part.isWordLike)continue;
        out.push({start:part.index,end:part.index+part.segment.length,text:part.segment});
      }
      if(out.length)return out;
    }
  }catch(e){}
  const re=/\S+/g;
  let m;
  while((m=re.exec(s)))out.push({start:m.index,end:m.index+m[0].length,text:m[0]});
  return out;
}
// Convert a character range inside one block to the word indexes the official
// database stores in BlockRange.StartToken/EndToken.
function jwlTokenRange(text,start,end,locale){
  const s=String(text??'');
  const spans=jwlWordSpans(s,locale);
  if(!spans.length)return {startToken:0,endToken:0,quote:''};
  let a=Math.max(0,Math.min(Number(start)||0,s.length));
  let b=Math.max(a,Math.min(Number.isFinite(Number(end))?Number(end):a+1,s.length));
  let first=-1,last=-1;
  for(let i=0;i<spans.length;i++){
    if(spans[i].end>a&&first<0)first=i;
    if(spans[i].start<b)last=i;
  }
  if(first<0)first=Math.min(spans.length-1,Math.max(0,last));
  if(last<first)last=first;
  // StartToken is 0-based and EndToken is exclusive: a whole 13-word verse is
  // stored as 0..13, not 0..12.
  return {startToken:first,endToken:last+1,quote:s.slice(a,b).trim()};
}
function jwlTokensToRange(text,startToken,endToken,locale){
  const s=String(text??'');
  const spans=jwlWordSpans(s,locale);
  if(!spans.length)return {startOffset:0,endOffset:0,quote:''};
  const a=Math.max(0,Math.min(Number(startToken)||0,spans.length-1));
  const endIndex=Number.isFinite(Number(endToken))?Number(endToken)-1:a;
  const b=Math.max(a,Math.min(endIndex,spans.length-1));
  return {startOffset:spans[a].start,endOffset:spans[b].end,quote:s.slice(spans[a].start,spans[b].end)};
}
function jwlNaturalLocation(loc){
  const l=loc||{};
  // Empty strings and NULL mean the same thing in the official schema. Keep
  // NULL so a lookup matches rows written by the official app.
  const text=v=>v===null||v===undefined||String(v)===''?null:String(v);
  return {
    KeySymbol:text(l.KeySymbol),
    IssueTagNumber:Number(l.IssueTagNumber||0),
    MepsLanguage:l.MepsLanguage===null||l.MepsLanguage===undefined?null:Number(l.MepsLanguage),
    DocumentId:l.DocumentId===null||l.DocumentId===undefined?null:Number(l.DocumentId),
    Track:l.Track===null||l.Track===undefined?null:Number(l.Track),
    BookNumber:l.BookNumber===null||l.BookNumber===undefined?null:Number(l.BookNumber),
    ChapterNumber:l.ChapterNumber===null||l.ChapterNumber===undefined?null:Number(l.ChapterNumber),
    Type:Number(l.Type||0),
    Specialty:text(l.Specialty),
    Edition:text(l.Edition)
  };
}
function jwlLocationKey(loc){
  const l=jwlNaturalLocation(loc);
  return [l.KeySymbol,l.IssueTagNumber,l.MepsLanguage??'',l.DocumentId??'',l.Track??'',l.BookNumber??'',l.ChapterNumber??'',l.Type,l.Specialty,l.Edition].join('\u001f');
}
