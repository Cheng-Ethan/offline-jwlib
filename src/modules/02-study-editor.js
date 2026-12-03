// Note editor: dock, snapshot/undo, draft persistence and open/close.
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
