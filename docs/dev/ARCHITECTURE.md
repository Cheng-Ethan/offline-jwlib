# 架构说明 / Architecture

[English](../en/dev/ARCHITECTURE.md) · [使用指南](../user/USAGE.md)

## 1. 一句话架构

> 构建期把各 JS 模块拼成**一个共享作用域的 IIFE**，内嵌进单 HTML；运行时在浏览器内完成 JWPUB → ZIP → SQLite → 解密 → DOM → IndexedDB 的全链路，所有数据留在本机。

```text
src/index.template.html
  ├── src/styles.css
  ├── src/categories.json  → window.__CATEGORY_CONFIG__
  ├── src/vendor/{jszip,pako,sql-wasm}.js
  └── src/modules/00..07  ──拼接──▶ 单个 <script> IIFE
                                      │
                                      ▼
                      offline_library.html（单文件产物）
                                      │
         JWPUB 导入 → ZIP → SQLite → 解密 → 清洗 → IndexedDB → 阅读器/笔记/备份
```

## 2. 模块职责

| 文件 | 主要职责 |
|---|---|
| `00-core-db.js` | 全局状态、版本常量、弹窗/滚动锁基础 |
| `00-highlights.js` | 高亮调色板、颜色规范化与标签/划线访问 |
| `00-books.js` | 书籍元数据、文档/资源分表存储与持久化 |
| `00-book-load.js` | 加载出版物、圣经索引、辅助数据与单篇文档 |
| `00-book-cleanup.js` | 书籍元数据补丁、孤儿清理、删除与旧代清除 |
| `00-migrations.js` | v2→v3 懒迁移、稳定 ID 与笔记锚点补齐 |
| `00-pinyin.js` | 拼音显示能力检测与 DOM 改写 |
| `00-db.js` | IndexedDB 打开/重连、事务、用户数据访问与书籍 ID 规范化 |
| `00-ui.js` | 焦点处理、视口适配、确认/选择弹窗与阅读滚动恢复 |
| `00-i18n-data.js` | 界面语言名称、翻译表与 SVG 图标路径（纯数据） |
| `00-i18n.js` | 语言状态、`t()`/标签本地化、语言过滤与语言包注册 |
| `00-crypto.js` | 纯函数加密层：base64、XOR、AES-CBC、SHA-256、zlib 解压、`decryptContent*` |
| `00-html.js` | HTML 清洗（`cleanHtml`）、资源查找与 CSS URL 重写、`safeText`、字节/ID 小工具 |
| `00-vault.js` | 应用锁：PBKDF2、DEK 包裹/解包、用户记录封存、明文到加密的一次性迁移、明文审计 |
| `00-bible.js` | 圣经按章缓存：章节资产、8 章内存缓存、拆分/自动重建 |
| `00-bible-cache.js` | 按需章节 HTML 缓存、缓存版本清理、重新导入时清理单本章节缓存 |
| `00-bible-source.js` | 直接从原始包读取圣经章节/范围 HTML |
| `00-source-store.js` | 原始 JWPUB 存储：源数据库打开、保存/计数/删除与原始包开关 |
| `00-source-read.js` | 按需读取原始包：正文、摘录、日期文本、注释与图片，含章节/资源缓存 |
| `00-source-strip.js` | `strip*` 清理：原始包成为唯一来源后移除已解析正文与资源 |
| `00-diagnostics.js` | 事件日志、计时、长任务观察、导入内存采样与 `buildDiagnostics()` |
| `00-memory.js` | 自适应内存预算：按 JS 堆余量、`deviceMemory` 与核心数给出工作内存、并发车道数、解码线程数、流式缓存与文档批次，并提供收缩/检查点钩子 |
| `00-decode.js` | 正文解码线程池：AES 解密、zlib/raw 解压与 UTF-8 解码在后台线程并行完成，按内存与剩余资料数调整线程数 |
| `00-daily.js` | 每日经文的日期键、日期标签与系列识别 |
| `01-importer-archive.js` | JWPUB 体积上限、ZIP 魔数校验、损坏 ZIP 重建、流式 ZIP 成员读取与归档身份读取 |
| `01-sqlite-stream.js` | 大体积 SQLite 按页读取：Blob/IndexedDB 分块、记录解码、简化 SQL 查询，避免整库进入内存 |
| `01-importer-security.js` | JWPUB/SQLite 解析、文档解码与导入容错；大库自动走按页读取 |
| `02-publication-catalog.js` | 分类规则、分类路径、自定义分类与分类管理 |
| `02-book-actions.js` | 书架卡片、封面、单本动作与导出/分享菜单 |
| `02-navigation.js` | 栏目切换、返回位置、界面语言与内容语言菜单、圣经书卷/章节辅助 |
| `02-settings.js` | 阅读与存储设置、分区卡片式系统诊断面板、设置类弹窗的 Escape 处理 |
| `02-home.js` | 首页、多媒体图书馆、圣经首页、书卷/章节列表与栏目渲染 |
| `02-meetings.js` | 聚会工作手册周次、守望台研读文章 |
| `02-study-notes.js` | 个人研读：笔记列表、标签与阅读历史 |
| `02-study-editor.js` | 笔记编辑器：停靠栏、快照/撤销、草稿保存与开关 |
| `02-study.js` | 个人研读：播放列表与研读面板 |
| `02-shell.js` | 阅读器/个人研读共用的小型外壳事件绑定 |
| `02-help-menu.js` | 使用说明、右上角“更多”菜单、删除出版物与阅读历史 |
| `03-reader-core.js` | 打开出版物、阅读位置与返回栈、语言切换、章节视图恢复 |
| `03-reader-view.js` | 按栏目恢复视图状态与单篇文档的资源 URL 映射 |
| `03-reader-link-panel.js` | 链接浮窗/侧栏：开关、标题、定位与快照恢复 |
| `03-reader-panels.js` | 脚注/串珠标记、脚注正文与阅读器题头 |
| `03-publication-layout.js` | 出版物 `du-*` 版式类与作用域化 `<style>` |
| `03-image-viewer.js` | 全屏图片查看器（缩放/拖动/旋转） |
| `03-reader-doc.js` | `showDoc()` 正文渲染、圣经章节读取与 `jwpub://b/` 链接解析 |
| `03-reader-annotations.js` | 高亮与笔记的渲染/应用、跨语言笔记、页边标记 |
| `03-reader-search.js` | 阅读器搜索界面：最近搜索、范围/筛选、打开/关闭与结果列表 |
| `03-reader-search-index.js` | 搜索索引：出版物记录、全库与圣经检索、章节经文索引 |
| `03-reader-toolbar.js` | 选区工具条、上下文操作栏与高亮轮廓 |
| `03-reader-annotation-editor.js` | 笔记编辑器：开关、保存/删除、脏检查、笔记面板与回答框 |
| `03-reader-link-target.js` | 把链接解析为文档、摘录或圣经章节 |
| `03-reader-link-route.js` | 在阅读器或浮窗中打开已解析的链接 |
| `03-reader-links.js` | 阅读器/浮窗的链接点击事件绑定 |
| `03-reader-previews.js` | 链接预览：本地经文范围、出版物摘录与语言提示 |
| `03-reader-selection.js` | 点击命中经文/段落、区域几何与小型操作栏 |
| `03-reader-references.js` | 块信息、经文引用列表与经文/段落动作 |
| `03-reader-dig.js` | 索引（“挖掘宝石”）摘录查找与经文/段落挖掘面板 |
| `04-bible-toc.js` | 圣经目录：书卷/章节编号、名称与目录渲染 |
| `04-import-dialog.js` | 导入对话框：文件暂存、覆盖勾选、导入进度与按钮 |
| `04-import-queue.js` | 后台整理队列：存包与解析流水线、按内存自适应 1–2 条车道、小文件优先、断点续传、重新整理 |
| `04-reader-up.js` | 阅读器返回栈：栏目快照、目录层级与退出到栏目 |
| `04-navigation-history.js` | 侧栏、翻页/滑动、字号、书签与阅读器工具菜单 |
| `06-theme.js` | 自动日夜主题、时区坐标、日出日落近似、设置面板里的“外观”分组、文字与背景对比度自动校正 |
| `07-jwlibrary-text.js` | 官方备份的文本/日期/语言与 Location 键辅助，及体积/颜色常量 |
| `07-jwlibrary-zip.js` | ZIP 中央目录复制、CRC 表、成员读取与流式 ZIP 写出；官方 `.jwlibrary` 按 Blob 成员读取和复制 |
| `07-jwlibrary-sqlite.js` | sql.js 小工具：打开数据库、执行语句与 Location 写入 |
| `07-jwlibrary-mapping.js` | 应用书籍/笔记与官方 Location/Note/UserMark 的映射 |
| `07-jwlibrary-import.js` | 读取官方备份并导入笔记、标签与高亮 |
| `07-jwlibrary-export.js` | 以官方备份为底稿的叠加导出与 `userData.db` 回写 |
| `07-jwlibrary.js` | 官方格式的导入/导出流程、文件选择与对话框 |
| `05-backup-io.js` | 流式 JSON/Base64 写入、打包值编解码与恢复 ID 重映射 |
| `05-backup-package.js` | v3 流式包：逐条目 gzip、分块 AES-GCM、末尾加密索引 |
| `05-backup.js` | 个人数据与混合图书馆备份（有原始包走原始包） |
| `05-restore.js` | v3 包恢复/合并、旧版备份兼容读取与按书恢复断点 |
| `05-backup-ui.js` | 统一的备份/恢复面板、选择内容与后台任务入口 |
| `05-jobs.js` | 备份/恢复后台任务状态、首页进度与中断提示 |
| `05-export.js` | 导出面板与原始 JWPUB 下载；旧格式来源直接复用内层 ZIP，不再整包重建 |
| `05-about.js` | 下载辅助、更新记录与“关于”弹窗 |
| `05-lock-ui.js` | 应用锁界面：数字键盘、解锁、明文审计、启用/修改密码 |
| `05-backup-startup.js` | 启动流程、页面隐藏锁定与最终启动（必须最后执行） |

