// Official .jwlibrary notes compatibility.
//
// Two directions:
//   import: read manifest.json + userData.db from an official backup, map
//           Location/Note/UserMark/BlockRange/Tag onto our notes/highlights,
//           and only add or update rows whose GUID we already know.
//   export: open a complete backup supplied by the user as the base, overlay
//           our notes/tags/highlights/bookmarks, and write every unchanged ZIP
//           member back byte-for-byte. The base is never rebuilt from DDL and
//           no official row is deleted in the normal export path.
//
// The database is handled by the already-vendored sql.js. ZIP members are
// copied from the central directory in compressed form so a base with media
// does not have to be decompressed and recompressed in memory.
// ---- app <-> official mapping --------------------------------------------

// ---- UI -------------------------------------------------------------------
function jwlPickedFile(accept){
  return new Promise(resolve=>{
    const input=document.createElement('input');
    input.type='file';
    // Do not filter by extension: iOS and some Android pickers do not know the
    // .jwlibrary UTI, so an accept list greys the backup out. Validate the ZIP
    // and userData.db after selection instead.
    if(accept)input.accept=accept;
    input.dataset.jwlFile='1';
    input.style.display='none';
    let done=false;
    const finish=v=>{if(done)return;done=true;input.remove();resolve(v)};
    input.onchange=()=>finish(input.files&&input.files[0]||null);
    input.addEventListener('cancel',()=>finish(null));
    document.body.appendChild(input);input.click();
  });
}
async function jwlImportFlow(picked){
  const file=picked||await jwlPickedFile();
  if(!file){reopenMenuAfterDialog();return}
  try{
    say(t('导入官方笔记'),t('正在读取备份…'),true);
    const preview=await jwlImportFile(file,null,false);
    // Close the busy dialog before the confirmation so it cannot cover it.
    closeModal();
    const lines=[
      `新增笔记 ${preview.added} 条，更新 ${preview.updated} 条，已存在 ${preview.reused} 条`,
      `划线 ${preview.highlights} 条，标签 ${preview.tags} 个，研读答案 ${preview.inputFields} 条`,
      preview.unmatchedNotes?`无法对应到本机出版物的笔记 ${preview.unmatchedNotes} 条（仍会保留为独立笔记，正文不会丢失）`:'',
      preview.unmatchedHighlights?`无法对应到本机出版物的划线 ${preview.unmatchedHighlights} 个（不会导入）`:'',
      preview.skipped?`跳过无法识别的笔记 ${preview.skipped} 条`:'',
      preview.emptyInputFields?`空研读答案 ${preview.emptyInputFields} 个（没有文字，保持原样）`:'',
      preview.officialPlaylists||preview.officialBookmarks?`底稿还包含${preview.officialPlaylists?` ${preview.officialPlaylists} 个播放列表（${preview.officialPlaylistItems} 个条目）`:''}${preview.officialPlaylists&&preview.officialBookmarks?'、':''}${preview.officialBookmarks?`${preview.officialBookmarks} 个书签`:''}；关联已保存，暂不展示，导出时原样保留。`:''
    ].filter(Boolean).join('\n');
    if(!(await askConfirm(t('导入官方笔记'),lines+'\n\n导入只增不删；同一 GUID 的笔记会保留较新的一份。继续？',t('导入')))){reopenMenuAfterDialog();return}
    say(t('导入官方笔记'),t('正在写入笔记…'),true);
    const report=await jwlImportFile(file,null,true);
    invalidateNotesCache();
    try{await renderBooks()}catch(e){}
    try{if(typeof renderStudyNotes==='function')renderStudyNotes()}catch(e){}
    modalReturnToMenu=true;
    say(t('导入完成'),`笔记新增 ${report.added} 条，更新 ${report.updated} 条，划线 ${report.highlights} 条，标签 ${report.tags} 个。${report.unmatchedNotes?`\n有 ${report.unmatchedNotes} 条笔记未匹配到本机出版物，已作为独立笔记保留。`:''}${report.unmatchedHighlights?`\n有 ${report.unmatchedHighlights} 个划线未匹配到本机出版物，未导入。`:''}${report.emptyInputFields?`\n有 ${report.emptyInputFields} 个研读答案是空的，保持原样。`:''}`);
  }catch(err){
    modalReturnToMenu=true;
    say(t('导入失败'),err&&err.message||String(err));
    try{logDiag('error','导入官方笔记失败',{message:err&&err.message||String(err)})}catch(e){}
  }
}
function jwlExportDialog(){
  document.querySelectorAll('.jwl-overlay').forEach(el=>el.remove());
  const overlay=document.createElement('div');overlay.className='jwl-overlay vv-overlay';
  // Closing this panel returns to the menu level that opened it.
  const closeDialog=()=>{overlay.remove();reopenMenuAfterDialog()};
  const box=document.createElement('div');box.className='jwl-box vv-box';
  const title=document.createElement('div');title.className='jwl-title';title.textContent=t('导出为官方格式');
  const intro=document.createElement('p');intro.className='jwl-text';
  intro.textContent=t('必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。');
  box.append(title,intro);
  const option=(key,label,desc,checked)=>{
    const row=document.createElement('label');row.className='jwl-option';
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=checked;cb.dataset.jwlOption=key;
    const span=document.createElement('span');const strong=document.createElement('strong');strong.textContent=t(label);
    const small=document.createElement('small');small.textContent=t(desc);span.append(strong,small);
    row.append(cb,span);box.appendChild(row);return cb;
  };
  option('notes', '笔记', '本应用的笔记正文和标题', true);
  option('tags', '标签', '笔记上的标签；同名标签会复用', true);
  option('highlights', '划线', '段落和经文划线', true);
  option('bookmarks', '书签', '本应用的书签（可选）', false);
  option('inputFields', '研读答案', '导入的研读答案字段', true);
  const danger=document.createElement('label');danger.className='jwl-option jwl-danger';
  const dangerCb=document.createElement('input');dangerCb.type='checkbox';dangerCb.dataset.jwlOption='notesOnly';
  const dangerText=document.createElement('span');const ds=document.createElement('strong');ds.textContent=t('只保留这次导出的笔记');
  const dsmall=document.createElement('small');dsmall.textContent=t('会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。');
  dangerText.append(ds,dsmall);danger.append(dangerCb,dangerText);box.appendChild(danger);
  const hint=document.createElement('p');hint.className='jwl-hint';hint.textContent=t('文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。');box.appendChild(hint);
  const actions=document.createElement('div');actions.className='modal-actions';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=t('取消');cancel.onclick=closeDialog;
  const go=document.createElement('button');go.type='button';go.textContent=t('选择底稿并导出');
  go.onclick=async()=>{
    const file=await jwlPickedFile();
    if(!file)return;
    const opts={};
    box.querySelectorAll('[data-jwl-option]').forEach(cb=>{opts[cb.dataset.jwlOption]=cb.checked});
    // Remove this dialog before the confirmation; otherwise its high z-index
    // would cover the confirm modal.
    overlay.remove();
    if(opts.notesOnly&&!(await askConfirm(t('只保留这次导出的笔记'),t('这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？'),t('继续导出')))){reopenMenuAfterDialog();return}
    try{
      say(t('导出为官方格式'),t('正在写入底稿…'),true);
      const result=await jwlExportToBase(file,opts,null);
      const name=`offline-library-notes-${new Date().toISOString().slice(0,10)}.jwlibrary`;
      download(result.blob,name);
      const r=result.report;
      modalReturnToMenu=true;
      say(t('导出完成'),`笔记 ${r.notes} 条（更新 ${r.updated} 条）、划线 ${r.highlights} 条、标签 ${r.tags} 个、书签 ${r.bookmarks} 个、研读答案 ${r.inputFields} 条。${r.unanchored?`\n有 ${r.unanchored} 条笔记缺少原文位置，已作为独立笔记保留。`:''}\n请在官方应用中先用测试设备恢复验证，不要直接覆盖唯一备份。`);
    }catch(err){
      modalReturnToMenu=true;
      say(t('导出失败'),err&&err.message||String(err));
      try{logDiag('error','导出官方格式失败',{message:err&&err.message||String(err)})}catch(e){}
    }
  };
  actions.append(cancel,go);box.appendChild(actions);
  overlay.appendChild(box);document.body.appendChild(overlay);
  overlay.addEventListener('click',e=>{if(e.target===overlay)closeDialog()});
  setTimeout(()=>{try{cancel.focus()}catch(e){}},0);
}

