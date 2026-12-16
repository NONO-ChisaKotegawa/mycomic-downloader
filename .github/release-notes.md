## 软件介绍

MyComic 下载器是一款 Windows 漫画下载与离线导出工具。软件**默认下载站点为 [mycomic.com](https://mycomic.com)（MYCOMIC - 我的漫畫）**，也可以粘贴漫画1234网、漫画狗、拷贝漫画等受支持站点的链接，程序会按域名自动识别站点并完成解析、下载与导出。

操作方法：在「设置」中填写代理（可选）并测试连接 → 在顶部解析框粘贴作品 / 章节 / 排行 / 搜索链接（或直接浏览 mycomic 排行榜与搜索）→ 在详情页勾选章节、调整顺序与目录模板 → 开始下载 → 在「下载管理」查看进度、补缺页，并导出 EPUB / CBZ / PDF。完整说明见仓库 Readme。

## 下载安装 / Downloads

手动安装或更新请从下表选择完整安装包。安装版与便携版功能一致，任选其一即可。
For manual installs or updates, choose a full package below. Both packages are functionally identical.

| 平台 / Platform | 安装包 / Package | 其他版本 / Alternatives |
|---|---|---|
| Windows（x64） | [安装版 / Installer](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.3.0/MyComic-Downloader-1.3.0-Setup.exe) | [便携版 / Portable ZIP](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.3.0/MyComic-Downloader-1.3.0-Portable.zip) |

- 安装版（NSIS，x64）：双击安装，支持自选安装目录、桌面与开始菜单快捷方式、自带卸载程序，默认不要求管理员权限。
- 便携版（ZIP，x64）：解压后直接运行文件夹内的 `MyComic Downloader.exe`，无需安装。
- 当前仅提供 Windows 10/11 x64 版本，暂未提供 Android 版本。
- 两个版本均未做代码签名，首次运行可能触发 SmartScreen 提示，选择「更多信息 → 仍要运行」即可。
- 运行要求：本机已安装 Google Chrome 或 Microsoft Edge。

## 更新内容

- 新增多站点适配架构：统一 `SourceAdapter` 接口约定与注册表，按链接域名自动路由到对应站点适配器；下载、补缺页、EPUB/CBZ/PDF 导出按来源保存 `sourceId`、`sourceName` 与来源链接，旧 mycomic 数据保持兼容。
- 新增三个公开漫画站点适配器：**漫画1234网**（`wmh1234`）、**漫画狗**（`dogemanga`）、**拷贝漫画**（`copy4000`）。可通过顶部解析框直接粘贴作品、章节、排行或搜索链接。
- 新增 Windows 便携版（Portable ZIP）；GitHub Release 同时提供安装版与便携版。
- PDF 导出此前已支持章节与页级目录书签；EPUB 元数据发布者改为按来源写入。
- 新增模板变量 `{source}` 与 `{sourceId}`，可按来源组织目录结构。
- 自动化测试扩展至 97 项；新增各站点真实页面解析测试、链接路由测试与图片请求头测试。