这些文件**不是 ES Module**。它们被顺序拼进同一个 `<script>`，共享顶层变量与函数（见 `00-core-db.js` 开头的全局状态与结尾处 `05-backup-startup.js` 的启动 IIFE）。因此模块顺序由 `project.json` 的 `modules.order` 决定，不能随意调整。`05-backup-startup.js` 的结尾关闭外层 IIFE，所以它的 `order` 是最后一位，排在 `06-theme.js` 和 `07-jwlibrary.js` 之后；文件名前缀只用于辨认，不决定执行顺序。`00-*`、`01-*`、`02-*`、`03-*`、`04-*`、`05-*`、`07-*` 的拆分只是把相邻代码段或同一职责的函数移到独立文件，`project.json` 中的先后顺序与原文件一致或保持调用安全（`00-*` 按“核心 → 高亮 → 书籍 → 书籍读取 → 书籍清理 → 迁移 → 拼音 → 数据库 → 界面 → 语言数据 → 语言逻辑 → 加密 → 清洗 → 锁 → 圣经 → 圣经原始包 → 原始包存储 → 按需读取 → 清理 → 诊断 → 每日经文”，`01-*` 按“归档 → 解析”，`02-*` 按“分类 → 书籍动作 → 导航 → 设置 → 首页 → 聚会 → 学习笔记 → 学习编辑器 → 学习 → 外壳 → 帮助菜单”，`03-*` 按“核心 → 视图恢复 → 链接面板 → 面板 → 版式 → 图片 → 文档 → 高亮 → 搜索 → 搜索索引 → 工具条 → 笔记编辑器 → 链接解析 → 链接打开 → 链接绑定 → 预览 → 选区 → 引用 → 挖掘”，`04-*` 按“圣经目录 → 导入对话框 → 返回栈 → 导航”，`05-*` 按“备份 IO → 流目标 → 打包 → 备份 → 恢复 → 备份面板 → 导出 → 关于 → 锁界面 → 启动”，`07-*` 按“文本辅助 → ZIP → SQLite → 映射 → 导入 → 导出 → 流程”排列），运行时行为不变。

