# JW Library 笔记兼容性开源案例研究

> 状态：第一阶段（源码研究 / 技术报告）
> 范围：仅研究 `reference_cases/` 下三个外部仓库，**不修改** `offline_library.html`、不改变现有 IndexedDB 结构、不要求重新导入出版物。
> 结论标注规则：`[源码]` 表示在仓库源码中直接读到；`[实测]` 表示本次研究在本地对真实备份或自建数据做过验证；`[推断]` 表示由源码/夹具推导但未获官方文档确认；`[待验证]` 表示必须用真机 JW Library 或更多样本才能确认。

---

## 0. 研究对象快照

| 项目 | 克隆提交 | 提交日期 | 主语言 | 有效源码规模（不含 vendor/.venv） | 许可证 |
|---|---|---|---|---|---|
| `jw-notes-sync` (DipandaAser) | `6aa133da2c92223eee618fa868a262e571e1826f` | 2026-03-22 | TypeScript（core + SvelteKit + Expo） | core+apps 约 3.8k 行；测试约 2.5k 行 | 自定义“非商业”许可（见 §8） |
| `braid` (drg2121) | `6220852c4ed1671b5037cff0dcbe867ef57dedc2` | 2026-08-30 | Python + 原生 JS（浏览器版） | Python 约 3.8k 行；Web JS 约 3.5k 行；测试约 2.6k 行 | MIT |
| `jwlmanager` (erykjj) | `3f6ff2cddaad60f49428ab2bb8c73867c5683b0e` | 2026-11-25 | Python（PyQt6 GUI）+ 闭源二进制 `jwlCore` | Python 约 4.2k 行（其中核心合并逻辑不在仓库内） | MIT（仓库代码；二进制来源另见 §8） |

其他事实：

- `braid` 仓库把 `.venv39/` 一并提交了（1155 个文件），本次研究将其排除，只读 `src/`、`web/`、`tests/`。
- `jw-notes-sync` 仓库提交了 `packages/core/tests/fixtures/sample.jwlibrary`（312 条笔记、11 个媒体文件，manifest 含真实设备名与哈希），**疑似真实个人备份**。本项目严禁复制该文件（见 `AGENTS.md` §6），本报告引用时已脱敏。
- `jwlmanager` 的核心合并函数是 `libjwlCore*.so/.dylib/.dll` 中的 `mergeDatabase()`，仓库只有 ctypes 桥接（`jwlcore.py:59-83`），因此其算法只能从行为与文档推断。

---

## 1. 研究方法与证据等级

1. 逐文件阅读三个仓库的业务源码（排除 `.venv`、`vendor`、翻译资源与纯 UI/i18n 样板），对解包、schema、合并、导出、验证等关键路径逐行核对；`jwlmanager` 的合并核心为闭源二进制，只能读其调用方与界面逻辑。
2. 从仓库夹具中解包真实/半真实 `.jwlibrary`，检查 manifest、SQLite 头、`sqlite_master`、`PRAGMA user_version`、触发器与行数（`[实测]`）。
3. 用 `jwlmanager/res/blank` 的空白模板库做触发器与约束实验（`[实测]`）。
4. 手工构造一个最小 v16 备份（复制空白模板 → 插入 Location/UserMark/BlockRange/Note/Tag/TagMap → 写 manifest → 打包），并在本地重新打开校验（`[实测]`，见 §7.3）。
5. 未在真机 JW Library 上执行“恢复”，因此所有“JW Library 能接受”的结论一律为 `[待验证]`。

本次没有、也不应该修改任何产品代码或用户数据。

---

## 2. 结论速览

1. `.jwlibrary` = 普通 ZIP，根目录至少含 `manifest.json` + `userData.db`，其余成员是数据库中 `FilePath` 指向的媒体文件。`[源码]`（`braid/src/braid/archive.py:3-11`）
2. 备份的“识别”主要依赖 ZIP 结构 + manifest 的 `schemaVersion` + SQLite 的 `PRAGMA user_version` 与表/触发器；manifest 的 `hash` 至少存在三种写法，且很可能不被校验。`[源码]` `[实测]` `[待验证]`
3. 笔记/划线有稳定的 GUID（`Note.Guid`、`UserMark.UserMarkGuid`），标签用 `(Type,Name)`；`Bookmark` 没有 GUID，只能用 `(PublicationLocationId, Slot)` 加位置/块标识组合判断；`Location` 没有 GUID，只能用自然键。`[源码]`
4. `Location` 的自然键在 v14 与 v16 不同：v16 增加 `Specialty`、`Edition`，并把第二条 UNIQUE 改成唯一索引 `IX_Location_Media`（含 `COALESCE`）。`[源码]` `[实测]`
5. 三个项目对版本差异采取三种完全不同的策略：**拒绝混版**（braid）、**只支持单版本**（jw-notes-sync，仅 v14）、**打开即升级/保存可降级**（jwlmanager，14↔16）。`[源码]`
6. 所有项目都只有“并集 + 最后写入者胜”的两方合并；**没有三方合并**，因此删除不会传播，旧备份里的删除会“复活”。`[源码]` `[文档]`（例外：braid 在某个 UserMark 的 `Version` 更新时，会用新版本的区间**替换**该高亮的全部 BlockRange，见 §6.4；这不是删除传播。）
7. 重复笔记识别：braid 与 jw-notes-sync 都不做“不同 GUID 的相似笔记”识别；只有 jwlmanager 提供只读的“重复笔记”视图（按 `LocationId+BlockType+BlockIdentifier` 分组后再比 Title/Content）。`[源码]`
8. 冲突粒度最细的是 jw-notes-sync：冲突笔记默认**拼接双方正文**并加设备/日期头；braid 默认**保留较新副本**并在报告中记录冲突。`[源码]`
9. 幂等性最好的是 braid：同一来源重复合并不会新增行（测试 `test_merging_is_idempotent`）；jw-notes-sync 的 `PlaylistItem` 去重键偏弱，存在误合并风险。`[源码]`
10. 对离线图书馆最稳妥的落地方式是“**只读导入 + 幂等映射表 + 冲突保留双方**”，导出留到第二阶段并用真机验收。详见 §10。

---

## 3. `.jwlibrary` 容器格式

### 3.1 ZIP 布局

```
<name>.jwlibrary                (ZIP, deflate)
├── manifest.json               UTF-8 JSON
├── userData.db                 SQLite 3（JW Library 的用户数据）
├── <FilePath 1>                媒体文件，名字就是 DB 里的 FilePath
├── <FilePath 2>
└── default_thumbnail.png       播放列表默认缩略图（可选）
```

实测（`jw-notes-sync` 夹具）：媒体成员名多为无扩展名的 UUID，也有 `.jpeg`；`manifest.json` 与 `userData.db` 在根目录。`[实测]`

`braid` 额外兼容两种“非标准”输入（`archive.py:126-165`）：

- 整个 `Userdata` 文件夹被打包，`userData.db` 在下一层目录：先定位任意以 `userData.db` 结尾的成员，再按同一前缀找其他成员并把目录拍平。
- 没有 manifest（或 manifest 过期）：从数据库本身合成一个（`archive.py:248-290`）。
- 解压前拒绝绝对路径与 `..`（zip-slip），`archive.py:148-155`。

`braid` 浏览器版不依赖 JSZip：自己解析 ZIP 中央目录，媒体成员以 `Blob.slice()` 直接复制压缩字节，避免把几百 MB 解压进内存（`web/jwlibrary.js:3-7, 39-99, 174-265`）。它明确拒绝 zip64 与 data-descriptor（流式）压缩包（`web/jwlibrary.js:54-56, 82-84`）。

### 3.2 manifest.json

真实样本（`jw-notes-sync` 夹具；字段值已脱敏，`[实测]`）：

```json
{
  "name": "UserdataBackup_2026-03-13_<device>.jwlibrary",
  "creationDate": "2026-03-13",
  "version": 1,
  "type": 0,
  "userDataBackup": {
    "lastModifiedDate": "2026-03-13T19:26:05Z",
    "deviceName": "<示例设备>",
    "databaseName": "userData.db",
    "hash": "<64 位十六进制>",
    "schemaVersion": 14
  }
}
```

字段含义与容错要点：

| 字段 | 含义 | 容错要点 |
|---|---|---|
| `name` | 建议文件名 | 可任意；工具会重写 |
| `creationDate` | 创建日期 | **格式不固定**：真实样本是 `YYYY-MM-DD`，braid 写 `YYYY-MM-DDTHH:MM:SS+0300`，jw-notes-sync 写 `YYYY-MM-DD`。任何解析都必须宽松 `[源码]` `[实测]` |
| `version` | manifest 版本，观察值为 1 | 未见过其他值 `[待验证]` |
| `type` | 备份类型，观察值为 0 | 未知枚举 `[待验证]` |
| `userDataBackup.schemaVersion` | 数据库 schema 版本 | 与 `PRAGMA user_version` 应一致 |
| `userDataBackup.databaseName` | 数据库成员名 | 通常 `userData.db`；braid 解压后强制改回 `userData.db` |
| `userDataBackup.deviceName` | 设备名 | 用于冲突展示与来源标注 |
| `userDataBackup.lastModifiedDate` | 最后修改时间 | braid 用它选择 base 备份（`cli.py:56-59`） |
| `userDataBackup.hash` | 数据库校验值 | 见 §3.3，**不要依赖** |

