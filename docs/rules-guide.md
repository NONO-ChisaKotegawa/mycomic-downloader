# 站点规则包指南（编写 / 导入 / 适用范围 / 验证与排错）

本指南对应 MyComic 下载器 1.5.0 起提供的「声明式站点规则包」功能；1.6.0 起继续沿用。规则包用 JSON 描述某个漫画站点的作品页与章节页结构，命中域名的规则优先于通用启发式解析，解析失败时自动回退。

## 1. 规则包如何运行

1. 用户在顶部解析框粘贴链接，程序先按域名匹配内置专用适配器（mycomic、漫画1234网、漫画狗、拷贝漫画、禁漫天堂）。
2. 没有专用适配器命中时，链接交给「通用解析」（`generic:<域名>`）。
3. 通用解析调用 `RuleStore.match(url)` 查找规则：域名按后缀匹配（`example.com` 同时匹配 `m.example.com`），多个规则命中时域名更长者优先，同级优先级为 用户导入 > 远程规则包 > 内置规则。
4. 通用解析读取页面（本机 Chrome/Edge 渲染后的 HTML）后，先用规则的 `urlPattern` 判断作品页/章节页，再用选择器、属性与正则提取数据；规则只做声明式解析，不执行任意脚本。
5. 规则成功得到章节列表或图片后生效，来源名取规则 `name`，运行日志出现 `[通用解析] 命中规则 <id>`；规则失配或结果为空时自动回退通用启发式解析。
6. 章节图片下载时使用规则 `referer`（缺省取页面 origin）作为 Referer，规则声明的 `imageHosts` 与实际解析到的图片域名会记入图片白名单；解扰等特殊图片处理需要专用适配器，规则包本身不提供。

### 规则文件来源与优先级

| 优先级 | 来源 | 位置 | 说明 |
|---|---|---|---|
| 最高 | 用户导入 | 用户数据目录 `rules/<id>.json` | 设置页「导入规则文件…」或手动放入后「重新加载」 |
| 中 | 远程更新 | 用户数据目录 `rules/remote-pack.json` | 设置页「更新远程规则」拉取远程 JSON 包后写入 |
| 最低 | 内置 | 安装目录 `rules/*.json`（打包在 `app.asar` 内） | 随程序发布，例如 `guazimanhua.json` |

用户数据目录默认是 `%APPDATA%\MyComic Downloader\`（可用环境变量 `MYCOMIC_USER_DATA` 指定其他位置）；设置页「打开规则目录」会打开其中的 `rules\` 文件夹。`rules/remote-pack.json` 是远程规则清单，不参与内置规则扫描。导入、删除、重新加载或远程更新后会立即清空通用解析页面缓存，不需要重启软件。

## 2. 适用范围

### 可以只用规则包解决的站点

- 页面公开可访问，本机 Chrome/Edge 能正常打开并看到章节与图片。
- 作品页与章节页的结构稳定，渲染后的 DOM 中存在可选择的标题、封面、章节链接与 `<img>` 图片（包括 `src`、`data-src`、`data-original`、`srcset` 等属性）。
- 图片是可直接下载的静态资源（jpg / png / webp / gif 等），最多只需 Referer 请求头。

### 规则包不能解决、需要专用适配器或嗅探的场景

- 图片清单加密、图片地址由脚本动态生成或需要自定义解密（例如拷贝漫画的 AES 加密、禁漫天堂的分段乱序需要 `decodeImage` 解扰）。
- Canvas / WebGL 绘制、DRM、blob URL 图片。
- 必须登录、付费或会员才能查看的页面。
- 内容位于 iframe、Shadow DOM 内（规则引擎只解析主文档 HTML）。
- 站点强风控导致浏览器也无法正常展示；Cloudflare 校验由真实浏览器会话处理，首次可能需要手动完成验证。
- 排行榜、搜索、列表页：当前规则只覆盖作品页详情与章节图片，不支持排行/搜索/列表规则。
- 已被专用适配器占用的域名（mycomic.com、wmh1234.com / hqread.cc、dogemanga.com、copy4000.com、18comic.vip / 18comic.org）：专用适配器优先，规则不会生效。

## 3. 编写规则

### 3.1 准备

1. 用 Chrome/Edge 打开目标站点，按 `F12` 打开开发者工具，在 Elements 面板查看作品页与章节页的真实 DOM。
2. 在 Console 中用 `document.querySelectorAll('你的选择器').length` 验证选择器是否能命中元素；若页面是脚本渲染，等页面加载完成后再看渲染后的结构。
3. 参考模板 `rules/templates/example.rule.json` 与真实示例 `rules/guazimanhua.json`（瓜子漫画）。

### 3.2 规则文件结构

规则文件可以是单个规则对象、规则对象数组，或 `{ "rules": [ ... ] }`；远程规则包必须是 `{ "version": 1, "updatedAt": "...", "rules": [ ... ] }`。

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
    "cover": ["meta[property='og:image']@content", ".cover img@src"],
    "author": [".author"],
    "description": [".summary"],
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
      "url": ["@data-original", "@data-src", "@src", "@srcset"],
      "excludeUrlRegex": "logo|avatar|banner|ads"
    }
  }
}
```