拆分约定：

- 新文件只放函数声明；共享状态仍留在 `00-core-db.js`，避免出现第二份 `currentBook`、`idb`、`vaultKey` 或缓存实例。
- 纯函数模块（`00-crypto.js`、`00-html.js`）不得读写 DOM 或 IndexedDB。
- 依赖数据库的模块通过 `tx`/`reqP` 访问存储，不自行打开数据库。
- 新增模块后必须同步 `project.json` 的 `modules.order`，并跑 `node build.mjs`、`npm test` 和经文链接/导入/锁定手工验证。

### 缓存

| 缓存 | 内容 | 策略 |
|---|---|---|
| `bookMeta.bibleIndex` | 书卷名、章节号 | 常驻，几十 KB；旧书首次进入时从旧辅助数据生成并保存 |
| `sourceDocCache`（`ContentCache`） | 已解密的章节/文章 HTML | 2Q：首次进试用区，第二次进保护区；按字节淘汰，手机 32MB / 桌面 64MB |
| `bookLoadCache` | 整本出版物（含圣经的辅助索引） | 按字节预算；非圣经大书在 source-first 下只保留元数据壳，正文按篇从原始包取；精简后的圣经辅助数据只读一次 |
| `sourceDbCache` | 原始 SQLite | 最多 1 个；打开新包前先关闭旧包 |
| `bibleChapterMemCache` / `bibleTextCache` | 已解密的圣经章节 HTML 和单节经文 | 各最多 8 章/项；点击同一章或同一节不会重复解密；锁定或重新加载时清空 |

正文缓存只存已解密 HTML，不写 IndexedDB；锁定或页面关闭时清空。诊断的 `cache` 字段给出命中、未命中、淘汰和占用。

## 3. 启动流程

`05-backup-startup.js` 末尾：

```text
applyI18n()
  → openDB()
  → ensureMigrated()
  → ensureCategoryIds()
  → renderBooks()
```

失败时弹出「本地存储不可用」。数据库名与版本来自 `project.json`：`OfflineJwLibrary` v5。

## 4. 数据层

### 4.1 Store

`openDB()` 创建 12 个 object store：

