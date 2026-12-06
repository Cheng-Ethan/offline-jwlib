// App lock: password derivation, wrapping/unwrapping the data key, sealing
// user records and the one-time plaintext-to-encrypted migration.
const USER_ENC_FIELDS={
  notes:['title','text','quote'],
  tags:['name'],
  highlights:['quote'],
  bookmarks:['title','bookTitle'],
  history:['title','bookTitle','originalFilename'],
  categories:['name'],
  // File names can contain personal data (sender, meeting, date), so they are
  // sealed together with the user data instead of staying in book metadata.
  bookMeta:['originalFilename','manifestName','sourceName']
};

async function sealUserRecord(store,rec){
  if(!vaultKey||!rec||!USER_ENC_FIELDS[store])return rec;
  const out={...rec};
  for(const field of USER_ENC_FIELDS[store]){
    const v=out[field];
    if(typeof v==='string'&&v&&!v.startsWith('enc:v1:'))out[field]=await sealVaultString(v,'user:'+store);
  }
  return out;
}

async function openUserRecord(store,rec){
  if(!rec||!USER_ENC_FIELDS[store])return rec;
  const out={...rec};
  for(const field of USER_ENC_FIELDS[store])out[field]=await openVaultString(out[field],'user:'+store);
  return out;
}

function lockMeta(){try{const v=JSON.parse(localStorage.getItem(LOCK_META_KEY)||'null');return v&&v.version===1?v:null}catch(e){return null}}

function lockEnabled(){return !!lockMeta()}

function lockSkipped(){try{return localStorage.getItem(LOCK_SKIP_KEY)==='1'}catch(e){return false}}

function setLockSkipped(on){try{if(on)localStorage.setItem(LOCK_SKIP_KEY,'1');else localStorage.removeItem(LOCK_SKIP_KEY)}catch(e){}}

function lockAttention(){try{return localStorage.getItem(LOCK_ATTENTION_KEY)==='1'}catch(e){return false}}

function setLockAttention(on){try{if(on)localStorage.setItem(LOCK_ATTENTION_KEY,'1');else localStorage.removeItem(LOCK_ATTENTION_KEY)}catch(e){}}

function saveLockMeta(meta){try{localStorage.setItem(LOCK_META_KEY,JSON.stringify(meta))}catch(e){}}

async function persistLockMeta(meta){saveLockMeta(meta);try{await saveOne('system',{id:'lockMeta',meta})}catch(e){}}

async function ensureLockMetaLoaded(){
  if(lockMeta())return true;
  try{
    await openDB();
    const rec=await reqP(tx('system').get('lockMeta'));
    if(rec&&rec.meta&&rec.meta.version===1){saveLockMeta(rec.meta);return true}
  }catch(e){}
  return false;
}

async function deriveKek(secret,salt,iterations=310000){
  if(!(crypto&&crypto.subtle))throw new Error('当前浏览器不支持加密，无法启用应用锁。');
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

async function wrapRawKey(raw,kek){const iv=randomBytes(12);const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},kek,raw);const out=new Uint8Array(12+cipher.byteLength);out.set(iv);out.set(new Uint8Array(cipher),12);return toB64(out)}

async function unwrapRawKey(wrapped,kek){const all=fromB64(wrapped);const iv=all.subarray(0,12),cipher=all.subarray(12);return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},kek,cipher))}

