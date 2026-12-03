// Small sql.js helpers: open a database, run statements and upsert locations.
// ---- SQLite helpers -------------------------------------------------------
async function jwlOpenDb(dbBytes,writable){
  if(!window.initSqlJs)throw new Error('SQLite 组件未能加载，请重新打开完整的单文件 HTML。');
  SQL=SQL||await initSqlJs();
  const db=new SQL.Database(dbBytes);
  if(!writable){try{db.exec('PRAGMA query_only=ON')}catch(e){}}
  return db;
}
function jwlScalar(db,sql,params){
  const stmt=db.prepare(sql);
  try{if(params)stmt.bind(params);if(stmt.step())return stmt.get()[0]}finally{stmt.free()}
  return null;
}
function jwlRun(db,sql,params){
  const stmt=db.prepare(sql);
  try{if(params)stmt.bind(params);stmt.step();stmt.reset()}finally{stmt.free()}
}
function jwlLastId(db){return Number(jwlScalar(db,'SELECT last_insert_rowid()')||0)}
function jwlTableNames(db){
  const q=db.exec("SELECT name FROM sqlite_master WHERE type='table'");
  const out=new Set();
  if(q.length)for(const v of q[0].values)out.add(String(v[0]));
  return out;
}
function jwlColumns(db,table){
  const q=db.exec(`PRAGMA table_info("${String(table).replace(/"/g,'""')}")`);
  const out=[];
  if(q.length)for(const v of q[0].values)out.push(String(v[1]));
  return out;
}
function jwlSchemaInfo(db,archive){
  const manifestVersion=Number(archive.schemaVersion||0);
  let dbVersion=Number(jwlScalar(db,'PRAGMA user_version')||0);
  if(!dbVersion){
    try{
      const q=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='grdb_migrations'");
      if(q.length&&q[0].values.length){
        const rows=db.exec('SELECT * FROM grdb_migrations');
        if(rows.length)for(const v of rows[0].values)for(const cell of v){const m=String(cell||'').match(/^v?(\d+)$/i);if(m)dbVersion=Math.max(dbVersion,Number(m[1]))}
      }
    }catch(e){}
  }
  const version=dbVersion||manifestVersion;
  if(!(version>=JWL_SCHEMA_MIN&&version<=JWL_SCHEMA_MAX))throw new Error(`不支持的官方数据库版本：${version||'未知'}。目前支持 14–16。`);
  const tables=jwlTableNames(db);
  for(const name of JWL_REQUIRED_TABLES)if(!tables.has(name))throw new Error(`备份缺少数据表 ${name}。`);
  return {version,dbVersion,manifestVersion,tables,warning:manifestVersion&&dbVersion&&manifestVersion!==dbVersion?`manifest 版本 ${manifestVersion} 与数据库版本 ${dbVersion} 不一致，已按数据库处理。`:''};
}
function jwlRows(db,table,where,params){
  const sql=`SELECT * FROM "${String(table).replace(/"/g,'""')}"${where?' WHERE '+where:''}`;
  const stmt=db.prepare(sql);
  const out=[];
  try{
    if(params)stmt.bind(params);
    while(stmt.step())out.push(stmt.getAsObject());
  }finally{stmt.free()}
  return out;
}
function jwlInsert(db,table,data){
  const cols=Object.keys(data).filter(k=>data[k]!==undefined);
  if(!cols.length)throw new Error(`无法写入空记录：${table}`);
  const sql=`INSERT INTO "${table}" (${cols.map(c=>`"${c}"`).join(',')}) VALUES (${cols.map(()=>'?').join(',')})`;
  jwlRun(db,sql,cols.map(c=>data[c]));
  return jwlLastId(db);
}
function jwlUpdate(db,table,data,where,params){
  const cols=Object.keys(data).filter(k=>data[k]!==undefined);
  if(!cols.length)return;
  const sql=`UPDATE "${table}" SET ${cols.map(c=>`"${c}"=?`).join(',')} WHERE ${where}`;
  jwlRun(db,sql,[...cols.map(c=>data[c]),...(params||[])]);
}
function jwlFindLocation(db,loc,columns){
  const l=jwlNaturalLocation(loc);
  const fields=['KeySymbol','IssueTagNumber','MepsLanguage','DocumentId','Track','BookNumber','ChapterNumber','Type'];
  if(columns.includes('Specialty'))fields.push('Specialty');
  if(columns.includes('Edition'))fields.push('Edition');
  const clauses=[],params=[];
  for(const f of fields){
    const v=l[f];
    if(v===null)clauses.push(`"${f}" IS NULL`);
    else{clauses.push(`"${f}"=?`);params.push(v)}
  }
  const rows=jwlRows(db,'Location',clauses.join(' AND ')+' LIMIT 1',params);
  if(rows.length)return Number(rows[0].LocationId);
  // Some official rows (for example meeting workbooks) keep MepsLanguage NULL.
  // Reuse such a row instead of creating a near-duplicate language-specific one.
  if(l.MepsLanguage!==null){
    const loose=[],looseParams=[];
    for(const f of fields){
      if(f==='MepsLanguage'){loose.push('"MepsLanguage" IS NULL');continue}
      const v=l[f];
      if(v===null)loose.push(`"${f}" IS NULL`);
      else{loose.push(`"${f}"=?`);looseParams.push(v)}
    }
    const alt=jwlRows(db,'Location',loose.join(' AND ')+' LIMIT 2',looseParams);
    if(alt.length===1)return Number(alt[0].LocationId);
  }
  return 0;
}
function jwlEnsureLocation(db,loc,columns,cache){
  if(!loc)return null;
  const key=jwlLocationKey(loc);
  if(cache&&cache.has(key))return cache.get(key)||null;
  const l=jwlNaturalLocation(loc);
  let id=jwlFindLocation(db,l,columns);
  if(!id){
    const data={
      BookNumber:l.BookNumber,ChapterNumber:l.ChapterNumber,DocumentId:l.DocumentId,Track:l.Track,
      IssueTagNumber:l.IssueTagNumber,KeySymbol:l.KeySymbol||null,MepsLanguage:l.MepsLanguage,Type:l.Type,Title:null
    };
    if(columns.includes('Specialty'))data.Specialty=l.Specialty||null;
    if(columns.includes('Edition'))data.Edition=l.Edition||null;
    try{id=jwlInsert(db,'Location',data)}catch(e){id=jwlFindLocation(db,l,columns)}
  }
  if(cache)cache.set(key,id||null);
  return id||null;
}
