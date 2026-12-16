## 软件介绍

MyComic 下载器是一款 Windows 漫画下载与离线导出工具。软件**默认下载站点为 [mycomic.com](https://mycomic.com)（MYCOMIC - 我的漫畫）**，也可以粘贴漫画1234网、漫画狗、拷贝漫画等受支持站点的链接，程序会按域名自动识别站点并完成解析、下载与导出。

从 1.4.0 起，粘贴未内置站点的任意公开漫画链接时，程序会自动使用「通用解析」尝试识别作品页与章节页；识别不了的站点可在左侧「嗅探阅读」中打开内置浏览器，滚动阅读后一键把当前页保存为章节，或沿「下一章」自动连续捕获。保存后的作品与专用站点一样存入作品库，并可导出 EPUB / CBZ / PDF。

操作方法：在「设置」中填写代理（可选）并测试连接 → 在顶部解析框粘贴作品 / 章节 / 排行 / 搜索链接（或直接浏览 mycomic 排行榜与搜索）→ 在详情页勾选章节、调整顺序与目录模板 → 开始下载 → 在「下载管理」查看进度、补缺页并导出。完整说明见仓库 Readme。

## 下载安装 / Downloads

手动安装或更新请从下表选择完整安装包。安装版与便携版功能一致，任选其一即可。
For manual installs or updates, choose a full package below. Both packages are functionally identical.

| 平台 / Platform | 安装包 / Package | 其他版本 / Alternatives |
|---|---|---|
| Windows（x64） | [安装版 / Installer](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.4.0/MyComic-Downloader-1.4.0-Setup.exe) | [便携版 / Portable ZIP](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.4.0/MyComic-Downloader-1.4.0-Portable.zip) |

- 安装版（NSIS，x64）：双击安装，支持自选安装目录、桌面与开始菜单快捷方式、自带卸载程序，默认不要求管理员权限。
- 便携版（ZIP，x64）：解压后直接运行文件夹内的 `MyComic Downloader.exe`，无需安装。
- 当前仅提供 Windows 10/11 x64 版本，暂未提供 Android 版本。
- 两个版本均未做代码签名，首次运行可能触发 SmartScreen 提示，选择「更多信息 → 仍要运行」即可。
- 运行要求：本机已安装 Google Chrome 或 Microsoft Edge。

## 更新内容

- 新增**通用解析**：未内置站点的链接不再直接拒绝，而是回退到通用适配器；自动判断作品页 / 章节页，聚类章节链接、提取懒加载图片并过滤站点图标与广告，记住作品域与图片域名并附带站点 Referer；直接粘贴章节页链接时以单章作品打开。
- 新增**嗅探阅读**：左侧导航新增「嗅探阅读」页面，打开独立的内置浏览器窗口访问任意公开网页，实时记录网络图片；支持检查当前页图片、手动保存当前页为章节，以及沿页面「下一章」链接自动连续捕获；保存的章节写入作品库，可直接导出 EPUB / CBZ / PDF，并支持在下载管理中补缺页。
- 模板变量 `{source}` / `{sourceId}` 对通用解析与嗅探章节同样生效（来源为站点域名）。
- 自动化测试扩展至 119 项，新增通用解析（页面分类、章节聚类、图片提取去噪、域名白名单持久化、回退路由）与嗅探核心（图片合并过滤、下一章识别）测试。
- 1.4.0 前的多站点能力保持不变：漫画1234网、漫画狗、拷贝漫画适配器与 mycomic 默认站点继续优先使用专用适配器。
