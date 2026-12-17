# 更新记录 / Changelog

> 当前版本以 `project.json` 为准：**3.8.0**。0.5–0.13 的条目根据应用内 `APP_UPDATE_NOTES` 补全，详细任务见 [开发计划](docs/dev/DEVELOPMENT_PLAN.md)。


## 3.8.0（2026-12-17）

> 本版本让搜索结果更容易找到和定位；旧数据、旧备份和阅读记录不受影响。

- 新增：搜索结果里的关键词会用醒目颜色标出，长摘要里一眼能看到命中位置。
- 新增：点击搜索结果打开文章或圣经时，会自动滚动到命中的段落或经文，用点按正文时的蓝色整块高亮标出位置，并打开同一套操作菜单。
- 修复：中文出版物带拼音标记时，词组之间不可见的零宽空格会把词拆开，搜索「不计较」等词组无法命中；现在文章和经文都能正常搜到。

## 3.7.0（2026-12-13）

> 本版本让后台导入按设备内存自动调整并发。旧数据、旧备份和旧阅读记录仍可正常使用，不是兼容性破坏。

- 改进：批量导入不再等所有原始包保存完。一本书的原始包保存成功后立即开始整理，其余包同时在后台继续保存，第一本书往往能更早打开。
- 改进：导入和恢复会按设备可用内存自动决定同时整理几本书、流式读取缓存开多大；低内存设备只跑一条整理通道，内存紧张时自动收缩缓存并在安全点短暂让出，减少整理大书时被系统杀掉。
- 改进：大段正文改用浏览器原生异步解压，整理时界面不再长时间卡住。
- 改进：整理正文时，解密、解压和文字解码会交给按设备内存和剩余资料数自动调整的后台线程并行处理；单本大书也能同时用上多个核心，低内存设备仍只用一条线程。
- 新增：整理失败但原始包已保存的出版物，可在书库菜单选择「重新整理」，不需要重新选择文件。
- 改进：原始包保存成功后会立即释放选中的文件句柄，长时间批量导入不再一直占用所有选中文件。
- 改进：从备份恢复大体积原始包时也使用同一套内存预算，避免大文件同时驻留内存。
- 诊断：「更多」里的诊断信息会显示当前导入并发数、解码线程数、工作内存和流式缓存大小，方便反馈内存问题。

## 3.6.1（2026-12-06）

> 本版本修复大备份在手机上闪退，并为备份和恢复补上断点续传。备份格式没有变化，旧备份仍可读取。

- 修复：整馆备份（几百 MB 到 GB）在 iPhone / Android 上分享时闪退。备份现在边运行边写入设备文件，不再先堆一个同样大的内存文件；大文件先保存到「文件」，不再直接交给分享面板。
- 改进：导入 PUB 时，确认保留原始包/完整或精简导入后，前台只登记书目，原始包保存和目录/正文整理都放到后台队列；队列先把所有原始包保存到本机，再逐本整理，用户可以继续阅读或直接离开。
- 新增：首页叹号打开导入队列后可取消单本或「全部取消」，正在保存的原始包和正在整理的书都会停止，未完成的占位记录会删除。
- 新增：备份按书保存断点。被系统中断后，下次启动可以选择「继续上次备份」或「放弃」；继续不会从头重写，放弃会删除未完成的文件。加密备份续传时会先校验重新输入的密码。
- 新增：备份和恢复显示可隐藏的进度卡片，包含当前书、阶段、已写入大小和最近完成的书。隐藏后任务继续，点首页叹号可重新打开；随时可以「停止并放弃」并清理临时文件。
- 改进：恢复时原始包按块写入设备临时文件再保存，不再把整包读进内存；中断后重新选择同一个备份会跳过已完成的书。
- 修复：少数备份恢复时报「备份条目解压失败」的索引偏移错误。
- 修复：导入后清理会关闭所有原始包数据库，导致点经文链接重新解压整本圣经；现在只关闭本次整理的书，并保留正在阅读的圣经缓存。经文链接按章节 ID 直接定位、只解密并缓存目标章。

## 3.6.0（2026-12-05）

> 本版本把后台导入、备份和恢复作为正式能力发布，不是兼容性破坏：旧数据、旧备份仍可读取。

- 新增：导入 PUB 改为后台队列。先保存原始包和书目，目录/正文逐本整理；显示“第 X / 共 N 份资料”，小文件优先，大文件和圣经一次只整理一本，首页叹号可查看队列状态。
- 新增：备份和恢复改为后台任务，首页叹号显示进度；恢复按书保存断点，中断后重新选择同一备份会跳过已完成的书继续。
- 改进：备份逐条压缩和加密写入，不再把整馆读进内存；备份密码独立于应用锁密码；恢复前可查看备份索引并勾选恢复范围。
- 改进：保留原始包的出版物可以先阅读，正文和圣经章节从原始包按需读取；圣经首次打开按章缓存并预取前后章，启动只预热最近使用的原始包。
- 改进：杂志、册子和聚会手册的图片按正文里的 `jwpub-media://文件名` 直接从原始包读取；没有原始包的出版物使用导入时保存的本地图片。
- 改进：大体积 PUB 和官方备份改为流式读取、分批写入，导入前检查临时空间；大文件阅读使用分页缓存，减少手机内存不足和界面卡死。
- 修复：夜间模式下设置说明、搜索摘要、经文脚注、拼音、侧栏和按钮文字对比度不足；新增文字与背景自动对比度校正。
- 修复：互动课程“小目标”只显示复选框、杂志/册子图片不显示、大体积《检索手册》导入内存不足等问题。

## 3.5.0（2026-12-03）

> 本版本是 3.6.0 之前的阶段性版本，不是兼容性破坏：旧数据和旧备份仍可读取。后台任务相关能力以 3.6.0 的说明为准。