`braid` 保留了未知字段（`Manifest.extra` / `backup_extra`，`archive.py:60-99`），这是很值得借鉴的兼容手法：读写往返不丢未来新增字段。

### 3.3 `hash` 的三种写法与实测

| 项目 | 写入值 | 代码位置 |
|---|---|---|
| `jw-notes-sync` | `SHA-256(userData.db)` 小写十六进制，64 字符 | `parser.ts:43-48` 校验（不一致仅告警）；`builder.ts:412-428` 生成；`apps/web/src/lib/adapter.ts:114-120` |
| `jwlmanager` | 同上（`sha256(file).hexdigest()`） | `JWLManager.py:1205, 4095-4096` |
| `braid` Python | `jw_hex(SHA-256(db))`：每个字节 `%x`，**小于 0x10 的字节会丢前导零**，长度可能 < 64 | `archive.py:303-321, 382-387` |
| `braid` Web | 空字符串 `""` | `web/app.js:538` |

实测结论（`[实测]`）：

- 真实样本的 `hash` **恰好等于** `sha256(userData.db)`（64 字符全匹配）。
- 该样本的摘要中没有小于 `0x10` 的字节，所以无法据此区分“普通 hex”与 `jw_hex`。
- 因此：“JW Library 自己写入的 hash 到底怎么算”仍为 `[待验证]`；`braid` README 声称“不是文件哈希、无法复现”（`README.md:326-331`）与本次单样本实测**冲突**，两种说法都需要更多样本裁定。
- `braid` Web 直接写空串并声称可恢复；`braid` Python 提供 `--hash-mode keep|empty|sha256`（`archive.py:355-396`）。这说明“恢复时并不强制校验 hash”是一个合理但未证实的推断 `[待验证]`。

对离线图书馆的含义：**导入时忽略 hash 差异，只告警**（jw-notes-sync 的做法，`parser.ts:42-48`）；导出时三种都实现为可选项，默认与最广泛使用的工具一致（普通 SHA-256 hex），并在文档中说明待验证。

### 3.4 WAL 陷阱（重要）

JW Library 的数据库运行在 WAL 模式。真实备份是导出时序列化后的完整库，但用户也可能直接压缩 `Userdata` 文件夹，此时 `userData.db` 可能只有 4 KB，全部数据在 `userData.db-wal`。`[源码]`（`braid/web/wal.js:1-14`、`braid/README.md:332-338`）

- 实测：`jw-notes-sync` 夹具的 DB 头第 18/19 字节 = `2`（WAL 写版本），而备份里没有 `-wal`；这说明“导出的库头仍标记 WAL，但内容已自洽”。`[实测]`（deviceName 等元数据已在 §3.2 脱敏）
- `braid` 的三道防线：
  1. 解包后若存在 `-wal`，用 SQLite `PRAGMA wal_checkpoint(TRUNCATE)` 折叠后删除 `-wal/-shm`（`archive.py:220-246`）。
  2. 浏览器里没有 SQLite 引擎可用时，用纯 JS 实现 WAL 帧校验与重放（`web/wal.js:42-117`），只应用最后一个 commit 之前的页。
  3. 写回本机库前先删旧 `-wal`，避免旧日志覆盖新库（`local.py:213-220`）。
- 导入侧若拿到“只有主文件、没有 -wal、但表为空”的库，绝不能当成“空笔记库”处理，应直接报错并提示用户重新导出。`[源码]` `[推断]`

---

## 4. `userData.db` 结构

### 4.1 关系图

```mermaid
erDiagram
    Location ||--o{ UserMark : "LocationId"
    Location |o--o{ Note : "LocationId"
    Location ||--o{ Bookmark : "LocationId"
    Location ||--o{ Bookmark : "PublicationLocationId"
    Location |o--o{ TagMap : "LocationId"
    Location ||--o{ InputField : "LocationId"
    Location ||--o{ PlaylistItemLocationMap : "LocationId"

    UserMark ||--o{ BlockRange : "UserMarkId"
    UserMark |o--o{ Note : "UserMarkId"

    Note |o--o{ TagMap : "NoteId"
    Tag ||--o{ TagMap : "TagId"
    PlaylistItem |o--o{ TagMap : "PlaylistItemId"

    PlaylistItemAccuracy ||--o{ PlaylistItem : "Accuracy"
    IndependentMedia ||--o{ PlaylistItemIndependentMediaMap : "IndependentMediaId"
    PlaylistItem ||--o{ PlaylistItemIndependentMediaMap : "PlaylistItemId"
    PlaylistItem ||--o{ PlaylistItemLocationMap : "PlaylistItemId"
    PlaylistItem ||--o{ PlaylistItemMarker : "PlaylistItemId"
    IndependentMedia |o--o{ PlaylistItem : "ThumbnailFilePath=FilePath"

    PlaylistItemMarker ||--o{ PlaylistItemMarkerBibleVerseMap : "PlaylistItemMarkerId"
    PlaylistItemMarker ||--o{ PlaylistItemMarkerParagraphMap : "PlaylistItemMarkerId"
```

要点：

- `TagMap` 是“多态连接表”：`NoteId` / `LocationId` / `PlaylistItemId` **恰好一个非空**（CHECK 约束）。
- `Bookmark` 引用 `Location` 两次：`LocationId`（书签指向的位置）与 `PublicationLocationId`（出版物根位置，决定槽位分组）。
- `Note.UserMarkId` 可空（独立笔记）；schema 允许多条 Note 指向同一 UserMark，实际多为 1:1 `[推断]`。
- `Location` 是唯一没有 GUID 的核心实体，所有跨库合并都必须为它设计自然键。

### 4.2 核心表字段

以下以 v16 夹具 `braid/tests/fixtures/schema_v16.sql` 与 `jwlmanager/res/blank` 实测为准；v14 差异见 §5.1。

**Location**（出版物/章节/音视频条目）

| 列 | 类型 | 约束 |
|---|---|---|
| `LocationId` | INTEGER | PK |
| `BookNumber` | INTEGER | 可空；圣经书号 |
| `ChapterNumber` | INTEGER | 可空 |
| `DocumentId` | INTEGER | 可空；出版物文档 id |
| `Track` | INTEGER | 可空；音视频轨道 |
| `IssueTagNumber` | INTEGER | NOT NULL DEFAULT 0 |
| `KeySymbol` | TEXT | 可空；出版物符号，如 `w`、`Rbi8` |
| `MepsLanguage` | INTEGER | 可空；MEPS 语言号 |
| `Type` | INTEGER | NOT NULL；0=文档/章节，1=圣经，2/3=音视频（DDL 注释） |
| `Title` | TEXT | 可空；显示标题（可共享、可过期） |
| `Specialty` | TEXT | **v16 新增** |
| `Edition` | TEXT | **v16 新增** |

v14 唯一约束：
`UNIQUE(BookNumber, ChapterNumber, KeySymbol, MepsLanguage, Type)` 与
`UNIQUE(KeySymbol, IssueTagNumber, MepsLanguage, DocumentId, Track, Type)`

v16 唯一约束：
`UNIQUE(BookNumber, ChapterNumber, KeySymbol, MepsLanguage, Type)` +
唯一索引 `IX_Location_Media(KeySymbol, IssueTagNumber, MepsLanguage, DocumentId, Track, Type, COALESCE(Specialty,''), COALESCE(Edition,''))`

**UserMark**（高亮/划线）

| 列 | 类型 | 约束 |
|---|---|---|
| `UserMarkId` | INTEGER | PK |
| `ColorIndex` | INTEGER | NOT NULL |
| `LocationId` | INTEGER | NOT NULL, FK→Location |
| `StyleIndex` | INTEGER | NOT NULL |
| `UserMarkGuid` | TEXT | NOT NULL **UNIQUE**（跨设备身份键） |
| `Version` | INTEGER | NOT NULL（用于“较新版本胜出”） |

**BlockRange**（划线覆盖的文本区间）

| 列 | 类型 | 约束 |
|---|---|---|
| `BlockRangeId` | INTEGER | PK |
| `BlockType` | INTEGER | NOT NULL，CHECK 1..2 |
| `Identifier` | INTEGER | NOT NULL（段落号或经文号） |
| `StartToken` | INTEGER | 可空 |
| `EndToken` | INTEGER | 可空 |
| `UserMarkId` | INTEGER | NOT NULL, FK→UserMark |

