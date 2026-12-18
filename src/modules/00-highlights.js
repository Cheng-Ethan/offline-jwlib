// Highlight palette, colour normalisation and the tag/highlight accessors.
const HL_PALETTE=['#ffea8f','#bdf6ad','#b4d9ff','#edbdff','#ffadc6','#ffcba3'];
const HL_DEFAULT_KEY='offlineLibraryHighlightColor';
const HL_LEGACY_TO_PALETTE={'#ffe066':'#ffea8f','#ffe58a':'#ffea8f','#ffe892':'#ffea8f','#ffe66f':'#ffea8f','#a8e6a3':'#bdf6ad','#b7e4c7':'#bdf6ad','#bff2b3':'#bdf6ad','#a6f29a':'#bdf6ad','#9cc9f5':'#b4d9ff','#bcd9f2':'#b4d9ff','#b5d8ff':'#b4d9ff','#94cbff':'#b4d9ff','#d7a6ff':'#edbdff','#e8bcff':'#edbdff','#dfa6ff':'#edbdff','#ff9c9c':'#ffadc6','#f4b6b6':'#ffadc6','#ffb1c6':'#ffadc6','#ff9fba':'#ffadc6','#ffc17a':'#ffcba3','#ffcfa8':'#ffcba3','#ffc08c':'#ffcba3'};
const HL_COLORS=new Set([...HL_PALETTE,'#d9d9d9',...Object.keys(HL_LEGACY_TO_PALETTE)]);
function safeHighlightColor(c){const v=String(c||'').toLowerCase();if(HL_LEGACY_TO_PALETTE[v])return HL_LEGACY_TO_PALETTE[v];return HL_COLORS.has(v)?v:HL_PALETTE[0]}
function getDefaultHighlightColor(){try{const v=safeHighlightColor(localStorage.getItem(HL_DEFAULT_KEY)||'');if(v!=='#d9d9d9')return v}catch(e){}return HL_PALETTE[0]}
function hasDefaultHighlightColor(){try{const v=String(localStorage.getItem(HL_DEFAULT_KEY)||'').toLowerCase();return !!v&&v!=='#d9d9d9'&&HL_COLORS.has(v)}catch(e){return false}}
function setDefaultHighlightColor(c){const v=safeHighlightColor(c);try{localStorage.setItem(HL_DEFAULT_KEY,v)}catch(e){}syncSelectionTint();return v}
let hlSelectionStyle=null;
// Paint the native selection with the colour that is about to be applied, so a
// range becomes readable while the finger or mouse is still dragging instead
// of appearing only after release. WebKit ignores the `background` shorthand in
// ::selection and may not resolve custom properties there, so write the actual
// background-color rule directly whenever the default colour changes.
function syncSelectionTint(){
  try{
    if(!hlSelectionStyle||!hlSelectionStyle.parentNode){
      hlSelectionStyle=document.getElementById('hlSelectionStyle');
      if(!hlSelectionStyle){
        hlSelectionStyle=document.createElement('style');
        hlSelectionStyle.id='hlSelectionStyle';
        (document.head||document.documentElement).appendChild(hlSelectionStyle);
      }
    }
    const color=getDefaultHighlightColor();
    hlSelectionStyle.textContent=
      '.publication-content::selection,.publication-content ::selection,#article::selection,#article ::selection{background-color:'+color+'!important;color:#1c2326!important}'+
      '.publication-content::-moz-selection,.publication-content ::-moz-selection,#article::-moz-selection,#article ::-moz-selection{background-color:'+color+';color:#1c2326}';
  }catch(e){}
}
syncSelectionTint();
// ---- optional application lock / vault ------------------------------------
// Content encodings differ between publication generations. Try the standard
// AES+zlib first, then the raw-deflate and unencrypted variants documented by
// other open-source JWPUB parsers, so one odd publication cannot silently lose
// every document.
// Runtime reads must never materialise a whole table. Document, Extract,

async function allTags(){return getAllUser('tags')}
async function saveTag(tag){return saveOne('tags',tag)}
async function saveHighlight(h){if(h)h.color=safeHighlightColor(h.color);return saveOne('highlights',h)}
async function getHighlightsForDoc(bookId,docId){return getAllUserIndex('highlights','byBookDoc',[String(bookId),String(docId)])}
async function deleteNoteCascade(id){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['notes','highlights'],'readwrite');
    t.objectStore('notes').delete(id);
    const idx=t.objectStore('highlights').index('byNote');
    const r=idx.openCursor(IDBKeyRange.only(String(id)));
    r.onsuccess=e=>{const c=e.target.result;if(c){const h=c.value;h.noteId=null;t.objectStore('highlights').put(h);c.continue();}};
    t.oncomplete=()=>{invalidateNotesCache();res()};t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除笔记事务被中止'));
  });
}
async function deleteTagCascade(id){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['tags','notes'],'readwrite');
    t.objectStore('tags').delete(id);
    const r=t.objectStore('notes').openCursor();
    r.onsuccess=e=>{const c=e.target.result;if(c){const n=c.value;if(Array.isArray(n.tagIds)&&n.tagIds.includes(id)){n.tagIds=n.tagIds.filter(x=>x!==id);t.objectStore('notes').put(n)}c.continue();}};
    t.oncomplete=()=>{invalidateNotesCache();res()};t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除标签事务被中止'));
  });
}
