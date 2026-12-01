# AGENTS.md — 本仓库开发规则（唯一规则源）

所有会话、agent 和贡献者在动手前必须先读本文件。若与其他文档冲突，**以本文件为准**。

> English summary follows the Chinese rules.

## 1. 基线

- 初始基线版本：**0.13.0**；上游 0.13 之前的历史视为折叠，不再追溯。当前版本以 `project.json` 的 `appVersion` 为准。
- 文档分层重构属于 0.13 基线的一部分；从 0.14 起按第 4 节规则升版本并重建产物。

## 2. 分支规则

| 分支 | 角色 |
|---|---|
| `develop` | 日常开发流。所有功能、修复、文档改动先提交到这里 |
| `master` | 发布流。由用户定期按需从 `develop` push/merge；agent 不直接 push `master` |
| `main` | 通过 API 导入快照时留下的上游历史引用，仅作参考；不再从它切分支 |

- 功能分支从 `develop` 切出，完成后合回 `develop`。
- 禁止 force push 到任何共享分支。
- 本地 `git commit` 不需要网络；仓库设为私有后只有远端操作需要凭证。

## 3. 文档受众规则

| 目录 | 受众 | 内容 |
|---|---|---|
| `docs/user/` | 普通用户 | 安装到设备、使用、移动端、FAQ。不出现 IndexedDB、IIFE、sanitizer、构建占位符等术语 |
| `docs/dev/` | 开发者/维护者 | 构建、架构、插件、备份格式、测试、发布、开发计划、规则 |
| `docs/en/user/` / `docs/en/dev/` | 英文读者 | 与中文目录一一对应 |

新增或修改文档时：

1. 先判断受众，放进对应目录；
2. 中英双语同步；
3. 更新 README 的两张文档表；
4. 跑本地 Markdown 链接校验，确保 0 失效；
5. 每次新增或改变用户可见行为，必须同步更新 `CHANGELOG.md`、对应的用户/开发文档及英文镜像，不能只改代码；`CHANGELOG.md` 只写升级要点，细则按第 4 节处理。

`README_使用说明.md`、`验证记录.md`、`rollback/README_回滚说明.md` 是历史文档，只保留指针，不作为规则来源。

## 4. 版本规则

先判断改动的实际影响，再决定升哪一位；一组改动只升一次，不因为中途又加了一点东西而连续升版。

| 影响 | 版本动作 | 判断标准 | 例子 |
|---|---|---|---|
| 破坏性变更 | 升 major：`x.0.0` | 旧数据、旧备份、旧插件或旧调用方式不能继续用 | 备份格式 v2、模块 API 改变 |
| 有分量的能力或架构变化 | 升 minor：`0.x.0` | 用户能感知的新能力，或交互、存储、缓存、导入流程发生改变，值得在更新提示里说一句 | 分层缓存、沉浸阅读、应用锁、搜索 |
| 非破坏性维护 | 升 patch：`0.x.y` | 用户不会称为“新功能”：文档、构建、内部重构、依赖台账、小幅视觉统一 | 文档重构、构建加固 |
| 纯 bug 修复 | **不升版本** | 行为回到预期即可 | 修 XSS、修导入失败、修错字 |

判断“分量”看三件事：用户是否感知、是否改变日常操作、是否动到数据/存储/兼容性。三条都不沾的，不升版本。

例外：用户可以指定产品里程碑使用 major 号（如 `3.0.0` 笔记兼容、`4.0.0` 音视频）。即使没有破坏性变更，也按用户决定执行，并在 `CHANGELOG.md` 说明这是产品节点而不是兼容性破坏。

版本信息（`CHANGELOG.md` 与应用内更新提示）只写用户升级前需要知道的：

- 新能力、交互变化、隐私/安全、兼容性或数据迁移、明显性能变化；
- 一次版本按主题合并成几条，用用户语言，不写文件名、函数名、模块拆分、计时埋点等实现细节；
- 内部重构、纯修复、构建/文档改动只写在提交信息或开发文档里，不占版本信息。

版本号唯一源头是 `project.json` 的 `appVersion`。升版时必须同步：

1. `project.json`
2. `src/modules/00-core-db.js` 的版本常量
3. `CHANGELOG.md`
4. `README.md` / `README.en.md`
5. HTML meta 由构建注入，不手改产物

如果只是 bug 修复，仍然提交到 `develop`，但不改任何版本号，也不重建发布产物。

## 5. 扩展点命名

- 用户自定义语言 JSON 正式称为 **用户语言包（插件 v0 / 数据型扩展）**。
- 它只能替换界面语言字符串；不能注册代码、钩子、权限，不能访问出版物数据。
- 当前**没有代码插件系统**。不要把它描述成完整插件 API。
- 用户文档写“怎么用”，开发者文档写 `registerLanguagePack()` 与持久化 key。

## 6. 安全规则

- 大存储（`sources`、`bookDocs`、`bookAssets`、`bookAux`、`bookMeta`）禁止 `getAll()`：只能 `getAllKeys()` + 单条 `get()` 或游标顺序处理，且不要保留 Blob。用户数据（笔记/划线/历史）优先走索引或会话缓存，并在写入后失效。

- 不提交真实 JWPUB 样本、个人备份、Token 或密钥。
- 发现漏洞走 `SECURITY.md`，不要在公开 issue 放可利用细节。
- 导入的 JWPUB 是不可信输入；修改清洗/解析/恢复逻辑必须补验证。
- 应用不发起业务网络请求；新改动不得引入外部脚本、遥测或服务端依赖。

## 7. 提交约定

- 格式：`type: 简短描述`，例如 `fix: sanitize rich titles before innerHTML`。
- 一次提交只做一件事。
- 提交信息用中文或英文均可，但要说清“为什么”。
- 当前工作成果先提交到 `develop`；是否发布由用户决定。

## 8. 会话连续性

如果新 session 被创建（换方向、旧 session 删除等）：

1. 先读本文件；
2. 再读 `README.md` 与 `docs/dev/DEVELOPMENT_RULES.md`；
3. 不要重新询问本文件已回答的版本、分支、文档归属规则；
4. 只就本文件未覆盖、且会改变实现方向的问题提问。

---

## English summary

- Initial baseline is **0.13.0**; the current version is `appVersion` in `project.json`.
- `develop` is the development stream; `master` is published periodically by the user; `main` is only an upstream reference.
- User docs live in `docs/user/`; developer docs in `docs/dev/`; both have English mirrors. Every user-visible change must update `CHANGELOG.md` and the relevant docs in both languages.
- Version rules: judge impact before bumping — major for breaking changes, minor for a capability or architecture change users can notice, patch for non-breaking maintenance, **no bump for pure bug fixes**. Bump once per group of changes. Version notes only carry what users need before upgrading (new capabilities, interaction/security/compatibility/performance changes), grouped by theme; refactors, pure fixes and build/docs work belong in commit messages. `project.json` → version constant → CHANGELOG → READMEs must stay in sync. **Exception:** the user may assign a product milestone a major number (e.g. `3.0.0` notes compatibility, `4.0.0` audio/video) even when nothing breaks; follow that decision and note in `CHANGELOG.md` that it is a product milestone, not a compatibility break.
- Language JSON is **user language pack (plugin v0)** — a data-only extension, not a code plugin API.
- Never commit personal JWPUB samples/backups or secrets. Report vulnerabilities privately per `SECURITY.md`.
- Commit to `develop`; never force-push; agents do not push `master`.