一个 UserMark 可有多段区间；区间本身没有 GUID，只能 `(BlockType, Identifier, StartToken, EndToken)` 做子键。

**Note**（笔记）

| 列 | 类型 | 约束 |
|---|---|---|
| `NoteId` | INTEGER | PK |
| `Guid` | TEXT | NOT NULL **UNIQUE**（跨设备身份键） |
| `UserMarkId` | INTEGER | 可空, FK→UserMark |
| `LocationId` | INTEGER | 可空, FK→Location |
| `Title` | TEXT | 可空 |
| `Content` | TEXT | 可空 |
| `LastModified` | TEXT | NOT NULL，默认 `strftime('%Y-%m-%dT%H:%M:%SZ','now')` |
| `Created` | TEXT | NOT NULL，同上 |
| `BlockType` | INTEGER | NOT NULL DEFAULT 0，CHECK 0/1/2 与 `BlockIdentifier` 配套 |
| `BlockIdentifier` | INTEGER | 可空 |

**Bookmark**（书签）

| 列 | 类型 | 约束 |
|---|---|---|
| `BookmarkId` | INTEGER | PK |
| `LocationId` | INTEGER | NOT NULL, FK→Location |
| `PublicationLocationId` | INTEGER | NOT NULL, FK→Location |
| `Slot` | INTEGER | NOT NULL；`UNIQUE(PublicationLocationId, Slot)` |
| `Title` | TEXT | NOT NULL |
| `Snippet` | TEXT | 可空 |
| `BlockType` | INTEGER | NOT NULL DEFAULT 0 |
| `BlockIdentifier` | INTEGER | 可空 |

**Tag / TagMap**

| Tag 列 | 约束 |
|---|---|
| `TagId` | PK |
| `Type` | NOT NULL；`UNIQUE(Type, Name)`；CHECK 0..2 |
| `Name` | NOT NULL，非空字符串 |

`Type` 语义：`0` 在空白模板中是 `Favorite`；`1` 是用户标签（jwlmanager 导入时写入）；`2` 在 braid 测试中用于播放列表名。**官方枚举未证实** `[推断]`。

| TagMap 列 | 约束 |
|---|---|
| `TagMapId` | PK |
| `PlaylistItemId` | 可空，FK→PlaylistItem |
| `LocationId` | 可空，FK→Location |
| `NoteId` | 可空，FK→Note |
| `TagId` | NOT NULL，FK→Tag |
| `Position` | NOT NULL |

约束：
`UNIQUE(TagId, Position)`、`UNIQUE(TagId, NoteId)`、`UNIQUE(TagId, LocationId)`，以及“三者恰一非空”的 CHECK。

注意 SQLite 的 NULL 语义：`UNIQUE(TagId, NoteId)` 在 `NoteId IS NULL` 时**不生效**，所以同一 Tag 可挂多个 Location/PlaylistItem，而 `UNIQUE(TagId, Position)` 始终生效——任何重排都必须重算 Position。

**InputField**（出版物里的“研读答案/批注输入框”）

主键 `(LocationId, TextTag)`，`Value TEXT NOT NULL`。没有时间戳，因此跨设备冲突无法按新旧判定。`[源码]`（`braid/GUIDE.md:220-222`）

**播放列表相关**

- `PlaylistItemAccuracy(PlaylistItemAccuracyId PK, Description UNIQUE)`，观察值为 `Accurate` / `Inaccurate`（`braid/tests/conftest.py:57-61`）。
- `PlaylistItem(PlaylistItemId PK, Label, StartTrimOffsetTicks, EndTrimOffsetTicks, Accuracy FK, EndAction CHECK 0..3, ThumbnailFilePath FK→IndependentMedia.FilePath)`。
- `PlaylistItemIndependentMediaMap(PlaylistItemId, IndependentMediaId, DurationTicks)`，复合 PK，`WITHOUT ROWID`。
- `PlaylistItemLocationMap(PlaylistItemId, LocationId, MajorMultimediaType, BaseDurationTicks)`，复合 PK，`WITHOUT ROWID`。
- `PlaylistItemMarker(... UNIQUE(PlaylistItemId, StartTimeTicks))`，其下两个 `WITHOUT ROWID` 映射表指向经文/段落。
- 播放列表的“名字”不是独立表，而是 `Tag(Type=2)` + `TagMap(PlaylistItemId)`。`[推断]`

### 4.3 `LastModified` 与触发器（实测）

- 表只有一行：`LastModified(LastModified TEXT NOT NULL)`。
- 对 Note/UserMark/BlockRange/Bookmark/Tag/TagMap/IndependentMedia 的 INSERT/UPDATE/DELETE 都会触发 `UPDATE LastModified`。
- 两个保护触发器禁止对 `LastModified` 做 INSERT / DELETE。

本次在空白模板上实测（`[实测]`）：

```
INSERT INTO LastModified … -> FAIL: INSERT INTO LastModified not allowed
DELETE FROM LastModified  -> FAIL: DELETE FROM LastModified not allowed
UPDATE LastModified …     -> OK
```

因此“从零重建数据库”的正确顺序是：**建表 → 插入唯一一行 LastModified → 建触发器 → 插入业务数据**。jw-notes-sync 的 `builder.ts:309-398` 正是先插数据、后建触发器；braid 的测试夹具则先插 `LastModified` 行、再执行触发器脚本（`tests/conftest.py:45-52`）。两种顺序都能工作，但不能颠倒成“先建触发器再插 LastModified 行”。

另外：`PRAGMA foreign_keys` 默认是 0，必须显式开启才会执行外键检查（本次实测确认默认值 0）。jw-notes-sync 在插入完成后 `PRAGMA foreign_keys=ON` 再跑 `foreign_key_check`（`builder.ts:400-407`）。

---

## 5. 不同 schema 版本的兼容处理

### 5.1 v14 / v16 的实证差异

| 项 | v14（jw-notes-sync 夹具 / builder DDL） | v16（braid 夹具 / jwlmanager 空白库） |
|---|---|---|
| `PRAGMA user_version` | 14 | 16 |
| `manifest.schemaVersion` | 14 | 16 |
| `Location.Specialty` | 无 | 有（TEXT，可空） |
| `Location.Edition` | 无 | 有（TEXT，可空） |
| Location 第二条 UNIQUE | 表级 `UNIQUE(KeySymbol, IssueTagNumber, MepsLanguage, DocumentId, Track, Type)` | 改为唯一索引 `IX_Location_Media(..., COALESCE(Specialty,''), COALESCE(Edition,''))` |
| `grdb_migrations` | 夹具中无 | braid 夹具中有，内容为 `v14/v15/v16`；jwlmanager 空白模板中**没有** |
| `android_metadata` | 真实 v14 样本含 `en_US`；jw-notes-sync builder 也会插入 | 空白模板中有 `en_US`；braid 夹具中没有 |
| 其余表 | 基本一致 | 基本一致 |

`jw-notes-sync` 的 v14 DDL 见 `packages/core/src/builder.ts:8-210`；v16 DDL 见 `braid/tests/fixtures/schema_v16.sql` 与 `jwlmanager/res/blank` 实测。

**v15**：braid 声称支持 14/15/16（`archive.py:30`），其夹具迁移记录含 `v15`，但仓库中没有 v15 的 DDL 夹具。v15 与 v14/v16 的具体差异 `[待验证]`。

`jwlmanager` 的变更日志提供了版本时间线（`[源码]` `CHANGELOG.md:121-128, 308, 338-339`）：

- 12.2.0：自动升级到 schema v16；可另存为 v14（“for JW Library version < 15.8”）。
- 9.1.3：最低支持版本从 14 降到 12。
- 9.1.0：只支持当时的 v14；更老的 v8 需先用 JW Library 导入再导出。

### 5.2 三种兼容策略

| 策略 | 项目 | 做法 | 优点 | 代价 |
|---|---|---|---|---|
| **拒绝混版** | braid | 合并前比较每个来源与 base 的 `schemaVersion`，不同就中止并提示用户升级 JW Library（`merge.py:1053-1059`；Web 版 `web/merge.js:252-260`） | 绝不做有损转换；语义最可靠 | 用户必须先在所有设备升级并重新导出 |
| **单一版本** | jw-notes-sync | schema 注册表只登记 v14；其他版本直接报错（`schema.ts:28-66`，`parser.ts:26-34`）；输出恒为 v14 | 代码简单、输出可控 | **无法读取现代（v16）备份**，这是当前最实际的兼容缺口 |
| **规范化** | jwlmanager | 打开时把 <16 的库原地升级到 16（`upgrade_schema`，`JWLManager.py:1053-1112`）；保存时默认 v16，可勾选降级到 v14（`zip_file.downgrade_schema`，`1209-1280`） | 一个代码路径处理所有版本；可服务旧版 JW Library | 降级要先合并“在 v14 下会撞唯一键”的 Location，并重映射 7 处外键；升级依赖 `ALTER TABLE`，失败会被静默吞掉（`1109-1110`） |