- 新增：备份和恢复改为后台任务，首页叹号显示进度；恢复按书保存断点，中断后重新选择同一备份会跳过已完成的书继续。备份若被系统中断，输出文件无法保留，需要重新开始。
- 新增：「更多 → 备份与恢复」合并为一个界面，可勾选备份或恢复个人数据、出版物和原始 PUB 包；右上角 X 关闭。
- 新增：备份密码独立于应用锁密码。分享备份时只提供备份密码，不会暴露应用锁密码。
- 改进：备份改为逐条目 gzip 压缩、按块 AES-GCM 加密，并直接写入一个流式包，内存占用不再随整馆大小增长，修复应用锁下备份大图书馆时闪退。
- 改进：应用锁下的原始包也改为按 1MB 分块加密；导入、备份和恢复不再整包复制原始 PUB。
- 改进：有原始包的书备份原始 JWPUB 和导航元数据，恢复时不再重新解析，正文打开时从原始包读取；没有原始包的书保存解析内容。原始包不再 Base64，备份文件更小。
- 新增：恢复前显示备份索引，可先看清包含哪些内容，再勾选恢复范围。
- 改进：备份和恢复过程始终显示“第 X / 共 N 份资料”和当前步骤，长时间操作也能看清进度。
- 新增：圣经首页的当前译本改为更宽的版本条，右侧箭头打开译本列表；旁边保留搜索和三点菜单。
- 新增：圣经首页三点菜单支持重新导入当前译本、分享/保存当前译本、字号和拼音；重新导入和分享始终作用于当前选中的语言版本。
- 改进：字号调整会立即影响圣经首页的经卷/章节文字；阅读器里的字号改为同一行 A− / 当前值 / A+，上一章和下一章同排，减少菜单行数。
- 修复：圣经章节阅读时“下一章”按钮一直灰色不可用；现在按当前经卷的章节数正确启用。
- 修复：安卓/iPad 上选择 PUB 文件时不再按 `.jwpub` 扩展名过滤，避免系统选择器把文件灰掉或直接返回取消。
- 改进：导入 PUB 时显示“第 X / 共 N 份资料”、当前出版物和阶段，和备份/恢复的进度显示一致。
- 修复：点击菜单或弹窗外的区域时，第一次点击只关闭该浮层，不再同时触发底下的链接、按钮或触摸效果；第二次点击才正常操作。
- 改进：保存正文、图片和圣经章节改为分批写入，每批之间让出主线程，减少导入时界面假死和按钮不响应。
- 改进：完整导入（保留原始包）统一先保存原始包和占位书目，目录/正文在后台队列逐本整理；导入窗口很快结束，整理完成自动刷新书库和当前栏目。
- 改进：后台导入队列分为轻/重两个车道：小文件优先完成，大文件和圣经一次只跑一个；首页叹号显示队列数量和状态，点开可看每本进度。
- 改进：保留原始包的大体积非索引出版物只按需读取正文，但图片和字体仍保存在本地，避免杂志/聚会手册的图片丢失。
- 调整：新版本启动时自动清理旧版圣经章节缓存；重新导入同一本圣经时也会先清掉旧章节缓存。清理入口统一到「设置与诊断 → 清理旧版本和残留数据」，不再重复放多个清理按钮。
- 调整：不再在启动后自动预缓存全部圣经章节。首次打开章节时按需缓存，并预取前后章；启动/解锁只预热最近使用的原始包数据库，不再保留“全量预缓存”入口。
- 改进：圣经“完整导入”保留原始包时，不再把上千个章节再做一遍 Base64 打包写入；改为从原始包按章读取，并在首次打开后缓存该章，原始包仍完整保留用于分享。应用锁开启时缓存加密保存。
- 新增：导入、导出、备份、恢复等操作出现失败、需要确认或完成时播放简短提示音。
- 改进：数据库 ≤192MB 时直接把解压结果读入分块内存缓存，不再写入临时 IndexedDB；页缓存调到 512 页、分块缓存调到约 96MB。原始包阅读缓存按 256MB 总额保留最近打开的数据库，减少在百兆资料之间来回切换时的重复解压。
- 改进：导入大体积资料前先检查解压后数据库大小和可用临时空间，空间不足时直接提示，不再等到写入中途失败。
- 改进：系统诊断会显示临时导入缓存；清理旧版本和残留数据时会一并释放。
- 改进：系统诊断改为分区卡片，新增“导入内存”统计：按页/整库读取、数据库大小、整库分配字节数、JS 堆峰值和耗时；同时显示运行内存、设备内存、浏览器能力、存储构成、缓存、出版物、章节缓存、事件和性能记录。
- 改进：导入/导出官方 `.jwlibrary` 备份时不再把整个 ZIP 读进内存，改为按成员读取和复制；带大体积媒体的官方备份不再因整包复制而闪退。
- 改进：没有原始包的大体积资料在备份时改为拆成多条小记录，恢复时逐条写回，不再把整本书的备份内容一次读进内存；图片和摘录包也会完整恢复。
- 改进：旧格式来源分享/导出 JWPUB 时直接复用内层 ZIP，并把它原样写进外层包，不再整包解压再压缩；大文件导出内存占用明显降低。
- 修复：《永远享受美好的生命》等互动课程“小目标”栏目只显示复选框、文字被隐藏的问题。
- 修复：杂志和聚会手册只显示文字、不显示图片的问题。保留原始 JWPUB 的出版物，正文里的 `jwpub-media://文件名` 直接对应原始包内层 ZIP 里的图片，打开文章时从原始包读取；没有原始包的出版物才使用导入时保存的本地图片。
- 修复：导入《检索手册》等大体积索引出版物时不再一次性把整个压缩包和数据库复制多份。数据库改为按页读取，解压内容只放在临时存储里，内存中仅保留少量缓存，避免手机上出现“Array buffer allocation failed”；阅读时从原始包取正文也使用同一方式。临时空间不足或数据库过大时会提示具体阶段和处理办法。
- 改进：系统诊断的存储显示拆成“浏览器统计 / 应用内容”，分别列出解析正文、原始包和笔记占用，不再只有一个容易误解的总数。

