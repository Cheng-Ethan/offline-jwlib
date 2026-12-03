// Annotation editor: open/save/delete, dirty tracking and the notes panel.
async function openAnnotationEditor(highlight,note,draft,extra){
  studyState.tags=await allTags();
  if(!note)note={id:noteIdForNew(),title:String(highlight.quote||'').slice(0,40)||'笔记',text:'',tagIds:[],bookId:highlight.bookId,docId:highlight.docId,seriesKey:highlight.seriesKey||'',mepsDocId:highlight.mepsDocId||'',pid:highlight.pid||'',highlightId:highlight.id,createdAt:Date.now(),updatedAt:Date.now()};
  annotationState={highlight,note,draft:!!draft,extra:extra||null,virtual:!!(extra&&extra.virtual),selectedTags:new Set(Array.isArray(note.tagIds)?note.tagIds:[])};
  $('annotationQuote').textContent=highlight.quote||'';
  $('annotationTitle').value=note.title||'';
  $('annotationText').value=note.text||'';
  editorTagPicker($('annotationTags'),annotationState.selectedTags,ids=>{annotationState.selectedTags=new Set(ids)});
  rememberPanelFocus($('annotationEditor'));$('annotationEditor').classList.add('show');setTimeout(()=>focusSafely($('annotationTitle')),0);
}
async function openHighlightNote(id){
  hideVerseActions();
  const h=await getOne('highlights',id);if(!h)return;
  let note=h.noteId?await getOne('notes',h.noteId):null;
  await openAnnotationEditor(h,note,!note);
}
function closeAnnotationEditor(){const p=$('annotationEditor');p.classList.remove('show');annotationState=null;restorePanelFocus(p)}
function annotationDirty(){
  if(!annotationState)return false;
  const note=annotationState.note||{};
  const title=String($('annotationTitle').value||'').trim();
  const text=String($('annotationText').value||'');
  const tags=[...(annotationState.selectedTags||[])].map(String).sort().join('|');
  const oldTags=(Array.isArray(note.tagIds)?note.tagIds:[]).map(String).sort().join('|');
  return title!==String(note.title||'').trim()||text!==String(note.text||'')||tags!==oldTags;
}
async function closeAnnotationEditorSaving(){
  if(annotationState&&annotationDirty()){try{await saveAnnotation();return}catch(e){}}
  closeAnnotationEditor();
}
async function saveAnnotation(){
  if(!annotationState)return;
  const {highlight,note,selectedTags}=annotationState;
  note.title=String($('annotationTitle').value||'').trim()||String(highlight.quote||'').slice(0,40)||'笔记';
  if(highlight){if(!note.seriesKey)note.seriesKey=highlight.seriesKey||seriesKeyFor(currentBook);if(!note.mepsDocId)note.mepsDocId=highlight.mepsDocId||'';if(!note.pid)note.pid=highlight.pid||'';}
  if(annotationState.extra&&annotationState.extra.data)Object.assign(note,annotationState.extra.data);
  note.text=String($('annotationText').value||'');
  note.tagIds=[...selectedTags];note.updatedAt=Date.now();
  await saveOne('notes',note);
  if(highlight&&!annotationState.virtual&&highlight.noteId!==note.id){highlight.noteId=note.id;await saveHighlight(highlight);addNoteMarker(highlight.id)}
  if(note.kind==='verse')await applyVerseNotesForDoc(note.bookId,note.docId);
  else if(note.kind==='paragraph')await applyBlockNotesForDoc(note.bookId,note.docId);
  closeAnnotationEditor();
}
async function deleteAnnotation(){
  if(!annotationState)return;
  const {highlight,note,draft}=annotationState;
  if(draft){closeAnnotationEditor();return}
  if(!(await askConfirm(t('删除'),'删除这条笔记？高亮会保留。')))return;
  try{await deleteNoteCascade(note.id)}catch(e){}
  removeNoteMarker(highlight.id);removeNoteMarker(note.id);
  closeAnnotationEditor();
}
function closeAnnotationsPanel(){const p=$('annotationsPanel');p.classList.remove('show');restorePanelFocus(p)}
async function openChapterNotes(){
  if(!currentBook||currentIndex<0)return;
  const d=currentBook.docs[currentIndex];if(!d)return;
  const list=await getHighlightsForDoc(currentBook.id,d.id);
  const box=$('annotationsList');box.innerHTML='';
  $('annotationsTitle').textContent=t('本章笔记');
  if(!list.length){const e=document.createElement('div');e.className='section-empty';e.textContent=t('本章还没有划线笔记。');box.appendChild(e)}
  else{
    const notes=await Promise.all(list.map(h=>h.noteId?getOne('notes',h.noteId):null));
    const rows=list.map((h,i)=>({h,n:notes[i]})).sort((a,b)=>Number(a.h.blockIndex||0)-Number(b.h.blockIndex||0)||Number(a.h.startOffset||0)-Number(b.h.startOffset||0));
    rows.forEach(({h,n})=>{
      const b=document.createElement('button');b.className='annotation-row';
      b.innerHTML=`<span><span class="annotation-dot" style="background:${safeHighlightColor(h.color)}"></span>${safeText(String(h.quote||'').slice(0,120))}</span><small>${safeText((n&&n.text)||(n&&n.title)||'')}</small>`;
      b.onclick=()=>{closeAnnotationsPanel();const el=$('article').querySelector('.hl[data-hl-id="'+String(h.id).replace(/"/g,'')+'"]');if(el)el.scrollIntoView({block:'center'});else{const blocks=hlBlocks(hlRoot());const block=blocks[Number(h.blockIndex||0)];if(block)block.scrollIntoView({block:'center'})}};
      box.appendChild(b);
    });
  }
  rememberPanelFocus($('annotationsPanel'));$('annotationsPanel').classList.add('show');setTimeout(()=>focusSafely($('annotationsClose')),0);
}
async function setupAnswerFields(bookId,docId){
  const article=$('article');if(!article)return;
  const fields=[...article.querySelectorAll('textarea, input[type="text"]')];
  if(!fields.length)return;
  const doc=currentBook&&currentBook.docs[currentIndex];
  const canonical={seriesKey:seriesKeyFor(currentBook),mepsDocId:String(doc&&doc.mepsId||'')};
  let notes=[];try{notes=await allNotesCached()}catch(e){}
  const map=new Map(notes.filter(n=>n.kind==='answer'&&String(n.bookId)===String(bookId)&&String(n.docId)===String(docId)).map(n=>[String(n.fieldKey),n]));
  // Official answers belong in the publication's answer boxes, not in the
  // Personal Study list. Match them by TextTag and document.
  const official=notes.filter(n=>n.jwlInputField&&(String(n.bookId)===String(bookId)||(n.jwlLocation&&String(n.jwlLocation.DocumentId||'')===String(canonical.mepsDocId))));
  const officialByTag=new Map(official.map(n=>[String(n.jwlTextTag||''),n]));
  fields.forEach((el,idx)=>{
    const key=el.id||el.name||('field-'+idx);
    const pidEl=el.closest&&el.closest('[data-pid]');const pid=pidEl?String(pidEl.getAttribute('data-pid')||''):'';
    const officialNote=officialByTag.get(String(key))||null;
    const saved=officialNote||map.get(String(key));if(saved&&typeof saved.text==='string')el.value=saved.text;
    el.placeholder='';el.removeAttribute('placeholder');el.removeAttribute('title');
    const fieldBox=el.closest&&(el.closest('.gen-field')||el.parentElement);
    if(fieldBox)fieldBox.querySelectorAll('label').forEach(l=>{l.style.display='none'});
    // Keep the answer box close to the question or prompt above it. The
    // previous block often carries the publication's normal bottom margin.
    const prompt=fieldBox&&fieldBox.previousElementSibling;
    if(prompt&&!prompt.querySelector('textarea,input,select')&&String(prompt.textContent||'').trim())prompt.classList.add('answer-prompt');
    const grow=()=>{
      if(el.tagName!=='TEXTAREA')return;
      el.rows=1;
      el.style.minHeight='0';
      el.style.height='auto';
      const cs=getComputedStyle(el);
      const border=(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0);
      const line=(parseFloat(cs.lineHeight)||0)||(parseFloat(cs.fontSize)||16)*1.4;
      const pad=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0);
      // Start at exactly one line; grow to fit the saved or typed answer.
      const base=Math.ceil(line+pad+border);
      el.style.height=Math.max(base,Math.ceil(Number(el.scrollHeight||0)+border))+'px';
      el.style.minHeight=base+'px';
      el.style.overflowY='hidden';
    };
    grow();requestAnimationFrame(grow);setTimeout(grow,300);
    let timer=null;
    el.addEventListener('input',()=>{
      grow();clearTimeout(timer);
      timer=setTimeout(async()=>{
        try{
          if(officialNote){officialNote.text=el.value;officialNote.updatedAt=Date.now();await saveOne('notes',officialNote)}
          else await saveOne('notes',{id:'answer:'+bookId+':'+docId+':'+key,kind:'answer',bookId:String(bookId),docId:String(docId),seriesKey:canonical.seriesKey,mepsDocId:canonical.mepsDocId,pid,fieldKey:String(key),text:el.value,updatedAt:Date.now()})
        }catch(e){}
      },400);
    });
  });
}