### 3.3 字段说明

#### 顶层字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 规则唯一标识，仅允许字母、数字与 `. _ -`，最长 48 字符 |
| `name` | 是 | 界面显示名称，同时作为解析结果的来源名 |
| `version` | 否 | 规则版本号，默认 1 |
| `domains` | 是 | 域名后缀数组，例如 `["example.com"]`；不要带 `https://`、路径或端口 |
| `imageHosts` | 否 | 图片域名数组；规则命中时会预登记到图片白名单，实际解析到的图片域名也会自动登记 |
| `referer` | 否 | 图片请求 Referer，必须是 http/https 地址；缺省取页面 origin |
| `comic` / `chapter` | 至少其一 | 作品页规则与章节页规则 |

#### 字段表达式

- 文档字段（`title`、`cover` 等）：字符串 `选择器@属性`，或对象 `{ "selector": "...", "attr": "content", "regex": "..." }`；数组按顺序取第一个非空结果。`attr` 省略时取文本，`@text` 取文本，`@src` / `@data-original` / `@content` / `@href` 取对应属性，`@srcset` 取最大候选地址。
- 章节链接元素（`title`、`url`）：`@text` 取链接文本，`@href` 取链接地址；也可以用 `{ "attr": "href" }` 或 `{ "selector": "img", "attr": "alt" }`。
- 图片元素（`chapter.images.url`）：字符串数组，按顺序尝试，支持 `@data-original`、`@data-src`、`@data-lazy-src`、`@src`、`@srcset` 等属性。相对地址会按页面 URL 自动补全。
- 正则字符串使用 JavaScript 正则语法，JSON 中反斜杠要写两次（`\\d+`）；字段级 `regex` 若包含捕获组则取第 1 组。

#### `comic`（作品页）

| 字段 | 说明 |
|---|---|
| `urlPattern` | 可选正则，对完整 URL 做不区分大小写匹配，用于区分作品页与章节页 |
| `title` / `cover` / `author` / `description` / `status` | 字段表达式或表达式数组；作者会按 `, ， 、 /` 拆分为 `authors` |
| `tags` | 选择器表达式，返回所有匹配元素的文本（去重） |
| `chapters.selector`（或 `chapterList.selector` / `chaptersSelector`） | 必填，章节链接元素选择器 |
| `chapters.title` / `chapters.url` | 默认 `@text` / `@href` |
| `chapters.group` | 章节分组名，默认「章节」 |
| `chapters.reverse` | 为 `true` 时反转章节顺序 |
| `chapters.filter.urlRegex` / `textRegex` | 对绝对 URL / 链接文本做正则过滤，只保留匹配项 |
| `chapters.unavailableTextRegex` | 标记不可下载章节的文本正则，默认匹配 `暂缺|暫缺` |

#### `chapter`（章节页）

| 字段 | 说明 |
|---|---|
| `urlPattern` | 可选正则，用于判断章节页 |
| `title` / `comicTitle` | 章节标题与所属作品名，字段表达式或数组 |
| `images.selector` | 图片元素选择器，默认 `img` |
| `images.url` | 图片地址属性表达式数组，默认依次尝试 `@data-original`、`@data-src`、`@data-lazy-src`、`@src` |
| `images.urlRegex` / `excludeUrlRegex` | 只保留匹配 URL / 排除匹配 URL，匹配对象为补全后的绝对地址 |
| `images.minWidth` / `minHeight` | 若元素带 `width` / `height` 属性，则小于该值的图片跳过 |
| `images.useDefaultFilters` | 默认 `true`：跳过 `header/nav/footer` 内图片并按内置规则过滤 logo、图标、头像、广告等噪声；设为 `false` 可只按你的选择器与正则取图 |