| Store | 用途 |
|---|---|
| `books` | 轻量书籍元数据索引 |
| `bookMeta` | 书籍元数据（含 generation） |
| `bookDocs` | 文档正文 |
| `bookAssets` | 图片/字体/资源 |
| `bookAux` | 辅助数据、导入报告 |
| `notes` | 笔记 |
| `bookmarks` | 书签 |
| `history` | 阅读历史 |
| `system` | 迁移标记、规范锚点缓存等 |
| `bookMeta` / `categories` | 分类 |
| `tags` | 标签 |
| `highlights` | 高亮 |

> 分类实际位于 `categories` store；上表中的重复项仅表示它在 UI/元数据中都有体现。
>
> 可选的原始包保存在独立数据库 `OfflineJwLibrarySources` 的 `sources` store，不改变主库版本；旧版 HTML 仍可打开现有主库。

### 4.1b 原始包读取路径（实验）

`sourceReadEnabled()` 开启后，`showDoc()` 调用 `sourceDocHtml()`：从 `OfflineJwLibrarySources` 取出原始 JWPUB，解出内层 ZIP 和 SQLite，按 `DocumentId` 查询并解密当前文档；圣经章节由 `sourceBibleChapterHtml()` 查询 `BibleChapter` / `BibleVerse`；失败时回退到 `bookDocs` / `bibleData` 的解析数据。`sourceDbCache` / `sourceDocCache` 做 LRU，`pagehide` 时 `closeSourceDbs()` 释放。

`sourceFirstEnabled()` 开启后，导入成功并保存原始包后调用 `stripBookDocHtml()`、`stripBookAuxHtml()`、`stripBibleContent()` 和 `stripAssets()`：普通正文、摘录/研究注释/每日经文 HTML 置空，圣经 `verseRows/chapterRows` 的密文和 key/iv 清空，`bookAssets` 图片/字体记录删除，只保留目录、索引和结构；`showDoc()`、`ensureDocHtml()`、`loadAssetsForHtml()`（经 `sourceAssetBlob()`）、搜索、聚会、链接预览、注释浮窗、每日经文和圣经章节/范围内经文都按需从原始包读取。旧书不受影响；诊断面板的「按原始包清理现有书」可对已有原始包的旧书手动执行同一清理。

后台队列整理“保留原始包”的大书时，`parseJwpub` 会带 `discardBodies` 和 `skipAssets`：正文解密后立即丢弃，图片/字体完全不读，`Document` / 圣经 / 摘录 / 注释等表的 BLOB 列由流式读取器跳过分配；阅读时正文和图片仍从原始包按需取。这样 200–300 MB 的书不会在解析阶段同时持有全部正文和全部图片。明文原始包超过 32 MB 时按 8 MB 分块存入 `sources.jwpubChunks`；应用锁下的包通过 `encryptedSourceReader()` 按需解密切片，导入和备份都不再先还原成一个整包 Blob。


### 4.1c 应用锁与加密层

可选应用锁使用 PBKDF2-SHA256（310k 次）从密码派生 KEK，并用 AES-GCM 包裹随机 DEK；恢复码独立派生 KEK，包裹同一 DEK。锁元数据同时保存在 `localStorage` 和 `system` 的 `lockMeta`，任一存在即可在启动时恢复锁界面。启用顺序为：写锁元数据 → `finishVaultEncryption()` 逐条加密源包和用户数据 → 只清理有可加密原始包的书的解析正文。加密是幂等的，`system.vaultMigrationFlag` 记录是否完成；中途失败或刷新后，下次解锁会继续补齐，不做回滚。没有原始包、旧格式原始包或原始包丢失的书保持明文并可正常阅读，`auditPlaintextBooks()` 把它们交给主页黄色叹号和设置列表，重新导入后 `saveBookSource()` 加密并自动移出列表。之后 `saveBookSource()`/`getBookSource()` 和 `saveOne()`/`getOne()`/`getAllUser()` 自动加解密。备份使用 `.olvault` 整文件加密；恢复时用头部 `lock` 解出 DEK。原始 JWPUB 包内容不修改，导出前解密回原始字节。

加密范围补充：

