// Personal study: note list, tags and reading history.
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