Object.assign(I18N.en,{
  '导入官方笔记':'Import official notes','导出为官方格式':'Export as official format',
  '正在读取备份…':'Reading the backup…','正在写入笔记…':'Writing notes…','正在写入底稿…':'Writing into the base backup…',
  '导入完成':'Import complete','导入失败':'Import failed','导出完成':'Export complete','导出失败':'Export failed',
  '研读答案':'Study answer','书签':'Bookmark',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'Choose a complete backup exported by the official app as the base. Only this app’s notes, tags, highlights and bookmarks are overlaid; other data in the base stays untouched. When restoring, do not overwrite the newest backup on your device.',
  '笔记':'Notes','本应用的笔记正文和标题':'Note text and titles from this app','标签':'Tags','笔记上的标签；同名标签会复用':'Tags on notes; identical names are reused','划线':'Highlights','段落和经文划线':'Paragraph and verse highlights','本应用的书签（可选）':'Bookmarks from this app (optional)','导入的研读答案字段':'Imported study-answer fields',
  '只保留这次导出的笔记':'Keep only the notes from this export','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'Clears existing notes, highlights, bookmarks and study answers in the base first. Restoring this file removes the other notes on the device — high risk.',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'The file picker no longer filters by extension; the selected file is checked for a valid official backup ZIP. Folder archives containing userData.db-wal are not supported. The exported file uses the official plain-text format and is not protected by this app’s lock.',
  '选择底稿并导出':'Choose base and export','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'This clears existing notes, highlights, bookmarks and study answers in the base. After restoring, other notes on the device will be gone and cannot be recovered from this file. Continue?','继续导出':'Export anyway',
  '官方 · 研读答案':'Official · study answer','官方 · 未匹配原文':'Official · source not found','官方 · 媒体':'Official · media','官方 · 出版物':'Official · publication','官方 · 经文':'Official · verse','官方 · 段落':'Official · paragraph','官方 · 独立':'Official · independent'
});
Object.assign(I18N.ja,{
  '导入官方笔记':'公式のメモを読み込む','导出为官方格式':'公式形式で書き出す',
  '正在读取备份…':'バックアップを読み込んでいます…','正在写入笔记…':'メモを書き込んでいます…','正在写入底稿…':'ベースに書き込んでいます…',
  '导入完成':'読み込み完了','导入失败':'読み込み失敗','导出完成':'書き出し完了','导出失败':'書き出し失敗',
  '研读答案':'研究の答え','书签':'ブックマーク',
  '笔记':'メモ','本应用的笔记正文和标题':'このアプリのメモ本文とタイトル','标签':'タグ','笔记上的标签；同名标签会复用':'メモのタグ。同じ名前のタグは再利用します','划线':'ハイライト','段落和经文划线':'段落と聖句のハイライト','本应用的书签（可选）':'このアプリのブックマーク（任意）','导入的研读答案字段':'読み込んだ研究の答え',
  '只保留这次导出的笔记':'この書き出しのメモだけを残す','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'ベースにあるメモ・ハイライト・ブックマーク・研究の答えを先に消去します。このファイルを復元すると端末上の他のメモも消えるため、リスクが高い操作です。',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'公式アプリが書き出した完全なバックアップをベースに選んでください。このアプリのメモ・タグ・ハイライト・ブックマークだけを重ね、ベースの他のデータは変更しません。復元するときは端末上の最新バックアップを上書きしないでください。',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'ファイル選択は拡張子で絞り込まなくなりました。選択後に有効な公式バックアップ ZIP か確認します。userData.db-wal を含むフォルダー圧縮には対応していません。書き出したファイルは公式の平文形式で、このアプリのロックでは保護されません。',
  '选择底稿并导出':'ベースを選んで書き出す','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'ベースにあるメモ・ハイライト・ブックマーク・研究の答えを消去します。復元すると端末上の他のメモは消え、このファイルからは復元できません。続けますか？','继续导出':'このまま書き出す',
  '官方 · 研读答案':'公式 · 研究の答え','官方 · 未匹配原文':'公式 · 原文なし','官方 · 媒体':'公式 · メディア','官方 · 出版物':'公式 · 出版物','官方 · 经文':'公式 · 聖句','官方 · 段落':'公式 · 段落','官方 · 独立':'公式 · 独立'
});
Object.assign(I18N.ko,{
  '导入官方笔记':'공식 노트 가져오기','导出为官方格式':'공식 형식으로 내보내기',
  '正在读取备份…':'백업을 읽는 중…','正在写入笔记…':'노트를 쓰는 중…','正在写入底稿…':'기준 백업에 쓰는 중…',
  '导入完成':'가져오기 완료','导入失败':'가져오기 실패','导出完成':'내보내기 완료','导出失败':'내보내기 실패',
  '研读答案':'연구 답변','书签':'책갈피',
  '笔记':'노트','本应用的笔记正文和标题':'이 앱의 노트 본문과 제목','标签':'태그','笔记上的标签；同名标签会复用':'노트의 태그. 같은 이름의 태그는 재사용합니다','划线':'형광펜','段落和经文划线':'단락과 성구 형광펜','本应用的书签（可选）':'이 앱의 책갈피(선택)','导入的研读答案字段':'가져온 연구 답변',
  '只保留这次导出的笔记':'이번에 내보낸 노트만 남기기','会先清空底稿里已有的笔记、划线、书签和研读答案。恢复这份文件会删除设备上的其他笔记，风险很高。':'기준 백업의 노트, 형광펜, 책갈피, 연구 답변을 먼저 지웁니다. 이 파일을 복원하면 기기의 다른 노트도 사라지므로 위험이 큽니다.',
  '必须选择一份由官方应用导出的完整备份作为底稿。导出只把本应用的笔记、标签、划线和书签叠加进去，底稿中已有的其他数据保持不动；恢复时请不要直接覆盖设备上的最新备份。':'공식 앱에서 내보낸 전체 백업을 기준으로 선택해야 합니다. 이 앱의 노트, 태그, 형광펜, 책갈피만 덮어쓰고 기준 백업의 다른 데이터는 그대로 둡니다. 복원할 때 기기의 최신 백업을 덮어쓰지 마십시오.',
  '文件选择器不再按扩展名过滤；选中后会检查是否为有效的官方备份 ZIP。不支持带 userData.db-wal 的目录压缩包。导出的文件是官方明文格式，不受本应用的应用锁保护。':'파일 선택기가 더 이상 확장자로 거르지 않습니다. 선택한 파일이 유효한 공식 백업 ZIP인지 확인합니다. userData.db-wal이 포함된 폴더 압축은 지원하지 않습니다. 내보낸 파일은 공식 일반 텍스트 형식이며 이 앱의 잠금으로 보호되지 않습니다.',
  '选择底稿并导出':'기준 선택 후 내보내기','这会清空底稿中已有的笔记、划线、书签和研读答案。恢复后设备上的其他笔记会消失，无法从这份文件找回。确定继续？':'기준 백업의 노트, 형광펜, 책갈피, 연구 답변을 지웁니다. 복원하면 기기의 다른 노트가 사라지고 이 파일로 되돌릴 수 없습니다. 계속할까요?','继续导出':'그대로 내보내기',
  '官方 · 研读答案':'공식 · 연구 답변','官方 · 未匹配原文':'공식 · 원문 없음','官方 · 媒体':'공식 · 미디어','官方 · 出版物':'공식 · 출판물','官方 · 经文':'공식 · 성구','官方 · 段落':'공식 · 단락','官方 · 独立':'공식 · 독립'
});
Object.assign(I18N.en,{
  '播放列表':'Playlists','个':'items','个条目':'items','未命名条目':'Untitled item','媒体':'Media','音频':'Audio','视频':'Video','文档':'Document','书卷':'Book','轨道':'Track','文件未导入':'File not imported','经文':'Verses','这个播放列表还没有条目。':'This playlist has no items yet.','媒体文件尚未导入；播放列表和关联位置已保留。':'Media files are not imported yet; the playlist and its location links are kept.'
});
Object.assign(I18N.ja,{
  '播放列表':'プレイリスト','个':'件','个条目':'件','未命名条目':'無題の項目','媒体':'メディア','音频':'音声','视频':'動画','文档':'文書','书卷':'書','轨道':'トラック','文件未导入':'ファイル未読み込み','经文':'聖句','这个播放列表还没有条目。':'このプレイリストにはまだ項目がありません。','媒体文件尚未导入；播放列表和关联位置已保留。':'メディアファイルはまだ読み込まれていません。プレイリストと関連位置は保存されています。'
});
Object.assign(I18N.ko,{
  '播放列表':'재생목록','个':'개','个条目':'개 항목','未命名条目':'제목 없는 항목','媒体':'미디어','音频':'오디오','视频':'동영상','文档':'문서','书卷':'책','轨道':'트랙','文件未导入':'파일을 가져오지 않음','经文':'성구','这个播放列表还没有条目。':'이 재생목록에는 아직 항목이 없습니다.','媒体文件尚未导入；播放列表和关联位置已保留。':'미디어 파일은 아직 가져오지 않았습니다. 재생목록과 연결 위치는 보존됩니다.'
});
try{window.__offlineLibrarySync={jwlWordSpans,jwlTokenRange,jwlTokensToRange,jwlParseTime,jwlIsoDate,jwlStableGuid,jwlNaturalLocation,jwlLocationKey,jwlColorFromIndex,jwlColorIndex,jwlUuidBytes,jwlBuildArchive,jwlZipDirectory,jwlLocationForNote,jwlNoteBlock,jwlOfficialKeySymbol,jwlBookSymbols,jwlResolveLocation,jwlImportFile,jwlExportToBase,jwlReadArchive,jwlDebugState:async()=>({notes:(await getAllUser('notes')).length,tags:(await getAllUser('tags')).length,highlights:(await getAllUser('highlights')).length,books:(await allBooks()).length})};}catch(e){}