`jwlmanager` 降级的关键逻辑（`JWLManager.py:1211-1229`）：先按 `KeySymbol|IssueTagNumber|MepsLanguage|DocumentId|Track|Type` 分组 `BookNumber/ChapterNumber IS NULL` 的 Location，只保留每组第一个，然后把 `Bookmark.LocationId`、`Bookmark.PublicationLocationId`、`Note.LocationId`、`UserMark.LocationId`、`InputField.LocationId`、`TagMap.LocationId`、`PlaylistItemLocationMap.LocationId` 全部改指到保留行，再删重复行、重建 v14 表。**这正是“降级会丢信息”的具体位置**：被合并的 Location 上若挂着不同 `Specialty/Edition`，区分度消失。

### 5.3 版本判定与容错

- manifest 可能缺失或过期 → 读 SQLite 头偏移 60 的 4 字节大端整数（`braid/web/jwlibrary.js:287-297`）。
- `PRAGMA user_version` 可能为 0（从备份恢复的库）→ 回退到 `grdb_migrations` 里最大的 `vN`（`braid/archive.py:266-271`、`local.py:46-65`）。
- 旧版归档（schema ≤ 11）jwlmanager 直接拒绝（`JWLManager.py:1031-1045`）。

对本项目的建议：**先读 manifest，再读 `user_version`，两者不一致时以数据库为准并提示**；只支持“已验证过”的版本集合，其他版本给出明确文案，不做静默转换。

---

## 6. 合并引擎对比

### 6.1 输入拓扑

| 项目 | 拓扑 | 说明 |
|---|---|---|
| jw-notes-sync | 严格两方（A、B） | UI 只允许选两个文件；N 个设备需重复“与当前结果再合并”（`apps/web/src/lib/components/MergeScreen.svelte:14`、`apps/mobile/app/(home)/merge.tsx:50`） |
| braid | 1 个 base + N 个 source | 选 `lastModifiedDate` 最新的备份作 base，其余依次并入（`cli.py:56-59`；Web 版 `web/app.js:500-504`） |
| jwlmanager | 当前打开的归档 + 逐个导入的归档 | 每次“Merge”把第二个归档并入当前归档（`JWLManager.py:2683-2732`），核心算法在二进制 |

braid 的 base 选择会影响胜负：base 中的同 GUID 记录天然占优（时间戳相等时保留 base）。Web 版还会把上一次的合并结果作为“记住的库”参与下一轮，减少重复导出（`web/store.js:1-10`）。

### 6.2 合并顺序（拓扑排序）

`jw-notes-sync`（`apps/web/src/lib/merge.ts:66-101`）：

```
Location
→ UserMark (+ winners)
→ BlockRange（跟随 UserMark 的胜者）
→ Note
→ Bookmark
→ IndependentMedia / PlaylistItemAccuracy / PlaylistItem / Marker / 各 map
→ Tag → TagMap
→ InputField
```

注：`merge-usermarks.ts` 的注释把 BlockRange 标为“step 4”，但编排层实际在 Note 之前调用它（`apps/web/src/lib/merge.ts:70-77`）；它只依赖 UserMark 映射，所以两种顺序都成立。

`braid`（`merge.py:130-148`）：

```
grdb_migrations
→ PlaylistItemAccuracy
→ Location
→ IndependentMedia
→ UserMark (+BlockRange)
→ Note
→ Bookmark
→ InputField
→ Tag
→ PlaylistItem
→ 播放列表子表
→ TagMap
```

两者都把 `Location` 放最前、`TagMap` 放最后；差别是 braid 先处理播放列表（因为 TagMap 可能引用 PlaylistItem），jw-notes-sync 在编排层也把播放列表提前到 Tag 之前（`merge.ts:83-97` 的注释明确说明原因）。

**ID 分配**：

- jw-notes-sync：纯内存合并，所有表从 1 开始重新编号，用 `IdMap` 记录 `oldId→newId`，下游表查映射（`id-map.ts:7-75`）；任何缺失映射会抛错（严格）。
- braid：以 base 库为输出，`INSERT` 后取 `lastrowid`，只记录 source→target 映射；映射缺失时多数表选择 `skip` 并计数（`sr.skipped`），Note 的位置/划线外键缺失则写成 NULL。
- jwlmanager：不可见。

### 6.3 每张表的身份键与去重

| 表 | jw-notes-sync | braid | jwlmanager（可证实部分） |
|---|---|---|---|
| Location | 自然键：`BookNumber,ChapterNumber,KeySymbol,MepsLanguage,Type,IssueTagNumber,DocumentId,Track`，NULL 记作 `''`（`merge-locations.ts:14-25`） | 先是“全字段身份”（除 Id/Title，含 Specialty/Edition）；再退到 v14 UNIQUE / v16 `IX_Location_Media`，且**任一列为 NULL 就不使用该唯一键**（`merge.py:203-247`） | 升级/降级时按 `KeySymbol\|IssueTagNumber\|MepsLanguage\|DocumentId\|Track\|Type` 分组（`1212-1216`） |
| Note | `Guid`（`merge-notes.ts:68-79`） | `Guid`（`merge.py:482`） | 文档称“same ID 覆盖”；导入路径按 `LocationId+BlockType+BlockIdentifier+(Title 或 Content)`（`2402-2404`） |
| UserMark | `UserMarkGuid`（`merge-usermarks.ts:40-63`） | `UserMarkGuid`（`merge.py:370-409`） | 未证实 |
| BlockRange | 跟随父 UserMark 的胜者，整组取用（`merge-usermarks.ts:118-162`） | 子键 `(BlockType,Identifier,StartToken,EndToken)`；父版本较新时替换整组，否则**追加不重复的区间**（`merge.py:409-471`） | 导入时与已有重叠区间合并（`2350-2368`） |
| Bookmark | 先占槽；B 与 A 撞槽时若 `(Title,Snippet,LocationId)` 全等则去重，否则顺延到 `max+1`（`merge-bookmarks.ts:39-100`） | `(PublicationLocationId, LocationId, BlockType, BlockIdentifier)` 判重；撞槽分配到 0..9 中最小空位，超过 9 则跳过并记冲突（`merge.py:561-619`） | 未证实 |
| Tag | `(Type, Name)`（`merge-tags.ts:7-9`） | `(Type, Name)`（`merge.py:672-690`） | 导入时按 `Name` 查（忽略 Type，`2379-2387`） |
| TagMap | 重映射后 `(TagId, NoteId, LocationId, PlaylistItemId)`；Position 按 Tag 重新 0..n（`merge-tags.ts:65-156`） | 同四元组；Position 追加到该 Tag 的 `max+1`（`merge.py:947-1004`） | 未证实 |
| InputField | `(LocationId, TextTag)`（`merge-input-fields.ts:8-10`） | `(LocationId, TextTag)`（`merge.py:623-668`） | 未证实 |
| IndependentMedia | `Hash`（`merge-playlists.ts:24-59`） | `Hash`（`merge.py:312-363`） | 未证实 |
| PlaylistItem | `Label\|重映射后的Accuracy\|EndAction\|ThumbnailFilePath`（`merge-playlists.ts:115-117`） | 内容键：所属播放列表 `(Tag.Type,Tag.Name)` + `Label` + 两个 Trim + `EndAction` + 缩略图哈希 + 媒体 `(Hash,Duration)` 集合 + 位置 `(Location 身份, MajorMultimediaType, BaseDurationTicks)` 集合（`merge.py:694-740`） | 未证实 |

结论：**braid 的身份模型最严谨**（尤其 Location 的 NULL 语义与 PlaylistItem 的内容键）；jw-notes-sync 的 Location 键把 NULL 当空串，比 SQLite 约束更“激进”，可能把 SQLite 认为不同的两行合并；其 PlaylistItem 键缺少媒体/位置/播放列表上下文，存在把“不同播放列表里的同名条目”误合并的风险 `[推断]`。

### 6.4 冲突处理