- `USER_ENC_FIELDS` 现在也包含 `bookMeta` 的 `originalFilename`/`manifestName`/`sourceName`，`sources` 记录的 `name` 用 `source:<id>` AAD 单独封存；`allBooks()`/`getBookMeta()`/`saveBookMeta()` 统一走 `openUserRecord()`/`sealUserRecord()`，不要再直接读写这两个 store 的明文。
- 已锁定的旧库由 `sealLockedNames()` 在解锁后补做一次（`system.lockedNamesSealedV1` 标记），把遗留的明文文件名补齐；失败不会写入标记，下次启动重试。
- 锁启用期间 `sourceFirstEnabled()` 与 `keepSourceEnabled()` 恒为真，`setSourceFirst()`/`setKeepSource()` 也会强制写 `'1'`，防止新导入的书把解析正文写回明文；设置面板里的两个开关会提示且不生效。
- 最近搜索词（`offlineLibraryRecentSearches`）在锁启用后只存内存，启动、锁定和启用锁时都会清除该 key；开锁后不再写入 `localStorage`。
- `lockNow()` 会清零内存中的 DEK 缓冲并调用 `clearRecentReaderSearches()`。
- 应用锁启用期间导出/导入索引出版物只允许「完整导入」（保留原始包）；精简版不满足锁的加密前提，会被拒绝。
- 导入期间 `importBusy` 会阻止后台锁定中断导入；导入结束后如果确实超过锁定时间，再进入锁屏。
- 索引书的 `extract/` 包在 `stripAssets()` 中跳过，cipher 文档在 `stripBookDocHtml()` 中跳过，因此锁下完整导入后密文索引和摘录包仍保留，钻石可正常使用。
- 已知限制：索引书的密文文档和 `extract/` 包使用出版物密钥，不受应用锁 DEK 保护；应用锁加密的是原始 JWPUB。锁下保留这些数据是为了让钻石即时可用。
- 钻石弹窗里的参考标题不再显示 ruby 拼音；点击参考时，如果目标书是 source-first（只有加密原始包），直接显示《检索手册》摘录，不从小弹窗打开目标书的源数据库。
- 已知未覆盖：书名/目录/阅读进度/标注位置与时间仍是明文；AES-GCM AAD 目前只绑定 store（用户数据）或记录 ID（源包），同一 store 内的密文理论上可互换，影响完整性而非机密性。

### 4.1d 索引类出版物（《检索手册》）

`PublicationType = Index` 的出版物走精简路径：

- `bookDocs` 只存 `Document.Content` 的密文（约 5.6MB），`ensureDocHtml()` / `showDoc()` 阅读时用 `contentKey` 解密；
- `bookAux.verseIndex` 保存 `书卷:章:节 → [DocumentId, 起始段, 下一节起始段]`（约 0.4MB），由 `VerseCommentary.Label` 的 `jwpub://b/...` 解析生成；
- `bookAux.extractIndex` 保存 `Extract.Link → [包号, 偏移, 长度]`；摘录密文按 4MB 打包到 `bookAssets` 的 `extract/NNNN`，点击参考链接时才解密一条；
- 不导入 `VerseCommentary.Content`、`DocumentExtract`、`Hyperlink`、`BibleCitation` 等大表；
- 书卡通过 `derived` 标记「离线重建」，不能导出 JWPUB；分享菜单只提供「补充原始包…」，用官方原始文件恢复导出，不重建数据库；
- 备份默认不包含 `extract/` 包；恢复后可用重新导入恢复摘录正文。


### 4.2 元数据 + 分表 + generation

- `buildBookMeta()` 生成轻量元数据；
- `persistBook()` 把文档、资源、辅助数据拆到不同 store；
- `loadBook()` 按 `gen` 重组整本书；
- 再次导入同一本书成功提交后，`purgeOldGenerations()` 删除旧 `gen` 数据。

这样可以在导入失败时保留旧版本，同时避免无限堆积历史资源。

### 4.3 稳定 ID

旧 ID 形如 `lang_symbol_year[_issue]`，同一出版物换年份会导致笔记错位。当前用 `legacyIdFor()` / `keySymbolFor()` / `idFor()` 生成稳定 ID，并在恢复旧备份时用 `buildRestoreIdMap()` + `remapUserDataIds()` 重映射笔记、高亮、书签与历史 ID。

规范锚点 `ensureCanonicalAnchors()` 为跨语言高亮提供定位依据；恢复后通过删除缓存并重建来刷新。

## 5. 导入链路

1. `fileToBytes()` 读取文件；`zipHasEocd()` / `zipHasLocalHeader()` 校验；必要时 `rebuildZipFromLocalHeaders()` 修复缺失 central directory 的 ZIP。
2. JSZip 打开 archive，读取 `manifest.json`，处理可能的 `contents` 内层 ZIP。
3. sql-wasm 读取 SQLite，解析 `Document`、`BibleVerse`、`Hyperlink`、`Extract`、`Commentary`、`DatedText` 等表。
4. `keyIv()` 由 `lang_symbol_year[issue]` 派生 key/iv，`decryptContentAny()` 依次尝试 `aes+zlib`、`aes+raw`、`plain+zlib`、`plain+raw`、`plain-text`。
5. 生成目录、`bibleStructure`、按日期的每日经文文档，抽取图片/字体等资源。
6. `persistBook()` 写入 IndexedDB，并生成导入报告。

保护阈值（见 `01-importer-security.js` 顶部）：单文件 ≤ 380 MB、内部文件 ≤ 8000、单文档 ≤ 48 MB、失败率上限 0.6。数据库条目超过 48 MB 时改用 `01-sqlite-stream.js` 按页读取；解压后数据库上限 512 MB，流式读取前会检查可用配额是否够临时分块。

### 5.1 大文件内存边界