async function importVaultKey(raw){return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt'])}

async function setVaultRaw(raw){vaultRawKey=new Uint8Array(raw);vaultKey=await importVaultKey(vaultRawKey)}

function clearVaultKey(){if(vaultRawKey)vaultRawKey.fill(0);vaultKey=null;vaultRawKey=null;allBooksCache=null}

function normalizeRecovery(code){return String(code||'').toUpperCase().replace(/[^A-Z2-9]/g,'')}

function generateRecovery(){const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const raw=randomBytes(48);let out='';for(let i=0;i<48;i++){out+=alphabet[raw[i]%alphabet.length];if(i%4===3&&i<47)out+='-'}return out}

async function createVaultLock(password,timeout=5){
  if(!password||String(password).length<6)throw new Error('密码至少需要 6 位。');
  const salt=randomBytes(16),recoverySalt=randomBytes(16),raw=randomBytes(32),iterations=310000;
  const kek=await deriveKek(password,salt,iterations),wrapped=await wrapRawKey(raw,kek);
  const recovery=generateRecovery();
  const rek=await deriveKek(normalizeRecovery(recovery),recoverySalt,iterations);
  const recoveryWrapped=await wrapRawKey(raw,rek);
  const meta={version:1,salt:toB64(salt),iterations,wrapped,recoverySalt:toB64(recoverySalt),recoveryWrapped,timeout:Math.max(1,Number(timeout)||5),createdAt:Date.now()};
  await persistLockMeta(meta);await setVaultRaw(raw);return recovery;
}

async function unlockVaultWithPassword(password){
  const meta=lockMeta();if(!meta)return true;
  const kek=await deriveKek(String(password||''),fromB64(meta.salt),meta.iterations);
  const raw=await unwrapRawKey(meta.wrapped,kek);await setVaultRaw(raw);return true;
}

async function unlockVaultWithRecovery(code){
  const meta=lockMeta();if(!meta)return true;
  const kek=await deriveKek(normalizeRecovery(code),fromB64(meta.recoverySalt),meta.iterations);
  const raw=await unwrapRawKey(meta.recoveryWrapped,kek);await setVaultRaw(raw);return true;
}

async function verifyVaultPassword(password,meta){
  const m=meta||lockMeta();if(!m)throw new Error('应用锁未启用。');
  const kek=await deriveKek(String(password||''),fromB64(m.salt),m.iterations);
  try{return await unwrapRawKey(m.wrapped,kek)}catch(e){throw new Error('当前密码不正确')}
}

async function changeVaultPassword(currentPassword,password){
  if(!vaultRawKey)throw new Error('应用锁未解锁。');
  if(!password||String(password).length<6)throw new Error('密码至少需要 6 位。');
  const meta=lockMeta();if(!meta)throw new Error('应用锁未启用。');
  await verifyVaultPassword(currentPassword,meta);
  const salt=randomBytes(16),kek=await deriveKek(password,salt,meta.iterations);
  meta.salt=toB64(salt);meta.wrapped=await wrapRawKey(vaultRawKey,kek);meta.changedAt=Date.now();await persistLockMeta(meta);
}

async function regenerateVaultRecovery(currentPassword){
  if(!vaultRawKey)throw new Error('应用锁未解锁。');
  const meta=lockMeta();if(!meta)throw new Error('应用锁未启用。');
  await verifyVaultPassword(currentPassword,meta);
  const recovery=generateRecovery(),salt=randomBytes(16);
  const kek=await deriveKek(normalizeRecovery(recovery),salt,meta.iterations);
  meta.recoverySalt=toB64(salt);meta.recoveryWrapped=await wrapRawKey(vaultRawKey,kek);meta.recoveryChangedAt=Date.now();await persistLockMeta(meta);
  return recovery;
}

async function setVaultTimeout(minutes){
  const meta=lockMeta();if(!meta)throw new Error('应用锁未启用。');
  meta.timeout=Math.max(1,Number(minutes)||5);await persistLockMeta(meta);
}

async function encryptBytesWithKey(bytes,key,aad){const iv=randomBytes(12);const ad=aad?(aad instanceof Uint8Array?aad:new TextEncoder().encode(aad)):undefined;const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:ad},key,bytes);const out=new Uint8Array(12+cipher.byteLength);out.set(iv);out.set(new Uint8Array(cipher),12);return out}

async function decryptBytesWithKey(data,key,aad){if(data.length<13)throw new Error('密文无效');const iv=data.subarray(0,12),cipher=data.subarray(12);const ad=aad?(aad instanceof Uint8Array?aad:new TextEncoder().encode(aad)):undefined;return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:ad},key,cipher))}

async function encryptVaultBytes(bytes,aad){if(!vaultKey)throw new Error('应用锁未解锁。');return encryptBytesWithKey(bytes,vaultKey,aad)}

async function decryptVaultBytes(data,aad){if(!vaultKey)throw new Error('应用锁未解锁。');return decryptBytesWithKey(data,vaultKey,aad)}