| 数据 | braid | jw-notes-sync | jwlmanager |
|---|---|---|---|
| 同一 Note 内容不同 | 比较 `LastModified` 字符串：来源更新则整行 UPDATE；否则保留目标。时间戳相等但内容不同 → 保留目标并记录冲突（`merge.py:516-555`） | 默认 `concatenate`：正文变成 `[设备A — 时间]\nA\n\n---\n\n[设备B — 时间]\nB`；Title 相同则取该值，一空取另一，都不同则 `A / B`；Created 取最早、LastModified 取最晚（`merge-notes.ts:84-142`） | 文档称“覆盖相同记录”，核心算法不可见 `[待验证]` |
| 可选策略 | `--input-fields keep\|overwrite`（仅 InputField） | 配置化：notes `concatenate\|keepNewest\|keepA\|keepB`；highlights `keepNewest\|keepA\|keepB`；inputFields `smartMerge\|keepA\|keepB`（`merge-config.ts:5-53`） | 无 |
| 同一 UserMark 颜色/样式不同 | `Version` 大者胜；相等保留 base。若来源更新，**替换**该 UserMark 的全部 BlockRange；若相等，**追加**来源中不重复的区间（`merge.py:409-471`） | `Version` 大者胜；相等 A 胜；**BlockRange 只保留胜者的整组**，败者区间丢失（`merge-usermarks.ts:54-73, 138-156`） | 未证实 |
| InputField 值不同 | 无时间戳；`keep`（默认）或 `overwrite`，并记录冲突（`merge.py:650-668`） | 默认 `smartMerge`：一方为空取另一方，都非空则 `[设备A] 值A ／ [设备B] 值B`（`merge-input-fields.ts:59-78`） | 未证实 |
| Bookmark 槽位冲突 | 0..9 找最小空位，满 10 个则丢弃并记冲突（`merge.py:24-25, 590-602`） | 顺延到 `max+1`，无上限（`merge-bookmarks.ts:39-47`） | 未证实 |
| 删除 | 不删除用户条目；仅在 UserMark 版本更新时替换其 BlockRange（README 的“only ever adds”未提及这一例外） | 不删除用户条目；但 UserMark 冲突时会丢弃败者的 BlockRange | 合并“总是 additive”（HELP 明示） |

三个项目的共同盲点：

- 没有**三方合并**（缺少共同祖先），因此无法区分“A 删除”与“B 从未有过”。
- 没有**字段级合并**：Note 的 Title/Content 作为一个整体比较。
- `LastModified` 只有秒级精度、UTC 字符串；两个设备在同一秒修改会被判为“相等”，策略退化为“保留 base”。braid 会在报告中显式记录这种冲突（`merge.py:526-533`），jw-notes-sync 则直接拼接。

### 6.5 去重、重复笔记识别

**合并时的去重**（同一 GUID/同一自然键）：见 §6.3。

**“重复笔记”识别**（不同 GUID、内容相似）——只有 jwlmanager 提供，且是只读视图（`JWLManager.py:738-777`）：

```sql
title_dupes:   PARTITION BY LocationId, BlockIdentifier, BlockType, Title
content_dupes: PARTITION BY LocationId, BlockIdentifier, BlockType, Content
empty_dupes:   PARTITION BY LocationId, BlockIdentifier, BlockType
               （仅 Title 与 Content 都为空）
```

即：同一位置、同一块类型、同一标识符下，标题相同**或**正文相同**或**两者都空，就会被列为重复候选。注意 HELP 文档描述的是“same title/different non-empty content or same content/different title”，而 SQL 实际并未排除“完全相同”的行（`res/HELP.md:3`）；以源码为准。

**导入时的去重**（jwlmanager 自己的导入路径，非核心合并）：

- 有 Title：按 `LocationId + BlockIdentifier + BlockType + TRIM(Title)` 找现有 Note，找到就更新 Content/时间戳（`2391-2411`）。
- 无 Title：按 `LocationId + BlockIdentifier + BlockType + TRIM(Content)` 找（`2394-2396`）。
- 独立笔记（无 Location）：只按 Title/Content 找（`2403-2404`）。
- 因此“标题被改了一个字”就会新建一条“近似重复”笔记——这是 HELP 里明确提示的风险（`res/HELP.md:85`）。

**braid / jw-notes-sync 都不做**内容相似度检测；重复只能靠 GUID 相同来消除。

对本项目的启示：如果要从 `.jwlibrary` 导入到我们自己的笔记模型，**必须自己设计“外部身份 + 内容指纹”双键**，不能只靠标题。

### 6.6 幂等性与验证

- braid：
  - 除“更新 UserMark 时替换其 BlockRange”外，合并不删除任何目标行；重复合并同一来源不再新增（测试 `tests/test_merge.py:418-444`）。
  - 合并后执行 `PRAGMA foreign_key_check`，错误写入报告（`merge.py:1008-1019`）。
  - 独立的 `verify` 模块：对每个来源的 Note/UserMark/Tag/Location/Media/Bookmark/InputField/PlaylistItem 按“合并所用的同一身份键”在输出中查找，缺失即报告（`verify.py:112-306`；Web 版 `web/verify.js:35-159`）。这是最值得复用的质量保障思路。
  - `_k()` 用哨兵值区分 NULL，避免 `(NULL,1)` 与 `(1,NULL)` 碰撞（`merge.py:46-51`）。
- jw-notes-sync：
  - `IdMap` 缺失映射会抛异常（fail-fast），比 braid 的静默置空更安全。
  - 有 2477 行单元测试，覆盖去重、冲突、ID 重映射、时间戳聚合、空值等。
  - 但没有“合并后完整性校验”这一步；`buildArchive` 只做 `foreign_key_check`（`builder.ts:400-407`）。
- jwlmanager：
  - 保存前 `trim_db()` 清理孤儿记录并重排 Tag Position（`3896-3971`），再做 `VACUUM`。
  - 清理规则很激进（删除空 InputField、空且无标签的 Note、无引用的 Tag/Location/PlaylistItem 等）。若用于“合并”，会改变用户数据的可见集合，**不适合作为导入路径**。

---

## 7. 如何重新生成 JW Library 能识别的备份

### 7.1 两条构建路线

| 路线 | 代表 | 做法 | 风险 |
|---|---|---|---|
| **复制真实库并增量修改** | braid、jwlmanager | 以某个真实 `userData.db` 为模板/容器，`INSERT/UPDATE` 后原样写出 | 需要至少一份真实库；但最能保留未知列、索引、触发器、`android_metadata`、WAL 头等细节 |
| **按 DDL 从零合成** | jw-notes-sync | 在 sql.js 中执行硬编码 v14 DDL，插入数据，导出字节 | DDL 必须随 JW Library 升级手工维护；v16 一来就失效；容易漏掉 `grdb_migrations` 等表 |

`jw-notes-sync` 的合成顺序（`builder.ts:288-450`）：

1. `PRAGMA foreign_keys=OFF`、`PRAGMA user_version=14`
2. 建表 → 建索引
3. 单事务按依赖顺序插入所有表
4. 插入 `LastModified`（当前 UTC 时间）与 `android_metadata`（默认 `en_US`）
5. **提交后**再建触发器
6. `PRAGMA foreign_keys=ON` + `PRAGMA foreign_key_check`
7. `db.export()` 取字节 → SHA-256 → 写 manifest → JSZip 打包

`braid` 的写出（`archive.py:355-396`）：

1. 复用 base 的 manifest（含未知字段）
2. 重写 `name`、`creationDate`、`lastModifiedDate`
3. 按 `hash_mode` 写 `hash`
4. 写临时文件 `.part`，再原子替换
5. ZIP 成员顺序：`manifest.json`、`userData.db`、媒体（排序）

`jwlmanager` 的写出（`JWLManager.py:1189-1305`）：

1. `trim_db()`
2. 可选降级到 v14
3. `update_manifest()`：改 name/creationDate/deviceName/lastModifiedDate/databaseName，同时 `UPDATE LastModified`，读 `PRAGMA user_version` 写 `schemaVersion`，重算 SHA-256
4. `ZipFile(..., ZIP_DEFLATED)` 打包临时目录内所有文件（跳过降级时的临时备份文件）

三者共同点：**manifest 的时间戳与数据库里的 `LastModified` 行必须同步**，否则 JW Library 的“最后修改时间”会错乱。

### 7.2 必须满足的不变量（清单）

导出前逐项检查：

1. `manifest.json` 与 `userData.db` 位于 ZIP 根目录；成员名与 DB 内 `IndependentMedia.FilePath` / `PlaylistItem.ThumbnailFilePath` 一致。
2. `manifest.userDataBackup.schemaVersion == PRAGMA user_version`。
3. 表齐全（至少 Location/Note/UserMark/BlockRange/Bookmark/Tag/TagMap/InputField/Playlist*/LastModified），v16 还需 `Specialty/Edition` 与 `IX_Location_Media`。
4. `LastModified` 恰好一行，且等于 manifest 的 `lastModifiedDate`。
5. `LastModified` 的 INSERT/DELETE 保护触发器存在；业务表的三个 LastModified 触发器存在。
6. `PRAGMA foreign_key_check` 为空；`PRAGMA integrity_check` 为 `ok`。
7. `Note.Guid`、`UserMark.UserMarkGuid` 全局唯一（UNIQUE 约束会强制）。
8. `Bookmark(PublicationLocationId, Slot)` 无冲突；`TagMap(TagId, Position)` 无冲突；`TagMap` 满足“三选一非空”。
9. 媒体文件真实存在于 ZIP 中（或至少接受“缺失但保留行”的降级，并在报告中列出）。
10. 不要在库里留下需要 `-wal` 才能读的状态：导出前 checkpoint 或用 `VACUUM INTO` 生成快照。