## 3.2.0（2026-12-02）

- 调整：「更多 → 备份与恢复」的六项操作改用各自对应的图标：笔记备份、笔记恢复、整馆备份、整馆恢复、导入官方笔记、导出为官方格式，不再共用下载/上传图标。
- 修复：从「备份与恢复」打开备份、恢复或官方笔记导入/导出后，关闭确认框、取消文件选择、关闭成功提示或导出面板，会回到同一级「备份与恢复」菜单；点「返回」仍回到「更多」菜单。
- 修复：从菜单打开「导入 PUB」或出版物的「分享 / 保存」面板后，取消或关闭只回到打开它的菜单或阅读位置，不再把底层菜单一起关掉，也不会留下空白遮罩。
- 修复：点开正文里的经文链接时，不再整本读取已导入的圣经，只读取对应章节；冷门章节也能即时显示。已有圣经会在后台自动完成一次按章拆分，完成后生效；设置与诊断里可以看到每本圣经的章节缓存状态，也可以从原始包重建缺失的缓存。


## 3.1.0（2026-12-02）

- 新增：选过一次颜色后，正文里选中文字会自动用上次的颜色划线，不需要再点按钮；想换色时点已划线的文字，再点颜色图标展开选择。
- 修复：拖动选择长句时只有第一个词变色；现在等选区结束后再按完整范围上色。
- 调整：高亮颜色改为更亮、更粉的浅色，色板顺序为黄、绿、蓝、紫、红、橙。
- 修复：夜间模式下，划过高亮或选中经文/段落时，亮色背景上的文字会变成白色而看不清；现在只要带高亮或选中背景，文字统一改为深色。
- 调整：首页「收藏」和「最新导入」默认显示两张资料卡片，点题头可展开查看全部。


## 3.0.0（2026-12-02）

> 本版本按产品里程碑使用 3.0.0，不是兼容性破坏：`offline-library-*` 备份格式和现有数据都能继续使用。官方笔记交换只支持其数据库版本 14–16；更旧的备份请先用较新的官方应用打开并重新导出。

- 新增：导入官方应用导出的 `.jwlibrary` 备份中的笔记、标签、划线和研读答案，并与本机笔记合并。同一份笔记重复导入不会重复；本机没有对应出版物时，笔记保留为独立笔记，正文不会丢失。官方笔记里的媒体笔记、出版物笔记和独立笔记会带来源标记出现在「个人研读」，可以像本应用笔记一样修改、打标签或删除；研读答案只回到对应出版物的答案框，不再混进个人笔记列表。「个人研读」改为上下布局：上半部分是笔记与标签，下半部分是播放列表，点标题可全屏展开。已导入资料在收藏和书库显示真实封面；标题改为链接样式并带 »；首页「收藏」限制为两三行高度，「最新导入」默认收起，点题头可全屏展开、再点缩回；夜间模式下圣经各经卷分组保留不同颜色，方便区分。个人研读默认每个区域只渲染两张卡片，其余点「更多」或题头展开；资料未导入的收藏显示为灰色名称卡片，只提示一次。播放列表以只读列表显示，保留条目关联的音频、视频和文档位置；媒体文件暂不能播放，收藏和媒体本身暂不建模。导出时原样保留在底稿中，不会被删除。
- 新增：把本应用的笔记、标签、划线和书签导出为官方应用可恢复的 `.jwlibrary` 文件。导出必须先选择一份由官方应用导出的完整备份作为底稿，只叠加本应用的数据，底稿里的出版物、阅读进度、收藏和播放列表保持不动。
- 新增：可选择「只保留这次导出的笔记」，先清空底稿里的笔记、划线、书签和研读答案再导出；这会删除设备上的其他笔记，默认关闭并需要二次确认。
- 改进：官方备份里的空笔记、播放列表和书签会完整识别；播放列表、收藏和媒体在导出时原样保留。中文笔记和经文高亮按语言分词定位，导入后能在圣经原文和文章里正常显示。
- 调整：高亮颜色改为更接近官方的高亮色，并增加橙色和紫色，共六种。
- 改进：官方书签会保存下来但暂不列出；官方收藏会关联到对应出版物并显示在首页「收藏」；资料未导入时只显示名称，点击无反应。
- 新增：外观设置支持日夜主题。默认跟随系统的浅色/深色设置，也可以按本机时区估算的日出日落切换，或固定为浅色/深色；重新打开文件时会直接恢复上次判断，不会先闪一下白屏。不会按 IP 地址判断位置，也不会请求定位权限或联网。

## 2.9.0（2026-12-01）
- 调整：「更多 → 设置与诊断 → 阅读与存储设置」改为弹窗，设置项按分组逐行排列，开关和选项大小一致；关闭后回到原来的页面，并恢复打开它的那一级菜单，不用再从三个点重新进入，底部「个人研读」也不会再被标成当前栏目。
- 调整：「更多 → 设置与诊断」里的「设置与关于」改名为「关于」，图标改为圆圈 i。
- 调整：使用说明改为分节标题加要点列表，方便快速查找栏目、导入、阅读、备份和设置说明。
- 修复：没有待加密的资料时，首页题头不再显示加密提醒的三角图标和「0」计数。

