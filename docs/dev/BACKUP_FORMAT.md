# 备份格式 / Backup format

[English](../en/dev/BACKUP_FORMAT.md) · [使用指南](../user/USAGE.md)

## 1. 格式标识

| 标识 | 方向 | 说明 |
|---|---|---|
| `offline-library-library-v2` | 导出 + 恢复 | 当前完整备份格式，每本可带原始包 |
| `offline-library-library-v1` | 仅恢复 | 旧完整备份格式，不含原始包 |
| `offline-library-notes-v1` | 导出 + 恢复 | 当前笔记备份格式 |
| `offline-library-vault-v1` | 仅恢复 | 旧版 `.olvault`：整包 AES-GCM |
| `offline-library-stream-v3` | 导出 + 恢复 | 当前流式包：逐条目 gzip + 分块 AES-GCM + 末尾加密索引 |
| `offline-library-backup-v1` | 仅恢复 | 历史完整备份 |
| `offline-library-backup-v2` | 仅恢复 | 历史完整备份，含二进制打包 |
| `offline-library-backup-v3` | 仅恢复 | 历史完整备份 |

当前完整备份和笔记备份使用 `offline-library-stream-v3` 流式包，扩展名为 `.olvault`（加密）或 `.olbak`（不加密）。旧 `offline-library-library-v2` / `offline-library-notes-v1` 仍可作为旧版备份读取。

## 2. 旧版笔记备份（仅读取）

> 当前导出不再写这个格式；它只用于兼容旧文件。当前导出见 3.3。

```json
{
  "format": "offline-library-notes-v1",
  "appVersion": "3.2.0",
  "createdAt": "2026-11-24T00:00:00.000Z",
  "notes": [],
  "tags": [],
  "highlights": []
}
```

恢复时只接受该格式，且会直接写回 `notes` / `tags` / `highlights` store，然后刷新规范锚点。

## 3. 旧版完整备份（仅读取）

> 当前导出不再写这个格式；它只用于兼容旧文件。当前导出见 3.3。

顶层结构（由 `backupLibrary()` 流式写出）：

```json
{
  "format": "offline-library-library-v2",
  "appVersion": "3.2.0",
  "createdAt": "2026-11-24T00:00:00.000Z",
  "books": [ "<packed book>" ],
  "notes": [ "<packed notes>" ],
  "tags": [],
  "highlights": [],
  "bookmarks": [],
  "history": [],
  "categories": [],
  "system": [],
  "localStorage": {}
}
```

每本 `book` 是 `loadBook(id, { assets: true, skipExtractAssets: true })` 的结果，包含元数据、文档、资源与导入报告等。索引类出版物（《检索手册》）的 `extract/` 摘录包默认不进入备份：正文和经文索引仍可恢复，摘录正文可在恢复后重新导入原始 PUB 取得。

`system` 保存非派生的系统记录（主要是 `readerPanelCache`，即各栏目当前文章、返回历史和段落位置）；`canonicalAnchorsV1`、迁移标记等派生记录不写入，恢复后重建。`localStorage` 保存所有 `offlineLibrary*` 键，包括界面语言、内容语言、拼音、侧栏/目录状态、语言包、搜索历史/所选出版物、圣经顺序、保留原始包和 source-first 设置。恢复时会写回并立即应用。

### 原始包（可选）

v2 在每本 `book` 上增加可选字段 `__source`，内容为 `OfflineJwLibrarySources` 中该书的记录（`name`、`size`、`jwpub` Blob 或旧版 `innerZip` / `manifestBytes` / `db` / `files`）。导出时：

- 有原始包的书会把完整原始 `.jwpub` 一并写入，备份因此可能接近图书馆体积的两倍；
- 没有原始包的书照常导出，`__source` 省略；
- 恢复 v2 时先 `persistBook()`，再 `saveBookSource()`；恢复 v1 时保留设备上已有的原始包。

### 3.1 二进制包装

`writePackedValue()` 会把非 JSON 原生类型编码成带标记的对象：

