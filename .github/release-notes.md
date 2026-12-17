## 软件介绍

MyComic 下载器是一款 Windows 漫画下载与离线导出工具。软件**默认下载站点为 [mycomic.com](https://mycomic.com)（MYCOMIC - 我的漫畫）**，并内置漫画1234网、漫画狗、拷贝漫画、禁漫天堂（18comic.vip）站点适配器；粘贴这些站点链接或粘贴未内置站点的任意公开漫画链接时，程序会按域名自动识别站点或使用通用解析、声明式规则包与嗅探阅读完成解析、下载与导出。

操作方法：在「设置」中填写代理（可选）并测试连接 → 在左侧「解析」输入框粘贴作品 / 章节 / 排行 / 搜索链接或车号（也可直接浏览 mycomic 排行榜与搜索）→ 在详情页勾选章节、调整顺序与目录模板 → 开始下载 → 在「下载管理」查看进度、补缺页并导出 EPUB / CBZ / PDF。解析出页面后可点击「📌 固定页面」，把当前页面固定到左侧「已固定页面」列表，随时点击重新打开。完整说明见仓库 Readme。

## 下载安装 / Downloads

手动安装或更新请从下表选择完整安装包。安装版与便携版功能一致，任选其一即可。
For manual installs or updates, choose a full package below. Both packages are functionally identical.

| 平台 / Platform | 安装包 / Package | 其他版本 / Alternatives |
|---|---|---|
| Windows（x64） | [安装版 / Installer](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.7.0/MyComic-Downloader-1.7.0-Setup.exe) | [便携版 / Portable ZIP](https://github.com/NONO-ChisaKotegawa/mycomic-downloader/releases/download/v1.7.0/MyComic-Downloader-1.7.0-Portable.zip) |

- 安装版（NSIS，x64）：双击安装，支持自选安装目录、桌面与开始菜单快捷方式、自带卸载程序，默认不要求管理员权限。
- 便携版（ZIP，x64）：解压后直接运行文件夹内的 `MyComic Downloader.exe`，无需安装。
- 当前仅提供 Windows 10/11 x64 版本，暂未提供 Android 版本。
- 两个版本均未做代码签名，首次运行可能触发 SmartScreen 提示，选择「更多信息 → 仍要运行」即可。
- 运行要求：本机已安装 Google Chrome 或 Microsoft Edge。

## 更新内容

- **左侧解析界面与固定页面**：左侧栏新增「解析」输入框、解析按钮与「📌 固定页面」按钮；解析出的作品详情、排行榜、搜索/列表结果可固定到左侧「已固定页面」列表，点击重新打开、点「✕」取消固定，固定项保存在本机并在重启后保留（最多 30 项）。
- 移除原顶部解析栏，界面空间全部用于内容区。
- 1.6.1 更新：修复通用解析把「章节链接很多、推荐封面同目录」的作品页误判为章节页的问题（实测 `https://www.311s.com/comic_13808.html` 现正确进入作品页并列出 305 章）；作品页标题优先取 `h1`。
- 修复「开始阅读」按钮与章节链接同 URL 时覆盖真实章节名的问题，并清理响应式重复文案与链接末尾日期（实测 `https://bx.yaimer.com/manga/detail/2383` 章节显示为第01卷、第02卷等）。
- 强化嗅探阅读的图片识别：跳过广告容器/外链跳转图片、广告域名与广告路径、小图标和横条广告；网络捕获图片仅在 DOM 无图时兜底或只补充同站图片；支持 `data-original` / `data-src` 懒加载属性。
- 自动化测试扩展至 165 项，新增多章节页面、重复按钮章节名与广告过滤回归测试。
- 此前 1.6.0 更新：新增**禁漫天堂（`18comic.vip`）站点适配器**（`jmcomic`）：支持 `/album/{id}` 作品链接、`/photo/{id}` 阅读页链接与纯数字车号；作品页解析标题、作者、封面、标签、日期与章节；阅读页按 `page_arr` 提取全部图片；下载与补缺页时自动还原分段乱序图片为正常图片。
- 实测禁漫章节 111 页完整下载（0 缺页）并成功导出 EPUB / CBZ / PDF；`/photo/` 链接可正确定位到所属作品。
- 下载流程新增来源无关的图片后处理钩子（`decodeImage`），下载器、补缺页与主进程均已接入。
- 自动化测试扩展至 159 项，新增禁漫适配器解析、解扰算法与链接路由测试。
- 1.6.0 之前版本已提供：多站点适配（mycomic / 漫画1234网 / 漫画狗 / 拷贝漫画）、通用解析、嗅探阅读与声明式规则包（含瓜子漫画内置规则）。