## 2.8.0（2026-12-01）
- 调整：圣经栏目去掉顶部重复的「圣经」大标题和说明信息按钮，译本、搜索和页签保留，内容区直接开始。
- 调整：多媒体图书馆保留原有分类卡片和按类别浏览，资料仍按分类收拢；去掉「分类 / 收藏」页签和语言筛选条，不再把全部出版物平铺在首屏。
- 新增：搜索窗口增加「类别」「语言」和「只看收藏」筛选，并支持在没有输入关键词时直接浏览筛选结果；筛选条件会随「返回结果」保留。
- 修复：阅读器右上角三个点菜单里的目录、搜索、语言版本、拼音、字号、重新导入和分享在界面语言刷新（启动或切换语言）后丢失小图标。原因是这些按钮把 `data-i18n` 放在按钮本身，语言刷新时重写 `textContent` 把图标一起清掉了；现在标签放进内层 `span`，图标保留。
- 修复：阅读历史和本章笔记弹窗滚到底后继续滑动会带动弹窗下面的首页。列表缺少 `overscroll-behavior:contain`，滚动链传到了底层页面；现在滑到尽头后不再滚动背景。
- 调整：系统诊断改为可随时关闭的弹框（右上角 X、点遮罩、Esc 或「关闭」），不再跳转到「更多」页面，也不会再把底部「个人研读」标成当前栏目。
- 修复：系统诊断打开后信息反复刷新，随后页面像被重载一样回到应用锁。诊断原先会把所有原始包记录（应用锁下是整批加密正文）一次性读进内存，容易触发内存不足和页面重载；现在诊断只读取轻量书目元数据，原始包审计也改为逐条游标，不再一次载入全部包体。
- 调整：所有弹窗和面板打开时冻结背景页面，滑动只作用于弹窗内部的滚动区域，不再带动后面的首页或正文；覆盖阅读历史、系统诊断、设置提示、导入、搜索、目录、图片查看、链接浮窗、笔记/标注等。
- 调整：阅读历史弹窗保留最近 100 条记录，并显示所有语言的出版物。
- 新增：应用锁解锁页自动把光标定位到密码框，并显示九宫格数字键盘；数字密码可直接点按输入，支持清空和退格，也可切换普通键盘输入字母密码或恢复码。
- 调整：应用锁页删除「输入密码继续」说明行，数字键盘变大；页面显示、切回前台和稍后都会重新把焦点与光标放回密码框。
- 调整：聚会栏目按资料自带的日期写法显示日期范围（守望台研经文章用文章日期，聚会手册用周标题），并去掉聚会手册里的「今天」标记。
- 调整：阅读器右下角保留圆形返回浮窗，按「从哪来到哪去」返回：文章链接回到来源文章/弹窗，书单打开的回书单，目录打开的回目录，圣经章回经卷章节列表；左右翻页等浏览历史仍由左上角返回。
- 调整：目录按钮从右上角三个点菜单移到题头，放在三个点左边，方便随时打开。
- 修复：阅读圣经时，右上角目录会直接列出整本圣经的经卷，点一下就跳到别的书卷。现在目录先显示当前经卷的简介、内容大纲和全部章节；需要时再点「全部经卷」进入上一级，选中经卷也只会展开它的章节。
- 修复：相关链接和脚注的预览只截取一个段落，框里的标题、经文和问题会丢版式；现在按整框或整段范围显示，保留标题、框线和排版。

## 2.7.0（2026-11-29）
- 新增：分层缓存，明显降低大出版物和圣经的内存占用。圣经栏目只读精简索引；正文按“常用优先、最近优先”缓存（手机 32MB / 桌面 64MB），小册子整本缓存、大书只缓存当前一篇；读过的圣经章节不再累积，同一本圣经的索引只读一次；旧圣经首次进入自动建立索引。
- 新增：手机沉浸阅读。向下滑正文时题头和底部栏目收起，向上滑恢复，当前阅读行不跳动。
- 修复：导入、确认、应用锁、分享等弹窗不再被 iPhone 键盘、地址栏或屏幕边缘挡住，按钮始终可点。
- 诊断：显示缓存命中与占用、每个原始包是否加密，便于判断卡顿和哪些书需要重新导入。

## 2.6.0（2026-11-29）
- 新增：系统诊断增加各步骤耗时（切换栏目、打开书、显示文章、解密、读原始包、导入等），按最慢排序，便于定位卡顿；只记录步骤名和毫秒数。
- 修复：打开圣经某一章会退出并回到应用锁，打开普通出版物也会整表读取正文。现在按 ID 只取需要的行，并先关闭旧原始包，内存占用明显下降。
- 修复：解锁后切换栏目会重新读取全部出版物，停留约 10 秒。书列表改为内存缓存，导入、删除或锁定后才失效。
- 新增：书库卡片和诊断逐本标出原始包是否加密；应用锁设置可原地加密已有明文包，不需要重新导入。锁启用但密钥不在时不再写入明文包。
- 新增：记录未捕获错误和页面打开次数，便于判断系统重载。

## 2.5.0（2026-11-29）
- 新增：导入 PUB 的文件勾选窗口增加「全选」，可一次勾选全部文件（包括已导入、可覆盖的文件）；保留原有「全选未导入」。

- 修复：有些经文一节分成几行排版时，点其中一行只高亮那一行。现在点任意一行都会高亮、复制和读取整节经文，经文信息也会汇总整节的参考经文。
- 修复：经文信息（展开的书）的参考经文现在按圣经顺序编号显示，每条都清楚标出书卷、章和节；串珠、段落信息和相关链接弹窗采用同样的顺序和编号。
- 修复：书卡、笔记卡、栏目标题等位置的三个点「更多」图标太小、颜色偏淡，几乎看不清；现在改用更大的实心圆点并提高对比度。
- 修复：回答问题的输入框恢复为一行高并紧靠上方问题，输入的文字变多时自动增高到刚好放下全部内容。
- 修复：选中一节经文的多行文字时，不再提示“请在同一段文字内选择”。现在可以跨多行、跨同一节的多个段落标记颜色，重新打开后仍按每段的偏移恢复高亮。
- 修复：跨多行选择后只给最前面几个字上色。现在按选区实际覆盖的每个文字节点上色，所有选中的文字都会保留颜色。
- 修复：文章段落的脚注、串珠经文和经文信息面板统一使用相同的分区标题、数量、编号和书卷章节标签；直接点脚注或串珠标记时也使用同一套样式。