```json
{ "__offlineType": "Blob", "mime": "image/png", "data": "<base64>" }
{ "__offlineType": "ArrayBuffer", "data": "<base64>" }
{ "__offlineType": "Uint8Array", "data": "<base64>" }
```

`unpackValue()` 按 `__offlineType` 还原为 `Blob` / `ArrayBuffer` / TypedArray。`undefined`、函数、symbol 会被跳过；非有限数字写成 `null`。

导出不是一次性 `JSON.stringify`：它用 `createJsonSink()` 按约 1 MB 文本块生成 Blob part，避免移动端一次性把数百 MB Base64 字符串放进内存。

### 3.2 应用锁加密备份

启用应用锁后，完整备份和笔记备份输出 `.olvault` 文件：

```text
"OLVAULT1\n" + 4 字节头部长度 + JSON 头部 + AES-GCM 密文
```

头部包含 `format: "offline-library-vault-v1"`、`appVersion`、`createdAt` 和 `lock`（与本地 `offlineLibraryLock` 相同的 salt / iterations / wrapped DEK / recovery 信息）。密文使用当前数据密钥加密，恢复时输入密码或恢复码；新设备恢复成功后会安装同一应用锁。**这是旧格式**：整个文件一次性 AES-GCM，大备份在低内存设备上需要更多内存，新版本只保留读取。

### 3.3 流式包 v3

当前备份使用 `OLBAK3\n` 开头的自定义包，不采用 ZIP 密码：

```text
"OLBAK3\n" + 4 字节头部长度 + JSON 头部
+ 条目 1（6 字节头 + 分块数据 + 0 长度结束）
+ 条目 2 ...
+ 加密/压缩后的索引 + 4 字节索引长度
```

- 每个条目单独 gzip 压缩；原始 JWPUB 条目用 `store` 直接保存，不再 Base64。
- 有原始包的书还会写一个 `bookMeta` 条目（书目、目录、文档标题等导航元数据）；恢复时不再重新解析整包，正文在打开时从原始包读取。
- 没有原始包的书使用 `parsed-v2`：主条目只存书目；正文按 32 篇一块写成 `bookDoc`，每个图片/摘录包单独写成 `bookAsset`（`store`），索引和摘录位置写成 `bookAux`。恢复时逐条写入 IndexedDB，不把整本书 JSON 读入内存。旧 `parsed` 整书条目仍可读取，但内存占用较高。
- 加密时每个条目按约 1 MB 分块 AES-GCM（压缩输出块可能更小），IV 随机，AAD 绑定 `fileId + 条目 ID + 块序号`。
- 索引包含条目类型、书名/数量、偏移、块数、压缩方式和大小；索引本身也 gzip + 加密，因此条目名不会以明文出现。
- 备份密码通过 PBKDF2（310000 次）派生，独立于应用锁密码；头部只保存 salt/iterations，不保存密码。
- 写入和恢复都只保留当前条目的一块，内存峰值与整馆大小无关。
- 加密包扩展名 `.olvault`；不加密包 `.olbak`。

### 3.4 断点、临时输出与恢复临时文件

- 导出不再把整包拼成一个内存 Blob，而是写入“流目标”：优先 OPFS `createWritable()`；iOS 旧版 Safari 用 Worker 内的 `createSyncAccessHandle()`；`file://` 下 OPFS 不可用时退回 IndexedDB 分块存储 `OfflineJwLibraryJobChunks`（每块约 1 MB，最终由这些 Blob 组合成 File）。内存目标只用于小任务。
- 每完成一本书写一次 `backupCheckpointV1`：`books`（已完成书 ID）、`bytes`（已提交字节，即断点偏移）、`total`、`options`、输出文件名和 `partialName`。续传时把目标截断到 `bytes` 再继续。
- 加密包头部新增 `keyCheck`：用派生密钥对固定标签做 AES-GCM，续传时先校验用户重新输入的密码，错密码不会写坏断点。
- 「停止并放弃」会丢弃流目标（删除 OPFS 文件或 IndexedDB 分块）并删除断点；启动时发现 `running` 任务会标记为 `interrupted`。
- 恢复断点 `restoreCheckpointV1` 记录 `fileId`、勾选范围和已完成书；恢复原始包超过 48 MB 时先流式写入临时文件（前缀 `restore-source-`），解析或保存后立即删除；启动时清理遗留临时文件。