async function unwrapVaultKeyFromMeta(meta,secret){
  if(!meta||meta.version!==1)throw new Error('备份缺少应用锁信息。');
  const candidates=[['password',meta.salt,meta.wrapped],['recovery',meta.recoverySalt,meta.recoveryWrapped]];
  for(const [kind,salt,wrapped] of candidates){
    try{
      const kek=await deriveKek(kind==='recovery'?normalizeRecovery(secret):String(secret||''),fromB64(salt),meta.iterations);
      const raw=await unwrapRawKey(wrapped,kek);
      return {key:await importVaultKey(raw),raw};
    }catch(e){}
  }
  throw new Error('密码或恢复码不正确');
}

async function sealVaultString(s,aad){if(!vaultKey||!s)return s;const bytes=await encryptVaultBytes(new TextEncoder().encode(String(s)),aad);return 'enc:v1:'+toB64(bytes)}

async function openVaultString(s,aad){const v=String(s||'');if(!v.startsWith('enc:v1:'))return v;if(!vaultKey)return v;try{const bytes=await decryptVaultBytes(fromB64(v.slice(7)),aad);return new TextDecoder().decode(bytes)}catch(e){return v}}

async function encryptExistingSources(onProgress){
  const db=await openSourceDB();
  const ids=await reqP(db.transaction('sources','readonly').objectStore('sources').getAllKeys());
  const skipped=[];let n=0;
  for(let i=0;i<ids.length;i++){
    const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(ids[i]));
    if(!rec)continue;
    if(rec.jwpubEnc||rec.jwpubEncChunks){await persistSourceState(rec.id,'encrypted');continue}
    const jwpub=rec.jwpub instanceof Blob?rec.jwpub:(Array.isArray(rec.jwpubChunks)?new Blob(rec.jwpubChunks):null);
    if(!jwpub){await persistSourceState(rec.id,'legacy');skipped.push({id:rec.id,name:rec.name||rec.id});continue}
    await saveBookSource(rec.id,{...rec,jwpub});
    n++;
    if(onProgress)await onProgress(n,ids.length);
  }
  return {encrypted:n,total:ids.length,skipped};
}

async function vaultMigrationDoneFlag(){
  try{const r=await reqP(tx('system').get('vaultMigrationFlag'));return !!(r&&r.done)}catch(e){return false}
}

async function setVaultMigrationDone(done){
  try{await reqP(tx('system','readwrite').put({id:'vaultMigrationFlag',done:!!done,at:Date.now()}))}catch(e){}
}

async function finishVaultEncryption(onProgress){
  if(!vaultKey)throw new Error('应用锁未解锁。');
  const sources=await encryptExistingSources(onProgress);
  const user=await sealExistingUserData();
  const strip=await stripAllSourceBooks();
  try{await sealLockedNames()}catch(e){logDiag('warn','加密遗留文件名失败',{message:e&&e.message||String(e)})}
  await setVaultMigrationDone(true);
  return {sources,user,strip};
}

async function sealExistingUserData(){
  const stores=Object.keys(USER_ENC_FIELDS);let n=0;
  for(const store of stores){
    const rows=await reqP(tx(store).getAll());
    if(!rows.length)continue;
    const sealed=[];
    for(const rec of rows)sealed.push(await sealUserRecord(store,rec));
    await new Promise((res,rej)=>{const t=idb.transaction(store,'readwrite');for(const rec of sealed)t.objectStore(store).put(rec);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('加密用户数据事务被中止'))});
    n+=sealed.length;
  }
  return n;
}

