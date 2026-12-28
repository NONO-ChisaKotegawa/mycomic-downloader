# MyComic 下载器（Windows 桌面版）

MyComic 下载器是一款 Windows 漫画下载与离线导出工具：抓取作品信息与章节图片，按自定义目录顺序和命名模板下载，并可一次导出 EPUB、CBZ、PDF。**软件默认使用 [mycomic.com](https://mycomic.com)（MYCOMIC - 我的漫畫）作为下载来源**；您也可以粘贴其他受支持漫画网站的链接，程序会按域名自动识别站点并解析；对于未内置的任意公开漫画网站，还可以使用通用解析或「嗅探阅读」兜底。

设计上参考了 [Kyosee/VeneraX](https://github.com/Kyosee/VeneraX) 的「作品 → 章节 → 页面」管理思路。本项目是独立的 Electron 桌面下载器，并非 VeneraX 插件或源码移植。

## 软件介绍

- **默认站点**：mycomic.com。启动后即可在「排行榜」「搜索漫画」中浏览，或直接粘贴 mycomic 链接解析下载。
- **多站点解析**：内置漫画1234网、漫画狗、拷贝漫画、禁漫天堂四个站点适配器。在左侧「解析」输入框粘贴这些站点的作品、章节、排行或搜索链接，程序会自动路由到对应站点并复用同一套下载与导出流程。
- **左侧解析与固定页面**：解析输入框固定在左侧栏；解析出页面后点击「📌 固定页面」可把当前作品详情、排行榜或搜索/列表结果固定到左侧「已固定页面」列表，随时点击重新打开，点「✕」取消固定；固定项保存在本机浏览器存储中，重启软件后仍保留。
- **任意站点兜底**：粘贴未内置站点的任意公开漫画链接时，自动使用「通用解析」判断作品页/章节页并提取章节与图片；识别不了时可用「嗅探阅读」内置浏览器打开网页，手动或沿「下一章」自动连续保存章节。
- **声明式规则包**：用 JSON 选择器规则精确描述某个站点的标题、封面、章节列表与图片；命中域名的规则优先于通用启发式，支持导入本地规则文件与从远程规则包更新，规则失配时自动回退通用解析。
- **发现与解析**：周/月/总排行榜、关键词搜索、链接解析；作品详情展示作者、状态、年份、标签、评分与简介。
- **下载**：章节按站点分组展示（單話 / 單行本 / 番外篇…），「暫缺」章节自动禁用；支持正序、倒序与手动拖拽排序，章节目录模板与图片命名模板可自由组合并实时预览路径；支持断点续传、失败重试、第二轮自动補頁，并发 2/3/4/6/8 页可选。
- **导出**：EPUB（整本合一，带章节与页级目录）、CBZ（每章一个，含 ComicInfo.xml）、PDF（整本合一，含章节与页级书签）。
- **下载管理**：独立的「下载管理」页面，含当前任务进度与取消、已下载作品库（封面、章节/页数、缺页统计、筛选、打开目录、补缺页、导出）、最近 30 条下载记录。

## 操作方法（快速上手）

1. **设置**：打开左侧「设置」，按需填写代理地址（直连可留空），选择默认下载目录与导出目录，然后点击「测试连接」。
2. **浏览或输入**：默认可用 mycomic 的「排行榜」「搜索漫画」浏览作品；要下载其他站点，直接进入下一步粘贴链接。
3. **解析链接**：在左侧「解析」输入框粘贴作品、章节、排行或搜索链接，点击「解析」。支持以下输入：
   - mycomic：`https://mycomic.com/comics/{id}`（或纯数字 ID）、`/chapters/{id}`、`/rank?...`、`/comics?...`；
   - 漫画1234网：`https://reader.hqread.cc/comic/{id}.html`、章节链接、`/custom/top`、`/search?key=关键词`；
   - 漫画狗：`https://dogemanga.com/m/{id}`、`/p/{id}`、`/?q=关键词`、`/?s=1`；
   - 拷贝漫画：`https://copy4000.com/comic/{slug}`、章节链接、`/search?q=关键词`；
   - 禁漫天堂：`https://18comic.vip/album/{id}`、`https://18comic.vip/photo/{id}`、纯数字车号；
   - 其他任意 http(s) 链接：自动进入通用解析（启发式识别作品页/章节页）；识别失败时界面会提示改用「嗅探阅读」。
4. **选择章节与目录**：在作品详情页勾选要下载的章节，按需切换章节顺序（正序、倒序、手动拖拽）并调整目录模板与图片命名模板，右侧会实时显示路径预览。
5. **开始下载**：点击「下載選中章節」。下载期间可切换到「下载管理」查看进度或取消；重复下载会跳过已有页面，只补缺页。
6. **导出**：在详情页右侧导出面板，或「下载管理 → 已下载作品 → 导出…」中多选 EPUB / CBZ / PDF，选择导出目录后一次导出。

### mycomic 首次验证

- mycomic.com 启用 Cloudflare 托管挑战，程序会通过本机 Chrome/Edge 完成验证；必要时会弹出真实浏览器窗口，请手动勾选 Turnstile 复选框。验证通过后提示「连接成功：读取排行榜 50 部作品」。
- `cf_clearance` 等 Cookie 保存在用户数据目录的 `browser-profile/` 中，后续通常无需再次验证；请勿删除该目录。

## 下载安装 / Downloads

手动安装或更新请从下表选择完整安装包。安装版与便携版功能一致。

| 平台 / Platform | 安装包 / Package | 其他版本 / Alternatives |
|---|---|---|
| Windows（x64） | 安装版 / Installer：`MyComic-Downloader-1.5.0-Setup.exe` | 便携版 / Portable ZIP：`MyComic-Downloader-1.5.0-Portable.zip` |

- 从本仓库 **Releases** 下载上述附件；当前仅提供 Windows 10/11 x64 版本。
- 安装版由 electron-builder 生成（NSIS，x64）：支持自选安装目录、创建桌面与开始菜单快捷方式、自带卸载程序；按当前用户安装，默认不要求管理员权限。
- 便携版：解压后直接运行文件夹内的 `MyComic Downloader.exe`，无需安装。
- 两个版本均未做代码签名，Windows SmartScreen 可能提示「已保护你的电脑」，选择「更多信息 → 仍要运行」即可。
- 运行要求：Windows 10/11 x64；本机已安装 **Google Chrome** 或 **Microsoft Edge**；如需代理请准备可用的 HTTP 代理地址。

## 支持站点

| 站点 | 适配器 ID | 支持链接示例 | 说明 |
|---|---|---|---|
| MYCOMIC 我的漫畫 | `mycomic` | `https://mycomic.com/comics/{id}`、`/chapters/{id}`、`/rank?...`、`/comics?q=...` | 原有站点，行为保持不变 |
| 漫画1234网 | `wmh1234` | `https://reader.hqread.cc/comic/16279.html`、`/comic/16279/4033513.html`、`/custom/top`、`/search?key=关键词` | `wmh1234.com` 与 `hqread.cc` 域名自动识别；SSR 页面，图片为带签名参数的 webp |
| 漫画狗 | `dogemanga` | `https://dogemanga.com/m/{id}`、`https://dogemanga.com/p/{id}`、`/?q=关键词`、`/?s=1` | SSR 页面；图片请求必须带站点 Referer；使用真实 Chrome 会话 |
| 拷贝漫画 | `copy4000` | `https://copy4000.com/comic/{slug}`、`/comic/{slug}/chapter/{uuid}`、`/search?q=关键词`、`/` | 作品详情的章节列表与阅读页图片由页面脚本加载/解密，适配器通过浏览器渲染页面并解密页面提供的图片清单 |
| 禁漫天堂 | `jmcomic` | `https://18comic.vip/album/{id}`、`https://18comic.vip/photo/{id}`、`https://18comic.vip/album/{id}/{slug}`、纯数字车号 | 页面经 Cloudflare 校验，使用真实浏览器会话；阅读页图片按 `aid` 与文件名分段乱序，下载落盘前自动还原为正常图片 |

- 新站点当前通过左侧「解析」输入框粘贴链接使用：作品/章节链接会打开详情并定位章节；排行榜或搜索链接会直接显示对应结果页。独立的站点下拉选择器留待后续版本。
- 未在上述列表中的站点链接不会被直接拒绝，而是交由通用解析处理；详见「任意站点：通用解析与嗅探阅读」。
- 另内置声明式规则包 **瓜子漫画**（`guazimanhua`，域名 `guazimanhua.com`，规则文件 `rules/guazimanhua.json`，同时包含在远程规则包 `rules/remote-pack.json` 中）：支持作品页与章节页，通过通用解析入口解析，来源名显示为「瓜子漫画」。
- 下载后的 `manga.json` 会记录 `comic.sourceId`、`comic.sourceName`、`comic.url`；补缺页与导出会按图片来源选择对应适配器的请求头。

## 任意站点：通用解析与嗅探阅读

### 1. 通用解析（粘贴任意链接自动尝试）

1. 直接把任意公开漫画站的作品页或章节页链接粘贴到左侧「解析」输入框，点击「解析」。
2. 程序用本机 Chrome/Edge 加载渲染后的页面，自动判断页面类型：
   - **作品页**：根据「第 N 话 / Chapter N」等链接文本与章节 URL 模式聚类出章节列表，提取 `og:title` / `h1` 标题、`og:image` 或封面图、作者与简介；
   - **章节页**：收集页面中的 `img` 图片（`src`、`data-src`、`data-original` 等懒加载属性与 `srcset`），过滤站点 logo、图标、头像、广告等噪声，按 DOM 顺序编号。直接粘贴章节页链接时，会以单章作品形式打开，可直接下载或导出。
3. 程序会记住本次遇到的作品域与图片域名（保存在用户数据目录 `generic-hosts.json`），后续下载、补缺页与导出按记录的站点来源附带 `Referer`。

限制：通用解析基于页面启发式判断，依赖 JavaScript 动态渲染、图片清单加密、Canvas/Blob 绘制或需登录的站点可能识别失败；此时请使用下方嗅探阅读。

### 2. 嗅探阅读（任意站点人工兜底）

1. 左侧导航进入「嗅探阅读」，输入任意漫画章节链接后点击「打开网页」，程序会弹出一个独立的内置浏览器窗口（与主界面分离的 `persist:sniff` 会话，使用设置中的代理）。
2. 在嗅探窗口中正常滚动阅读，程序会记录网络加载的图片；点击「检查当前页图片」可查看当前页识别到的图片数量与「下一章」链接。识别时会跳过广告容器/外链跳转图片、广告域名与广告路径、小图标和横条广告（如 728×90）；网络捕获的图片只在页面 DOM 无图时兜底，或只补充与页面同站的图片。
3. 确认「作品名 / 章节名」（留空则使用页面标题），点击「保存当前页为章节」：程序按当前下载目录与目录模板把图片下载到作品库，并写入 `manga.json`（来源记为 `generic:<域名>`），随后可在「下载管理」中查看、补缺页与导出 EPUB / CBZ / PDF。
4. 勾选「自动翻章（连续保存）」后点击保存：程序会沿页面中的「下一章」链接（`rel=next`、文本匹配或下一章样式）自动翻页并逐章保存，直到没有下一章、遇到已保存页面或点击「停止自动捕获」。同一时间只运行一个自动捕获任务。

### 3. 声明式规则包（站点选择器）

在「设置 → 站点规则包（声明式）」中可查看当前生效规则、导入 JSON 规则文件、删除用户规则、更新远程规则与打开规则目录。规则只包含选择器、属性、正则与开关，不执行任意脚本；命中域名的规则优先于通用启发式，规则解析失败（例如页面改版导致选择器失配）时自动回退通用解析与嗅探。

完整的规则编写步骤、字段说明、适用范围、导入方法、导入后验证与排错清单见独立文档 **[docs/rules-guide.md](docs/rules-guide.md)**；下面给出摘要与最小示例。

规则来源与优先级（高 → 低）：用户导入（用户数据目录 `rules/<id>.json`）> 远程更新（用户数据目录 `rules/remote-pack.json`）> 内置（安装目录 `rules/*.json`）。域名按后缀匹配（`example.com` 同时匹配 `m.example.com`），同一输入命中多个规则时域名更长者优先。

```json
{
  "id": "example-site",
  "name": "示例漫画站",
  "version": 1,
  "domains": ["example-manga.test"],
  "imageHosts": ["img.example-manga.test"],
  "referer": "https://example-manga.test/",
  "comic": {
    "urlPattern": "/comic/\\d+",
    "title": ["meta[property='og:title']@content", "h1"],
    "cover": ["meta[property='og:image']@content"],
    "author": [".author"],
    "chapters": {
      "selector": ".chapter-list a",
      "title": "@text",
      "url": "@href",
      "filter": { "urlRegex": "/chapter/\\d+", "textRegex": "第\\s*\\d+\\s*话" }
    }
  },
  "chapter": {
    "urlPattern": "/comic/\\d+/chapter/\\d+",
    "title": [".chapter-title", "h1"],
    "comicTitle": [".comic-title"],
    "images": {
      "selector": ".reader img",
      "url": ["@data-original", "@data-src", "@src"],
      "excludeUrlRegex": "logo|avatar|banner|ads"
    }
  }
}
```

| 字段 | 说明 |
|---|---|
| `id` / `name` / `domains` | 规则唯一标识（字母数字与 `. _ -`）、显示名、匹配域名数组（必填） |
| `imageHosts` / `referer` | 可选：允许下载的图片域名、图片请求 Referer（默认取页面 origin） |
| `comic` | 作品页规则：`urlPattern`、`title`、`cover`、`author`、`description`、`status`、`tags`、`chapters` |
| `comic.chapters` | `selector` 选章节链接；`title`/`url` 可用 `@text`、`@属性` 或 `{ "attr": "href" }`；`filter.urlRegex`/`filter.textRegex` 过滤；`group`、`reverse`、`unavailableTextRegex` 可选 |
| `chapter` | 章节页规则：`urlPattern`、`title`、`comicTitle`、`images` |
| `chapter.images` | `selector`（默认 `img`）；`url` 按顺序尝试的属性列表（`@src`、`@data-src`、`@srcset` 等）；`urlRegex` / `excludeUrlRegex` / `minWidth` / `minHeight`；`useDefaultFilters: false` 可关闭默认噪图过滤 |
| 选择器表达式 | 字段可用字符串 `选择器@属性`（`@text` 取文本、`@content` 取属性值），或 `{ "selector": "...", "attr": "...", "regex": "..." }`；数组按顺序取第一个非空结果 |

内置规则示例：`rules/guazimanhua.json`（瓜子漫画）；完整字段模板见 `rules/templates/example.rule.json`（模板目录不会自动加载）。远程规则包地址默认为 `https://raw.githubusercontent.com/NONO-ChisaKotegawa/mycomic-downloader/main/rules/remote-pack.json`，可在设置中修改；远程包格式为 `{ "version": 1, "updatedAt": "...", "rules": [ ... ] }`，更新时只保留通过校验的规则并记录无效项。当前规则包只覆盖作品页详情与章节图片，不包含排行榜/搜索/列表页规则。

**适用范围**：适合公开可访问、浏览器渲染后 DOM 中能选到章节链接与静态图片地址的站点（支持 `src`、`data-src`、`data-original`、`srcset` 等属性）。规则包不执行脚本，无法处理图片清单加密、分段乱序、Canvas/DRM、登录付费、iframe/Shadow DOM 内内容，以及已被内置专用适配器占用域名的站点（mycomic、漫画1234网、漫画狗、拷贝漫画、禁漫天堂）。

**导入与导入后验证（摘要）**：设置页「站点规则包（声明式）」→「导入规则文件…」选择 JSON（或把文件放入用户数据目录 `rules/` 后点「重新加载」）；有效规则显示为来源「用户」，错误项以红色列出。导入后粘贴目标站点作品/章节链接解析，运行日志出现 `[通用解析] 命中规则 <id>`、详情页来源名显示规则 `name` 即表示规则生效；若未命中，按 [docs/rules-guide.md](docs/rules-guide.md) 的排错表检查域名、`urlPattern`、选择器、过滤正则与缓存刷新。

## 使用说明

### 1. 发现与解析

- **排行榜**：周榜、月榜、总榜（按浏览量），对应站点 `/rank?sort=-week/-month/-views`。
- **搜索漫画**：关键词搜索（`/comics?q=`），带分页与封面。
- **左侧「解析」输入框**支持：
  - 作品链接 `https://mycomic.com/comics/{id}` 或纯数字 ID；
  - 章节链接 `https://mycomic.com/chapters/{id}`（自动定位到所属作品并只勾选该章；若该章站点标注「暫缺」会提示不可下载）；
  - 排行榜链接 `/rank?...`、列表/搜索链接 `/comics?...`；
  - 直接输入关键词（按搜索处理）。

### 2. 自定义目录顺序

1. **章节顺序**（决定下载顺序、目录编号、EPUB 目录顺序与 PDF 页面/书签顺序）
   - `正序（由旧到新）`：分组保持站点分组顺序，组内按站点顺序反转。
   - `倒序（由新到旧，站点顺序）`：与站点列表一致（最新在前）。
   - `手动排序`：每行可拖拽，也可用 `▲ ▼` 按钮上移/下移；切换到手动模式时以当前显示顺序为初始顺序。
2. **目录层级与命名模板**
   - 章节目录模板默认 `{comic}/{chapterIndex:3} - {chapter}`，支持任意层级与顺序，例如 `{chapter}/{comic}`、`{comic}/{chapterIndex:2}. {chapter}`。
   - 图片名称模板默认 `{pageIndex:3}`（扩展名自动追加；模板里显式写 `{ext}` 时不重复追加）。
   - 右侧「路径预览」实时显示第 1 个选中章节对应的完整路径。

| 变量 | 含义 |
|---|---|
| `{comic}` | 作品名 |
| `{source}` | 来源站点显示名称（如「漫画狗」） |
| `{sourceId}` | 来源站点标识（mycomic / wmh1234 / dogemanga / copy4000） |
| `{author}` | 作者 |
| `{year}` | 年份 |
| `{chapter}` | 章节名 |
| `{chapterId}` | 章节 ID |
| `{chapterIndex}` | 章节在作品完整章节目录中的真实序号（从 1 开始，按正序计算；跨批次下载时编号连续，如第 172 话输出 172；缺少全局序号时退回本次下载顺序） |
| `{chapterTotal}` | 本次选中的章节总数 |
| `{group}` | 章节分组名（單話 / 單行本 / 番外篇等） |
| `{pageIndex}` / `{page}` | 章节内页码（从 1 开始） |
| `{ext}` | 图片扩展名（jpg / png / webp…） |

示例：`{source}/{comic}/{chapterIndex:3} - {chapter}` 会按来源分目录。补零写法：`{chapterIndex:3}` → `001`，`{pageIndex:4}` → `0001`。模板中的 Windows 非法字符会替换为 `_`，`..` 等路径穿越片段会被丢弃。分批下载时，目录编号按作品章节真实顺序延续（例如先下第 1–18 话得到 `001 - 第01话`…`018 - 第18话`，再下第 172 话起得到 `172 - 第172话`…）；旧版本已生成的错位目录会在下次下载该作品时自动重命名，并同步更新 `manga.json`。

### 3. 下载

- 并发页数可选 2/3/4/6/8（默认 4）；并发越高越容易触发图床瞬时限流。
- **断点续传**：目标位置已有非空文件会跳过，重复下载只补缺失页面。
- **两轮重试**：第一轮并发下载中失败的页面，单页最多重试 3 次（403/429 退避 1.8s / 3.6s / 5.4s）；若一轮结束后仍有失败页，自动进入第二轮「補頁」——等待 1.2 秒后按顺序逐页再重试（每页最多再试 2 次，页间隔 300ms），成功后日志显示「補頁重試」并计入完成页数。
- **缺页不阻塞整章**：第二轮后仍失败的页面记入缺页，继续下载其余页；章节状态显示「完成 27/28 頁（缺 1 頁）」。`manga.json` 保留 `missingPages` 与 `missingDetail`（页码、文件名、URL、错误信息）。
- **補頁操作**：对已下载过的章节再次点击「下載選中章節」（保持相同勾选与目录模板），已存在页面自动跳过，只重新下载缺失/失败页。
- 取消：下载中可点「取消」，当前页面完成后停止。

### 4. 导出

导出面板位于详情页右侧，可多选格式后一次导出（导出目录可单独设置）：

| 格式 | 形态 | 说明 |
|---|---|---|
| **EPUB**（默认勾选） | 整本合一 `{作品名}.epub` | EPUB 3 固定版式（`rendition:layout=pre-paginated`），一页一个 XHTML；含封面页、`nav.xhtml` 导航目录与 `toc.ncx`；目录按下载顺序写入章节，总页数 ≤ 2500 时每章下再嵌套每一页的页级目录；繁体中文 `zh-Hant`、从右往左翻页 `rtl`；写入标题、作者、简介、标签、来源、稳定 UUID 标识符、`dcterms:modified` 等元数据；`mimetype` 为首个且不压缩条目。 |
| **CBZ** | 每章一个 `{作品名} - {序号} {章节名}.cbz` | 图片按页序命名 `001.jpg…`，附 `ComicInfo.xml`（Series / Title / Number / Count / Writer / Summary / PageCount / LanguageISO / Manga=YesAndRightToLeft / Source）。 |
| **PDF** | 整本合一 `{作品名}.pdf` | 页面顺序与下载顺序一致；页面尺寸取图片像素宽高（上限 4000）；JPG/PNG 直接嵌入，其它格式自动转 JPEG；写入标题/作者/主题/关键词等元数据；写入章节目录书签（按下载顺序，标题格式同 EPUB）；总页数 ≤ 2500 时每章下再写入页级书签，并设置打开时显示书签栏。 |

说明：缺失页在三种格式中都会被跳过，后续页面顺序不变；重复导出会覆盖同名文件。

### 5. 下载管理

左侧导航点击「📥 下载管理」进入，页面分三块：

| 区块 | 功能 |
|---|---|
| **当前任务** | 下载进行时显示作品名、已完成章节 / 总章节、当前阶段（第几章、第几页、补页重试等）、进度条与输出目录，并提供「取消下载」按钮；没有任务时显示提示。下载期间可切换到其他页面浏览，左侧「下载管理」旁会显示「下载中」角标。 |
| **已下载作品** | 启动或刷新时扫描当前下载目录下含 `manga.json` 且有已下载章节的作品，显示封面（按需加载并缓存）、标题、作者、已下载章节数、已下载页数 / 预期页数、是否缺页与更新时间；支持按作品名或作者筛选。每部作品可执行：**打开目录**、**查看详情**（跳回作品详情页）、**导出…**（弹窗内多选 EPUB/CBZ/PDF、选择导出目录并查看逐格式进度与结果、打开输出位置）、**补缺页**（仅缺页时出现，只重新下载缺失页并更新 `manga.json`）。 |
| **下载记录** | 展示最近 30 条任务摘要：状态（已完成 / 部分失败 / 失败 / 已取消）、起止时间、完成章节数、本次下载页数、跳过页数与错误信息；可打开对应作品目录、删除单条记录或清空全部记录。记录保存在用户数据目录 `download-tasks.json`，删除记录不影响磁盘上的作品文件。 |

说明：下载管理中的「补缺页」与详情页重复下载使用相同的两轮重试逻辑；图床持续返回 `403 UserDisable` 的页面不会被写盘，仍保留在缺页统计中。同一时间只运行一个下载任务，导出进行中需等待完成后再关闭导出弹窗。

## 常见问题：为什么有页面显示「HTTP 403 (UserDisable)」？

日志里的 `HTTP 403 (UserDisable)` 来自图片 CDN（`biccam.com`），不是 Cloudflare 验证失败，也不是整章下载失败。按实测可分为两类：

| 类型 | 现象 | 处理 |
|---|---|---|
| **瞬时限流 403** | 同一 URL 当时失败，稍后或降低请求速度后可以正常返回图片 | 程序第二轮「補頁」自动重试恢复 |
| **图床对象级禁用 403** | 同一 URL 无论直连/代理、换 Referer（根路径或章节页）、带浏览器 Cookie、用真实浏览器上下文请求，都固定返回 `403 <Code>UserDisable</Code>` | 客户端无法绕过，属站点图床对特定图片对象的禁用；程序继续下载其余页并记为缺页，不影响整章完成与导出 |

实测案例：某部 22 卷、共 3883 页的作品缺 36 页，事后逐页复测 **16 页**可重新下载成功（瞬时限流），**20 页**持续返回 `UserDisable`（第03/04/05/06/07/08/13/14/15/19/20/22 卷）。

处理建议：对仍有缺页的章节再次点击「下載選中章節」补齐瞬时缺页；补页后仍缺的页面即图床对象级禁用，可直接导出（缺页自动跳过）。把「同时下载」调到 3～4 页可减少瞬时限流概率。

## 从源码运行与构建

环境：Windows x64、Node.js ≥ 20、已安装 Chrome 或 Edge。

```bash
npm ci                 # 安装依赖（含 Electron、electron-builder、sharp 等）
npm start              # 开发模式启动；受限终端/虚拟机可加参数：npx electron . --no-sandbox --disable-gpu
npm test               # 运行 182 项自动化测试
npm run dist           # 生成 NSIS 安装包与便携 ZIP 到 release/（Setup.exe 与 Portable.zip）
npm run dist:dir       # 仅生成未压缩目录 release/win-unpacked/
npm run icon           # 由 build/icon.svg 重新生成 build/icon.png 与 build/icon.ico
```

- 国内网络构建时可先设置镜像与代理，例如：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`、`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`，并配置 `HTTPS_PROXY`。
- 构建脚本已显式带 `--publish never`：electron-builder 26 在 CI 中检测到标签构建时会自动尝试发布到 GitHub Release，缺少 `GH_TOKEN` 就会以 `GitHub Personal Access Token is not set` 报错；关闭自动发布后，由工作流里的 `softprops/action-gh-release` 使用 `GITHUB_TOKEN` 上传安装版与便携版。
- 应用图标与打包配置位于 `build/` 与 `electron-builder.yml`；本机实测生成 `MyComic-Downloader-1.3.0-Setup.exe`（约 128 MiB）与 `MyComic-Downloader-1.3.0-Portable.zip`（约 163 MiB），两者功能一致。
- 用户数据默认位置：`%APPDATA%\MyComic Downloader\`（`config.json` 与 `browser-profile/`）；可用环境变量 `MYCOMIC_USER_DATA` 指向其他目录。卸载默认保留该目录。

## 项目结构

```
mycomic-downloader/
├─ main.js                    Electron 主进程：窗口、IPC、任务记录、下载/导出调度、会话与图片缓存
├─ preload.js                 contextBridge 安全 API
├─ renderer/                  界面（原生 HTML/CSS/JS），含排行榜/搜索/详情/下载管理/设置五个视图
│  ├─ index.html  styles.css  app.js
├─ src/
│  ├─ browser/session.js      本机 Chrome/Edge 持久化启动、Cloudflare/Turnstile 处理、取渲染后 HTML
│  ├─ sniffer.js              嗅探浏览器（Electron BrowserWindow、网络图片捕获、保存章节、自动翻章）
│  ├─ sniffer-core.js         嗅探核心纯函数：图片候选合并过滤、下一章链接识别
│  ├─ sources/               站点适配器架构
│  │  ├─ contract.js          SourceAdapter 契约（元数据/方法/规范化数据结构）与校验
│  │  ├─ index.js             SourceRegistry：按 id / 域名 / 图片域名路由适配器，含通用解析回退
│  │  ├─ mycomic.js           mycomic 解析器 + MyComicAdapter
│  │  ├─ wmh1234.js           漫画1234网适配器（reader.hqread.cc / wmh1234.com）
│  │  ├─ dogemanga.js         漫画狗适配器（dogemanga.com）
│  │  ├─ copy4000.js          拷贝漫画适配器（copy4000.com，含阅读页图片清单 AES 解密）
│  │  ├─ generic.js           通用启发式适配器（任意站点页面分类、章节聚类、图片提取、域名记忆）
│  │  └─ jmcomic.js           禁漫天堂适配器（18comic.vip，含页面解析与图片分段解扰）
│  ├─ scraper/parse.js        兼容入口：转导出 src/sources/mycomic.js
│  ├─ service.js              站点无关门面：输入路由、能力检查、补充 sourceId
│  ├─ template.js             目录/文件名模板渲染与安全化、预览
│  ├─ downloader.js           带代理/Referer 的图片下载、两轮重试、断点续传、manga.json
│  ├─ library.js              已下载作品库扫描（scanLibrary）与缺页修复（repairBook）
│  ├─ exporter/               book.js / epub.js / cbz.js / pdf.js / index.js
│  └─ rules/                  声明式规则包
│     ├─ engine.js            规则校验、字段/章节/图片选择器求值、规则类型判定
│     └─ store.js             RuleStore：加载内置/远程/用户规则、导入/删除、远程更新
├─ rules/                     内置规则目录（remote-pack.json 远程清单；templates/example.rule.json 模板）
├─ docs/rules-guide.md        规则包编写、导入、适用范围、验证与排错指南
├─ build/                     图标源文件 icon.svg 与生成的 icon.png / icon.ico
├─ scripts/make-icon.js       图标生成脚本
├─ test/                      自动化测试 run-tests.js 与真实页面解析样本 fixtures/
├─ .github/workflows/build.yml  GitHub Actions：测试，打 tag 或手动触发时构建安装包
├─ electron-builder.yml       打包配置（NSIS 安装版与便携 ZIP）
├─ package.json / package-lock.json
├─ LICENSE（MIT） / README.md / .gitignore
```

### 多站点扩展接口

- 新增站点只需实现 `src/sources/contract.js` 定义的 `SourceAdapter`（`id`、`name`、`baseUrl`、`domains`、`imageHosts`、`capabilities`、`matches`、`resolve`、`rank`、`list`、`detail`、`chapter`、`imageRequest`、`isAllowedImageUrl`），并在 `src/sources/index.js` 的 `createDefaultRegistry` 中注册。
- `ComicService`（`src/service.js`）按链接域名、`sourceId` 或默认站点把请求分发给适配器，返回结果附带 `sourceId`；未注册站点的链接会被拒绝，适配器能力声明会拦截未实现的功能。
- 当前已内置 mycomic、漫画1234网、漫画狗、拷贝漫画四个适配器；`manga.json` 与模板变量已携带 `sourceId` / `sourceName`，下载/补缺页/导出按来源调用对应图片请求头。独立的站点选择器、作品库来源筛选属于后续界面阶段。

数据流：`service.js` 把输入路由到具体站点适配器（`src/sources/mycomic.js`）→ 适配器通过真实浏览器取页面 HTML 并解析为统一数据 → 界面选择/排序 → `downloader.js` 按模板下载并维护 `<下载目录>/<作品名>/manga.json` → `exporter/` 从 `manga.json` 收集页面导出。`node_modules/`、`release/` 等体积大或本地产物已被 `.gitignore` 排除，不进入版本库。

## 测试与验证记录

- `npm test`：**182 项全部通过**（使用真实抓取的页面样本 + 合成的测试小书 + 下载管理测试 + 站点适配器契约与多站点解析测试 + 通用解析与嗅探核心测试 + 声明式规则包测试 + 禁漫天堂适配器测试 + 多章节/重复按钮/广告过滤回归测试 + 多批次下载合并与目录编号测试 + 流式 EPUB/ZIP64 测试）：
  - 排行 50 条、列表 30 条/最多 1845 页、搜索 11 条；详情元数据与分组 17 章（含 1 章「暫缺」不可下载）；章节 28 页及上一话导航；
  - 模板补零、非法字符替换、路径穿越清理、自定义目录顺序与预览；
  - 合成小书导出 EPUB/CBZ/PDF：`mimetype` 首位、OPF 元数据、章节与页级目录顺序、书脊顺序、封面、ComicInfo、PDF 页数与尺寸、PDF 章节/页级书签（标题、顺序、目标页、书签计数与打开时显示书签栏）、缺页容错；
  - 流式 EPUB 与 ZIP64：强制 ZIP64 偏移与结束记录可被 JSZip 正常读取；含 webp 页面的小书导出成功，图片原样打包并声明 `image/webp`，`mimetype` 首条且未压缩；
  - 多站点适配器：漫画1234网列表/详情/章节图片（20 页）、漫画狗排行/搜索/详情/章节图片（49 章、28 页）、拷贝漫画搜索/排行/详情/章节（50 章、AES 解密出 69 页图片）、三站点链接按域名路由与图片白名单/Referer 请求头；
  - 站点适配器契约与门面：注册表元数据校验、URL/图片域名边界、服务把排行榜/搜索/详情/章节/图片请求路由到 mycomic 适配器；模拟新增站点只需注册适配器即可完成链接解析、详情调用与图片白名单/请求头生效，能力声明拦截未实现功能，重复 id 被拒绝；
  - 下载管理（本地模拟图床）：作品库只扫描有效且有章节的作品（跳过空目录、损坏的 `manga.json` 与 0 章占位记录），统计章节/页数/缺页正确；补缺页能将可恢复页写回磁盘并同步 `manga.json`，持续 403 的页面仅尝试 3 次后保留在缺页统计中。
  - 通用解析与嗅探核心：作品页/章节页分类、章节聚类与去噪、懒加载图片属性与 `srcset` 提取、噪声图片过滤、未识别页返回空分类、`generic:host` 回退路由、图片域名记忆与持久化、Referer 请求头；嗅探图片合并过滤与「下一章」链接识别（含 `rel=next` 优先）；多章节页（24 章 + 7 张同目录封面）分类为 detail、h1 优先标题；“开始阅读”按钮与章节链接同 URL 时由真实章节名覆盖并清理重复文案与日期；广告域名/路径过滤；嗅探广告容器、横条广告、第三方广告与懒加载属性处理。
  - 多批次下载：同一作品分两次下载时 `manga.json` 合并而非覆盖（字符串 ID 与数字 ID 均正确），重复章节按字符串 ID 去重，章节按作品全局位置 `comicOrder` 排序；目录名与路径预览按真实章节序号编号，EPUB/CBZ/PDF 一次导出全部分批章节，CBZ 文件名按全局序号排列；旧版本错位目录在下次下载时自动重命名并保留图片文件。
  - 禁漫天堂适配器：作品页元数据（标题、作者、封面、页数与日期）、单章回退、阅读页变量与作品关联、`page_arr` 图片清单与解扰元数据、分割数公式（真实参数 1448845/00001→4、1448845/00029→2）、像素分段还原顺序、图片域名白名单与 Referer、链接与车号路由。
  - 声明式规则包：规则校验（缺字段、非法 id、无效正则、空 sections）、字段表达式与数组优先级、章节过滤与暂缺标记、图片属性顺序/排除正则/最小宽度、URL 模式类型判定；用户/远程/内置优先级与同名覆盖、损坏 JSON 不阻塞加载、用户规则删除；规则命中时优先解析、失配回退启发式、规则图片域名与 Referer 生效；远程规则包拉取、无效规则筛选、持久化与 404 报错；真实站点**瓜子漫画**样本：作品标题/作者/封面/简介、121 章列表顺序与首尾章节、章节标题/所属作品与 56 页 webp 图片清单。
- 真实站点端到端（开发版与安装版均验证）：
  - 搜索「海賊王」11 条并加载封面；《ONE PIECE航海王》解析 603 章（單話 473 / 單行本 110 / 番外篇 20）；
  - 《A PRESTO破碎的記憶》共 17 章、可下载 16 章（第010回暫缺被禁用）；手动将第16回移到第15回之前并设置模板 `{comic}/{chapterIndex:2}. {chapter}` 后，生成 `01. 第16回/` 与 `02. 第15回/`，第16回 27/28 页（站点第 19 页固定 403 UserDisable）、第15回 26/26 页，共 53 页；
  - 导出并校验：EPUB（2 章、53 页、目录顺序与手动顺序一致、`nav.xhtml` 与 `toc.ncx` 含章节及页级条目、XML 良构、引用零缺失）、2 个 CBZ（27 页 / 26 页 + ComicInfo.xml）、PDF 53 页；
  - 本地模拟图床验证第二轮補頁：某页前 4 次返回 403、之后返回 200，程序在第二轮自动恢复该页；持续 403 的页面仅记为缺页。
- 下载管理界面端到端（真实站点 + Electron 开发版）：空状态提示正确；开始下载后切换到「下载管理」能看到实时章节/页码阶段、进度条与取消按钮，导航出现「下载中」角标；完成后作品库显示封面、章节/页数统计，筛选与清空筛选正常；导出弹窗多选 EPUB/CBZ/PDF 全部成功并可打开输出位置；补缺页对仍被禁用的页面恢复按钮并提示原因；下载记录可单条删除，清空按钮在无记录时禁用。
- 1.3.0 多站点实测（真实站点）：漫画1234网、漫画狗、拷贝漫画的作品详情、章节解析与首张图片下载均成功；漫画狗第1话 69 页完整下载并按 `{source}` 模板落盘，`manga.json` 写入 `sourceId: dogemanga`，EPUB/CBZ/PDF 三种格式导出全部成功（EPUB 18.9 MB、CBZ 19.6 MB、PDF 19.6 MB）。
- 1.7.0 界面冒烟验证（Electron 开发版 + 本地页面）：左侧新增「解析」输入框与「固定页面」按钮，顶栏移除后解析正常打开作品详情；固定当前作品后左侧列表出现「示例作品」，切换至不可固定的搜索页时按钮自动禁用；点击固定项可重新打开详情并高亮当前项，刷新页面后固定项与 `localStorage` 记录仍保留，点「✕」取消固定后列表与存储清空。
- 1.6.1 真实站点修复验证（经本机代理）：`https://www.311s.com/comic_13808.html` 分类为作品页，标题「日月同错」，解析出 305 章（首章「预告」、末章「第一百六十五回：日月同错」），首章阅读页解析出 29 张图片；`https://bx.yaimer.com/manga/detail/2383` 标题「秘书课秘蜜情事」，章节依次为「第01卷 / 第02卷 / 第03卷 / 附篇01 MIX 第01卷 / 附篇02 放课后」，不再出现「开始阅读」或附加日期，首章阅读页解析出 234 张图片。
- 1.6.0 真实站点端到端（Electron 开发版 + 禁漫天堂 `18comic.vip`，经代理访问）：`/album/1448845/...` 解析为 `jmcomic` 来源，标题、作者（CeraphKeilah）、封面与章节（第1話）正确；`/photo/1448845` 解析为 111 页图片并正确关联专辑 1448845；整章下载 111/111 页成功、0 缺页，落盘为解扰后的 960×540 webp；EPUB（111 页，10,419,812 字节）、CBZ（111 页，9,029,336 字节）、PDF（111 页，10,399,331 字节）导出全部成功。重新验证 `/photo/` 链接经章节详情可回到正确的专辑详情。
- 1.5.0 真实站点端到端（Electron 开发版 + 瓜子漫画 `www.guazimanhua.com`，经代理访问）：内置规则 `guazimanhua` 被命中，作品详情读取《重生水浒世界之最强武大郎》（作者「喵喵动漫,喵喵文化」、封面、简介、121 章）；章节「118 忠肝义胆」解析出 56 张 `img.guazicdn.com` webp 图片；整章下载 56/56 页（0 缺页、0 错误）；导出 EPUB（56 页，9,542,210 字节）、CBZ（56 页，5,258,518 字节）、PDF（56 页，9,662,690 字节）全部成功。`rules:list` 显示内置规则 1 条无错误。
- 1.5.0 规则包端到端（Electron 开发版 + 本地假漫画站）：通过 `rules:import` 导入用户规则后，`rules:list` 显示 1 条 `origin: user` 规则；同一站点详情与章节均返回 `ruleId` 且来源名取规则名；删除规则并清理缓存后再次解析自动回退通用启发式。
- 1.4.0 通用解析与嗅探端到端（Electron 开发版 + 本地假漫画站）：未知站点作品链接解析为 `auto` 并进入通用解析，读取作品详情（2 章）与章节图片（3 页）并完整下载落盘；嗅探窗口打开章节页后识别 3 张图片与下一章链接，手动保存第 2 话、自动翻章保存第 3 话（共 2 章 5 页），作品库 `manga.json` 字段正确，并可一次导出 EPUB（5 页）、CBZ（2 份）与 PDF（5 页）；图片域名与 Referer 已持久化到用户数据目录。
- 1.1.0 精简回归（Electron 开发版 + 合成作品）：初始配置代理为空时在设置页填入代理后直接测试连接成功（确认会话即时重建）；详情页目录预览改由主程序模板引擎计算，路径正确；详情页与下载管理弹窗导出 EPUB/CBZ/PDF 的结果清单与日志均正常；`npm test` 59 项通过。

- 安装包验证（`1.0.0`、`1.1.0`、`1.2.0` 与 `1.3.0` 版）：
  - NSIS 静默安装到自定义目录成功，生成桌面与开始菜单快捷方式「MyComic 下載器」、卸载程序并写入 HKCU 卸载项；
  - 安装后的 exe 文件属性：ProductName / FileDescription「MyComic Downloader」、Company「MyComic Downloader contributors」；1.3.0 版为 ProductVersion 1.3.0 / FileVersion 1.3.0，安装包 133,870,047 字节（SHA-256 `a4076e91c71657e17a4533bc00aea9079f486a56ea9b95d9d66ec0b7c674534d`），便携 ZIP 170,634,606 字节（SHA-256 `1fa6b679227ffe1f047140bbadf73194a7863d6aca72c16cd3a40044d43e16c6`）；便携版已解压到隔离目录启动验证，窗口与页面加载正常；1.2.0 版为 ProductVersion 1.2.0.0 / FileVersion 1.2.0，安装包 133,862,661 字节；
  - 启动已安装程序连接真实站点：排行榜 50 条、详情解析、三种格式导出（EPUB 53 页、CBZ 两份、PDF 53 页）均成功（该端到端验证在 1.3.0 安装版发布前完成）；
  - 运行卸载程序后安装目录、快捷方式与卸载注册项均已清除。

## 更新记录

- **1.7.3**：修复大作品导出 EPUB 时报 `Failed to allocate memory` 的问题。原实现把全部页面解码/转码后交给 JSZip 在内存中压缩，海贼王（407 章、26,484 页、约 8.66 GB）会耗尽内存；现改为流式 ZIP 写入器逐页读图直接写盘，写入后立即释放缓冲区，支持 ZIP64（超过 4GB 的归档与偏移）；webp/gif 页面原样打包并声明对应媒体类型（不再逐页转 JPEG）。用真实海贼王页面抽样 2 章 410 页（82.4 MB）导出成功并通过 ZIP 完整性校验。测试扩展至 182 项。
- **1.7.2**：目录模板变量 `{chapterIndex}` 改为按章节在作品完整目录中的真实序号取值（跨批次连续，如先下 1–18 话、再下第 172 话起得到 `172 - 第172话` 而非重新从 `001` 开始），路径预览同步显示真实序号；新增旧目录自动迁移：1.7.1 及更早版本生成的错位目录在下次下载该作品时自动重命名为真实序号并同步 `manga.json`，已下载图片保留不重新下载。测试扩展至 178 项。
- **1.7.1**：修复同一作品分两次下载时第二次下载覆盖 `manga.json` 导致导出只能识别最后一批章节的问题（根本原因是代码用 `Number(id)` 比较字符串型作品 ID，`NaN !== NaN` 恒成立而重置元数据）；章节去重改为字符串 ID 比较，新增 `comicOrder` 记录章节在作品目录中的全局位置，分批下载时合并并正确排序，EPUB / CBZ / PDF 导出全部分批章节且 CBZ 文件名按全局序号排列。测试扩展至 173 项。
- **1.7.0**：左侧栏新增「解析」界面（链接/ID/关键词输入、解析按钮、固定页面按钮）并把「已固定页面」列表置于导航下方；解析后的作品详情、排行榜、搜索/列表结果可固定与取消固定，点击固定项即可重新打开，当前页面自动高亮，固定项持久化到本机 `localStorage`（上限 30 项）；移除原顶部解析栏。
- **1.6.1**：修复通用解析将「章节链接多、推荐封面同目录」的作品页误判为章节页的问题（311s 现可正确列出 305 章），作品页标题优先取 `h1`；修复「开始阅读」按钮与章节链接指向同一地址时覆盖真实章节名的问题（yaimer 现显示第01卷等名称，并清理响应式重复文案与链接内日期）；强化嗅探阅读的图片筛选：跳过广告容器/外链跳转、广告域名与路径、小图标与横条广告，网络捕获图仅在 DOM 无图时兜底或只补充同站图片，并支持 `data-original` / `data-src` 懒加载属性。测试扩展至 165 项。
- **1.6.0**：新增禁漫天堂（`18comic.vip`）适配器：支持作品链接、阅读页链接与纯数字车号解析；作品页提取标题、作者、封面、标签、日期与章节列表；阅读页按 `page_arr` 生成图片清单；下载与补缺页时按分段乱序算法自动还原图片；主程序新增来源无关的图片后处理钩子（`decodeImage`），下载器、补缺页与主进程均已接入。测试扩展至 159 项。
- **1.5.0**：新增声明式站点规则包：`src/rules/engine.js` 与 `src/rules/store.js` 支持 JSON 规则（域名、作品页与章节页选择器、图片属性与过滤正则、Referer 与图片域名），规则命中优先于通用启发式并在失配时自动回退；设置页新增规则管理（查看、导入、删除用户规则、重新加载、打开规则目录、远程规则包更新），打包内置 `rules/` 目录与示例模板。测试扩展至 143 项。
- **1.4.0**：新增通用解析与嗅探阅读。任意未知站点链接自动回退到通用解析（页面分类、章节聚类、图片提取去噪、图片域名记忆与 Referer 持久化）；新增「嗅探阅读」内置浏览器，支持任意网页滚动加载、手动保存当前页为章节与沿「下一章」自动连续捕获，保存的章节可直接在作品库中导出 EPUB / CBZ / PDF。测试扩展至 119 项。
- **1.3.0**：完成多站点后端改造（下载、补缺页、EPUB/CBZ/PDF 导出按来源使用请求头与元数据，新增 `{source}`/`{sourceId}` 模板变量）；新增 mycomic 之外的三个公开站点适配器：漫画1234网、漫画狗、拷贝漫画；修复适配器切换与来源路由问题。
- **1.2.0**：PDF 导出新增章节目录书签（总页数 ≤ 2500 时同时写入页级书签，并设置打开时显示书签栏）；更新记录与 GitHub Release 发布说明统一为简体中文。
- **1.1.0**：新增「下载管理」页面（实时下载进度与取消、已下载作品库、导出弹窗、补缺页、最近 30 条下载记录）；修复设置页修改代理或浏览器路径后需要重启才生效的问题；精简模板预览、导出流程与下载器重试代码（目录预览改由主程序模板引擎统一计算）。
- **1.0.0**：首个版本，支持排行榜、搜索、链接解析、作品详情与章节抓取、自定义目录顺序与模板、EPUB/CBZ/PDF 导出。

## 上传到 GitHub

本目录已完成本地 git 初始化与首个提交（分支 `main`），可以直接推送：

```bash
git remote add origin https://github.com/NONO-ChisaKotegawa/mycomic-downloader.git
git push -u origin main
```

- 仓库内仅包含源码、图标、测试样本与配置；`node_modules/`、`release/` 等体积大或本地产物已被 `.gitignore` 排除。若在网页端上传，请勿把 `node_modules/` 一起拖入。
- 发布安装包：推送 `v1.3.0` 标签（如 `git tag v1.3.0 && git push origin v1.3.0`）或手动运行 `Build` 工作流时，GitHub Actions 会运行测试、构建 NSIS 安装版与便携 ZIP 并上传为 Artifact；打标签时还会将两个文件自动附加到对应 Release，并使用 `.github/release-notes.md` 作为 Release 说明（简体中文，发布新版本前请同步更新该文件）。安装包不要提交进仓库。
- CI 工作流（`.github/workflows/build.yml`）按 GitHub 托管 Windows 运行器编写。首次在标签 `v1.0.0` 上运行时，`Build installer` 任务因 electron-builder 在 CI 标签构建中自动发布、缺少 `GH_TOKEN` 而失败（`GitHub Personal Access Token is not set`）；已在构建脚本加入 `--publish never` 并在本地模拟同样的 CI 环境（GitHub 远程、`CI=true`、`GITHUB_REF=refs/tags/v1.0.0`）复测构建成功，随后在真实 GitHub 运行器上以 `workflow_dispatch` 手动触发验证：`Test (Windows)` 与 `Build installer` 均通过并产出安装包工件。工作流使用的 Action 已全部升级到 `node24` 运行时版本：`actions/checkout@v7.0.1`、`actions/setup-node@v7.2.0`、`actions/upload-artifact@v7.0.2`、`softprops/action-gh-release@v3.0.6`。

## 已知限制与声明

1. **Cloudflare 验证**：mycomic.com 对部分页面发起托管挑战，纯 HTTP 客户端无法通过；程序依赖本机真实 Chrome/Edge 完成验证。若站点升级策略或代理 IP 被拦截，可能需要在弹出的浏览器窗口中手动完成验证；请勿删除用户数据目录下的 `browser-profile/`，否则需要重新验证。
2. **站点改版风险**：解析基于当前页面结构（Tailwind/Flux 类名、Alpine `x-data` 章节数组），站点改版后可能失效，需要更新 `src/sources/mycomic.js`。
3. **内容范围**：仅支持站点公开可访问的作品与章节；需登录、购买或已下架的章节不在支持范围内；「暫缺」章节不可下载。
4. **图床限制**：存在瞬时限流与对象级 `UserDisable` 403（详见「常见问题」），后者无法由客户端绕过。
5. **第三方站点依赖与风控**：漫画1234网、漫画狗、拷贝漫画解析依赖页面当前结构；拷贝漫画等需要登录的站点可使用程序启动的 Chrome 配置目录完成登录，登录会话（Cookie/localStorage）保存在用户数据目录 `browser-profile/`，程序不保存账号密码，会话是否长期有效取决于站点 Cookie 策略；漫画狗在无头浏览器或缺少站点 Referer 时会触发 Cloudflare/403 校验，需使用真实浏览器会话；拷贝漫画依赖浏览器执行页面脚本获取章节列表并解密 `contentKey` 图片清单，站点改版可能导致适配器失效，需要更新对应 `src/sources/*.js`。
6. **超大型作品的导出**：EPUB 已改为流式写入并支持 ZIP64，可处理数万页、数 GB 的作品，但单本 EPUB 体积可能超过 4GB，部分阅读器对超大 EPUB/ZIP64 支持有限；PDF 仍由 pdf-lib 整体构建，超大作品可能受内存或页数限制；CBZ 按章分文件，更适合超大作品。
7. **PDF 与 CBZ 的目录范围**：PDF 已写入章节书签，并在总页数不超过 2500 时写入页级书签（超过后仅保留章节级，与 EPUB 目录策略一致）。CBZ 每章一个文件，通过 `ComicInfo.xml` 提供作品名、章节名、序号等元数据，没有标准的多级目录结构，也不会在普通图片查看器中显示目录；导出时暂不支持导入外部目录文件。
8. **单任务串行**：同时只运行一个下载任务或一个导出任务。
9. **禁漫天堂适配器限制**：`18comic.vip` 页面受 Cloudflare 托管校验保护，需通过真实 Chrome/Edge 会话访问，首次可能需要手动完成验证；站点会更换 CDN 子域（如 `cdn-msp`、`cdn-msp2`、`cdn-msp3`），适配器按 `*.18comic.vip` 放行；图片解扰算法依赖站点当前规则，若站点调整分段方式需更新 `src/sources/jmcomic.js`；仅支持公开可访问的作品与阅读页，不支持登录收藏、付费/会员内容与其站点其他栏目（排行榜、搜索等）。
10. **通用解析、规则包与嗅探的限制**：通用解析是启发式兜底，受页面结构、脚本渲染、图片加密、登录与反爬策略影响，可能识别出多余/遗漏的章节或图片，分类错误时请改用「嗅探阅读」或编写规则包；规则包只支持声明式选择器、属性与正则，不支持任意脚本，也不包含排行榜/搜索/列表页规则，站点改版后需更新规则；嗅探依赖用户已打开并滚动到的页面，自动翻章仅识别常见「下一章」链接，遇到弹窗、验证码、Canvas/Blob 渲染或登录页面时可能中断。
11. **合规使用**：本工具仅用于个人学习与备份可公开访问的内容，请遵守站点条款、著作权法及所在地法律法规，不要用于批量转载或商业分发。