## 2.4.0（2026-11-29）
- 修复：回答问题的输入框高度和上下间距不一致。现在所有出版物的答案框统一为全宽、两行高、相同边框与间距，输入后自动增高。
- 修复：旧版留下的栏目阅读位置缓存可能指向文章/页面失效，导致栏目显示首页或空白且点不进去；阅读位置缓存增加版本号，升级后一次性忽略旧缓存。书、笔记、高亮、书签和阅读历史不受影响。
- 修复：单本损坏的出版物或用户记录不再让整个栏目列表失败；读取时跳过损坏记录并写入诊断日志，其余书和笔记仍可显示。
- 修复：首次打开或新建项目时不再自动弹出“设置应用密码”窗口挡住整个页面，改为主页的非阻塞提示；点“启用”才进入设置。
- 修复：阅读中点击当前已选栏目会回到该栏目页面，不再无反应；上次阅读位置为空或损坏时自动回退到栏目页。
- 修复：栏目渲染失败时显示错误信息和“重试”，不再停留在上一页或空白页。
- 修复：导入完成等长提示窗口的“知道了”固定在底部，点暗色背景或按 Esc 也能关闭，避免导入后整页被挡住、所有链接点不动。
- 修复：容器或其他页面关闭 IndexedDB 连接后，栏目会报 `database connection is closing` 并全部失效；现在加载栏目和导入前会检测并重新打开连接，重试按钮会重新加载页面，连续失败会提示关闭其他打开本应用的页面/项目。

- 修复：同一份《聚会手册》《守望台》等有期号的 JWPUB 重新导入时误报“文件不匹配”。现在按 manifest 的 `issueId`、`undatedSymbol` 和旧的出版物 ID 一起比对。

- 修复：导入多个文件时的决策框/确认框会显示在进度框上方，不再被进度窗口遮挡。
- 修复：超过 50MB、索引书导入方式等提示会同时显示原始文件名、资料名称和数据库文件名，便于确认是哪个文件。

- 修复：原始包保存失败后提示“请重新导入”容易误导。现在会显示真实错误；空间不足时明确说明重复导入无效，应先删除不用的书/原始包；原始包数据库连接关闭或更新后会自动重开并重试一次。

## 2.3.0（2026-11-28）
- 新增出版物版式层：附栏/方框、文章末尾的“你会怎样回答？”、段前研读问题、缩进、诗歌、脚注组、图片旁排和《检索手册》的折叠条目现在都有明确的背景、边框、标题和间距。
- 按需解析 `du-*` 设计类：间距、字号、字重、颜色、背景、边框、宽度、浮动、对齐等由类名生成一次并缓存；《守望台》《聚会手册》的彩色分区、来源行和题头不再退化成普通段落。
- 出版物自带的 `<style>` 改为用 `@scope` 限制在所属文章/面板内，避免自定义 PUB 的样式影响应用界面；不支持 `@scope` 的旧内核会放弃这段自定义样式。
- 版式沿用本应用的蓝绿/米白主题，不照搬官方配色；现有书无需重新导入即可生效。
- 文档：同步用户指南、架构说明与测试清单的双语条目。

## 2.2.0（2026-11-28）
- 新增图片查看器：阅读文章时点按正文图片即可全屏查看；全屏画面跟随设备旋转重新适应屏幕，支持双指缩放、拖动移动、双击放大/还原，桌面端还可用滚轮和「缩小 / 适应屏幕 / 放大」按钮。
- 图注会取图片的替代文字或所在图片说明；视频/音频占位图同样可以放大。图片被包在可用的内部链接里时仍按链接处理，不会误触全屏。
- 图片查看器不改变已保存的阅读位置，关闭后回到原段落；小图标（小于 40px）不会触发全屏。
- 文档：同步用户指南、移动端说明与测试清单的双语条目。
- 修复：启用应用锁失败或选择“暂不启用”后不再静默继续；主页显示“应用锁未启用，数据仍为明文”横幅，并提供启用入口。
- 修复：没有原始包、旧格式原始包或原始包丢失的出版物不再阻止启用；这些书保持明文、可正常阅读，主页黄色 `!` 显示数量，点开可逐本重新导入，导入后自动加密并从列表移除。
- 修复：加密改为可续执行。先写锁元数据再逐条加密；中途失败、刷新或被系统回收，下次解锁时自动补齐未加密的记录，不需要回滚，也不会出现“要密码但书读不出”。
- 修复：更改密码和重新生成恢复码必须验证当前密码，避免已解锁设备被他人改密码锁在外面；后台锁定时间可随时调整。
- 安全：应用锁启用后，最近搜索词只保留在内存，不再以明文写入 `localStorage`；启动、锁定和启用锁时会清除旧记录。
- 安全：原始文件名和来源文件名随用户数据一起加密；`sources` 记录内部的名称用记录 ID 作为 AAD 单独封存，导出与分享时再解密。已经启用应用锁的旧库会在升级后首次解锁时一次性补齐。
- 安全：锁启用期间强制保持「保留原始包以便分享」和「以原始包为主」，避免新导入的出版物把解析正文写回明文；缺少原始包或原始包保存失败时，新书会取消导入并清理已写入记录，已有书则保留并提示重新导入。两个设置开关会提示且不生效。
- 安全：锁屏时清零内存中的数据密钥缓冲；`allBooks()`/`getBookMeta()`/`saveBookMeta()` 统一走加解密路径，不再直接写回元数据。
- 文档：同步 `SECURITY.md`、用户指南、FAQ、备份格式与架构说明到当前 2.1.0 应用锁。
- 修复：应用锁设置后密码和恢复码都提示不正确。备份模块的异步 `fromB64()` 覆盖了加密模块的同步版本，PBKDF2 收到 Promise 作为 salt；已重命名，并分开显示“解锁失败”和“解锁后启动失败”。
- 修复：导入期间后台锁定不再中断导入；锁开启时《检索手册》只允许完整导入（保留原始包），精简版不可用。
- 新增「挖掘宝石」、索引出版物精简导入、摘录按需解密、补充/删除原始包，见下方 2.1.0 条目。
- 修复：挖掘宝石弹窗把“《检索手册》· 经文索引”放到题头；参考标题不再夹带拼音，文章正文仍跟随全局拼音开关。
- 修复：应用锁下点击参考链接时，如果目标出版物只有加密原始包（source-first），优先显示《检索手册》自带摘录，避免为了一个弹窗加载大数据库导致页面闪退/重新锁屏。