async function sealLockedNames(){
  if(!vaultKey)return 0;
  let flag=null;try{flag=await reqP(tx('system').get('lockedNamesSealedV1'))}catch(e){}
  if(flag&&flag.done)return 0;
  let sealed=0,failed=false;
  const metas=await reqP(tx('bookMeta').getAll());
  const writes=[];
  for(const m of metas){
    const next=await sealUserRecord('bookMeta',m);
    if(USER_ENC_FIELDS.bookMeta.some(f=>next[f]!==m[f]))writes.push(next);
  }
  if(writes.length){
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookMeta','readwrite');
      for(const rec of writes)t.objectStore('bookMeta').put(rec);
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('加密文件名事务被中止'));
    });
    sealed+=writes.length;
  }
  try{
    const db=await openSourceDB();
    // One package at a time: loading every Blob at once is what used to make
    // the page reload on unlock with a large library.
    const keys=await reqP(db.transaction('sources','readonly').objectStore('sources').getAllKeys());
    for(const key of keys){
      const rec=await reqP(db.transaction('sources','readonly').objectStore('sources').get(key));
      if(!rec||typeof rec.name!=='string'||!rec.name||rec.name.startsWith('enc:v1:'))continue;
      const name=await sealVaultString(rec.name,'source:'+rec.id);
      await new Promise((res,rej)=>{
        const t=db.transaction('sources','readwrite');
        t.objectStore('sources').put({...rec,name});
        t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('加密原始包名称事务被中止'));
      });
      sealed++;
    }
  }catch(e){failed=true;logDiag('warn','加密原始文件名失败',{message:e&&e.message||String(e)})}
  if(!failed){try{await reqP(tx('system','readwrite').put({id:'lockedNamesSealedV1',done:true,at:Date.now(),sealed}))}catch(e){}}
  if(sealed)logDiag('info','已加密遗留的原始文件名',{sealed});
  return sealed;
}

async function sourceRecordsMap(){
  // Only flags and size are needed for auditing/diagnostics. Reading every
  // source record with getAll() also pulls every original JWPUB blob (or its
  // encrypted buffer) into memory at once, which can exceed the tab's budget
  // and cause a reload. Walk the store with a cursor and keep one small
  // summary per book instead.
  try{
    const db=await openSourceDB();
    const map=new Map();
    await new Promise((res,rej)=>{
      const req=db.transaction('sources','readonly').objectStore('sources').openCursor();
      req.onsuccess=e=>{
        const c=e.target.result;if(!c){res();return}
        const r=c.value||{};
        map.set(String(r.id),{id:r.id,size:Number(r.size||0),jwpubEnc:!!r.jwpubEnc,jwpubEncChunks:!!r.jwpubEncChunks,jwpub:!!r.jwpub,innerZip:!!r.innerZip,db:!!r.db});
        c.continue();
      };
      req.onerror=()=>rej(req.error);
    });
    return map;
  }catch(e){return new Map()}
}

async function auditPlaintextBooks(force){
  if(!force&&!lockEnabled())return [];
  const metas=await allBooks();
  const out=[];
  for(const m of metas){
    const st=sourceStateOf(m);
    const title=m.displayTitle||m.title||m.id;
    if(st==='encrypted')continue;
    if(st==='unknown'){out.push({id:m.id,title,reason:'unknown'});continue}
    if(st==='none'){out.push({id:m.id,title,reason:m.hasSource?'lost':'no-source'});continue}
    out.push({id:m.id,title,reason:st==='plaintext'?'plaintext':'legacy'});
  }
  return out;
}

// Per-book source encryption state for the library cards. Filled when the app
// is unlocked and after an import/repair, so rendering never has to read the
// (large) source records synchronously.
const lockSourceState=new Map();

function lockSourceStateLabel(state){
  if(state==='encrypted')return {text:t('已加密'),cls:'ok'};
  if(state==='plaintext')return {text:t('未加密'),cls:'warn'};
  if(state==='legacy')return {text:t('旧包未加密'),cls:'warn'};
  if(state==='missing')return {text:t('原始包丢失'),cls:'warn'};
  if(state==='none')return {text:t('无原始包'),cls:'warn'};
  if(state==='unknown')return {text:t('待确认'),cls:'muted'};
  return null;
}

async function refreshLockSourceStates(){
  lockSourceState.clear();
  if(!lockEnabled())return lockSourceState;
  try{
    const metas=await allBooks();
    for(const m of metas)lockSourceState.set(String(m.id),sourceStateOf(m));
  }catch(e){logDiag('warn','读取原始包加密状态失败',{message:e&&e.message||String(e)})}
  return lockSourceState;
}

function lockStateOf(book){
  if(!lockEnabled())return '';
  return lockSourceState.get(String(book&&book.id))||'';
}