### 7.3 本次本地原型验证（`[实测]`）

为验证“复制真实库并增量修改”的可行性，本次做了如下实验（仅在本仓库 `reference_cases/.scratch/` 内，未进入产品）：

1. 解包 `jwlmanager/res/blank`（空白 v16 模板）→ `userData.db`。
2. 插入一条 Location（`BookNumber=19, ChapterNumber=3, KeySymbol='Rbi8', Type=0`）、UserMark、BlockRange、Note、Tag、TagMap。
3. `UPDATE LastModified`。
4. 计算 `sha256`，写 manifest（`schemaVersion: 16`），用 Python `zipfile` 打包。
5. 重新解包并检查：
   - `PRAGMA user_version` = 16
   - Note/TagMap 内容正确
   - `LastModified` 仍只有一行
   - `PRAGMA foreign_key_check` 为空
   - manifest 的 hash 与成员字节的 SHA-256 一致

全部通过。结论：**在 SQLite 层面可以构造出结构自洽的 v16 备份**。但“JW Library 恢复时是否接受”仍需真机验证 `[待验证]`。

同时验证了空白模板的实际内容：`user_version=16`、含 `android_metadata(en_US)`、含一行 `Tag(1,0,'Favorite')`、`Location` 含 `Specialty/Edition`、含 `IX_Location_Media`、`journal_mode=delete`（模板本身不是 WAL）。这与 braid 的 v16 夹具（有 `grdb_migrations`、无 `android_metadata`）不同，说明**真实库之间也存在可选表/行的差异**，解析必须容错。

---

## 8. 许可证与允许使用的范围

> 本节是技术判断，不构成法律意见。正式采用前应由项目维护者确认。

| 项目 | 许可证 | 允许 | 不允许/风险 |
|---|---|---|---|
| **braid** | MIT（`LICENSE`，Copyright 2026 Braid contributors） | 商用、修改、再分发、私有使用；保留版权与许可声明即可 | 无 copyleft 义务；但需注意其仓库提交的 `.venv` 与 `web/vendor/sql-wasm.js` 另有上游许可（sql.js 为 MIT，见 `web/vendor/sql.js-LICENSE`） |
| **jwlmanager** | MIT（`LICENSE`，Copyright 2026 Eryk J.） | 同上 | **核心合并算法以二进制 `libjwlCore` 分发，仓库不含源码**。MIT 是否覆盖该二进制、能否反编译/复用其算法，仓库内没有明确声明 → `[待验证]`。可行做法是只参考其 GUI/DDL/导入逻辑（这些有源码），不复制二进制、不依赖其运行时 |
| **jw-notes-sync** | 自定义许可（`LICENSE`）：仅限**非商业**目的使用、复制、修改、分发，且**不要求署名**；无任何担保 | 学习、研究、非商业项目复用 | **不能用于商业产品**；不是 OSI 认可的开源许可；“非商业”边界（公司内部工具、附带广告、捐赠）在法律上不明确。若本项目可能商业化，**不得复制其代码**，只能借鉴思想并独立实现 |

本项目（`offline_library`）自身是 MIT（`LICENSE`，Copyright 2026 Cheng-Ethan）。把非商业许可的代码并入 MIT 项目会产生许可冲突，因此：

- **可以直接复用/改编**：braid 的算法与代码（保留 MIT 声明）。
- **只能参考思路、不可复制代码**：jw-notes-sync（除非本项目明确保持非商业）。
- **只可参考有源码的部分**：jwlmanager；其 `jwlCore` 二进制不得引入。

另外两个合规点：

- `braid/tests/fixtures/schema_v16.sql` 声明“从真实备份捕获、不含个人数据”，但仍是他人从真实库导出的 schema 文本。建议**不要整文件复制**，而是由我们根据实测 schema 重新编写夹具，避免许可与来源争议。
- `jw-notes-sync/.../sample.jwlibrary` 疑似真实个人备份，**禁止复制**（同时违反 `AGENTS.md` §6）。

---

## 9. 关键源码文件与函数位置

### 9.1 jw-notes-sync

| 主题 | 文件:行 | 内容 |
|---|---|---|
| manifest 校验 | `packages/core/src/schema.ts:5-19` | Zod schema（字段全部必填） |
| 版本注册表 | `packages/core/src/schema.ts:28-66` | 只注册 v14 与 18 张表 |
| 解包/解析 | `packages/core/src/parser.ts:11-68` | ZIP→manifest→版本校验→开库→hash 告警→读表→收集媒体 |
| 表加载 | `packages/core/src/parser.ts:72-145` | 表名→模型键映射；先查 `sqlite_master` 再 `SELECT *` |
| 模型 | `packages/core/src/models.ts:7-183` | 18 张表的 TypeScript 接口 |
| DDL/索引/触发器 | `packages/core/src/builder.ts:8-250` | v14 全量 DDL；触发器在数据后创建 |
| 构建备份 | `packages/core/src/builder.ts:288-450` | 建库→插数据→LastModified→触发器→FK 检查→导出→manifest→ZIP |
| ID 重映射 | `packages/core/src/id-map.ts:7-75` | 每表 old→new；`get` 缺失即抛错 |
| Location 合并 | `packages/core/src/merge-locations.ts:45-99` | 自然键去重；Title 取非空 |
| Note 合并 | `packages/core/src/merge-notes.ts:57-170` | GUID 匹配；四种冲突策略；拼接正文 |
| UserMark/BlockRange | `packages/core/src/merge-usermarks.ts:26-162` | Version 胜者；区间跟随胜者 |
| Bookmark | `packages/core/src/merge-bookmarks.ts:17-106` | 槽位顺延；内容全等才去重 |
| Tag/TagMap | `packages/core/src/merge-tags.ts:19-156` | `(Type,Name)`；TagMap 重排 Position |
| InputField | `packages/core/src/merge-input-fields.ts:30-85` | smartMerge 拼接 |
| 播放列表 | `packages/core/src/merge-playlists.ts:24-365` | Hash/Description/Label 键；各 map 去重 |
| 合并编排 | `apps/web/src/lib/merge.ts:52-218` | 步骤顺序、dry-run、统计、保存 |
| 存储 | `apps/web/src/lib/storage.ts:1-304` | OPFS 存原始字节 + IndexedDB 存元数据（与本项目约束相关的对照） |

### 9.2 braid

| 主题 | 文件:行 | 内容 |
|---|---|---|
| 支持版本 | `src/braid/archive.py:30` | `{14,15,16}` |
| 解包/路径安全/嵌套目录 | `src/braid/archive.py:117-176` | 定位 DB、manifest、zip-slip 防护、拍平 |
| WAL 折叠 | `src/braid/archive.py:220-246` | `wal_checkpoint(TRUNCATE)` 后删 sidecar |
| 无 manifest 合成 | `src/braid/archive.py:248-290` | 校验表存在；`user_version`/`grdb_migrations` 回退 |
| 哈希编码 | `src/braid/archive.py:303-321` | `jw_hex`、`media_hash` |
| 写备份 | `src/braid/archive.py:355-396` | manifest 重写、hash 模式、原子替换 |
| manifest 模型 | `src/braid/archive.py:37-99` | 保留未知字段 |
| 合并入口/顺序 | `src/braid/merge.py:117-148` | `_merge_db` |
| Location 身份 | `src/braid/merge.py:203-247` | 全字段身份 + 两条唯一键 + NULL 规则 |
| UserMark/BlockRange | `src/braid/merge.py:367-471` | Version 比较；替换/追加区间 |
| Note | `src/braid/merge.py:475-557` | 时间戳比较；等时冲突记录 |
| Bookmark | `src/braid/merge.py:561-619` | 身份判重 + 0..9 槽位 |
| InputField | `src/braid/merge.py:623-668` | keep/overwrite |
| 播放列表 | `src/braid/merge.py:694-943` | 内容键、缩略图、媒体改名 |
| TagMap | `src/braid/merge.py:947-1004` | 按 Guid 解析 NoteId；Position 追加 |
| 收尾 | `src/braid/merge.py:1008-1019` | LastModified 刷新 + FK 检查 |
| 多源合并 | `src/braid/merge.py:1022-1066` | base 复制、版本一致性校验 |
| 独立校验 | `src/braid/verify.py:112-306` | 按身份键逐项查找缺失 |
| 浏览器 ZIP | `web/jwlibrary.js:39-265` | 中央目录解析、Blob 直拷贝、ZipBuilder |
| 浏览器 WAL | `web/wal.js:42-117` | 帧校验、只应用已提交页 |
| 浏览器合并 | `web/merge.js:239-941` | 与 Python 同构的算法 |
| 浏览器写出 | `web/app.js:500-548` | base 选择、manifest、媒体计划、`hash=""` |
| 本机库读写 | `src/braid/local.py:129-237` | `VACUUM INTO` 导出；进程检测；安全副本；安装时删 WAL |
| 测试 | `tests/test_merge.py` | 幂等、冲突、槽位、媒体、播放列表、FK 等 30+ 用例 |