## 2.1.0（2026-11-28）
- 新增可选应用锁：首次设置密码，启动/刷新需要解锁，后台超过设定时间自动锁定。
- 密码用 PBKDF2-SHA256 派生密钥，数据密钥用 AES-GCM 包裹；首次设置生成一次性恢复码。
- 忘记密码可用恢复码解锁并保留数据；恢复码也丢失时只能清空全部数据，不提供远程管理员后门。
- 启用应用锁允许存在没有原始包的书；这些书保持明文并可正常阅读，主页用黄色叹号列出，重新导入后自动加密。
- 原始包、用户数据（笔记/标签/高亮/书签/历史/分类）和备份都会加密，目录/书名等元数据保持明文。
- 完整备份和笔记备份在启用应用锁后输出加密的 `.olvault` 文件；恢复时需要密码或恢复码，并可在新设备上安装同一应用锁。
- 应用锁只能更改密码/重生成恢复码，不提供关闭开关，避免误操作导致数据无法解密。

- 新增「挖掘宝石」：读圣经时，点经文工具栏左侧的钻石，按 `书卷:章:节` 从《检索手册》取出该节经文的参考资料列表；未导入目标出版物时，直接从《检索手册》的密文摘录包中解密并显示正文。
- 索引类出版物（`PublicationType = Index`，如《检索手册》）改为精简导入：文档和参考摘录以密文/压缩包保存，打开正文、点参考链接时才解密；不再在导入时解密 5 万多条摘录，也不再保存 36MB 的 VerseCommentary 副本。
- 索引类出版物可用「挖掘宝石」和原有目录按主题阅读；A–Z 主题、经卷索引、内部“另见”链接均保留。
- 超过 50MB 的文件在保留原始包前会弹出阻塞式选择；索引类出版物可选择「精简导入」或「完整导入」，统一说明体积、可读性和分享限制。应用锁开启时只允许完整导入。
- 精简导入的索引书标记为「离线重建」，不能导出 JWPUB；书卡分享菜单提供「补充原始包…」和「删除原始包（释放空间）」。补充时只保存官方原始文件，不重建数据库、不重新解析。
- 导入确认、补充原始包等关键提示改为阻塞式窗口，必须点选后才继续。
- 备份默认不包含检索摘录包（可重新导入恢复正文）；`bookLoadCache` 改为 64MB 体积预算，避免连续打开多本大书时占用过多内存。


## 2.0.1（2026-11-27）
- 安全：可生成的标题/副标题富文本先经过 `cleanInlineHtml()`；高亮颜色只允许内置四种；新增 CSP，禁止外部脚本和网络连接。
- 恢复：source-first 书先写原始包再写书；原始包失败会中止并清理，避免留下没有正文的空书。
- 测试：新增 `package.json` 与 `tests/build-check.mjs`，检查版本、模块解析、占位符、主/分发哈希、外部资源与 CSP。
- 分享：不再给 `navigator.share` 传 `title`，避免 iPhone 额外生成只含文件名的“文本”文件。
- 构建：移除过时的 `offline_library_cf.html` 产物。

## 2.0.0（2026-11-27）
- 新增可选「保留原始包以便分享」：开启后，导入的 PUB 会在应用内保留完整原始文件，导出时逐字节原样输出 JWPUB。
- 出版物卡片新增「分享」：可导出原始 JWPUB，并选择原文件名或易读名称；缺少原始包的旧书会提示重新导入一次。
- 原始包保存在独立数据库 `OfflineJwLibrarySources`；主库仍为 v5，测试 2.0 后 1.0.0 仍能打开现有图书馆。
- 新增实验设置「从原始包读取正文」：开启后打开有原始包的出版物时，直接从原始 SQLite 查询并解密当前文档和圣经章节；失败时回退到解析数据。
- 阅读器搜索新增范围选择（当前出版物、当前分类、所选出版物、全部出版物），按分类顺序遍历，结果按出版物/圣经章节分组，每组默认显示 5 条并可展开其余。
- 完整备份升级为 `offline-library-library-v2`：有原始包的书会把原始 JWPUB 一并打包，恢复时写回原始包数据库；同时包含 `system`（阅读位置/返回历史等）和 `localStorage`（界面设置、语言包、搜索历史等），恢复时一并写回并应用；仍可恢复 v1 备份。
- 新增实验设置「以原始包为主」：开启后新导入的书在保存原始包后清理解析正文、摘录、研究注释、每日经文、圣经密文和图片资源，只保留元数据/索引；正文、图片、圣经章节、每日经文、聚会、搜索和链接预览按需从原始包读取。旧书不受影响。
- 诊断面板新增「按原始包清理现有书」：对已有原始包的旧书执行同样的清理，无需重新导入即可切换；操作前会要求确认并提示先备份。
- 所有出版物卡片（含分区首页）和阅读器右上角菜单新增「重新导入」与「分享」：重新导入会先读取 Publication 名称和 ID，只有同一出版物才允许继续；名称不同但 ID 一致会提示确认。重新导入后笔记、标签、划线、书签和阅读历史保留。

