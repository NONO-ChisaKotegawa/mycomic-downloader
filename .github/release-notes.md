## 软件介绍

MyComic 下载器是一款 Windows 漫画下载与离线导出工具。软件**默认下载站点为 [mycomic.com](https://mycomic.com)（MYCOMIC - 我的漫畫）**，也可以粘贴漫画1234网、漫画狗、拷贝漫画等受支持站点的链接，程序会按域名自动识别站点并完成解析、下载与导出。

对于未内置的任意公开漫画网站，程序提供三层兜底：**声明式规则包**（JSON 选择器规则，可在设置中导入或远程更新）、**通用解析**（自动判断作品页/章节页并提取章节与图片）以及**嗅探阅读**（内置浏览器打开网页，手动或沿「下一章」自动连续保存当前页图片）。保存后的作品与专用站点一样进入作品库，可导出 EPUB / CBZ / PDF 并支持补缺页。

操作方法：在「设置」中填写代理（可选）并测试连接 → 在顶部解析框粘贴作品 / 章节 / 排行 / 搜索链接（或直接浏览 mycomic 排行榜与搜索）→ 在详情页勾选章节、调整顺序与目录模板 → 开始下载 → 在「下载管理」查看进度、补缺页并导出。完整说明见仓库 Readme。

## 下载安装 / Downloads

手动安装或更新请从下表选择完整安装包。安装版与便携版功能一致，任选其一即可。
For manual installs or updates, choose a full package below. Both packages are functionally identical.

| 平台 / Platform | 安装包 / Package | 其他版本 / Alternatives |
|---|---|---|
| Windows（x64） | [安装版 / Installer](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.5.0/MyComic-Downloader-1.5.0-Setup.exe) | [便携版 / Portable ZIP](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.5.0/MyComic-Downloader-1.5.0-Portable.zip) |

- 安装版（NSIS，x64）：双击安装，支持自选安装目录、桌面与开始菜单快捷方式、自带卸载程序，默认不要求管理员权限。
- 便携版（ZIP，x64）：解压后直接运行文件夹内的 `MyComic Downloader.exe`，无需安装。
- 当前仅提供 Windows 10/11 x64 版本，暂未提供 Android 版本。
- 两个版本均未做代码签名，首次运行可能触发 SmartScreen 提示，选择「更多信息 → 仍要运行」即可。
- 运行要求：本机已安装 Google Chrome 或 Microsoft Edge。

## 更新内容

- 内置首个真实站点规则包 **瓜子漫画**（`guazimanhua`，`www.guazimanhua.com`）：支持作品详情（标题、作者、封面、简介、章节列表）与章节图片解析；规则同时写入 `rules/guazimanhua.json` 与远程规则包 `rules/remote-pack.json`，实测可完整下载章节并导出 EPUB / CBZ / PDF。
- 新增**声明式站点规则包**：用 JSON 描述站点的域名、作品页与章节页选择器、图片属性与过滤正则、Referer 与图片域名；规则命中时优先于通用启发式解析，选择器失配时自动回退。规则来源优先级为用户导入 > 远程规则包 > 内置规则。
- 「设置」新增「站点规则包（声明式）」管理区：查看当前规则与错误、导入/删除用户规则、重新加载、打开规则目录、从远程规则包更新（只保留通过校验的规则并列出无效项）。内置 `rules/` 目录随安装包发布，并提供 `rules/templates/example.rule.json` 模板。
- 新增**通用解析**：未内置站点的链接自动回退到通用适配器，判断作品页 / 章节页，聚类章节链接、提取懒加载图片并过滤站点图标与广告，记住作品域与图片域名并附带站点 Referer。
- 新增**嗅探阅读**：独立内置浏览器访问任意公开网页，记录网络图片；支持检查当前页图片、手动保存当前页为章节、沿「下一章」自动连续捕获；保存的章节写入作品库并可导出 EPUB / CBZ / PDF。
- 自动化测试扩展至 147 项，新增通用解析、嗅探核心、声明式规则包（引擎、仓库优先级、导入删除、远程更新）与瓜子漫画真实页面样本测试。
- 1.5.0 前的能力保持不变：mycomic 默认站点与漫画1234网、漫画狗、拷贝漫画适配器继续优先使用专用适配器。