### 3.4 编写步骤

1. 确定站点域名与作品页/章节页 URL 特征，写好 `domains`、`comic.urlPattern`、`chapter.urlPattern`。
2. 在作品页复制 `h1`、封面 `img`、作者、简介、章节列表容器的选择器，填入 `comic`。章节链接若混有“上一话 / 下一话 / 关于”等干扰项，用 `filter.urlRegex` 或 `filter.textRegex` 限定，或在选择器中直接限定容器。
3. 在章节页找到一个漫画图片元素，记录图片真实地址落在哪个属性（常见是 `data-original` 或 `data-src`），把选择器与属性顺序写入 `chapter.images`；用 `excludeUrlRegex` 排除站点图标、广告与占位图；必要时填写 `imageHosts` 与 `referer`。
4. 将内容保存为 UTF-8 的 `.json` 文件（JSON 不允许注释与尾逗号）。
5. 导入并按下一节验证。

## 4. 导入方法

### 方式一：设置页导入（推荐）

1. 打开左侧「设置」→「站点规则包（声明式）」。
2. 点击「导入规则文件…」，选择一个或多个规则 JSON 文件（对话框当前为单文件选择）。
3. 程序校验每条规则：有效规则写入用户数据目录 `rules\<id>.json`，无效规则在结果中报告数量与原因；同名 `id` 的用户规则会被覆盖。
4. 导入后规则列表立即刷新，状态显示「已加载 N 条规则」，导入来源标记为「用户」。

### 方式二：手动放入规则目录

1. 设置页点击「打开规则目录」（默认 `%APPDATA%\MyComic Downloader\rules\`）。
2. 把写好的 JSON 文件放入该目录（文件名任意，建议 `<id>.json`）。
3. 回到设置页点击「重新加载」。损坏的 JSON 或无效规则会显示在错误列表中，不会阻断其他规则加载。

### 方式三：远程规则包更新

1. 将规则以 `{ "name": "...", "version": 1, "updatedAt": "YYYY-MM-DD", "rules": [ ... ] }` 格式发布到可访问的 http/https 地址（例如本仓库 `rules/remote-pack.json`）。
2. 在设置页「远程规则包地址」填写 URL（默认指向 `https://raw.githubusercontent.com/NONO-ChisaKotegawa/mycomic-downloader/main/rules/remote-pack.json`），点击「更新远程规则」。
3. 程序通过设置中的代理下载并校验：只保存通过校验的规则到 `rules\remote-pack.json`，列表来源显示「远程」，无效规则与错误原因会在提示与列表中列出；下载失败（如 HTTP 404）会直接提示错误。

### 删除与覆盖

- 列表中来源为「用户」的规则带「删除」按钮，可删除对应 `rules\<id>.json`；内置与远程规则不提供单条删除。
- 修改已有规则：重新导入同 `id` 的 JSON 覆盖用户规则，或手动替换 `rules\<id>.json` 后点「重新加载」。
- 远程规则与内置规则同名时远程覆盖内置；导入同名用户规则后用户规则优先。

## 5. 导入后的验证

1. **列表校验**：设置页「站点规则包」列表应出现新规则，来源为「用户」或「远程」，域名、页面类型与图片域名显示正确；「已加载 N 条规则」且无红色错误项。若导入时提示无效数量，先按错误原因修改 JSON 再导入。
2. **日志确认**：在「设置 → 运行日志」中应看到 `已导入 N 条规则` / `已重新加载` 等记录。
3. **链接解析**：回到顶部解析框，粘贴目标站点作品链接（或章节链接）点击「解析」。
   - 命中规则时日志会出现 `[通用解析] 命中规则 <规则id>（作品页，N 章）` 或 `（章节页，N 张图）`，详情页来源名显示规则 `name`。
   - 作品详情页应显示标题、封面、作者、简介、章节列表；章节页应能列出图片并开始下载。
4. **下载与导出抽检**：勾选 1 个短章节下载，确认图片可打开且数量正确，再尝试导出 EPUB/CBZ/PDF。若下载后图片是乱序/加密，说明该站需要专用适配器（图片后处理），不是规则选择器问题。
5. **回退验证**：临时改坏规则选择器或删除规则后重新解析，程序应回退通用启发式解析；若两者都失败，会提示改用「嗅探阅读」。