## 1.0.0（2026-11-26）
- **稳定基线**：把当前阅读器与界面改动收束为 1.0.0；后续 2.0.0 将评估 SQLite 源存储重构。
- **统一阅读器界面**：题头只保留返回、两行标题（出版物名 + 当前章节/文章）和三个点菜单；目录、搜索、上一节/下一节、书签、笔记、语言版本、拼音、字号全部收纳到该菜单，移除底部操作栏。
- 每个栏目的当前文章、返回历史和精确段落位置持久化到本机数据库；重新打开 HTML 或导入出版物后继续原栏目、原段落。
- 相关链接浮窗以链接名称为题头，点击即可直达目标文章段落并计入当前栏目返回历史；浮窗内的警告置于最上层并带关闭按钮，关闭警告不影响主浮窗。
- 段落/经文信息面板显示脚注正文，以及串珠/相关经文的章节名和正文；不再重复列出「整节经文 相关经文」区块；外部链接提示离线不可用。
- 笔记边栏标记改为铅笔符号；点中经文/段落使用更明显的蓝色整块高亮；点击已上色文字时按整行合并为一个圆角边框。
- 高亮颜色按钮改为四个同尺寸、不透明圆片从左到右层叠，黄色在最前并完整露出，绿、蓝、红依次在右侧露出弧形；点开显示四个大圆点；信息、笔记、复制图标统一为更饱满的 1:1 比例。每日经文分页文案为前一日/后一日。
- 每日经文、多媒体图书馆和聚会阅读器不再显示底部操作栏。
- 出版物里的「你会怎么回答？」等回答框默认只占一行高度，输入变多时自动向下长高。

## 0.14.0（2026-11-24）
- **界面一致性改版**：统一 9 档字号、4 档圆角、2 种阴影与语义色 token；按钮、图标按钮、菜单项和确认框共用同一套组件规则。
- 界面图标统一为一套线性 SVG；分类图标不再使用 emoji；书签使用同一星形图标的空心/实心状态。
- 顶部「更多」菜单收敛为 4 个顶层项；备份与恢复、设置与诊断进入二级菜单；新增「使用说明」入口。
- 高亮颜色收进一个颜色按钮的浮层；恢复「本章笔记」入口；上一节/下一节按位置禁用，并支持左右方向键翻页。
- 浏览器原生 `confirm()` 改为可翻译的应用内确认对话框；补齐英语、日语、韩语界面文案。
- 无障碍：统一焦点环、Escape 关闭浮层、弹窗焦点管理、44px 触控目标、减少动效支持；界面允许缩放。

## 0.13.0（2026-11-24）
- **基线版本**：本仓库以 0.13.0 作为初始版本，上游更早历史折叠；本次文档分层重构不升版本。开发规则见 [AGENTS.md](AGENTS.md)。
- 圣经、出版物全文搜索；最近搜索与“返回结果”。
- 补齐中英双语开源文档：README、安装、使用、架构、插件、备份格式、测试、发布与开发计划。
- 新增 MIT 许可证、贡献指南、安全策略、行为准则与第三方声明。

## 0.12.0
- 圣经串珠、经文信息、单节复制与经文笔记。

## 0.11.0
- 可收起笔记编辑器、撤销/重做、栏目位置恢复。

## 0.10.0
- 稳定分类 ID、自定义分类与分类管理。

## 0.9.0
- 界面语言与内容语言分离、语言版本切换、跨语言笔记。

## 0.8.0
- 个人研读栏目、标签、高亮笔记、稳定 ID 与流式备份恢复。

## 0.7.0
- 多语言界面、拼音、滑动翻页与聚会周切换。

## 0.6.0
- 五栏目导航、首页每日经文与圣经分步浏览。

## 0.5.0
- 拆分存储、解析容错、诊断与自动测试。

## 0.4.0（2026-11-16）
- 增加独立的圣经、出版物、每日经文、聚会、更多栏目首页。
- 增加桌面端三栏阅读工作区：左侧主导航、中间目录、右侧正文；移动端保留全屏阅读。
- 增加圣经、杂志、书籍、聚会资料、每日经文等阅读样式模板。
- 更多页面集中管理导入、备份、最近阅读、书签和个人笔记。
- 解析并保存 JWPUB 中的 ParagraphCommentary / VerseCommentary 数据；对 jwpub://c/ 链接执行本地匹配，匹配不到时给出明确原因。
- 保持 IndexedDB 数据库名称和现有 store 不变，增加持久化存储申请（浏览器支持时）。

## 0.3.0（2026-11-16）
- 模块化源码与 Windows 一键构建。
- 批量导入、原始 SQLite 保存、出版物删除、文件名显示。
- 图片资源缓存与多种资源引用解析。
- 注音开关、阅读历史、滚动位置记录。
- v2 完整二进制备份与 v1 兼容恢复。

说明：Sitecase 跨项目 IndexedDB 持久性、复杂 JWPUB 内部链接变体及真机图片布局仍需目标设备验证。

---

## English summary

The current version is defined by `project.json`: **2.9.0**. Entries for 0.5–0.13 were reconstructed from the in-app `APP_UPDATE_NOTES`.

- **2.9.0** — Reading & storage settings now opens as a dialog with grouped, aligned rows instead of a page of unequal buttons; closing it returns to the page you were on and restores the menu level it was opened from, without highlighting Personal Study. The Settings & diagnostics entry is renamed About with an info icon. Help is split into short titled sections, and the home header hides the encryption warning when nothing is waiting to be encrypted.
- **2.8.0** — the library keeps its category cards and filters by category, language and favourites inside search; Bible Contents opens on the current book first; meeting dates follow each publication's own wording; link previews keep the original box, heading and typography. The reader gains a permanent Contents button, a return-to-source button, and header/bottom-bar overlays that never shift the text; the app lock gains a numeric keypad; diagnostics opens as a closable dialog; panels freeze the page behind them; menu icons survive an interface-language refresh.