### 9.3 jwlmanager

| 主题 | 文件:行 | 内容 |
|---|---|---|
| ctypes 桥 | `jwlcore.py:59-83` | `setProgressCallback`、`mergeDatabase`、`getLastResult` |
| 新建归档 | `JWLManager.py:1002-1029` | 解包 `res/blank`；手写 manifest（v16） |
| 归档校验 | `JWLManager.py:1031-1045` | 必须是 ZIP、必须有 manifest、schema > 11 |
| 升级 v14→v16 | `JWLManager.py:1053-1112` | `ALTER TABLE` + 重建表 + 唯一索引 + `user_version=16` |
| 打开归档 | `JWLManager.py:1114-1143` | 解压→升级→读 manifest |
| 保存/打包 | `JWLManager.py:1189-1305` | trim→可选降级→更新 manifest/hash→ZIP |
| 降级 v16→v14 | `JWLManager.py:1209-1280` | 合并会撞唯一键的 Location 并重映射 7 处外键 |
| 重复笔记检测 | `JWLManager.py:738-777` | 按位置+块+标题/正文分组 |
| Note 导入去重 | `JWLManager.py:2391-2423` | Title/Content 匹配后 UPDATE |
| 高亮区间合并 | `JWLManager.py:2333-2369` | 删除重叠 BlockRange，取并集区间 |
| 孤儿清理 | `JWLManager.py:3896-3971` | 删除空/无引用记录并重排 Tag Position |
| 哈希 | `JWLManager.py:4095-4096` | `sha256(file).hexdigest()` |
| 空白模板 | `res/blank` | 实测 v16、`android_metadata`、`Tag(1,0,'Favorite')` |

---

## 10. 可复用技术方案（面向 `offline_library`）

### 10.1 先说约束映射

| 约束 | 对方案的硬性影响 |
|---|---|
| 不修改现有 IndexedDB 结构（当前 v5，`project.json`） | 不能新增 object store；映射/日志只能放已有的 `system` store（`keyPath:'id'`）或 `localStorage` |
| 不要求重新导入出版物 | 导入只写 `notes`/`tags`/`highlights`/`bookmarks`，不触碰 `books`/`bookDocs`/`bookAssets` |
| 不修改 `offline_library.html`（第一阶段） | 本报告只给设计与验收标准，不落代码 |
| 备份格式变更需升 major | 若扩展 `offline-library-notes-v1` 字段，需按 `AGENTS.md` §4 评估版本 |
| 导入的 `.jwlibrary` 是不可信输入 | 成员白名单、大小上限、路径校验、SQLite 只读、异常兜底 |

现有相关实现（供改造参考，不改）：

- 笔记备份只导出 `notes/tags/highlights`，恢复是**按 id 逐条 upsert**（`src/modules/05-backup-startup.js:151-158, 340-343`）——没有去重、没有冲突处理；这正是外部案例要解决的问题。
- 图书馆恢复已有 `buildRestoreIdMap()` / `remapUserDataIds()` 的 ID 重映射思路（`05-backup-startup.js:362, 379`），可以借鉴到 JW 导入。
- 我们的笔记模型：`id,title,text,tagIds,bookId,docId,seriesKey,mepsDocId,pid,highlightId,kind,createdAt,updatedAt`（`03-reader-links.js:1559, 2378, 2642`）；高亮有 `quote/bookId/docId/seriesKey/mepsDocId/pid/color/noteId`；书签是 `id=bookId:docId`（`04-navigation-history.js:301`）。**这些字段与 JW 的 Location/BlockRange 不是一一对应**，需要显式映射层。

### 10.2 建议采用的技术组合

| 能力 | 采用来源 | 具体做法 | 许可 |
|---|---|---|---|
| ZIP 读取（只取 manifest + userData.db） | 自研 + JSZip（已有） | 先读中央目录只解两个成员；媒体不解压 | 自有 |
| WAL 兼容 | braid `web/wal.js` | 端口到单文件内；或第一阶段直接拒绝带 `-wal` 的目录型 zip 并给出指引 | MIT，可复用 |
| Schema 探测 | braid `schemaVersionOf` | 读 DB 头偏移 60；与 manifest 交叉校验 | MIT |
| 身份键/去重 | braid `merge.py` 的 `_k`、Location 身份、PlaylistItem 内容键 | 独立实现一份 JS 版“身份键”模块；NULL 用哨兵 | MIT |
| 冲突展示 | jw-notes-sync `concatenate` | 冲突正文拼接并加来源/时间头，**但独立实现** | 仅借鉴思想（非商业许可） |
| 版本规范化 | jwlmanager 的升级/降级顺序 | 只用于“生成测试夹具”，不用于改用户库 | 参考 DDL |
| 质量保障 | braid `verify` | 导入后按同一身份键回查，输出“缺失清单” | MIT |

### 10.3 导入管线（建议分 6 步）

1. **容器校验**：ZIP 签名、EOCD、拒绝 zip64/`..`/绝对路径、单成员上限（如 DB ≤ 200 MB、媒体 ≤ 500 MB）、成员数上限。
2. **只解两个成员**：`manifest.json`（≤ 64 KB）与 `userData.db`。媒体一律忽略（我们的笔记不依赖 JW 媒体）。
3. **manifest 容错**：字段缺失时用 DB 推导（`user_version`、`LastModified`、`deviceName` 用文件名）；`creationDate` 只做展示，不参与排序（用 `lastModifiedDate`，缺失退回 `LastModified`）。
4. **SQLite 只读打开**：`sql.js`（已有）；先查 `sqlite_master`，只允许读取白名单表；`PRAGMA query_only=ON`（若 sql.js 支持）或严格只执行 `SELECT`。拒绝 `ATTACH`/触发器副作用（只读连接天然安全）。
5. **抽取与映射**（纯内存，不写库）：
   - 读 `Note`（Guid, LocationId, UserMarkId, Title, Content, LastModified, Created, BlockType, BlockIdentifier）
   - 读 `UserMark` + `BlockRange`（高亮与区间）
   - 读 `Location`（构建“位置键”：KeySymbol/MepsLanguage/DocumentId/BookNumber/Chapter/Type/Specialty/Edition）
   - 读 `Tag` + `TagMap`（笔记标签）
   - 读 `Bookmark`（可选，第二阶段）
   - 产出 `ImportItem[]`，每项带 `sourceHash`、`jwGuid`、`locationKey`、`contentHash`、`lastModified`
6. **预览 → 用户确认 → 写入**：默认**不自动写入**。预览展示“新增/已存在/冲突/无法映射”四类计数；确认后单事务写入 `notes/tags/highlights`，并在 `system` 写入导入日志。

### 10.4 数据落点（不改 IndexedDB 版本）

在已有 `system` store（`keyPath:'id'`）中写三条记录，全部是普通对象，不需要 `onupgradeneeded`：

```js
// 1) 幂等台账：一次导入一行
{ id: 'jwlImport:<archiveSha256>', kind: 'jwlImport',
  at: Date.now(), deviceName, schemaVersion,
  counts: {added, reused, conflict, skipped},
  // 只存身份键与结果，不存正文，避免重复占用空间
  items: [{ jwGuid, locationKey, action: 'added'|'reused'|'conflict', noteId }] }

// 2) GUID → 本应用 id 的映射（按条存，避免单条记录无限膨胀）
{ id: 'jwlMap:note:<jwGuid>', kind: 'jwlMap', noteId, contentHash, lastModified }

// 3) 位置键缓存（可选，按需）
{ id: 'jwlLoc:<locationKeyHash>', kind: 'jwlLoc', label, bookId, docId, mepsDocId }
```

注意：

- `system` store 已有 `RESTORE_DERIVED_SYSTEM_IDS` 白名单机制（`05-backup-startup.js:159`）。新增的 `jwl*` 记录若参与备份/恢复，需要决定是否排除；**不要**把它们加入“派生可丢弃”集合，否则恢复后会重复导入。
- 单条 `items` 数组可能很大；更稳妥的是“一条导入 + 每项一条映射”，用 id 前缀查询（`getAll` 后过滤），避免新增索引。
- 不新增 store = 不触发 IndexedDB 版本升级 = 不影响现有出版物数据。符合“不得清空或重建现有 IndexedDB”。

### 10.5 去重与冲突策略（建议）

**身份判定顺序**（从强到弱）：

1. `Note.Guid` 已存在映射 → 同一笔记。
2. `UserMarkGuid` 已存在映射 → 同一高亮（其 BlockRange 作为区间集合合并）。
3. 无 GUID 可依时（例如未来从我们的笔记反向导出）→ `locationKey + BlockType + BlockIdentifier + normalizedTitle`，再退到 `locationKey + BlockType + BlockIdentifier + contentHash`。
4. 绝不使用“标题相似度”自动合并；只做**提示**（把候选列出来让用户决定）。