## 6. 排错

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 导入时报 JSON 读取或解析错误 | 文件不是合法 JSON（注释、尾逗号、单引号、中文引号、反斜杠未转义） | 用 JSON 校验工具检查；正则写成 `\\d+`；字符串只使用双引号 |
| 规则校验失败：id 无效 / 缺少 name / domains 为空 | 必填字段不合法；`domains` 带协议或路径 | 按要求修改顶层字段后重新导入 |
| 规则校验失败：正则无效 | `urlPattern`、`urlRegex`、`textRegex`、`excludeUrlRegex` 等不是合法 JS 正则 | 在浏览器 Console 用 `new RegExp('...')` 验证后导入 |
| 规则列表有规则，但粘贴链接后仍走通用启发式或报错 | 域名不匹配（子域名未包含在后缀内）、`urlPattern` 写得太窄、站内链接是别的域名、页面由专用适配器接管 | 核对链接主机与规则 `domains`；放宽或删除 `urlPattern`；查看运行日志是否出现命中记录；确认该域名不是内置专用适配器域名 |
| 命中规则但章节列表为空，回退后报未识别 | 章节选择器写错或抓到了隐藏/懒加载前的 DOM；`filter.urlRegex/textRegex` 把所有链接误过滤；章节是按钮/JS 事件而非 `<a href>` | 在浏览器核对渲染后的 DOM 与选择器；检查过滤正则；对 `onclick` 生成的链接规则包无法处理，改用「嗅探阅读」或专用适配器 |
| 命中规则但图片数量为 0 | 图片选择器错误；真实地址在未列出的属性（如 `data-echo`、`data-url`）；`excludeUrlRegex` 或默认噪声过滤误杀；页面在 iframe 中 | 在浏览器确认图片元素的属性名并加入 `url` 数组；临时设置 `useDefaultFilters: false` 验证是否默认过滤导致；若在 iframe 内规则无法处理 |
| 图片数量多出站点图标/广告 | 选择器范围过大或默认过滤未覆盖该站噪声 | 缩小选择器到阅读容器；增加 `excludeUrlRegex`；保留 `useDefaultFilters: true`（默认） |
| 章节顺序与站点相反或不对 | 规则未指定方向或站点 DOM 顺序特殊 | 设置 `chapters.reverse` 调整；注意程序另有“正序/倒序/手动”排序作用于章节列表 |
| 图片下载 403 / 显示防盗链 | 站点校验 Referer 或需要 Cookie | 在 `referer` 填站点地址；需要登录 Cookie 的站点规则包无法处理 |
| 修改规则后仍看到旧结果 | 通用解析有 5 分钟页面缓存，或只改了文件未重新加载 | 点「重新加载」（或重新导入/更新远程规则）以刷新规则并清空缓存 |
| 远程更新失败：HTTP 404 / 网络错误 | 规则地址错误、仓库未发布该文件、代理未配置或不可用 | 核对 URL 与代理设置；确认远程包为 `{ "rules": [...] }` 格式 |
| 下载成功但图片内容错乱 | 站点对图片做了分段乱序/加密，规则包只负责选图与下载，不做解密 | 该站需要专用适配器并在下载钩子中实现 `decodeImage`；或改用嗅探阅读查看页面是否能直接显示正常图片 |
| 删除规则提示只能删除用户规则 | 目标是内置或远程规则 | 内置规则需改源码重新打包；远程规则需改远程包，或导入同 `id` 用户规则覆盖 |

## 7. 相关源码位置

- `src/rules/engine.js`：规则校验、字段与选择器表达式求值、章节与图片解析、规则类型判定。
- `src/rules/store.js`：内置/远程/用户规则加载、优先级去重、导入、删除、远程更新。
- `src/sources/generic.js`：通用解析适配器，命中规则优先、失配回退启发式。
- `src/sources/index.js`、`src/service.js`：注册表路由与 `clearGenericCache()`。
- `src/sources/jmcomic.js`、`src/sources/copy4000.js`：需要专用解析/解密的站点示例。
- `test/run-tests.js`：规则校验、选择器、优先级、远程更新与回退的自动化测试。
- `rules/guazimanhua.json`、`rules/templates/example.rule.json`：真实规则与模板。

## 8. 合规使用

规则包仅用于解析用户自行粘贴的公开页面；请遵守目标站点的服务条款、著作权法及所在地法律法规，不要用于批量转载或商业分发。