## 4. 恢复流程

v3 包：读取头部和末尾索引 → 逐条目解密/解压 → 有原始包的书恢复原始包、书目/文档元数据，正文打开时按需从原始包读取（元数据缺失时才回退到重新解析）；没有原始包的书按 `parsed-v2` 逐条写回书目、正文块、图片/摘录包和索引；个人数据恢复后重映射 ID → 刷新规范锚点。旧版 JSON 和旧 `parsed` 条目仍走整书读取流程。

```text
选择文件
  → 读取头部/流式识别 format
  → 格式白名单校验
  → 逐本 unpackValue()
  → buildRestoreIdMap() 重映射旧 ID
  → persistBook() 写入
  → 如有 __source，saveBookSource() 写入原始包
  → unpack 尾部 notes/tags/highlights/bookmarks/history/categories
  → remapUserDataIds()
  → 写回各 store
  → 删除并重建 canonicalAnchors
  → renderBooks()
```

要点：

- 完整恢复使用 `file.stream()`；不支持的浏览器会报错。
- 恢复是**按 ID 覆盖/合并**，不是清空后导入。
- 恢复不是原子事务；失败可能留下部分数据。
- 每次恢复后都会刷新规范锚点，保证跨语言高亮定位一致。

## 5. ID 重映射

旧备份中的书籍 ID 可能来自 `lang_symbol_year[_issue]`。恢复时：

1. `buildRestoreIdMap()` 对每本书计算 `idFor()`，建立 `旧 ID → 稳定 ID`；
2. `remapUserDataIds()` 重映射：
   - `notes.bookId`、`notes.id` 中形如 `answer:<bookId>:` 或 `<bookId>:` 的前缀；
   - `highlights.bookId`、`highlights.noteId`；
   - `bookmarks.id`、`bookmarks.bookId`；
   - `history.id`、`history.bookId`。
3. 笔记 ID 映射表再用于高亮的 `noteId`，保持引用完整。

## 6. 兼容性规则（给未来改动）

- 新增字段：允许，恢复端必须忽略未知字段。
- 改变字段语义：必须提升格式版本，例如 `offline-library-library-v2`。
- 改变二进制包装：必须新增 `__offlineType`，不能复用旧值表达新含义。
- 改变稳定 ID 算法：必须同时提供旧 → 新映射，否则历史笔记会错位。
- 任何格式变更都要更新本文件和 [CHANGELOG.md](../../CHANGELOG.md)。

## 7. 官方 `.jwlibrary` 交换

`07-jwlibrary.js` 只读写官方应用的备份，不改变 `offline-library-*` 格式。

### 结构

`.jwlibrary` 是一个 ZIP，至少包含：

- `manifest.json`，其中 `userDataBackup.hash` 在 Android 样本中是 `userData.db` 的 SHA-256（64 位小写十六进制），`schemaVersion` 是用户数据版本；iOS 样本写的是 60 位十六进制，且不等于导出文件的 SHA-256，恢复流程不能依赖它。本应用导出统一写 SHA-256。
- `userData.db`，SQLite 数据库（官方用户数据）。

导出会保留底稿 ZIP 中其余成员（媒体、播放列表资源等）原样，仅替换 `manifest.json` 和 `userData.db`。ZIP 成员按中央目录复制压缩数据，不重新压缩底稿资源。当前支持数据库版本 14–16；加密成员、ZIP64、`userData.db-wal`/`-shm` 会拒绝。

### 导入映射

