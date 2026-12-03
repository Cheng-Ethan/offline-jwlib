// Personal study: notes, tags, playlists, history and the note editor.

const HISTORY_PANEL_LIMIT=100;
async function showHistoryPanel(){
  const all=await allBooks();const ids=new Set(all.map(b=>b.id));
  const hs=(await getAllUser('history')).filter(h=>ids.has(h.bookId)).sort((a,b)=>Number(b.openedAt||0)-Number(a.openedAt||0)).slice(0,HISTORY_PANEL_LIMIT);
  const list=$('historyList');list.innerHTML='';
  if(!hs.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('还没有阅读记录。阅读文章后会自动记录');list.appendChild(e)}
  else hs.forEach(h=>{
    const row=document.createElement('button');row.className='manage-row';
    row.innerHTML=`<span><strong>${safeText(h.bookTitle||t('出版物'))}</strong><small>${safeText(h.title||'')} · ${new Date(Number(h.openedAt||0)).toLocaleString(uiLocale())}</small></span><span>${t('打开 ›')}</span>`;
    row.onclick=async()=>{closeHistoryPanel();const b=await loadBook(h.bookId);if(!b){say('无法打开','对应出版物可能已被删除。');return}await openDocInBook(b,h.docId);restoreReaderScroll(h.scrollTop)};
    list.appendChild(row);
  });
  rememberPanelFocus($('historyPanel'));$('historyPanel').classList.add('show');setTimeout(()=>focusSafely($('historyClose')),0);
}
function closeHistoryPanel(){const p=$('historyPanel');p.classList.remove('show');restorePanelFocus(p)}
async function renderHistory(books){
  const ids=new Set((books||[]).map(b=>b.id));
  const hs=(await getAllUser('history')).filter(h=>!ids.size||ids.has(h.bookId)).sort((a,b)=>Number(b.openedAt||0)-Number(a.openedAt||0));
  const panel=sectionPanel(t('最近阅读'),hs.length?`${t('共')} ${hs.length} ${t('项')}`:t('还没有阅读记录。阅读文章后会自动记录'));
  if(!hs.length){
    const e=document.createElement('div');e.className='section-empty';e.textContent=t('阅读任意文章后，这里会自动生成可点击的阅读记录。');panel.appendChild(e);return;
  }
  const list=document.createElement('div');list.className='history-list';
  hs.slice(0,120).forEach(h=>{
    const row=document.createElement('button');row.className='manage-row';
    const left=document.createElement('span');
    left.innerHTML=`<strong>${safeText(h.bookTitle||t('出版物'))}</strong><small>${safeText(h.title||'')} · ${new Date(Number(h.openedAt||0)).toLocaleString(uiLocale())}</small>`;
    const right=document.createElement('span');right.textContent=t('打开 ›');
    row.append(left,right);
    row.onclick=async()=>{
      const b=await loadBook(h.bookId);
      if(!b){say('无法打开','对应出版物可能已被删除。');return}
      await openDocInBook(b,h.docId,'','history');
      restoreReaderScroll(h.scrollTop);
    };
    list.appendChild(row);
  });
  panel.appendChild(list);
}
function noteIdForNew(){return 'note-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)}
function studyTagMap(){return new Map(studyState.tags.map(t=>[t.id,t]))}
function noteDisplayTitle(n){return String(n.title||'').trim()||t('无标题笔记')}
function notePreview(n){return String(n.text||'').replace(/\s+/g,' ').trim()}
async function createStudyTag(name){
  const clean=String(name||'').trim();if(!clean)return null;
  const existing=studyState.tags.find(t=>String(t.name||'').toLowerCase()===clean.toLowerCase());
  if(existing)return existing;
  const tag={id:'tag-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),name:clean,createdAt:Date.now()};
  await saveTag(tag);studyState.tags.push(tag);return tag;
}
function renderStudyTagBar(container){
  container.innerHTML='';
  const tags=[...studyState.tags].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),uiLocale()));
  tags.forEach(tag=>{
    const chip=document.createElement('div');chip.className='study-tag'+(studyState.tagFilter.has(tag.id)?' active':'');
    const name=document.createElement('button');name.type='button';name.className='study-tag-name';name.textContent=tag.name;
    name.onclick=()=>{if(studyState.tagFilter.has(tag.id))studyState.tagFilter.delete(tag.id);else studyState.tagFilter.add(tag.id);renderStudyTagBar(container);renderStudyNotes()};
    const more=document.createElement('button');more.type='button';more.className='study-tag-more';more.innerHTML=svgIcon('more',18);more.title=t('标签操作');more.setAttribute('aria-label',t('标签操作'));
    more.onclick=e=>{e.stopPropagation();showTagActions(tag,more)};
    chip.append(name,more);container.appendChild(chip);
  });
  const form=document.createElement('form');form.className='study-add-tag';
  const input=document.createElement('input');input.placeholder=t('新标签');input.setAttribute('aria-label',t('新标签'));
  const add=document.createElement('button');add.type='submit';add.textContent='+';
  form.onsubmit=async e=>{e.preventDefault();const tag=await createStudyTag(input.value);input.value='';if(tag)renderStudy(studyState.books)};
  form.append(input,add);container.appendChild(form);
}
function showTagActions(tag,anchor){
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const title=document.createElement('div');title.className='book-action-title';title.textContent=tag.name;menu.appendChild(title);
  const del=document.createElement('button');del.className='book-action delete';del.innerHTML=svgIcon('trash',18)+'<span></span>';del.lastChild.textContent=t('删除标签');
  del.onclick=async e=>{e.stopPropagation();closeBookActions();if(!(await askConfirm(t('删除标签'),`删除标签“${tag.name}”？笔记中的这个标签也会移除。`)))return;await deleteTagCascade(tag.id);studyState.tagFilter.delete(tag.id);studyState.tags=studyState.tags.filter(t=>t.id!==tag.id);renderStudy(studyState.books)};
  menu.appendChild(del);document.body.appendChild(menu);positionBookMenu(menu,anchor);
  bookMenuOpenedAt=Date.now();
}
function noteTagChips(note,map){
  const box=document.createElement('div');box.className='note-tags';
  (Array.isArray(note.tagIds)?note.tagIds:[]).forEach(id=>{const tag=map.get(id);if(!tag)return;const s=document.createElement('span');s.textContent=tag.name;box.appendChild(s)});
  return box;
}
// Imported official notes keep their own attachment type. Show it on the card
// so media, publication and independent notes are understandable even when no
// local publication provides the original position.
function noteSourceLabel(note){
  if(!note||!(note.jwlGuid||note.jwlSource||note.jwlInputField))return '';
  if(note.jwlInputField)return t('官方 · 研读答案');
  if(note.jwlUnmatched)return t('官方 · 未匹配原文');
  const type=Number(note.jwlLocationType);
  if(type===2||type===3)return t('官方 · 媒体');
  if(type===1)return t('官方 · 出版物');
  if(Number(note.bibleBook||0))return t('官方 · 经文');
  if(note.pid)return t('官方 · 段落');
  return t('官方 · 独立');
}
function noteRow(note,map){
  const row=document.createElement('div');row.className='swipe-row note-swipe';
  const card=document.createElement('div');card.className='note-card';card.tabIndex=0;
  const head=document.createElement('div');head.className='note-card-head';
  const h=document.createElement('h3');h.textContent=noteDisplayTitle(note);
  const more=document.createElement('button');more.type='button';more.className='note-more';more.innerHTML=svgIcon('more',18);more.title=t('笔记操作');more.setAttribute('aria-label',t('笔记操作'));
  more.onclick=e=>{e.stopPropagation();showNoteActions(note,more)};
  head.append(h,more);
  const sourceLabel=noteSourceLabel(note);
  const preview=document.createElement('p');preview.className='note-preview';preview.textContent=notePreview(note)||t('（无正文）');
  const tags=noteTagChips(note,map);
  card.append(head);
  if(sourceLabel){const source=document.createElement('div');source.className='note-source';source.textContent=sourceLabel;card.appendChild(source)}
  card.append(preview,tags);
  const del=document.createElement('button');del.type='button';del.className='swipe-delete';del.textContent=t('删除');
  del.onclick=async e=>{e.stopPropagation();await deleteNoteWithConfirm(note)};
  row.append(card,del);
  let startX=null,startY=null,open=false;
  const setOpen=v=>{open=v;card.style.transform=v?'translateX(-78px)':'';};
  card.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;const t=e.touches[0];startX=t.clientX;startY=t.clientY;},{passive:true});
  card.addEventListener('touchmove',e=>{if(startX==null)return;const t=e.touches[0],dx=t.clientX-startX,dy=t.clientY-startY;if(Math.abs(dy)>40&&Math.abs(dy)>Math.abs(dx)){startX=null;return}if(Math.abs(dx)>10)card.style.transform=`translateX(${Math.max(-78,Math.min(0,open?-78+dx:dx))}px)`;},{passive:true});
  card.addEventListener('touchend',e=>{if(startX==null)return;const t=e.changedTouches[0],dx=t.clientX-startX;startX=null;setOpen(dx<-42||(open&&dx<20));},{passive:true});
  card.addEventListener('click',e=>{if(e.target.closest('.note-more'))return;if(open){e.preventDefault();setOpen(false);return}openNoteEditor(note)});
  return row;
}
function showNoteActions(note,anchor){
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const edit=document.createElement('button');edit.className='book-action';edit.innerHTML=svgIcon('pencil',18)+'<span></span>';edit.lastChild.textContent=t('编辑笔记');edit.onclick=e=>{e.stopPropagation();closeBookActions();openNoteEditor(note)};menu.appendChild(edit);
  if(note.bookId&&note.docId){const open=document.createElement('button');open.className='book-action';open.innerHTML=svgIcon('right',18)+'<span></span>';open.lastChild.textContent=t('打开原文');open.onclick=async e=>{e.stopPropagation();closeBookActions();const b=await loadBook(note.bookId);if(b)await openDocInBook(b,note.docId,'','study')};menu.appendChild(open)}
  const del=document.createElement('button');del.className='book-action delete';del.innerHTML=svgIcon('trash',18)+'<span></span>';del.lastChild.textContent=t('删除');del.onclick=async e=>{e.stopPropagation();closeBookActions();await deleteNoteWithConfirm(note)};menu.appendChild(del);
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}
async function deleteNoteWithConfirm(note){
  if(!(await askConfirm(t('删除'),`删除笔记“${noteDisplayTitle(note)}”？高亮会保留。`)))return;
  await deleteNoteCascade(note.id);
  studyState.notes=studyState.notes.filter(n=>n.id!==note.id);
  renderStudy(studyState.books);
}
function renderStudyNotes(){
  const list=$('studyNoteList');if(!list)return;
  const q=String(studyState.query||'').trim().toLowerCase();
  const map=studyTagMap();
  const notes=studyState.notes.filter(n=>{
    const tagText=(Array.isArray(n.tagIds)?n.tagIds:[]).map(id=>{const tg=map.get(id);return tg?tg.name:''}).join(' ');
    if(q&&!((n.title||'')+' '+(n.text||'')+' '+tagText).toLowerCase().includes(q))return false;
    if(studyState.tagFilter.size){const ids=Array.isArray(n.tagIds)?n.tagIds:[];if(![...studyState.tagFilter].every(id=>ids.includes(id)))return false}
    return true;
  }).sort((a,b)=>Number(b.updatedAt||b.createdAt||0)-Number(a.updatedAt||a.createdAt||0));
  list.innerHTML='';
  if(!notes.length){const e=document.createElement('div');e.className='section-empty';e.textContent=studyState.query||studyState.tagFilter.size?t('没有找到匹配的笔记'):t('还没有笔记。阅读文章时可以添加笔记。');list.appendChild(e);return}
  const split=document.querySelector('.study-split');
  const focused=!!(split&&split.classList.contains('focus-notes'));
  const shown=focused?notes:notes.slice(0,2);
  shown.forEach(n=>list.appendChild(noteRow(n,map)));
  if(!focused&&notes.length>shown.length){
    const more=document.createElement('button');more.type='button';more.className='study-more';more.textContent=t('更多');
    more.onclick=()=>toggleStudyPane('notes');list.appendChild(more);
  }
}
function editorTagPicker(container,selectedIds,onChange){
  container.innerHTML='';
  [...studyState.tags].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),uiLocale())).forEach(tag=>{
    const b=document.createElement('button');b.type='button';b.className='study-tag'+(selectedIds.has(tag.id)?' active':'');b.textContent=tag.name;
    b.onclick=()=>{if(selectedIds.has(tag.id))selectedIds.delete(tag.id);else selectedIds.add(tag.id);editorTagPicker(container,selectedIds,onChange);onChange([...selectedIds])};
    container.appendChild(b);
  });
  const form=document.createElement('form');form.className='study-add-tag';
  const listId='tagList-'+Date.now()+'-'+Math.random().toString(36).slice(2,6);
  const dl=document.createElement('datalist');dl.id=listId;
  studyState.tags.forEach(t=>{const o=document.createElement('option');o.value=t.name;dl.appendChild(o)});
  const input=document.createElement('input');input.placeholder=t('搜索或新建标签');input.setAttribute('list',listId);
  const add=document.createElement('button');add.type='submit';add.textContent='+';
  form.onsubmit=async e=>{e.preventDefault();const tag=await createStudyTag(input.value);input.value='';if(tag){selectedIds.add(tag.id);editorTagPicker(container,selectedIds,onChange);onChange([...selectedIds])}};
  form.append(input,add,dl);container.appendChild(form);
}
function noteEditorTitle(note){return String((note&&note.title)||'').trim()||t('无标题笔记')}
function noteEditorSnapshot(state){return {title:state.titleEl?state.titleEl.value:'',text:state.textEl?state.textEl.value:'',tags:[...(state.selected||[])]}}
function showNoteDock(note){
  const dock=$('noteDock');if(!dock)return;
  dock.classList.add('show');$('noteDockOpen').textContent=noteEditorTitle(note);
}
function hideNoteDock(){$('noteDock')?.classList.remove('show')}
function applyNoteSnapshot(state,snap){
  if(!state.titleEl||!state.textEl)return;
  state.titleEl.value=snap.title;state.textEl.value=snap.text;state.selected=new Set(snap.tags||[]);
  editorTagPicker(state.tagBox,state.selected,()=>{});
}
function pushNoteHistory(state){
  if(!state.titleEl||!state.textEl)return;
  const snap=noteEditorSnapshot(state),last=state.history[state.index];
  if(last&&last.title===snap.title&&last.text===snap.text&&last.tags.join('|')===snap.tags.join('|'))return;
  state.history=state.history.slice(0,state.index+1);state.history.push(snap);state.index=state.history.length-1;
}
async function persistNoteDraft(){
  const state=noteEditorState;if(!state)return null;
  const titleValue=state.titleEl?state.titleEl.value.trim():'';
  const textValue=state.textEl?state.textEl.value.trim():'';
  const tagIds=[...(state.selected||[])];
  if(!titleValue&&!textValue&&!tagIds.length&&!state.note.id)return null;
  const prev=state.note||{};
  // Opening and closing an imported note must not touch it. Only write when
  // the title, body or tag set actually changed.
  const sameTags=(a,b)=>a.length===b.length&&[...a].sort().join('|')===[...b].sort().join('|');
  if(prev.id&&String(prev.title||'').trim()===titleValue&&String(prev.text||'').trim()===textValue&&sameTags(Array.isArray(prev.tagIds)?prev.tagIds:[],tagIds))return prev;
  const n={...prev,title:titleValue,text:textValue,tagIds,updatedAt:Date.now(),createdAt:(state.note&&state.note.createdAt)||Date.now()};
  if(!n.id)n.id=noteIdForNew();
  if(!n.title&&!n.jwlGuid)n.title=n.text.split('\n')[0].slice(0,40)||t('无标题笔记');
  await saveOne('notes',n);state.note=n;
  const ix=studyState.notes.findIndex(x=>x.id===n.id);if(ix>=0)studyState.notes[ix]=n;else studyState.notes.push(n);
  return n;
}
async function closeNoteEditor(){
  if(!noteEditorState)return;
  const returnFocus=noteEditorState.returnFocus;
  try{await persistNoteDraft()}catch(e){console.warn('保存笔记失败',e)}
  noteEditorState=null;hideNoteDock();renderStudy(studyState.books);restoreFocus(returnFocus);
}
async function minimizeNoteEditor(render=true){
  if(!noteEditorState)return;
  const state=noteEditorState;
  let n=null;try{n=await persistNoteDraft()}catch(e){console.warn('保存笔记失败',e)}
  state.minimized=true;state.shell?.remove();showNoteDock(n||state.note||{});
  if(render)renderStudy(studyState.books);
}
function openNoteEditor(note){
  const dash=$('sectionDashboard');dash.innerHTML='';
  let state=noteEditorState;
  if(!state||!state.minimized||(note&&state.note.id&&String(note.id)!==String(state.note.id))){
    state={note:note?{...note}:{},selected:new Set(Array.isArray(note&&note.tagIds)?note.tagIds:[]),history:[],index:-1,minimized:false,saveTimer:null,histTimer:null};
    noteEditorState=state;
  }else{
    state.minimized=false;
  }
  const shell=document.createElement('section');shell.className='note-editor';shell.id='noteEditor';state.returnFocus=document.activeElement;shell.setAttribute('role','dialog');shell.setAttribute('aria-modal','true');shell.setAttribute('aria-label',t('笔记'));state.shell=shell;
  const head=document.createElement('div');head.className='note-editor-head';
  const min=document.createElement('button');min.type='button';min.className='iconbtn';min.innerHTML=svgIcon('collapse',20);min.title=t('收起');min.setAttribute('aria-label',t('收起'));min.onclick=()=>minimizeNoteEditor(true);
  const spacer=document.createElement('div');spacer.className='note-head-spacer';
  const undoIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h9a6 6 0 0 1 0 12h-1"/></svg>';
  const redoIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9h-9a6 6 0 0 0 0 12h1"/></svg>';
  const undo=document.createElement('button');undo.type='button';undo.className='iconbtn note-icon-btn';undo.innerHTML=undoIcon;undo.title=t('撤销');undo.setAttribute('aria-label',t('撤销'));undo.onclick=()=>{if(state.index>0){state.index--;applyNoteSnapshot(state,state.history[state.index])}};
  const redo=document.createElement('button');redo.type='button';redo.className='iconbtn note-icon-btn';redo.innerHTML=redoIcon;redo.title=t('前进');redo.setAttribute('aria-label',t('前进'));redo.onclick=()=>{if(state.index<state.history.length-1){state.index++;applyNoteSnapshot(state,state.history[state.index])}};
  const close=document.createElement('button');close.type='button';close.className='iconbtn';close.innerHTML=svgIcon('close',18);close.title=t('关闭');close.setAttribute('aria-label',t('关闭'));close.onclick=closeNoteEditor;
  head.append(min,spacer,undo,redo,close);
  const title=document.createElement('input');title.className='note-input';title.placeholder=t('标题');title.value=state.note.title||'';
  const text=document.createElement('textarea');text.className='note-textarea';text.placeholder=t('写笔记…');text.value=state.note.text||'';
  const tagLabel=document.createElement('div');tagLabel.className='sub';tagLabel.textContent=t('标签');
  const tagBox=document.createElement('div');tagBox.className='study-tagbar editor-tags';
  state.titleEl=title;state.textEl=text;state.tagBox=tagBox;
  const schedule=()=>{
    clearTimeout(state.saveTimer);state.saveTimer=setTimeout(async()=>{try{await persistNoteDraft()}catch(e){console.warn('保存笔记失败',e)}},500);
    clearTimeout(state.histTimer);state.histTimer=setTimeout(()=>pushNoteHistory(state),350);
  };
  title.oninput=schedule;text.oninput=schedule;
  editorTagPicker(tagBox,state.selected,()=>{pushNoteHistory(state);schedule()});
  shell.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey))return;
    const k=String(e.key||'').toLowerCase();
    if(k==='z'&&!e.shiftKey){if(state.index>0){e.preventDefault();state.index--;applyNoteSnapshot(state,state.history[state.index]);schedule()}}
    else if((k==='z'&&e.shiftKey)||k==='y'){if(state.index<state.history.length-1){e.preventDefault();state.index++;applyNoteSnapshot(state,state.history[state.index]);schedule()}}
  });
  if(!state.history.length){state.history.push(noteEditorSnapshot(state));state.index=0}
  const footer=document.createElement('div');footer.className='note-editor-footer';footer.append(tagLabel,tagBox);
  shell.append(head,title,text,footer);dash.appendChild(shell);
  hideNoteDock();
  setTimeout(()=>focusSafely(title),0);
  // The editor is sized to the viewport; starting from the list's old scroll
  // position would push the tag footer underneath the fixed bottom navigation.
  try{window.scrollTo(0,0)}catch(e){}
}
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