- JWPUB 外层/内层 ZIP：只读中央目录和当前成员；`contents` 为 STORED 时直接按偏移读取，不再整包复制。
- 大数据库：按页读取；解压结果在自适应预算允许时保存为分块 Blob，否则写入临时 IndexedDB 分块。缓存大小由 `00-memory.js` 决定（每车道约 1–4 MB 页缓存、1–3×8 MB 分块缓存），不再是固定 512 页 / 4 块；内存紧张时只保留 1 块。完成或失败后清理，队列也可在检查点主动收缩所有打开的流式缓存。原始包阅读缓存按总大小 256 MB 保留最近打开的数据库，两本约 100 MB 的书可来回切换而不重新解压。
- 圣经完整导入保留原始包时，只保存书目/章节索引和每章的 `chapterId`；章节正文按需从原始包读取，首次打开后按章缓存 HTML，应用锁下加密缓存。读取时用 `chapterId`（`BibleChapterId`，即 rowid）在源码 SQLite 的 B 树上直接定位目标章，经文范围用 `BibleVerseId` 直接 seek 到起始节，只解密这一章/范围，不再扫描全表；解密结果按章写入缓存，不会把整本圣经的经文同时放进 JS 内存。数据库分块缓存随内存预算（1–3×8 MB）。启动/解锁只预热最近使用的原始包数据库；章节按需缓存并预取前后章，全量预缓存仅由诊断按钮手动触发；只有精简/无原始包圣经才拆分章节缓存。
- 标准 PUB 导入在前台只写一条占位书目并把文件句柄交给队列；队列把原始包写入本机（应用锁下分块加密、明文超过 32 MB 按 8 MB 分块），一本包落盘后立即开始解析目录/正文，其余包同时继续保存。书先出现，`indexing` 标记清除后才可打开。并发由 `00-memory.js` 决定：低内存设备只跑 1 条解析车道，内存充足时可有 2 条，大文件/圣经始终只占 1 条；每读完若干文档或资源会在安全点检查内存并让出。队列支持单本取消和全部取消，保存/解析/写库过程中会检查 `importCancelRequested`，取消后删除占位记录并恢复导入前的书目（如果是覆盖导入）。整理完成后释放选中的文件句柄；解析只读已保存的原始包，因此解析失败时可在书库菜单「重新整理」，不必重新选文件。整理完一本后只关闭这本书的源码数据库（`closeBookSourceDb()`），保留用户正在阅读的圣经缓存；导入后的孤儿清理也只在实际删除记录时才关闭源码缓存，避免下一次经节链接重新解压整本圣经。
- 保留原始包且源文件超过 50 MB 的非索引出版物走 `sourceBacked`：只写书目、目录和文档元数据，正文/摘录按需从原始包读取，图片和字体也从原始包读取，不再保存第二份 `bookAssets`。保留原始包的出版物，文章图片按正文里的 `jwpub-media://文件名` 直接从原始包内层 ZIP 读取；没有原始包的出版物才从 `bookAssets` 读取导入时保存的图片。
- 保存正文、图片和圣经章节时分批写入 IndexedDB，每批让出主线程；避免一个巨大的 readwrite 事务冻结界面。
- 解析书备份：拆成书目、正文块、图片/摘录包和索引条目；恢复逐条写入，不再 `JSON.parse` 整本书。
- 旧格式 JWPUB 分享：复用内层 ZIP，外层用流式 ZIP 写出；只对成员做分块 CRC。
- 官方 `.jwlibrary`：按 Blob 成员读取和复制；只有 `userData.db` 仍按 SQLite 需要整库进入 sql.js（上限 260 MB）。
- 仍保留的兼容路径：旧 `parsed` 整书备份、旧 `jwpubEnc` 整包加密来源；它们只在读取旧数据时使用，内存占用高于新格式。

### 5.2 自适应内存预算

`00-memory.js` 是后台任务的唯一预算来源，不缓存结果，每次调用重新采样：

```
reserve  = clamp(JS 堆上限 × 15%, 64 MB, 128 MB)
headroom = max(0, 堆上限 − 已用 − reserve)
working  = clamp(headroom × 0.5, 48 MB, 512 MB)
```

档位由 `navigator.deviceMemory` 与 `hardwareConcurrency` 决定（Chrome 的 `deviceMemory` 最多报 8）：

| 档位 | 条件 | 解析车道 | 解码线程 | 流式缓存总量 | 数据库流式阈值 | 文档批次 |
|---|---|---|---|---|---|---|
| constrained | ≤2 GB 或 ≤4 核 | 1 | 1 | 8 MB | 64 MB | 2–3 MB |
| balanced | 3–4 GB | 2 | 2（受核心数限制） | 16 MB | `clamp(working×0.4, 64, 160 MB)` | 4–6 MB |
| roomy | ≥6 GB 且 ≥8 核 | 2 | 3（受核心数限制） | 32 MB | `min(192 MB, working×0.4)` | 8–12 MB |