| 官方应用 | 本应用 |
|---|---|
| `Note.Guid` | `notes.jwlGuid`（同一 GUID 只保留较新的一份） |
| `Note.Title` / `Content` | `notes.title` / `notes.text` |
| `Note.BlockType=1` + `BlockIdentifier` | 段落笔记，`pid` |
| `Note.BlockType=2` + `BlockIdentifier` | 经文笔记，`verseId` |
| `Note.BlockType=0` | 独立笔记 |
| `Location.KeySymbol` / `IssueTagNumber` / `DocumentId` | 出版物、MEPS 文档 ID |
| `Location.BookNumber` / `ChapterNumber` | 圣经书卷、章 |
| `UserMark` + `BlockRange` | `highlights`（`jwlGuid`、颜色、词索引范围） |
| `Tag.Type=1` + `TagMap.NoteId` | 笔记标签；同名标签复用 |
| `InputField` | 研读答案笔记，导出时写回字段 |

`Note.BlockIdentifier` 对 `BlockType=1` 等于正文里的 `data-pid`；`BlockRange.StartToken/EndToken` 是**从 0 开始的词序号**，不是字符偏移；`EndToken` 不包含在范围内（`0..13` 表示前 13 个词）。中文、日文等没有空格的语言按语言分词计算，应用使用 `Intl.Segmenter` 做同样的词级切分。导入时按当前正文换算成字符范围，导出时再换回词序号。

导出时 `Location.KeySymbol` 必须用官方键符号：期刊用根符号 `w` / `g` / `mwb`，其他出版物用 `uniqueEnglishSymbol`（如 `nwtsty`、`lfb`、`es25`）。应用内显示的 `symbol` 是本地化名称，不能写入官方位置。

导入时会同时保存原始 `Location` 的自然键（`jwlLocation`、`jwlLocationType`），包括媒体位置（`Type=2/3`）和本机没有对应出版物的位置。导出优先使用这个原始位置，把笔记写回原处；无法对应时再按 `bookId`/`docId` 重新计算。媒体笔记、出版物笔记、独立笔记和未匹配笔记不会丢弃，会在「个人研读」里带「官方 · 媒体 / 出版物 / 独立 / 未匹配原文」标记显示，并沿用普通笔记的编辑器，可以修改后写回。

导入是增量：只按 GUID 新增或更新，不删除本机笔记；位置无法对应到本机出版物时，笔记保留为独立笔记（`jwlUnmatched`）。`Tag.Type=0`（收藏）和 `Tag.Type=2`（播放列表）只读不写。

播放列表（`PlaylistItem*`、`IndependentMedia`、`PlaylistItemLocationMap` 等）和收藏夹不会导入成本应用条目；正常导出和「只保留这次导出的笔记」都不会修改或删除这些表和对应媒体，底稿里的数据原样保留。

### 导出语义

- 必须先选择一份完整的官方备份作为底稿；应用不会凭空生成 `userData.db`，也不重建 DDL。
- 只把本应用的笔记、标签、划线（可选书签、研读答案）叠加到底稿：按 `Location` 自然键复用或新增位置，按 `UserMarkGuid` 复用划线，按名称复用 `Tag.Type=1`。
- 正常导出不删除底稿里的任何官方行；只有用户显式勾选「只保留这次导出的笔记」才会清空笔记/划线/书签/研读答案，并在界面二次确认。
- 导出后重写 `userDataBackup.hash`、`lastModifiedDate` 和 `schemaVersion`；无本应用数据时，除 `LastModified` 时间外，官方各表内容保持不变。

## 8. 用户注意事项

- 未启用应用锁时，备份 JSON **未加密**，包含书目、笔记、可能的导入报告以及（v2）原始 PUB 包；启用应用锁后完整备份与笔记备份输出加密的 `.olvault`。
- v2 备份可以恢复到 2.0 及以后版本；1.0.0 只能恢复 v1 备份，不识别 `__source`。
- 大备份导出会显示进度；超过 150 MB 需确认。含原始包的备份体积接近图书馆的两倍。
- Base64 会让文件比 IndexedDB 中的实际体积大约 1/3。
- 升级或换 Sitecase 项目前务必导出备份，并保留旧项目直到验证完成。