**冲突处理**（按数据有无时间戳）：

- Note 有 `LastModified`：字符串比较（ISO-8601 UTC，秒级）。严格大于才覆盖；相等且内容不同 → 不覆盖，标记 `conflict`，在 UI 展示双方并默认保留本地，同时提供“拼接”按钮。拼接格式建议与 jw-notes-sync 类似但独立实现：
  `【来源：设备名 · 2026-03-13 19:26】\n正文\n\n——\n\n【来源：…】\n正文`
- InputField 无时间戳：默认保留本地（`keep`），在报告中列出差异；不自动拼接（拼接会污染“研读答案”这种结构化字段）。
- Bookmark：按 `(publicationKey, locationKey, blockType, blockIdentifier)` 判重；槽位冲突时**不要**盲目顺延到 10+（JW 只允许 0..9），应报告“无法导入”并让用户选择替换哪个槽位。
- Tag：`(Type,Name)`；TagMap 的 Position 重新从 0 递增，保证 `UNIQUE(TagId,Position)`。

**删除语义**：明确写进用户文档——“导入只增不删；在 JW Library 里删除的笔记，下次导入旧备份会重新出现”。这与三个参考项目的实际行为一致（braid 在 UserMark 版本更新时替换该高亮的区间集合，属于版本覆盖，不是删除传播），避免用户误解。

### 10.6 反向导出（第二阶段，暂不做）

若未来要把我们的笔记导出为 `.jwlibrary`，建议：

1. **不要硬编码 DDL**。用一份“结构模板库”（我们自己用 SQLite 生成并纳入测试夹具），或直接以用户导入的原始 `userData.db` 为模板（在内存中插入，不写回用户库）。
2. 为每条导出的 Note 生成稳定的 `Guid`（例如 `crypto.randomUUID()`，并把映射存回 `system`，保证重复导出不产生新 GUID）。
3. `Location` 需要从我们的 `seriesKey/mepsDocId/pid/bookId/docId` 映射到 `KeySymbol/MepsLanguage/DocumentId/BookNumber/Chapter/Type`。这是**最大的未知**：我们的 `seriesKey` 与 JW 的 `KeySymbol` 是否同源、`mepsDocId` 是否等于 `DocumentId`，必须在真实样本上核对 `[待验证]`。
4. 必须实现 §7.2 的全部不变量检查，并在真机上执行“恢复 → 打开笔记 → 再导出 → 比对”闭环 `[待验证]`。
5. 导出文件不要让用户直接覆盖原备份；默认新文件名 + 明确提示“恢复会替换设备上的全部个人数据”。

### 10.7 测试与验收建议

- **夹具**：自己构造 v14 与 v16 两个最小库（参考 §7.3 的方法），覆盖：
  - 独立笔记（LocationId/UserMarkId 都空）
  - 经文笔记（BlockType=2 + BlockIdentifier；取值语义见 §11 第 5 条）
  - 段落笔记（BlockType=1 + BlockIdentifier；同上）
  - 同 GUID 不同内容、同 GUID 同内容、仅时间戳不同
  - 同 Tag 多 Location、Tag Position 冲突
  - Bookmark 槽位 0..9 全满
  - Location 的 NULL 组合（BookNumber NULL 与 0）
  - 媒体缺失但 DB 有行
- **性质测试**：导入两次结果不变（幂等）；导入后 `notes` 数量 = 新增 + 复用；不产生重复 `Guid` 映射。
- **回归**：现有出版物数据行数、`bookDocs`、`bookAssets` 在导入前后完全不变（只读断言）。
- **安全**：zip bomb、`../../`、超大 manifest、非 SQLite 文件、伪造 `user_version`、SQL 注入式表名（白名单拦截）。
- **验收门**：`foreign_key_check` 为空；导入报告 0 条“静默跳过”；所有跳过/冲突都有可见原因。

---

## 11. 待验证清单

按优先级排列，均需真实设备/更多样本：

1. **JW Library 是否校验 `manifest.hash`**？空的 hash 是否可恢复？（braid Web 写空串；单样本显示 hash=sha256(file)）
2. `jw_hex` 与普通 hex 在 JW Library 自身的 manifest 中到底用哪一种？找一个摘要中含小于 `0x10` 字节的真实备份即可裁定（此时两种写法长度不同）。
3. v15 的 DDL 与 v14/v16 的具体差异（尤其 Location 列与唯一索引）。
4. `Tag.Type` 的官方枚举（0=Favorite? 1=用户标签? 2=播放列表?）。
5. `Note.BlockType` / `BlockRange.BlockType` 的取值语义（段落=1、经文=2？书标题？），以及 `BlockIdentifier` 在出版物与圣经中的含义。
6. `Location.Title` 是否可安全忽略/覆盖（不同设备可能存不同标题）。
7. 我们的 `seriesKey`/`mepsDocId`/`pid` 与 JW 的 `KeySymbol`/`DocumentId`/`MepsLanguage` 的对应关系。
8. 从“复制真实库并插入”生成的 v16 备份能否被 JW Library 恢复（本次只验证到 SQLite 层）。
9. `jwlmanager` 的 `jwlCore.mergeDatabase` 实际冲突策略（二进制，需黑盒实验）。
10. 真实备份中 `android_metadata`、`grdb_migrations` 是否总是存在（本次样本：v14 真实备份与 jwlmanager 空白库都有 `android_metadata`、都没有 `grdb_migrations`；braid 的合成 v16 夹具恰好相反）。
11. 笔记 `LastModified` 是否可能带时区偏移（当前样本均为 `Z`）；若带偏移，字符串比较会失真。
12. 媒体 `Hash` 的 `jw_hex` 说法（braid 声称 JW 用 `%x`）是否对所有版本成立。

---

## 12. 附录：复现方式

### 12.1 克隆与固定提交

```bash
mkdir -p reference_cases && cd reference_cases
git clone https://github.com/DipandaAser/jw-notes-sync
git clone https://github.com/drg2121/braid
git clone https://github.com/erykjj/jwlmanager

git -C jw-notes-sync checkout 6aa133da2c92223eee618fa868a262e571e1826f
git -C braid        checkout 6220852c4ed1671b5037cff0dcbe867ef57dedc2
git -C jwlmanager   checkout 3f6ff2cddaad60f49428ab2bb8c73867c5683b0e
```

### 12.2 本次用到的实测命令（摘录）

```bash
# 1) 查看空白模板库
tmp=$(mktemp -d) && cd "$tmp"
unzip -o -q /path/to/reference_cases/jwlmanager/res/blank
python3 - <<'PY'
import sqlite3
c = sqlite3.connect('userData.db')
print(c.execute('PRAGMA user_version').fetchone())
print(c.execute("SELECT type,name FROM sqlite_master ORDER BY type,name").fetchall())
print(c.execute('SELECT * FROM Tag').fetchall())
print(c.execute('SELECT * FROM android_metadata').fetchall())
PY

# 2) 触发器行为
python3 - <<'PY'
import sqlite3, shutil
shutil.copy('userData.db','t.db'); c=sqlite3.connect('t.db')
for sql in ["INSERT INTO LastModified VALUES('2026-01-01T00:00:00Z')",
            "DELETE FROM LastModified",
            "UPDATE LastModified SET LastModified='2026-01-01T00:00:00Z'"]:
    try: c.execute(sql); print('OK  ', sql)
    except Exception as e: print('FAIL', sql, '->', e)
PY

# 3) manifest hash 与文件哈希比对
python3 - <<'PY'
import hashlib, json, zipfile
z = zipfile.ZipFile('sample.jwlibrary')
man = json.loads(z.read('manifest.json'))
raw = z.read('userData.db')
print(man['userDataBackup']['hash'])
print(hashlib.sha256(raw).hexdigest())
PY
```

### 12.3 本次产生的临时产物（已清理，不入库）

- `reference_cases/.scratch/jwlblank/`：空白模板解包结果（v16）。
- `reference_cases/.scratch/jwns/`：jw-notes-sync 夹具解包结果（v14）。
- `reference_cases/.scratch/build/`：自建的最小 v16 备份（`sample-built.jwlibrary`）与校验输出。

这些文件仅用于本次核验，**已删除**；`reference_cases/.gitignore` 同时忽略了三个克隆目录与 `.scratch/`，避免把外部仓库或半真实备份误提交进产品仓库。

---

## 13. 给下一阶段的建议（一句话版）

先做**只读、幂等、可预览**的 `.jwlibrary` → 本应用笔记导入：复用 braid 的身份键与校验器（MIT），借鉴 jw-notes-sync 的冲突拼接展示（不复制代码），不碰 IndexedDB 结构、不碰出版物、不做反向导出；把“JW Library 能否恢复我们生成的文件”留到第二阶段用真机闭环验证。