- `memoryBudget()` 返回 `maxLanes`、`decodeWorkers`、`streamPageCacheBytes`、`streamChunkCache`、`dbStreamBytes`、`docBatchBytes`、`tight`。`performance.memory` 不可用时（Safari/Firefox）退回档位默认值，结果仍然有界。
- 压力（`used/limit`）超过 0.78 时不再放新车道，缓存收缩一半；超过 0.88 时只保留 1 个分块，并在 `memoryCheckpoint()` 里让出一次。检查点只在解析每 16 篇文档/资源时调用，不中断正在处理的那一篇。
- 流式读取把 `trimCaches` 注册到 `memoryRegisterTrimmer()`，队列在内存紧张或车道结束时调用 `memoryTrimAll()`；句柄关闭时注销，避免泄漏。
- 恢复使用同一个 `dbStreamBytes` 决定原始包是留在内存还是写入临时设备文件。

### 5.3 正文解码线程

`00-decode.js` 把正文的 AES-CBC 解密、zlib/raw 解压和 UTF-8 解码放进 Worker 池；SQLite 翻页和 IndexedDB 写入仍在主线程。这样一本大书也能同时占用多个核心，而不是只有一条串行解压链。

- 线程数取 `memoryBudget().decodeWorkers`，再由队列用剩余资料数收口：`min(预算, max(2, 队列长度))`；内存偏紧或队列为空时降为 1 或全部关闭，空闲 15 秒后自动回收。
- 文档循环保持 2–4 个解码任务在途，按原顺序收集结果；取消时不再等待在途任务，未完成的 Promise 做静默处理。
- 工作线程只接收 `Blob`、密钥和 IV，返回 HTML 字符串与解码模式；失败或线程崩溃时回退到主线程的 `decryptContentAny()`，行为与旧路径一致。
- 浏览器不支持 `Worker`、`DecompressionStream` 或 `crypto.subtle` 时直接用主线程路径，不会降低兼容性。诊断面板会显示当前线程数、已解码篇数和回退次数。

## 6. 阅读与安全边界

### 6.1 阅读器状态与界面

