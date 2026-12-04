// Meeting workbook weeks and Watchtower study articles.

const MONTH_NUMBERS={january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12,jan:1,feb:2,mar:3,apr:4,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12};
function monthNumber(name){return MONTH_NUMBERS[String(name||'').toLowerCase()]||0}
function parseWeekRange(title,fallbackYear){
  const s=String(title||'').replace(/[\u200b-\u200d]/g,'').replace(/[（(][^）)]*[）)]/g,' ').replace(/\s+/g,' ').trim();
  const fallback=Number(fallbackYear)||new Date().getFullYear();
  let m=s.match(/(?:(\d{4})\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]?\s*(?:[-~～至–—]|부터)\s*(?:(\d{4})\s*[年년]\s*)?(?:(\d{1,2})\s*[月월]\s*)?(\d{1,2})\s*[日일]?/);
  if(m){
    const sy=Number(m[1]||fallback),sm=Number(m[2]),sd=Number(m[3]),em=Number(m[5]||sm),ed=Number(m[6]);
    if(sm>=1&&sm<=12&&em>=1&&em<=12&&sd>=1&&sd<=31&&ed>=1&&ed<=31){
      let ey=Number(m[4]||sy);if(!m[4]&&em<sm)ey=sy+1;
      return {start:sy*10000+sm*100+sd,end:ey*10000+em*100+ed};
    }
  }
  m=s.match(/(?:(\d{4})\s+)?([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\s*(?:[-–—~]|to)\s*(?:([A-Za-z]{3,9})\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i);
  if(m){
    const sm=monthNumber(m[2]),em=monthNumber(m[5]||m[2]),sd=Number(m[3]),ed=Number(m[6]);
    if(sm&&em&&sd>=1&&sd<=31&&ed>=1&&ed<=31){
      const sy=Number(m[1]||m[4]||fallback);let ey=Number(m[7]||sy);if(!m[7]&&em<sm)ey=sy+1;
      return {start:sy*10000+sm*100+sd,end:ey*10000+em*100+ed};
    }
  }
  return null;
}
function extractMeetingParts(html){
  try{
    const doc=new DOMParser().parseFromString(String(html||''),'text/html');
    doc.querySelectorAll('rt,rp,script,style,figure,img').forEach(n=>n.remove());
    const out=[];
    doc.querySelectorAll('h2,h3').forEach(el=>{
      const title=(el.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
      if(!title)return;
      out.push({tag:el.tagName.toLowerCase(),title,anchor:el.id||''});
    });
    return out;
  }catch(e){return []}
}
async function loadMeetingWeeks(items){
  const todayKey=dateKey(new Date());
  let fallback=null;
  for(const b of items){
    const full=await loadBook(b.id);if(!full)continue;
    const weekDocs=full.docs.filter(d=>!d.datedText&&Number(d.documentClass)===106);
    const weekIds=new Set(weekDocs.map(d=>String(d.id)));
    const dated=(full.datedTexts||[]).filter(dt=>weekIds.has(String(dt.documentId))&&Number(dt.firstDateOffset)>0);
    let weeks=dated.map(dt=>{const doc=weekDocs.find(d=>String(d.id)===String(dt.documentId));return doc?{doc,range:{start:dateOffsetKey(dt.firstDateOffset,full.year),end:dateOffsetKey(dt.lastDateOffset||dt.firstDateOffset,full.year)}}:null}).filter(x=>x&&x.range.start&&x.range.end);
    if(!weeks.length)weeks=weekDocs.map(d=>({doc:d,range:parseWeekRange(d.title,full.year)})).filter(x=>x.range);
    if(!weeks.length)continue;
    weeks.sort((a,b)=>a.range.start-b.range.start);
    const data={book:full,weeks};
    if(weeks.some(w=>todayKey>=w.range.start&&todayKey<=w.range.end))return data;
    if(!fallback)fallback=data;
  }
  return fallback;
}

async function watchtowerArticlesFor(book){
  const metaArticles=Array.isArray(book.watchtowerStudyArticles)?book.watchtowerStudyArticles:[];
  if(metaArticles.length&&metaArticles.every(a=>Number(a.firstDateOffset)>0))return metaArticles;
  const full=await loadBook(book.id);if(!full)return metaArticles;
  const datedByDoc=new Map((full.datedTexts||[]).map(dt=>[String(dt.documentId),dt]));
  const datedRows=(full.datedTexts||[]).filter(dt=>Number(dt.firstDateOffset)>0).sort((a,b)=>Number(a.firstDateOffset)-Number(b.firstDateOffset));
  const docs=(full.docs||[]).filter(d=>Number(d.documentClass)===40&&!d.datedText).sort((a,b)=>Number(a.id)-Number(b.id));
  const out=docs.map(d=>{const dt=datedByDoc.get(String(d.id));return {docId:d.id,mepsId:Number(d.mepsId||0),title:d.title||'',contextTitle:d.contextTitle||plainText(d.contextTitleRich||''),firstDateOffset:dt?Number(dt.firstDateOffset):null,lastDateOffset:dt?Number(dt.lastDateOffset??dt.firstDateOffset):null}});
  // Study-edition JWPUBs often attach every DatedText row to the table of
  // contents document instead of each STUDY ARTICLE document. Pair the dated
  // rows with the articles in reading order so existing imports still show the
  // current week without being re-imported.
  if(!out.some(a=>Number(a.firstDateOffset)>0)&&datedRows.length&&docs.length){
    const directlyMatched=datedRows.some(dt=>docs.some(d=>String(d.id)===String(dt.documentId)));
    if(!directlyMatched){const n=Math.min(datedRows.length,docs.length);for(let i=0;i<n;i++){out[i].firstDateOffset=Number(datedRows[i].firstDateOffset);out[i].lastDateOffset=Number(datedRows[i].lastDateOffset??datedRows[i].firstDateOffset)}}
  }
  return out.length?out:metaArticles;
}
async function findWatchtowerStudy(books){
  const todayKey=dateKey(new Date());const all=[];
  for(const b of books){
    if(!(Array.isArray(b.watchtowerStudyArticles)||String(b.publicationType||'').toLowerCase().includes('watchtower')||/watchtower|study/.test(String(categoryPath(b)[1]||''))))continue;
    const arts=await watchtowerArticlesFor(b);
    for(const a of arts){const range=(a.firstDateOffset&&a.lastDateOffset)?{start:dateOffsetKey(a.firstDateOffset,b.year),end:dateOffsetKey(a.lastDateOffset,b.year)}:parseWeekRange(String(a.contextTitle||'').replace(/[\u200b-\u200d]/g,''),b.year);if(range)all.push({book:b,article:a,range})}
  }
  all.sort((a,b)=>a.range.start-b.range.start);
  return all.find(x=>todayKey>=x.range.start&&todayKey<=x.range.end)||all.find(x=>x.range.start>=todayKey)||all[all.length-1]||null;
}
function meetingDateRangeLabel(own,start,end){
  const raw=String(own||'').replace(/[\u200b-\u200d]/g,' ').replace(/\s+/g,' ').trim();
  if(raw)return raw;
  const s=dailyDateLabel(start),e=dailyDateLabel(end);
  return s&&e?`${s} – ${e}`:'';
}
async function renderWatchtowerMeetings(books){
  const wt=await findWatchtowerStudy(books);
  const wtPanel=sectionPanel(t('守望台研经班聚会'),'');
  if(wt){
    const wtDateLabel=meetingDateRangeLabel(wt.article.contextTitle,wt.range&&wt.range.start,wt.range&&wt.range.end);
    const row=document.createElement('button');row.className='wt-study-link';
    row.innerHTML=`<span class="wt-date">${safeText(wtDateLabel)}</span><span class="wt-title">${safeText(wt.article.title||'')}</span>`;
    row.onclick=()=>openDocInBook(wt.book,wt.article.docId,'','meetings');
    wtPanel.appendChild(row);
  }else{
    const e=document.createElement('div');e.className='section-empty';e.textContent=t('导入《守望台》研读版后，这里会显示最近的研经文章日期和链接。');wtPanel.appendChild(e);
  }
}
async function renderMeetings(books){
  $('libraryTitle').textContent=t('聚会');
  $('librarySubtitle').textContent=t('本周聚会安排、聚会工作手册和其他聚会资料。');
  const today=new Date();
  const items=books.filter(b=>categoryPath(b)[0]==='meetings').sort((a,b)=>Number(b.year||0)-Number(a.year||0)||Number(b.issue||0)-Number(a.issue||0)||Number(b.importedAt||0)-Number(a.importedAt||0));
  if(!items.length){
    const panel=sectionPanel(t('传道与生活聚会'),'');
    const e=document.createElement('div');e.className='section-empty';e.innerHTML='<strong>'+t('还没有聚会资料')+'</strong><p>'+t('导入聚会工作手册 PUB 后，这里会显示本周要学习的内容。')+'</p>';panel.appendChild(e);
    await renderWatchtowerMeetings(books);
    return;
  }
  const data=await loadMeetingWeeks(items);
  if(!data){
    const panel=sectionPanel(t('传道与生活聚会'),'');
    appendBookGrid(panel,[items[0]]);
    if(items.length>1){const rest=sectionPanel(t('其他聚会资料'),`${t('共')} ${items.length-1} ${t('份')}`);appendBookGrid(rest,items.slice(1))}
    await renderWatchtowerMeetings(books);
    return;
  }
  const todayKey=dateKey(today);
  let currentIndex=data.weeks.findIndex(w=>todayKey>=w.range.start&&todayKey<=w.range.end);
  if(currentIndex<0){const upcoming=data.weeks.findIndex(w=>w.range.start>todayKey);currentIndex=upcoming>=0?upcoming:data.weeks.length-1}
  if(meetingBookId!==data.book.id){meetingBookId=data.book.id;meetingWeekDocId=null}
  let idx=data.weeks.findIndex(w=>String(w.doc.id)===String(meetingWeekDocId));
  if(idx<0)idx=currentIndex;
  const week=data.weeks[idx];
  meetingWeekDocId=week.doc.id;
  if(!week.doc.html&&(sourceBackedOf(data.book)||sourceFirstEnabled())){try{week.doc.html=await sourceDocHtml(data.book.id,week.doc.id)}catch(e){}}
  const weekLabel=meetingDateRangeLabel(week.doc.title,week.range.start,week.range.end);
  const panel=sectionPanel(t('传道与生活聚会'),'');
  const bar=document.createElement('button');bar.type='button';bar.className='meeting-collapse-bar';bar.innerHTML=`<span class="mc-date">${safeText(weekLabel)}</span><span class="mc-arrow">${meetingsExpanded?svgIcon('up',16):svgIcon('down',16)}</span>`;bar.onclick=()=>{meetingsExpanded=!meetingsExpanded;renderSection()};panel.appendChild(bar);
  if(meetingsExpanded){
  const nav=document.createElement('div');nav.className='meeting-week-nav';
  const prev=document.createElement('button');prev.innerHTML=svgIcon('left',16)+' '+t('上一周');prev.disabled=idx<=0;prev.onclick=()=>{if(idx>0){meetingWeekDocId=data.weeks[idx-1].doc.id;renderSection()}};
  const label=document.createElement('div');label.className='meeting-week-label';label.textContent=weekLabel;
  const next=document.createElement('button');next.innerHTML=t('下一周')+svgIcon('right',16);next.disabled=idx>=data.weeks.length-1;next.onclick=()=>{if(idx<data.weeks.length-1){meetingWeekDocId=data.weeks[idx+1].doc.id;renderSection()}};
  nav.append(prev,label,next);panel.appendChild(nav);
  const parts=extractMeetingParts(week.doc.html);
  if(parts.length){
    const list=document.createElement('div');list.className='meeting-part-list';
    parts.forEach(p=>{
      const b=document.createElement('button');b.className='meeting-part '+(p.tag==='h2'?'section':'part');
      b.innerHTML=`<span class="meeting-part-tag">${p.tag==='h2'?t('部分'):t('环节')}</span><span>${safeText(p.title)}</span>`;
      b.onclick=()=>openDocInBook(data.book,week.doc.id,p.anchor?'#'+p.anchor:'','meetings');
      list.appendChild(b);
    });
    panel.appendChild(list);
  }else{
    appendBookGrid(panel,[data.book]);
  }
  }
  await renderWatchtowerMeetings(books);
  const others=items.filter(b=>b.id!==data.book.id);
  if(others.length){const rest=sectionPanel(t('其他聚会资料'),`${t('共')} ${others.length} ${t('份')}`);appendBookGrid(rest,others)}
}