- **2.7.0** — immersive reading on phones: scrolling down hides the reader header and the bottom tab bar so the text fills the screen; scrolling back up restores them, and the current line stays in place when the chrome moves.
- **2.7.0** — dialogs (import, confirm, app lock, share) are now sized to the visual viewport, so the keyboard, Safari's toolbars and the notch/home indicator no longer cover half the box or its buttons; long content scrolls inside the box with the action row kept visible, and anchored menus are clamped to the visible area.
- **2.7.0** — tiered caches: the Bible section reads only a compact index (book names and chapter numbers) instead of the whole text; decoded articles/chapters use a byte-budgeted 2Q cache (frequency + recency, 32MB on phones, 64MB on desktop) instead of a fixed chapter count; small brochures/magazines (up to about 6MB of body text) are cached as a whole while large source-first books cache one article/chapter at a time. Diagnostics shows hits, misses, evictions and bytes, and the body cache is cleared on lock or page close. Older Bible imports build and store the compact index once.
- **2.6.0** — performance timing in Diagnostics: tab switches, opening a publication, rendering an article, decrypting text, reading from the original package, loading media, applying annotations and each import stage record how long they take, sorted slowest first. "Reset timings" then reproduce the slow action once and reopen Diagnostics to see which step is slow. Only step names and milliseconds are stored — no text, titles or file names — and reading/import/storage behaviour is unchanged. Also caches the decrypted book list after unlocking so tab switches stop re-reading every publication. The reader source is split by responsibility (core, publication layout, image viewer, document rendering, annotations/search, link routing) with the concatenation order unchanged, and unused functions are removed. Opening a Bible chapter no longer reads the whole `BibleVerse` table into memory: rows are fetched by id (likewise `Document`/`Extract`), and the previous source database is closed before a new package opens. Uncaught errors and page navigation type/count are logged in recent events. App-lock diagnostics now show whether each stored package is encrypted, and each library card carries an Encrypted / Not encrypted / Legacy / Missing / No package badge; a package is never stored as plaintext while the lock is on, and app-lock settings can encrypt existing plaintext packages in place without re-importing.
- **2.5.0** — the import file picker gains a Select all action for every file, alongside the existing Select all new.
- **2.4.0** — stability and storage maintenance: reopen a closed IndexedDB connection, keep sections usable when one record is damaged, stop the app-lock prompt and long import dialogs from blocking the first screen, accept the same issued JWPUB on re-import, show import decisions above the progress dialog, and add a cleanup action for old generations/orphaned packages plus automatic cleanup after imports.
- **2.3.0** — publication layout layer: boxes, the end-of-article review box, study questions, indents, songs, footnote groups, floating pictures and Research Guide collapsible entries get their own background, border, heading and spacing. `du-*` design classes (spacing, font size/weight, colour, background, border, width, float, alignment) are resolved on demand and cached, restoring the Watchtower/Meeting Workbook section colours and source lines. A publication's own `<style>` is now scoped with `@scope` to its own article/panel instead of reaching the whole app. The look uses this app's blue-green/paper theme, and existing books need no re-import.
- **2.2.0** — full-screen image viewer: tap an image in an article to open it; the overlay re-fits after device rotation and supports pinch zoom, drag panning, double-tap zoom, wheel zoom and zoom/fit buttons. Captions come from the image's alt text or figure caption, images wrapped in working internal links keep their link behaviour, and small icons are ignored.
- **2.1.0** — optional app lock with PBKDF2/AES-GCM password protection, a one-time recovery code, background auto-lock, encrypted source packages, user-data fields and portable `.olvault` backups. Books without an encryptable original package stay readable in plaintext, are listed behind a warning badge, and are encrypted once re-imported. Encryption is resumable after an interruption; changing the password or recovery code requires the current password.
- **2.0.1** — security hardening for rich titles and highlight colours, a restrictive network CSP, source-package-first restore ordering, build checks via `npm test`, and removal of the extra `title` from file sharing.
- **2.0.0** — optional exact original-package retention with byte-identical JWPUB sharing and identity-checked re-import; source-first reading from the original SQLite for articles, Bible text/ranges/search, daily text, extracts, commentaries and images; scoped and grouped search; backup v2 including original packages, system state and localStorage; reader menu icons, swipe chapter icons and reordered actions.
- **1.0.0** — stable baseline for the current reader and UI work. Unified reader header (back, two-line publication/chapter title, three-dot menu) with table of contents, search, paging, bookmark, notes, language version, pronunciation and font size inside the menu; per-tab article, back history and exact paragraph position persisted across reloads and imports; navigable link-preview titles that open the target paragraph and join the tab history; warnings above link popovers with their own close button; footnotes and cross-references with resolved text in paragraph/verse info; pencil note markers; clear blue block highlight for the active verse/paragraph and one merged outline per highlighted line; a four-disc colour button with yellow front and green, blue and pink arcs layered behind it, opening four large colour discs; fuller 1:1 information, note and copy icons; previous/next-day labels for the daily text. Answer fields in publications are one line tall by default and grow as more text is typed.
- **0.14.0** — UI consistency pass: shared type/radius/shadow/semantic-colour tokens; one linear SVG icon set; four-item More menu with nested backup and settings views; in-app help; one highlight-colour control; restored chapter-notes entry; pager states and arrow-key paging; in-app translatable confirmations; focus management, Escape handling, 44px touch targets and reduced-motion support.
- **0.13.0** — baseline version (earlier upstream history collapsed; this docs restructure does not bump it; see [AGENTS.md](AGENTS.md)); full-text search for Bible/publications, recent searches, return-to-results; bilingual open-source documentation split into user/dev trees; MIT licence, contributing guide, security policy, code of conduct and third-party notices.
- **0.12.0** — Bible concordance, verse info, single-verse copy and verse notes.
- **0.11.0** — collapsible note editor, undo/redo and section scroll restoration.
- **0.10.0** — stable category IDs, custom categories and category management.
- **0.9.0** — separated UI/content languages, language-version switching and cross-language notes.
- **0.8.0** — personal study section, tags, highlights, stable IDs and streaming backup/restore.
- **0.7.0** — multilingual UI, pronunciation, swipe page turning and meeting-week switching.
- **0.6.0** — five-section navigation, home daily text and stepwise Bible browsing.
- **0.5.0** — split storage, parser tolerance, diagnostics and automated checks.
- **0.4.0** — desktop three-pane reading, reading templates and commentary support.
- **0.3.0** — modular sources, batch import, reading history and backups.