- 题头统一为返回按钮、两行标题（出版物名 + 当前章节/文章）和三个点菜单；目录、搜索、上一章/下一章、书签、笔记、语言版本、拼音、字号都在菜单内，旧底部操作栏已移除。
- 菜单打开的子流程会记住来源层级：`menuReturnState` 与 `reopenMenuAfterDialog()` 在确认框、文件选择器取消、结果提示、导入窗口、导出面板或官方笔记面板关闭后恢复同级菜单；`showSystemMenu()` / `openExportMenu()` 打开前会先清掉旧菜单，避免叠层。设置、诊断、关于、使用说明和备份/恢复共用这套机制。
- `sectionViews` 与 `sectionPageHistory` 保存在 IndexedDB `system` store 的 `readerPanelCache` 记录中，按栏目隔离；启动时先 `loadReaderCache()` 再渲染，并恢复上次所在栏目与段落。
- 相关链接浮窗的题头可点击，通过 `openPublicationDocument()` 打开目标文章段落；`openDocInBook()` 会把当前文章压入当前栏目的返回历史。
- 浮窗内的离线警告使用 `#modal`，层级高于链接浮窗；关闭警告不会触发浮窗的 outside-click 关闭。
- 笔记边栏铅笔标记、选中经文/段落的整块高亮由 CSS 实现；`verseElementsForContext()` 把同一节经文拆成的多个 `.v` 行合并为一个选区，点击任一行会高亮、复制和读取整节。选中文字跨多个块时，`highlightTextRunsForRange()` 直接按选区覆盖的文字节点上色，`highlightSegmentsFromRuns()` 再为每个块生成偏移并存入同一条高亮的 `segments` 字段，`applyHighlightsForDoc()` 逐段恢复。拖动选区时，`syncSelectionTint()` 把默认高亮色显式写入注入的 `#hlSelectionStyle` 规则（用 `background-color`，避免 WebKit 忽略 `::selection` 的 `background` 简写或 `var()`），`::selection` 因此松手前就显示将要上色的颜色；`createHighlightFromRange()` 先立即把选区包成 `.hl` 并清除原生选区，再异步保存，保存失败时回滚这些包裹，避免保存期间闪回系统选区颜色。未开启拼音时 `html:not(.pinyin-on) ruby` 改为 `display:contents`（`rb`/`rtc` 保持 `inline`），WebKit 不再创建整体成组的 ruby 排版盒，选区边界可以停在字与字、词与词和标点之间；只有开启拼音时才恢复 ruby 排版。选区压到已有高亮时，`highlightTextRunsForRange()` 跳过已上色的文字节点，`highlightSegmentsFromRuns()` 把被已有高亮隔开的未上色片段拆成多条 offset 段，只补上未上色部分，不会因重叠而整段失效。点击已上色文字时 `showHighlightOutline()` 按视觉行合并为一个绝对定位圆角框。高亮颜色统一在 `00-core-db.js` 的 `HL_PALETTE` / `HL_COLORS` 中定义，最近一次选中的颜色存于 `localStorage` 的 `offlineLibraryHighlightColor`。首次还没有默认色时，选中文字显示收起的颜色图标供选色；之后 `scheduleHighlightToolbar()` 在选区稳定后直接用默认色创建高亮，不再弹出选择条。换色时点已有高亮，颜色图标展开并把当前高亮色标为选中。`JWL_COLOR_TO_INDEX` / `JWL_INDEX_TO_COLOR` 负责与官方颜色索引 1–6 互转，旧版色值仍保留映射并自动换成新色系。
- 阅读器搜索范围由 `readerSearchScope` 控制：`publication` / `selected` / `all`。多媒体图书馆的类别、语言和收藏是独立的搜索过滤条件（`readerSearchFilterCategory` / `readerSearchFilterLang` / `readerSearchFilterFavorite`），由 `searchScopeMetas()` 统一应用并排序；`renderReaderSearchHits()` 按 `groupKey` 分组，每组默认显示 5 条，其余折叠。没有关键词时，`renderReaderSearchFilteredBooks()` 直接列出过滤后的出版物。所选出版物 ID 保存在 `localStorage` 的 `offlineLibrarySearchSelectedBooks`。中文出版物的拼音 ruby 会在词与词之间插入零宽空格（U+200B），搜索索引和查询都用 `normalizeText()` 去掉零宽字符后再合并空白，避免词组被拆成带空格的两段。结果摘要由 `appendReaderSearchHighlight()` 生成 `mark.reader-search-mark`；点击结果后 `revealReaderSearchTargets()` 给命中的段落或经文加上 `search-reveal-active`（与点按段落/经文相同的蓝色样式）并滚动到视图中央，滚动结束后调用 `showBlockActions()` / `showVerseActions()` 打开同一套操作菜单；`showDoc()`、切换目标和点按正文时清除。
- 正文版式：官方JWPUB 只带类名、不带样式表，`applyPublicationDesignClasses()` 在渲染时按实际出现的 `du-*` 类生成一次间距/字号/颜色/边框/宽度/浮动规则并缓存；`src/styles.css` 再补充附栏、末尾问答、研读问题、缩进、诗歌、脚注组和折叠条目；答案输入框统一为全宽、一行高，并由 `setupAnswerFields()` 在输入时按内容增高；`sortBibleRefItems()` 和 `xrefNumberHtml()` 为经文信息面板中的参考经文排序并编号。出版物自带的 `<style>` 由 `applyPublicationStyles()` 用 `@scope` 限制在所属文章/面板内；不支持 `@scope` 的旧内核会放弃这段自定义样式，而不是让它影响整个应用。

`cleanHtml()`（`00-html.js`）是正文进入 DOM 前的主要清洗器：

- 移除 `script`、`iframe`、`object`、`embed`、`base`、`meta[http-equiv]`、远程 `<link>` 与远程图片；
- 把 `video` / `audio` 换成离线提示；
- 删除 `on*` 事件属性、`srcdoc`、`javascript:` URL；
- 重写内联 CSS 的 `url()`，远程地址改为 `none`；
- `jwpub://...` 转成 `data.jwlink`，外链转成 `data.externalLink`；
- 未映射资源移除 `src` / `href`。

`cleanHtml()` 目前是**黑名单模型**，且源码中仍有大量 `innerHTML`。已知需要优先修复的面：`03-reader-doc.js` 中 `titleRich` / `subtitleRich` 直接插入 `innerHTML`，以及高亮颜色插入 `style` 属性。修复计划见 [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) P0。

## 7. 诊断 API

`window.__offlineLibrary` 暴露：

| 成员 | 说明 |
|---|---|
| `version` | 应用版本 |
| `cryptoMode` | `webcrypto` 或 `js-fallback` |
| `diagnostics()` | 版本、存储用量、出版物摘要、导入报告、最近事件 |
| `cleanOldGenerations()` | 清理旧 generation |
| `pinyinDebug()` | 注音调试信息 |
| `registerLanguagePack()` | 注册语言包 |
| `setUiLanguage()` | 切换界面语言 |
| `events()` | 最近诊断事件 |

这是诊断接口，**不是插件 API**，也没有权限模型、事件订阅或沙箱。插件规划见 [PLUGINS.md](PLUGINS.md)。

## 8. 明确不做的事

- 没有服务端、账号或同步；
- 没有 Service Worker / PWA 缓存；
- 没有业务 `fetch` / XHR / WebSocket；
- 没有运行时插件加载；
- 不保存音视频，只显示离线提示；
- 不验证 JWPUB 来源/签名；密钥派生用于格式兼容，不是机密性保护。
