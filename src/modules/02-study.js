// Personal study: playlists and the study pane.
function renderStudyPlaylists(playlists){
  if(!playlists||!playlists.length)return null;
  const wrap=document.createElement('div');wrap.className='playlist-list';
  playlists.forEach(pl=>{
    const card=document.createElement('div');card.className='playlist-card';
    const head=document.createElement('button');head.type='button';head.className='playlist-head';
    const name=document.createElement('strong');name.textContent=pl.title||t('播放列表');
    let items=[];try{items=JSON.parse(pl.text||'[]')}catch(e){}
    const count=document.createElement('small');count.textContent=`${items.length} ${t('个条目')}`;
    head.append(name,count);
    const body=document.createElement('div');body.className='playlist-items';body.hidden=true;
    items.forEach(item=>{
      const row=document.createElement('div');row.className='playlist-item';
      const label=document.createElement('strong');label.textContent=item.label||t('未命名条目');
      const meta=document.createElement('small');
      const loc=(item.locations&&item.locations[0])||null;
      const kind=loc?([0,1].includes(Number(loc.majorType))?t('音频'):[2,3].includes(Number(loc.majorType))?t('视频'):t('媒体')):t('媒体');
      const parts=[kind];
      if(loc){
        if(loc.KeySymbol)parts.push(String(loc.KeySymbol));
        if(loc.DocumentId)parts.push(`${t('文档')} ${loc.DocumentId}`);
        if(loc.BookNumber)parts.push(`${t('书卷')} ${loc.BookNumber}:${loc.ChapterNumber||''}`);
        if(loc.Track)parts.push(`${t('轨道')} ${loc.Track}`);
      }else if(item.media&&item.media[0]){
        parts.push(item.media[0].originalFilename||t('媒体'));
      }else parts.push(t('文件未导入'));
      const markers=Array.isArray(item.markers)?item.markers: [];
      const verses=markers.reduce((n,m)=>n+(m.verses?m.verses.length:0),0);
      if(verses)parts.push(`${t('经文')} ${verses}`);
      meta.textContent=parts.join(' · ');
      row.append(label,meta);body.appendChild(row);
    });
    if(!items.length){const empty=document.createElement('div');empty.className='section-empty';empty.textContent=t('这个播放列表还没有条目。');body.appendChild(empty)}
    head.onclick=()=>{body.hidden=!body.hidden};
    card.append(head,body);wrap.appendChild(card);
  });
  const hint=document.createElement('p');hint.className='sub playlist-hint';hint.textContent=t('媒体文件尚未导入；播放列表和关联位置已保留。');
  wrap.appendChild(hint);return wrap;
}
function toggleStudyPane(kind){
  const split=document.querySelector('.study-split');if(!split)return;
  const focused=split.classList.contains('focus-'+kind);
  split.classList.remove('focus-notes','focus-playlists');
  if(!focused)split.classList.add('focus-'+kind);
  if(!focused&&kind==='playlists')split.querySelectorAll('.playlist-items').forEach(el=>{el.hidden=false});
  split.querySelectorAll('.study-pane').forEach(p=>{
    const k=p.classList.contains('study-notes-pane')?'notes':'playlists';
    const open=split.classList.contains('focus-'+k);
    const head=p.querySelector('.study-pane-head'),caret=p.querySelector('.study-pane-caret');
    if(head)head.setAttribute('aria-expanded',String(open));
    if(caret)caret.textContent=open?'«':'»';
  });
  try{if(typeof renderStudyNotes==='function')renderStudyNotes()}catch(e){}
}
function studyPane(kind,title,count,body){
  const pane=document.createElement('section');pane.className='study-pane study-'+kind+'-pane';
  const head=document.createElement('header');head.className='study-pane-head';head.tabIndex=0;head.setAttribute('role','button');head.setAttribute('aria-expanded','false');
  const h=document.createElement('div');h.className='study-pane-title';
  const strong=document.createElement('strong');strong.textContent=t(title);
  const small=document.createElement('small');small.textContent=count;
  const caret=document.createElement('span');caret.className='study-pane-caret';caret.textContent='»';
  h.append(strong,small,caret);
  head.append(h);
  head.onclick=()=>toggleStudyPane(kind);
  head.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleStudyPane(kind)}};
  const inner=document.createElement('div');inner.className='study-pane-body';inner.appendChild(body);
  pane.append(head,inner);return pane;
}
async function renderStudy(books){
  studyState.books=books;
  try{$('libraryTitle').textContent=t('个人研读');$('librarySubtitle').textContent=''}catch(e){}
  const dash=$('sectionDashboard');dash.innerHTML='';
  const [tags,notes]=await Promise.all([allTags(),allNotesCached()]);
  studyState.tags=tags||[];
  const playlists=(notes||[]).filter(n=>n.kind==='jwlPlaylist');
  studyState.notes=(notes||[]).filter(n=>n.kind!=='answer'&&!n.jwlInputField&&n.kind!=='jwlPlaylist');
  const shell=document.createElement('section');shell.className='study-shell study-split';
  const notesBody=document.createElement('div');notesBody.className='study-pane-content';
  const toolbar=document.createElement('div');toolbar.className='study-toolbar';
  const search=document.createElement('input');search.className='search study-search';search.placeholder=t('搜索标题、正文或标签');search.value=studyState.query||'';
  search.oninput=()=>{studyState.query=search.value;renderStudyNotes()};
  const add=document.createElement('button');add.type='button';add.className='iconbtn study-add-note';add.innerHTML=svgIcon('plus',18);add.title=t('新建笔记');add.onclick=()=>openNoteEditor(null);
  toolbar.append(search,add);
  const tagbar=document.createElement('div');tagbar.className='study-tagbar';tagbar.id='studyTagBar';
  const list=document.createElement('div');list.className='study-note-list';list.id='studyNoteList';
  notesBody.append(toolbar,tagbar,list);
  const notesPane=studyPane('notes','笔记与标签',`${studyState.notes.length} ${t('条')}`,notesBody);
  const plBody=document.createElement('div');plBody.className='study-pane-content';
  const plList=renderStudyPlaylists(playlists);
  if(plList){plBody.appendChild(plList);if(playlists.length>2){const more=document.createElement('button');more.type='button';more.className='study-more';more.textContent=t('更多');more.onclick=()=>toggleStudyPane('playlists');plBody.appendChild(more)}}
  else{const empty=document.createElement('div');empty.className='section-empty';empty.textContent=t('还没有导入播放列表。');plBody.appendChild(empty)}
  const plPane=studyPane('playlists','播放列表',`${playlists.length} ${t('个')}`,plBody);
  shell.append(notesPane,plPane);
  dash.appendChild(shell);
  renderStudyTagBar(tagbar);
  renderStudyNotes();
}
