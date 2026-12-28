'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const sharp = require('sharp');
const { PDFDocument, PDFName } = require('pdf-lib');

const P = require('../src/sources/mycomic');
const { validateAdapter, hostMatches } = require('../src/sources/contract');
const { SourceRegistry, createDefaultRegistry } = require('../src/sources');
const { ComicService } = require('../src/service');
const T = require('../src/template');
const { exportBook } = require('../src/exporter');
const { bookDirFor } = require('../src/downloader');

const fx = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
let passed = 0;
function ok(name, cond, extra) {
  if (!cond) { console.error('FAIL', name, extra || ''); process.exitCode = 1; }
  else { passed++; console.log('ok  ', name); }
}
function section(t) { console.log('\n# ' + t); }

async function testParsers() {
  section('解析器（基于真实页面样本）');
  const rank = P.parseRank(fx('rank.html'));
  ok('排行榜 50 条', rank.items.length === 50);
  ok('排行首条信息正确', rank.items[0].id === 1 && rank.items[0].title === 'A PRESTO破碎的記憶' && rank.items[0].author === '十峰なるせ' && rank.items[0].latestChapterId === 96338 && rank.items[0].updatedAt === '2013-07-08' && rank.items[0].rating === 5);
  ok('排行第 3 条评分 0', rank.items[2].id === 3 && rank.items[2].rating === 0);

  const list = P.parseComicList(fx('list.html'));
  ok('列表 30 条', list.items.length === 30);
  ok('列表最大页码 1845', list.maxPage === 1845);
  ok('列表首条含封面与章节', list.items[0].id === 55355 && /^https:\/\/biccam\.com\/comics\/55355-/.test(list.items[0].cover) && list.items[0].title === '獵人遊戲W');

  const search = P.parseComicList(fx('search.html'));
  ok('搜索「海賊王」11 条', search.items.length === 11 && search.items[0].id === 1128 && search.items[0].title === 'ONE PIECE航海王');

  const d = P.parseDetail(fx('detail_comic1.html'));
  ok('详情标题/作者/状态', d.title === 'A PRESTO破碎的記憶' && d.author === '十峰なるせ' && d.status === '連載中');
  ok('详情元数据', d.year === 2012 && d.region === '日本' && d.tags.join(',') === '魔幻,魔法,少年' && d.updatedAt === '2013-07-08');
  ok('详情简介', d.description.includes('一直裝著人魚的腳的盒子') && d.description.endsWith('零將如何呢？'));
  ok('详情封面', d.cover === 'https://biccam.com/comics/1-16dc49.jpg');
  ok('章节分组', d.chapterGroups.length === 2 && d.chapterGroups[0].name === '單話' && d.chapterGroups[1].name === '番外篇');
  ok('章节总数 17（含 1 个暂缺）', d.chapterCount === 17, String(d.chapterCount));
  const missing = d.chapters.filter((c) => !c.available);
  ok('「第010回暫缺」不可下载', missing.length === 1 && missing[0].id === 10 && /暫缺/.test(missing[0].title));
  ok('可下载章节 16', d.chapters.filter((c) => c.available).length === 16);
  ok('站点顺序为新到旧', d.chapters[0].id === 96338 && d.chapters[1].id === 90930 && d.chapters[15].id === 1 && d.chapters[16].id === 61621);

  const c = P.parseChapter(fx('chapter_96338.html'), 'https://mycomic.com/chapters/96338');
  ok('章节归属作品', c.comicId === 1 && c.comicTitle === 'A PRESTO破碎的記憶');
  ok('章节标题', c.chapterId === 96338 && c.chapterTitle === '第16回');
  ok('章节 28 页', c.pageCount === 28 && c.images.length === 28);
  ok('图片地址与扩展名', c.images[0].url === 'https://biccam.com/chapters/96338/1-6de897.jpg' && c.images[0].ext === 'jpg' && c.images[0].width === 900 && c.images[0].height === 1331);
  ok('图片按页码排序', c.images.every((im, i) => im.index === i + 1));
  ok('上一话导航', c.prevId === 90930 && c.nextId === null);
}

function testTemplate() {
  section('目录模板与排序命名');
  const vars = { comic: 'A PRESTO破碎的記憶', author: '十峰なるせ', chapter: '第16回', chapterId: 96338, chapterIndex: 1, group: '單話', pageIndex: 7, page: 7, ext: 'jpg' };
  ok('默认章节模板', T.renderChapterDir(T.DEFAULT_CHAPTER_DIR_TPL, vars) === 'A PRESTO破碎的記憶/001 - 第16回');
  ok('默认图片名', T.renderImageName(T.DEFAULT_IMAGE_NAME_TPL, vars, 'jpg') === '007.jpg');
  ok('自定义目录顺序', T.renderChapterDir('{chapter}/{comic}', vars) === '第16回/A PRESTO破碎的記憶');
  ok('自定义图片名+扩展名', T.renderImageName('{chapterIndex:2}-{pageIndex:4}.{ext}', vars, 'png') === '01-0007.png');
  ok('非法字符替换', T.renderChapterDir('{comic}/{chapter}', { ...vars, chapter: '第1话: <测试>?*' }) === 'A PRESTO破碎的記憶/第1话_ _测试___');
  ok('去掉 ../ 路径穿越', T.renderChapterDir('../{comic}/..', vars) === 'A PRESTO破碎的記憶');
  ok('补零与非数字', T.renderTemplate('{chapterIndex:3}/{chapter:4}', { chapterIndex: 12, chapter: '番外' }) === '012/番外');
  const pv = T.previewPaths({ downloadDir: 'D:/dl', chapterDirTpl: '{comic}/{chapterIndex:2} {chapter}', imageNameTpl: '{pageIndex:3}', comic: { title: '作品' }, chapter: { id: 5, title: '第1话' } });
  ok('路径预览', pv.relDir === '作品/01 第1话' && pv.fileName === '001.jpg' && pv.fullPath === path.join('D:/dl', '作品', '01 第1话', '001.jpg'));
  ok('来源模板变量', T.renderChapterDir('{source}/{sourceId}/{comic}/{chapterIndex:2}', { comic: '作品', source: '漫画狗', sourceId: 'dogemanga', chapter: '第1话', chapterIndex: 1 }) === '漫画狗/dogemanga/作品/01');
  const pvs = T.previewPaths({ downloadDir: 'D:/dl', chapterDirTpl: '{source}/{comic}', imageNameTpl: '{pageIndex:3}', comic: { title: '作品', sourceName: '拷贝漫画', sourceId: 'copy4000' }, chapter: { id: 'x/y', title: '第1话' } });
  ok('路径预览支持来源变量', pvs.relDir === '拷贝漫画/作品' && pvs.fileName === '001.jpg');
  const pvo = T.previewPaths({ downloadDir: 'D:/dl', chapterDirTpl: '{comic}/{chapterIndex:3} - {chapter}', imageNameTpl: '{pageIndex:3}', comic: { title: '作品' }, chapter: { id: 'a/b', title: '第172话', comicOrder: 172 } });
  ok('路径预览按真实章节序号（comicOrder）', pvo.relDir === '作品/172 - 第172话', pvo.relDir);
}

async function testExport() {
  section('导出 EPUB / CBZ / PDF（合成小书）');
  const root = path.join(os.tmpdir(), 'mycomic-test-' + Date.now());
  const dlDir = path.join(root, 'library');
  const expDir = path.join(root, 'export');
  const comic = { id: 999001, title: '测试漫画', author: '作者甲', authors: ['作者甲'], tags: ['热血', '冒险'], status: '連載中', year: 2026, description: '简介 & <特殊字符>', cover: '', url: 'https://mycomic.com/comics/999001', updatedAt: '2026-12-01', rating: 4 };

  const imgDir1 = path.join(dlDir, comic.title, '01. 第二话');
  const imgDir2 = path.join(dlDir, comic.title, '02. 第一话');
  fs.mkdirSync(imgDir1, { recursive: true });
  fs.mkdirSync(imgDir2, { recursive: true });
  const colors = [[220, 60, 50], [40, 140, 200], [60, 170, 90], [230, 180, 40]];
  let k = 0;
  const mk = async (p, w, h) => { await sharp({ create: { width: w, height: h, channels: 3, background: { r: colors[k % 4][0], g: colors[k % 4][1], b: colors[k % 4][2] } } }).jpeg().toFile(p); k++; };
  await mk(path.join(imgDir1, '001.jpg'), 300, 420);
  await mk(path.join(imgDir1, '002.jpg'), 300, 400);
  await mk(path.join(imgDir2, '001.jpg'), 320, 440);
  await mk(path.join(imgDir2, '002.jpg'), 320, 430);

  const meta = {
    schema: 1, downloadDir: dlDir, comic, updatedAt: new Date().toISOString(),
    chapters: [
      { id: 2002, title: '第一话', group: '单话', orderIndex: 2, dir: `${comic.title}/02. 第一话`, pageCount: 2, missingPages: [], images: [{ index: 1, file: '001.jpg', width: 320, height: 440, ext: 'jpg' }, { index: 2, file: '002.jpg', width: 320, height: 430, ext: 'jpg' }] },
      { id: 2001, title: '第二话', group: '单话', orderIndex: 1, dir: `${comic.title}/01. 第二话`, pageCount: 2, missingPages: [], images: [{ index: 1, file: '001.jpg', width: 300, height: 420, ext: 'jpg' }, { index: 2, file: '002.jpg', width: 300, height: 400, ext: 'jpg' }] },
    ],
  };
  fs.mkdirSync(path.join(dlDir, comic.title), { recursive: true });
  fs.writeFileSync(path.join(dlDir, comic.title, 'manga.json'), JSON.stringify(meta, null, 2));

  const res = await exportBook({ bookDir: path.join(dlDir, comic.title), formats: ['epub', 'cbz', 'pdf'], exportDir: expDir, proxy: '', userAgent: '' });
  ok('导出无错误', res.errors.length === 0, JSON.stringify(res.errors));
  const epubRes = res.results.find((r) => r.format === 'epub');
  const pdfRes = res.results.find((r) => r.format === 'pdf');
  const cbzRes = res.results.filter((r) => r.format === 'cbz');
  ok('三种格式均产出', !!epubRes && !!pdfRes && cbzRes.length === 2, JSON.stringify(res.results.map((r) => r.format)));
  ok('EPUB 53→4 页/2 章', epubRes.pages === 4 && epubRes.chapters === 2);

  // --- EPUB ---
  const zip = await JSZip.loadAsync(fs.readFileSync(epubRes.path));
  const names = Object.keys(zip.files);
  ok('EPUB mimetype 为首个条目', names[0] === 'mimetype', names.slice(0, 3).join(','));
  ok('EPUB mimetype 内容', (await zip.file('mimetype').async('string')) === 'application/epub+zip');
  const opf = await zip.file('OEBPS/content.opf').async('string');
  const nav = await zip.file('OEBPS/nav.xhtml').async('string');
  const ncx = await zip.file('OEBPS/toc.ncx').async('string');
  ok('OPF 元数据', opf.includes('<dc:title>测试漫画</dc:title>') && opf.includes('作者甲') && opf.includes('<dc:language>zh-Hant</dc:language>') && opf.includes('简介 &amp; &lt;特殊字符&gt;') && opf.includes('pre-paginated') && opf.includes('cover-image'));
  ok('EPUB 目录顺序按自定义顺序', nav.indexOf('1. 第二话') > 0 && nav.indexOf('2. 第一话') > nav.indexOf('1. 第二话'));
  ok('EPUB 目录写入页级条目', (nav.match(/<li><a href="text\/c001-p00\d\.xhtml">第 \d 頁<\/a><\/li>/g) || []).length === 2 && nav.includes('第 2 頁'));
  ok('NCX 与导航一致', ncx.includes('1. 第二话') && ncx.includes('2. 第一话') && ncx.indexOf('1. 第二话') < ncx.indexOf('2. 第一话'));
  const spineIds = [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);
  ok('书脊顺序：封面 + 章序页面', spineIds.join(',') === 'cover-page,c001-p001,c001-p002,c002-p001,c002-p002', spineIds.join(','));
  ok('封面来自首章首页', !!zip.file('OEBPS/images/cover.jpg'));
  ok('页面引用图片存在', !!zip.file('OEBPS/images/c001-p001.jpg') && !!zip.file('OEBPS/images/c002-p002.jpg') && !!zip.file('OEBPS/text/c001-p002.xhtml'));
  const page1 = await zip.file('OEBPS/text/c001-p001.xhtml').async('string');
  ok('页面 XHTML 含视口尺寸', page1.includes('width=300, height=420') && page1.includes('../images/c001-p001.jpg'));

  // --- CBZ ---
  const cbz1 = cbzRes.find((r) => r.path.includes('001 第二话'));
  const cbz2 = cbzRes.find((r) => r.path.includes('002 第一话'));
  ok('CBZ 按章命名与顺序', !!cbz1 && !!cbz2, cbzRes.map((r) => r.path).join(' | '));
  const z1 = await JSZip.loadAsync(fs.readFileSync(cbz1.path));
  const info1 = await z1.file('ComicInfo.xml').async('string');
  ok('CBZ 图片与 ComicInfo', z1.file('001.jpg') && z1.file('002.jpg') && info1.includes('<Series>测试漫画</Series>') && info1.includes('<Title>第二话</Title>') && info1.includes('<Number>1</Number>') && info1.includes('<PageCount>2</PageCount>'));
  const z2 = await JSZip.loadAsync(fs.readFileSync(cbz2.path));
  const info2 = await z2.file('ComicInfo.xml').async('string');
  ok('CBZ 第二章编号', info2.includes('<Number>2</Number>') && info2.includes('<Title>第一话</Title>'));

  // --- PDF ---
  const pdf = await PDFDocument.load(fs.readFileSync(pdfRes.path));
  ok('PDF 4 页且元数据正确', pdf.getPageCount() === 4 && pdf.getTitle() === '测试漫画' && pdf.getAuthor() === '作者甲');
  ok('PDF 页面尺寸取自图片', Math.round(pdf.getPage(0).getWidth()) === 300 && Math.round(pdf.getPage(0).getHeight()) === 420 && Math.round(pdf.getPage(2).getWidth()) === 320);
  const pctx = pdf.context;
  const outlines = pctx.lookup(pdf.catalog.get(PDFName.of('Outlines')));
  const siblings = (dict, key) => {
    const out = [];
    for (let cur = dict.get(PDFName.of(key)); cur; ) {
      const item = pctx.lookup(cur);
      out.push(item);
      cur = item.get(PDFName.of('Next'));
    }
    return out;
  };
  const itemTitle = (it) => it.lookup(PDFName.of('Title')).decodeText();
  const destPage = (it) => {
    const dest = pctx.lookup(it.get(PDFName.of('Dest')));
    const ref = dest.get(0).toString();
    return pdf.getPages().findIndex((pg) => pg.ref.toString() === ref);
  };
  const topItems = outlines ? siblings(outlines, 'First') : [];
  ok('PDF 章节书签按章节顺序写入', topItems.map(itemTitle).join('|') === '1. 第二话|2. 第一话', topItems.map(itemTitle).join('|'));
  ok('PDF 章节书签目标页正确', topItems.length === 2 && destPage(topItems[0]) === 0 && destPage(topItems[1]) === 2, topItems.map(destPage).join(','));
  const kids0 = topItems[0] ? siblings(topItems[0], 'First') : [];
  ok('PDF 页级书签与计数正确', kids0.map(itemTitle).join('|') === '第 1 頁|第 2 頁' && destPage(kids0[1]) === 1 && Number(outlines.lookup(PDFName.of('Count')).toString()) === 6 && Number(topItems[0].lookup(PDFName.of('Count')).toString()) === 2, kids0.map(itemTitle).join('|'));
  ok('PDF 打开时显示书签栏', !!pdf.catalog.get(PDFName.of('PageMode')) && pdf.catalog.get(PDFName.of('PageMode')).toString() === '/UseOutlines');

  // --- missing file resilience ---
  fs.renameSync(path.join(imgDir2, '002.jpg'), path.join(imgDir2, '002.jpg.bak'));
  const res2 = await exportBook({ bookDir: path.join(dlDir, comic.title), formats: ['epub'], exportDir: path.join(root, 'export2'), proxy: '', userAgent: '' });
  ok('缺页时导出剩余页面', res2.errors.length === 0 && res2.results[0].pages === 3, JSON.stringify(res2.results));

  console.log('（测试输出目录：' + root + '）');
}

async function testLibrary() {
  section('下载管理：作品库扫描与补缺页');
  const http = require('http');
  const { scanLibrary, repairBook } = require('../src/library');
  const root = path.join(os.tmpdir(), 'mycomic-lib-test-' + Date.now());
  const dlDir = path.join(root, 'library');
  const title = '管理测试漫画';
  const bookDir = path.join(dlDir, title);
  const ch1Dir = path.join(bookDir, '01. 第一话');
  const ch2Dir = path.join(bookDir, '02. 第二话');
  fs.mkdirSync(ch1Dir, { recursive: true });
  fs.mkdirSync(ch2Dir, { recursive: true });
  const jpg = await sharp({ create: { width: 60, height: 80, channels: 3, background: { r: 200, g: 100, b: 50 } } }).jpeg().toBuffer();
  fs.writeFileSync(path.join(ch1Dir, '001.jpg'), jpg);
  fs.writeFileSync(path.join(ch1Dir, '002.jpg'), jpg);
  fs.writeFileSync(path.join(ch2Dir, '001.jpg'), jpg);
  // 无关目录 / 损坏记录应被安全跳过
  fs.mkdirSync(path.join(dlDir, '空目录'), { recursive: true });
  fs.mkdirSync(path.join(dlDir, '坏数据'), { recursive: true });
  fs.writeFileSync(path.join(dlDir, '坏数据', 'manga.json'), '{ not json');

  let badHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/ok.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end(jpg); }
    else { badHits++; res.writeHead(403, { 'Content-Type': 'application/xml' }); res.end('<Error><Code>UserDisable</Code></Error>'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const meta = {
    schema: 1, downloadDir: dlDir, updatedAt: '2026-12-15T10:00:00.000Z',
    comic: { id: 880001, title, author: '测试作者', authors: ['测试作者'], cover: 'https://biccam.com/comics/880001-x.jpg', tags: ['测试'], url: 'https://mycomic.com/comics/880001' },
    chapters: [
      { id: 1, title: '第一话', orderIndex: 1, dir: `${title}/01. 第一话`, pageCount: 2, expectedPages: 2, missingPages: [], images: [{ index: 1, file: '001.jpg', width: 60, height: 80, ext: 'jpg' }, { index: 2, file: '002.jpg', width: 60, height: 80, ext: 'jpg' }], downloadedAt: '2026-12-15T10:00:00.000Z' },
      { id: 2, title: '第二话', orderIndex: 2, dir: `${title}/02. 第二话`, pageCount: 1, expectedPages: 3, missingPages: [2, 3], missingDetail: [{ page: 2, file: '002.jpg', url: `${base}/ok.jpg`, message: 'HTTP 403' }, { page: 3, file: '003.jpg', url: `${base}/bad.jpg`, message: 'HTTP 403' }], images: [{ index: 1, file: '001.jpg', width: 60, height: 80, ext: 'jpg' }], downloadedAt: '2026-12-15T11:00:00.000Z' },
    ],
  };
  fs.writeFileSync(path.join(bookDir, 'manga.json'), JSON.stringify(meta, null, 2));

  try {
    const books = await scanLibrary(dlDir);
    ok('作品库扫描仅返回有效作品', books.length === 1 && books[0].comic.title === title, JSON.stringify(books.map((b) => b.comic.title)));
    ok('作品库统计章节/页数/缺页', books[0].chapterCount === 2 && books[0].pageCount === 3 && books[0].expectedPages === 5 && books[0].missingPages === 2, JSON.stringify({ c: books[0].chapterCount, p: books[0].pageCount, e: books[0].expectedPages, m: books[0].missingPages }));
    ok('作品库作者与路径', books[0].comic.author === '测试作者' && books[0].bookDir === bookDir);
    ok('下载目录不存在时返回空列表', (await scanLibrary(path.join(root, 'no-such-dir'))).length === 0);

    const r = await repairBook({ bookDir, proxy: '', userAgent: 'test' });
    ok('补缺页：可恢复页写回、持续 403 保留', r.repaired === 1 && r.stillMissing === 1 && r.chaptersFixed === 1, JSON.stringify(r).slice(0, 220));
    ok('补缺页：新文件落盘', fs.existsSync(path.join(ch2Dir, '002.jpg')) && fs.readFileSync(path.join(ch2Dir, '002.jpg')).length === jpg.length && !fs.existsSync(path.join(ch2Dir, '003.jpg')));
    ok('补缺页：持续 403 仅尝试有限次数', badHits === 3, 'badHits=' + badHits);
    const after = JSON.parse(fs.readFileSync(path.join(bookDir, 'manga.json'), 'utf8'));
    const rec2 = after.chapters.find((c) => c.id === 2);
    ok('补缺页：manga.json 记录同步更新', rec2.images.map((i) => i.index).join(',') === '1,2' && rec2.pageCount === 2 && rec2.missingPages.join(',') === '3' && rec2.missingDetail.length === 1 && rec2.missingDetail[0].page === 3, JSON.stringify({ idx: rec2.images.map((i) => i.index), pc: rec2.pageCount, mp: rec2.missingPages }));
    ok('补缺页：第一话记录未受影响', after.chapters.find((c) => c.id === 1).images.length === 2);
    const books2 = await scanLibrary(dlDir);
    ok('补缺页后作品库统计更新', books2[0].pageCount === 4 && books2[0].missingPages === 1, JSON.stringify({ p: books2[0].pageCount, m: books2[0].missingPages }));
  } finally {
    server.close();
  }
}

async function testSources() {
  section('站点适配器契约、注册表与服务门面');
  const session = {
    calls: [],
    async fetchHtml(url) {
      this.calls.push(url);
      const u = new URL(url);
      if (u.pathname === '/rank') return { html: fx('rank.html'), finalUrl: url };
      if (u.pathname === '/comics/1') return { html: fx('detail_comic1.html'), finalUrl: url };
      if (u.pathname === '/comics') return { html: fx('search.html'), finalUrl: url };
      if (u.pathname === '/chapters/96338') return { html: fx('chapter_96338.html'), finalUrl: url };
      throw new Error('unexpected test URL: ' + url);
    },
  };
  const registry = createDefaultRegistry({ session, log: () => {} });
  const src = registry.default();
  ok('默认注册 mycomic 适配器且元数据符合契约', src.id === 'mycomic' && src.name.includes('MYCOMIC') && src.baseUrl === 'https://mycomic.com' && src.domains.includes('mycomic.com') && src.imageHosts.includes('biccam.com') && src.capabilities.rank && src.capabilities.list && src.capabilities.search);
  const stub = {
    id: 'stub', name: '示例', baseUrl: 'https://stub.test', domains: ['stub.test'], imageHosts: ['img.stub.test'],
    capabilities: { rank: true, list: true, search: true },
    matches() { return false; }, resolve() {}, rank() {}, list() {}, detail() {}, chapter() {}, imageRequest() {}, isAllowedImageUrl() { return false; },
  };
  delete stub.chapter;
  let invalidErr = '';
  try { validateAdapter(stub); } catch (e) { invalidErr = e.message; }
  ok('契约校验拒绝缺少必需方法的适配器', /chapter/.test(invalidErr));
  ok('适配器识别本站链接、站内路径与无关输入', src.matches('https://mycomic.com/comics/1') && src.matches('mycomic.com/chapters/96338') && src.matches('/rank?sort=-week') && !src.matches('https://example.com/comics/1') && !src.matches('海賊王'));
  ok('图片白名单校验协议与域名边界', src.isAllowedImageUrl('https://biccam.com/chapters/96338/1-6de897.jpg') && !src.isAllowedImageUrl('http://biccam.com/a.jpg') && !src.isAllowedImageUrl('https://biccam.com.evil.test/a.jpg') && !src.isAllowedImageUrl('https://evil.test/biccam.com.jpg'));
  const imgReq = await src.imageRequest('https://biccam.com/a.jpg');
  ok('适配器提供图片请求地址与 Referer 请求头', imgReq.url === 'https://biccam.com/a.jpg' && imgReq.headers.Referer === 'https://mycomic.com/');

  const svc = new ComicService(session, () => {});
  const resolved = svc.resolve('https://mycomic.com/comics/1');
  ok('服务解析作品链接并附带 sourceId', resolved.type === 'comic' && resolved.id === 1 && resolved.sourceId === 'mycomic');
  const kw = svc.resolve('海賊王');
  ok('服务将关键词交给默认站点搜索', kw.type === 'list' && kw.sourceId === 'mycomic' && /[?&]q=/.test(kw.url));
  const unknown = svc.resolve('https://example.com/comics/1');
  ok('未注册站点链接回退到通用解析', unknown.type === 'auto' && unknown.sourceId === 'generic:example.com' && unknown.id === 'https://example.com/comics/1' && unknown.sourceName === 'example.com', JSON.stringify(unknown));
  const rank = await svc.rank({ period: 'week' });
  ok('服务排行榜委托适配器并附带 sourceId', rank.items.length === 50 && rank.sourceId === 'mycomic' && /sort=-week/.test(session.calls[session.calls.length - 1]));
  const list = await svc.list({ q: '海賊王' });
  ok('服务搜索委托适配器并附带 sourceId', list.items.length === 11 && list.sourceId === 'mycomic');
  const d = await svc.detail(1);
  ok('服务作品详情委托 mycomic 适配器', d.title === 'A PRESTO破碎的記憶' && d.chapterCount === 17 && d.sourceId === 'mycomic');
  const c1 = await svc.chapter(96338);
  const c2 = await svc.chapter('https://mycomic.com/chapters/96338');
  ok('服务章节详情支持 ID 与 URL 且附带 sourceId', c1.pageCount === 28 && c2.pageCount === 28 && c1.sourceId === 'mycomic' && c2.sourceId === 'mycomic');
  ok('服务图片校验与请求头委托适配器', svc.isAllowedImageUrl('https://biccam.com/x.jpg') && !svc.isAllowedImageUrl('https://example.com/x.jpg') && (await svc.imageRequest('https://biccam.com/x.jpg')).headers.Referer === 'https://mycomic.com/');
  ok('服务暴露站点信息列表', svc.listSources().length === 5 && svc.listSources()[0].id === 'mycomic' && svc.listSources().some((x) => x.id === 'jmcomic') && svc.defaultSourceId === 'mycomic');

  // 新增站点只需注册适配器即可被路由与调用
  const mock = {
    id: 'example', name: '示例站', baseUrl: 'https://example-manga.test',
    domains: ['example-manga.test'], imageHosts: ['img.example-manga.test'],
    capabilities: { rank: false, list: true, search: false },
    matches(input) { return /example-manga\.test/.test(String(input)); },
    resolve() { return { type: 'comic', id: 42, url: 'https://example-manga.test/comics/42' }; },
    async rank() { throw new Error('not expected'); },
    async list() { return { items: [], maxPage: 1, url: 'https://example-manga.test/comics' }; },
    async detail(target) { return { id: Number(target), title: '示例作品', chapters: [], chapterGroups: [] }; },
    async chapter() { return { chapterId: 1, chapterTitle: '第1话', images: [{ index: 1, url: 'https://img.example-manga.test/1.jpg', ext: 'jpg', width: 10, height: 10 }], pageCount: 1 }; },
    imageRequest(url) { return { url, headers: { Referer: 'https://example-manga.test/' } }; },
    isAllowedImageUrl(url) { return hostMatches(new URL(url).hostname, ['img.example-manga.test']); },
  };
  const reg2 = new SourceRegistry();
  reg2.register(P.createMyComicAdapter({ session }));
  reg2.register(mock);
  const svc2 = new ComicService(session, () => {}, { registry: reg2 });
  const r2 = svc2.resolve('https://example-manga.test/comics/42');
  ok('新站点仅凭适配器即可被链接路由', r2.type === 'comic' && r2.id === 42 && r2.sourceId === 'example');
  const d2 = await svc2.detail(42, { sourceId: 'example' });
  ok('新站点详情按 sourceId 调用对应适配器', d2.title === '示例作品' && d2.sourceId === 'example');
  const img2 = await svc2.imageRequest('https://img.example-manga.test/1.jpg');
  ok('新站点图片白名单与请求头由适配器决定', svc2.isAllowedImageUrl('https://img.example-manga.test/1.jpg') && img2.headers.Referer === 'https://example-manga.test/');
  let capErr = '';
  try { await svc2.rank({ sourceId: 'example' }); } catch (e) { capErr = e.message; }
  ok('能力声明会拦截未实现的功能', /暂不支持排行榜/.test(capErr));
  let dup = false;
  try { reg2.register(mock); } catch (e) { dup = true; }
  ok('重复 id 的适配器注册被拒绝', dup);
}

async function testMoreSources() {
  section('多站点适配器：漫画1234网 / 漫画狗 / 拷贝漫画');
  const W = require('../src/sources/wmh1234');
  const D = require('../src/sources/dogemanga');
  const C = require('../src/sources/copy4000');

  const wCards = W.parseCards(fx('wmh_top.html'));
  ok('漫画1234：列表卡片解析', wCards.items.length === 30 && wCards.items[0].id === 13704 && wCards.items[0].title === '我的微信连三界' && wCards.items[0].cover.startsWith('https://wmh1234.wszwhg.net/'), JSON.stringify(wCards.items[0]));
  const wd = W.parseDetail(fx('wmh_detail.html'), { comicId: 16279, url: 'https://reader.hqread.cc/comic/16279.html' });
  ok('漫画1234：详情元数据与章节', wd.id === 16279 && wd.title === '一人之下' && wd.author.includes('米二') && wd.status === '连载中' && wd.tags.length === 12 && wd.chapterCount > 900 && wd.chapters[0].id === '16279/4033513' && wd.chapters[0].title === '788 入职', JSON.stringify({ t: wd.title, a: wd.author, s: wd.status, tags: wd.tags.length, n: wd.chapterCount, first: wd.chapters[0] }));
  const wc = W.parseChapter(fx('wmh_chapter.html'), 'https://reader.hqread.cc/comic/16279/4033513.html');
  ok('漫画1234：章节图片解析', wc.chapterId === '16279/4033513' && wc.comicId === 16279 && wc.comicTitle === '一人之下' && wc.chapterTitle === '788 入职' && wc.pageCount === 20 && wc.images[0].index === 1 && wc.images[0].ext === 'webp' && /st=/.test(wc.images[0].url) && wc.images[19].index === 20, JSON.stringify({ c: wc.chapterId, n: wc.pageCount, first: wc.images[0] }));

  const dHome = D.parseCards(fx('doge_home.html'));
  const dSearch = D.parseCards(fx('doge_search.html'));
  ok('漫画狗：排行/搜索卡片解析', dHome.items.length === 23 && dHome.items[0].id === 'gt9rgUMw' && dHome.items[0].title === '海賊王' && dHome.items[0].author === '尾田榮一郎' && dSearch.items.length === 24 && dSearch.items[0].title === '海賊王資料設定集', JSON.stringify([dHome.items[0], dSearch.items[0]]));
  const dd = D.parseDetail(fx('doge_detail.html'), 'dVrd8Lc8');
  ok('漫画狗：详情元数据与章节', dd.id === 'dVrd8Lc8' && dd.title === '海怪狱卒' && dd.author.includes('タカヒロ') && dd.status === '連載中' && dd.updatedAt === '10 月 10 日' && /images\/manga-thumbnails\/dVrd8Lc8\.jpg$/.test(dd.cover) && dd.description.startsWith('一天') && dd.chapterCount === 49 && dd.chapters[0].id === 'GdXo0VC8' && dd.chapters[0].title === '第46话' && dd.chapters[48].title === '第1话', JSON.stringify({ t: dd.title, s: dd.status, u: dd.updatedAt, n: dd.chapterCount, first: dd.chapters[0], last: dd.chapters[48] }));
  const dc = D.parseChapter(fx('doge_chapter.html'), 'https://dogemanga.com/p/GdXo0VC8');
  ok('漫画狗：章节图片解析', dc.chapterId === 'GdXo0VC8' && dc.comicId === 'dVrd8Lc8' && dc.comicTitle === '海怪狱卒' && dc.chapterTitle === '第46话' && dc.pageCount === 28 && dc.images[0].index === 1 && dc.images[0].url === 'https://dogemanga.com/images/pages/GdXo0VC8.jpg' && dc.images[27].index === 28, JSON.stringify({ n: dc.pageCount, first: dc.images[0], last: dc.images[27] }));

  const cSearch = C.parseCards(fx('copy_search.html'));
  const cRank = C.parseRank(fx('copy_rank.html'));
  ok('拷贝漫画：搜索/排行卡片解析', cSearch.items.length === 6 && cSearch.items[1].id === 'haiguaiyuzhu' && cSearch.items[1].title === '海怪獄卒' && cSearch.items[1].author === '户流ケイ' && cRank.items.length === 12 && cRank.items[0].rank === 1 && cRank.items[0].id === 'naoodngxueshenghui', JSON.stringify([cSearch.items[1], cRank.items[0]]));
  const cd = C.parseDetail(fx('copy_detail.html'), 'haiguaiyuzhu');
  ok('拷贝漫画：详情元数据与章节顺序', cd.id === 'haiguaiyuzhu' && cd.title === '海怪獄卒' && cd.author === '户流ケイ, タカヒロ' && cd.status === '連載中' && cd.updatedAt === '2026-10-11' && cd.tags.join(',') === '後宮,节操,冒險' && cd.chapterCount === 50 && cd.chapters[0].title === '第46话' && cd.chapters[49].title === '第01话' && cd.chapters[0].id === 'haiguaiyuzhu/642c0144-c4cc-11f1-9e6a-fa163e02432f', JSON.stringify({ t: cd.title, a: cd.author, n: cd.chapterCount, first: cd.chapters[0], last: cd.chapters[49] }));
  const cc = C.parseChapter(fx('copy_chapter.html'), 'https://copy4000.com/comic/haiguaiyuzhu/chapter/f36b16ec-2926-11ed-8b33-024352452ce0');
  ok('拷贝漫画：章节内容解密为全部图片', cc.comicId === 'haiguaiyuzhu' && cc.comicTitle === '海怪獄卒' && cc.chapterTitle === '第01话' && cc.pageCount === 69 && cc.images[0].index === 1 && cc.images[0].url.startsWith('https://sh.mangafunb.fun/') && cc.images[68].index === 69, JSON.stringify({ n: cc.pageCount, first: cc.images[0], last: cc.images[68] }));
  const fakeHtml = '<html><body><script>var cct = "bad"; var contentKey = "x";</script></body></html>';
  ok('拷贝漫画：缺少有效加密数据时安全返回空结果', C.decryptImages(fakeHtml) === null);

  // 链接路由与图片白名单（不触发网络）
  const svc = new ComicService({ fetchHtml: async () => { throw new Error('not called'); } }, () => {});
  const r1 = svc.resolve('https://reader.hqread.cc/comic/16279/4033513.html');
  const r2 = svc.resolve('https://dogemanga.com/m/dVrd8Lc8');
  const r3 = svc.resolve('https://copy4000.com/comic/haiguaiyuzhu');
  const r4 = svc.resolve('https://copy4000.com/comic/haiguaiyuzhu/chapter/f36b16ec-2926-11ed-aa33-024352452ce0');
  ok('新站点链接按域名路由到对应适配器', r1.sourceId === 'wmh1234' && r1.type === 'chapter' && r1.id === '16279/4033513' && r2.sourceId === 'dogemanga' && r2.type === 'comic' && r2.id === 'dVrd8Lc8' && r3.sourceId === 'copy4000' && r3.type === 'comic' && r3.id === 'haiguaiyuzhu' && r4.sourceId === 'copy4000' && r4.type === 'chapter' && r4.id === 'haiguaiyuzhu/f36b16ec-2926-11ed-aa33-024352452ce0', JSON.stringify([r1, r2, r3, r4]));
  ok('新站点图片白名单由各自适配器判断', svc.isAllowedImageUrl('https://wmh1234.wszwhg.net/kantu/a.webp') && svc.isAllowedImageUrl('https://dogemanga.com/images/pages/x.jpg') && svc.isAllowedImageUrl('https://sh.mangafunb.fun/h/x/a.jpg') && svc.isAllowedImageUrl('https://sr.mangafunb.fun/r/x/cover.jpg') && !svc.isAllowedImageUrl('https://example.com/x.jpg'));
  const dReq = await svc.imageRequest('https://dogemanga.com/images/pages/x.jpg');
  const cReq = await svc.imageRequest('https://sh.mangafunb.fun/h/x/a.jpg');
  ok('新站点图片请求头使用站点 Referer', dReq.headers.Referer === 'https://dogemanga.com/' && cReq.headers.Referer === 'https://copy4000.com/');
}


async function testGeneric() {
  section('通用解析（阶段 A）与嗅探核心（阶段 B）');
  const G = require('../src/sources/generic');
  const { normalizeSniffCandidates, pickNextChapterUrl } = require('../src/sniffer-core');
  const detailUrl = 'https://example-manga.test/comic/42';
  const chapterUrl = 'https://example-manga.test/comic/42/chapter/2';
  const detailHtml = fx('generic_detail.html');
  const chapterHtml = fx('generic_chapter.html');

  const da = G.analyzePage(detailHtml, detailUrl);
  ok('通用解析：作品页分类为 detail', da.kind === 'detail' && da.chapterLinks.length === 3, JSON.stringify({ kind: da.kind, links: da.chapterLinks.map((l) => l.title) }));
  const gd = G.parseGenericDetail(detailHtml, detailUrl, da);
  ok('通用解析：作品标题/封面/作者/简介', gd.title === '示例作品' && gd.cover === 'https://img.example-manga.test/covers/42.jpg' && gd.author === '作者甲' && gd.description === '示例简介文本' && gd.generic === true, JSON.stringify({ t: gd.title, c: gd.cover, a: gd.author }));
  ok('通用解析：章节按 DOM 顺序绝对化并去噪', gd.chapterCount === 3 && gd.chapters.map((c) => c.title).join(',') === '第3话,第2话,第1话' && gd.chapters.every((c) => c.id.startsWith('https://example-manga.test/comic/42/chapter/') && c.available), gd.chapters.map((c) => c.id).join(' | '));

  const ca = G.analyzePage(chapterHtml, chapterUrl);
  ok('通用解析：章节页分类为 chapter', ca.kind === 'chapter', ca.kind);
  const gc = G.parseGenericChapter(chapterHtml, chapterUrl, ca);
  ok('通用解析：章节图片提取与噪图过滤', gc.pageCount === 4 && gc.images.map((i) => i.index).join(',') === '1,2,3,4' && gc.images[0].url === 'https://example-manga.test/images/ch/42/2/001.jpg' && gc.images[1].url === 'https://example-manga.test/images/ch/42/2/002.jpg' && gc.images[2].url === 'https://example-manga.test/images/ch/42/2/003.jpg' && gc.images[3].url === 'https://cdn2.example-manga.test/pages/a/004.webp' && gc.images[3].ext === 'webp', JSON.stringify(gc.images.map((i) => i.url)));
  ok('通用解析：未识别页面返回空分类', G.analyzePage(fx('generic_unknown.html'), 'https://example-manga.test/blank').kind === '');

  // 真实站点 311s：章节链接很多、推荐封面同目录，不能被误判为章节页
  const manyUrl = 'https://www.311s.test/comic_9000.html';
  const ma = G.analyzePage(fx('generic_many_chapters.html'), manyUrl);
  const md = G.parseGenericDetail(fx('generic_many_chapters.html'), manyUrl, ma);
  ok('通用解析：多章节作品页分类为 detail（推荐封面不干扰）', ma.kind === 'detail' && ma.chapterLinks.length === 24 && ma.images.length === 7 && ma.dominantCount === 7, JSON.stringify({ kind: ma.kind, links: ma.chapterLinks.length, imgs: ma.images.length, dom: ma.dominantCount }));
  ok('通用解析：多章节作品页标题取 h1 并解析全部章节', md.title === '示例长篇' && md.chapterCount === 24 && md.chapters[0].title === '第1回 测试章节 1' && md.chapters[23].title === '第24回 测试章节 24' && md.chapters[23].id === 'https://www.311s.test/chapter_9000_324.html', JSON.stringify({ t: md.title, n: md.chapterCount, first: md.chapters[0], last: md.chapters[23] }));

  // 真实站点 yaimer：顶部“开始阅读”与章节列表同链接，后面真实章节名应覆盖按钮文案；隐藏副本与日期需清理
  const actUrl = 'https://bx.yaimer.test/manga/detail/2383';
  const aa = G.analyzePage(fx('generic_action_duplicate.html'), actUrl);
  const ad = G.parseGenericDetail(fx('generic_action_duplicate.html'), actUrl, aa);
  ok('通用解析：开始阅读按钮不覆盖真实章节名', aa.kind === 'detail' && ad.chapterCount === 4 && ad.chapters.map((c) => c.title).join(',') === '第01卷,第02卷,第03卷,附篇01 放课后' && ad.chapters[0].id === 'https://bx.yaimer.test/manga/chapter/14602' && ad.chapters.every((c) => !/开始阅读|2026-12-09|第01卷第01卷/.test(c.title)), JSON.stringify(ad.chapters));
  ok('通用解析：广告域名与广告路径图片过滤', !G.isLikelyContentImage('https://pagead2.googlesyndication.com/pagead/imgad?id=1') && !G.isLikelyContentImage('https://ad.example.test/adserver/300x250.jpg') && G.isLikelyContentImage('https://cdn.example-manga.test/reader/001.jpg'));

  const fetched = [];
  const mockSession = { async fetchHtml(url) {
    fetched.push(url);
    if (url === detailUrl) return { html: detailHtml, finalUrl: detailUrl };
    if (url === chapterUrl) return { html: chapterHtml, finalUrl: chapterUrl };
    if (url === 'https://example-manga.test/comic/42/chapter/1') return { html: fx('generic_unknown.html'), finalUrl: url };
    throw new Error('unexpected: ' + url);
  } };
  const tmpDir = path.join(os.tmpdir(), 'mycomic-generic-test-' + Date.now());
  const adapter = G.createGenericAdapter({ session: mockSession, dataDir: tmpDir });
  const d2 = await adapter.detail(detailUrl);
  ok('通用解析：detail 返回规范化结构', d2.id === detailUrl && d2.url === detailUrl && d2.title === '示例作品' && d2.chapterCount === 3 && d2.sourceId === 'generic:example-manga.test' && d2.sourceName === 'example-manga.test', JSON.stringify({ id: d2.id, sid: d2.sourceId }));
  const c2 = await adapter.chapter(d2.chapters[1].id);
  ok('通用解析：chapter 取章节图片', c2.pageCount === 4 && c2.chapterId === chapterUrl && c2.sourceId === 'generic:example-manga.test');
  ok('通用解析：记录封面与图片域名白名单', adapter.isAllowedImageUrl('https://img.example-manga.test/covers/42.jpg') && adapter.isAllowedImageUrl('https://cdn2.example-manga.test/pages/a/004.webp') && !adapter.isAllowedImageUrl('https://evil.test/x.jpg'));
  const req = adapter.imageRequest('https://cdn2.example-manga.test/pages/a/004.webp');
  ok('通用解析：图片请求附带站点 Referer', req.headers.Referer === 'https://example-manga.test/', JSON.stringify(req.headers));
  ok('通用解析：域名白名单持久化到数据目录', fs.existsSync(path.join(tmpDir, 'generic-hosts.json')));
  const adapter2 = G.createGenericAdapter({ session: mockSession, dataDir: tmpDir });
  ok('通用解析：重启后仍放行已记录域名', adapter2.isAllowedImageUrl('https://cdn2.example-manga.test/pages/a/004.webp') && adapter2.imageRequest('https://cdn2.example-manga.test/x.jpg').headers.Referer === 'https://example-manga.test/');

  // 直接粘贴章节页链接：detail 包装为单章作品
  const d3 = await adapter.detail(chapterUrl);
  ok('通用解析：章节链接也可直接打开', d3.chapterCount === 1 && d3.chapters[0].id === chapterUrl && d3.chapters[0].title === '第2话' && d3.sourceId === 'generic:example-manga.test', JSON.stringify(d3.chapters));
  let failMsg = '';
  try { await adapter.detail('https://example-manga.test/comic/42/chapter/1'); } catch (e) { failMsg = e.message; }
  ok('通用解析：无法识别时给出明确错误', /未能.*识别|嗅探阅读/.test(failMsg), failMsg);

  const svc = new ComicService(mockSession, () => {}, { dataDir: tmpDir });
  const r1 = svc.resolve(detailUrl);
  ok('回退路由：未知站点链接解析为 auto 并带 generic:host', r1.type === 'auto' && r1.id === detailUrl && r1.sourceId === 'generic:example-manga.test' && r1.sourceName === 'example-manga.test', JSON.stringify(r1));
  const det = await svc.detail(detailUrl, { sourceId: 'generic:example-manga.test' });
  ok('回退路由：detail 经服务补充来源并可取图', det.title === '示例作品' && det.sourceId === 'generic:example-manga.test' && svc.isAllowedImageUrl('https://img.example-manga.test/covers/42.jpg'));
  const ch = await svc.chapter(chapterUrl, { sourceId: 'generic:example-manga.test' });
  ok('回退路由：chapter 经服务返回图片并保持 sourceId', ch.pageCount === 4 && ch.sourceId === 'generic:example-manga.test' && ch.sourceName === 'example-manga.test');
  ok('回退路由：listSources 仍只列专用站点', svc.listSources().length === 5 && svc.listSources().some((x) => x.id === 'jmcomic'));

  // 嗅探核心：DOM 顺序 + 同站网络补充 + 过滤小图/blob/广告
  const sniffPage = 'https://x.test/comic/1/chapter/2';
  const sniffed = normalizeSniffCandidates(
    [{ src: 'https://x.test/reader/1.jpg', w: 800, h: 1200 }, { src: 'https://x.test/img/logo.png', w: 100, h: 40 }, { src: 'https://x.test/reader/2.jpg', w: 0, h: 0 }, { src: 'blob:https://x.test/abc', w: 900, h: 1200 }],
    ['https://x.test/reader/1.jpg', 'https://x.test/reader/3.webp', 'https://x.test/ads/banner.jpg'],
    sniffPage,
  );
  ok('嗅探核心：DOM 顺序 + 同站网络补充 + 过滤小图/blob/广告', sniffed.map((i) => i.url).join('|') === 'https://x.test/reader/1.jpg|https://x.test/reader/2.jpg|https://x.test/reader/3.webp' && sniffed[2].ext === 'webp', sniffed.map((i) => i.url).join('|'));
  const sniffAd = normalizeSniffCandidates(
    [
      { src: 'https://x.test/reader/1.jpg', w: 800, h: 1200 },
      { src: 'https://x.test/files/970x120.jpg', w: 970, h: 120 },
      { src: 'https://x.test/pic/adbox/900x1200.jpg', w: 900, h: 1200, ad: true },
      { currentSrc: '', src: 'https://x.test/static/blank.jpg', dataOriginal: 'https://x.test/reader/lazy-4.webp', w: 0, h: 0 },
    ],
    ['https://pagead2.googlesyndication.com/pagead/imgad?id=abc', 'https://x.test/reader/extra-same-site.jpg', 'https://ads.other.test/reader/fake.jpg'],
    sniffPage,
  );
  ok('嗅探核心：广告容器/横条广告/第三方广告被过滤，懒加载属性可用', sniffAd.map((i) => i.url).join('|') === 'https://x.test/reader/1.jpg|https://x.test/reader/lazy-4.webp|https://x.test/reader/extra-same-site.jpg', sniffAd.map((i) => i.url).join('|'));
  const sniffFallback = normalizeSniffCandidates(
    [],
    ['https://pagead2.googlesyndication.com/pagead/imgad?id=x', 'https://x.test/ads/banner.jpg', 'https://x.test/reader/css-bg.webp'],
    'https://x.test/comic/1',
  );
  ok('嗅探核心：DOM 无图时网络兜底仍过滤广告', sniffFallback.map((i) => i.url).join('|') === 'https://x.test/reader/css-bg.webp', sniffFallback.map((i) => i.url).join('|'));
  ok('嗅探核心：下一章链接识别', pickNextChapterUrl(chapterHtml, chapterUrl) === 'https://example-manga.test/comic/42/chapter/3', pickNextChapterUrl(chapterHtml, chapterUrl));
  ok('嗅探核心：无下一章时返回空', pickNextChapterUrl(detailHtml, detailUrl) === '' && pickNextChapterUrl(chapterHtml.replace('下一话', '返回目录').replace('/comic/42/chapter/3', '/comic/42'), chapterUrl) === '', pickNextChapterUrl(chapterHtml.replace('下一话', '返回目录'), chapterUrl));
  ok('嗅探核心：rel=next 优先', pickNextChapterUrl('<a href="/a/1">上一话</a><a rel="next" href="/a/3">继续</a><a href="/a/4">下一话</a>', 'https://example-manga.test/a/2') === 'https://example-manga.test/a/3');
}


async function testRules() {
  section('声明式规则包（阶段 C）');
  const E = require('../src/rules/engine');
  const R = require('../src/rules/store');
  const G = require('../src/sources/generic');
  const tpl = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules', 'templates', 'example.rule.json'), 'utf8'));
  ok('规则校验：示例模板通过', E.validateRule(tpl).id === 'example-site');
  let bad = '';
  try { E.validateRule({ id: 'bad id!', name: 'x', domains: ['a.test'], chapter: { images: {} } }); } catch (e) { bad = e.message; }
  ok('规则校验：拒绝非法 id', /id 无效/.test(bad), bad);
  bad = '';
  try { E.validateRule({ id: 'no-domain', name: 'x', domains: [], chapter: { images: {} } }); } catch (e) { bad = e.message; }
  ok('规则校验：拒绝空域名', /domains/.test(bad), bad);
  bad = '';
  try { E.validateRule({ id: 'bad-re', name: 'x', domains: ['a.test'], comic: { chapters: { selector: 'a', filter: { urlRegex: '(' } } } }); } catch (e) { bad = e.message; }
  ok('规则校验：拒绝无效正则', /正则无效/.test(bad), bad);
  bad = '';
  try { E.validateRule({ id: 'no-sections', name: 'x', domains: ['a.test'] }); } catch (e) { bad = e.message; }
  ok('规则校验：至少需要作品页或章节页其一', /至少需要/.test(bad), bad);

  const rule = {
    id: 'rule-site', name: '规则测试站', version: 1, domains: ['rule.test'], imageHosts: ['img.rule.test'], referer: 'https://www.rule.test/',
    comic: {
      urlPattern: '/r/\\d+$',
      title: ['.book-name'], cover: ['#main-cover@data-cover'], author: ['.author-box'], description: ['.intro'], tags: ['.tag-list a'],
      chapters: { selector: '.eps a.ep', title: '@text', url: '@href', group: '话', filter: { urlRegex: '/r/\\d+/\\d+$' } },
    },
    chapter: {
      urlPattern: '/r/\\d+/\\d+$', title: ['.ep-title'], comicTitle: ['.book-name'],
      images: { selector: '.reader img', url: ['@data-original', '@src'], excludeUrlRegex: 'sprite', minWidth: 100 },
    },
  };
  const ruleDetailHtml = `<html><head><title>规则测试作品 - 规则站</title><meta property="og:description" content="不应用这个简介"></head><body>
    <h1 class="book-name">规则测试作品</h1><div class="author-box">作者乙</div>
    <img id="main-cover" data-cover="https://img.rule.test/c/9.jpg">
    <div class="tag-list"><a>标签A</a><a>标签B</a></div><p class="intro">规则简介</p>
    <ul class="eps"><li><a class="ep" href="/r/9/3">第3话 暫缺</a></li><li><a class="ep" href="/r/9/2">第2话</a></li><li><a class="ep" href="/r/9/1">第1话</a></li><li><a class="ep" href="/about">关于</a></li></ul>
  </body></html>`;
  const ruleChapterHtml = `<html><head><title>第2话 - 规则测试作品</title></head><body>
    <h2 class="ep-title">第2话</h2><span class="book-name">规则测试作品</span>
    <div class="reader">
      <img data-original="/img/2/1.jpg" width="800" height="1200">
      <img src="/img/2/2.jpg" width="90" height="90">
      <img src="https://img.rule.test/2/3.webp">
      <img src="/img/2/sprite.png">
      <img src="/img/2/4.jpg">
    </div></body></html>`;
  const baseUrl = 'https://rule.test/r/9';
  const chapterUrl = 'https://rule.test/r/9/2';
  const rd = E.parseRuleDetail(rule, ruleDetailHtml, baseUrl);
  ok('规则解析：作品标题/封面/作者/简介/标签按规则覆盖', rd.title === '规则测试作品' && rd.cover === 'https://img.rule.test/c/9.jpg' && rd.author === '作者乙' && rd.description === '规则简介' && rd.tags.join(',') === '标签A,标签B' && rd.sourceName === '规则测试站' && rd.ruleId === 'rule-site', JSON.stringify({ t: rd.title, c: rd.cover, a: rd.author, d: rd.description, tags: rd.tags }));
  ok('规则解析：章节选择器过滤与暂缺标记', rd.chapters.length === 3 && rd.chapters.map((c) => c.title).join(',') === '第3话 暫缺,第2话,第1话' && rd.chapters[0].available === false && rd.chapters[1].available === true && rd.chapters[1].id === chapterUrl, JSON.stringify(rd.chapters));
  const rc = E.parseRuleChapter(rule, ruleChapterHtml, chapterUrl);
  ok('规则解析：图片属性顺序/正则排除/最小宽度', rc.pageCount === 3 && rc.images.map((i) => i.url).join('|') === 'https://rule.test/img/2/1.jpg|https://img.rule.test/2/3.webp|https://rule.test/img/2/4.jpg' && rc.images[0].width === 800 && rc.images[1].ext === 'webp' && rc.chapterTitle === '第2话' && rc.comicTitle === '规则测试作品' && rc.ruleId === 'rule-site', JSON.stringify(rc.images));
  ok('规则类型判定：URL 模式优先', E.chooseRuleKind(rule, baseUrl, 'chapter') === 'comic' && E.chooseRuleKind(rule, chapterUrl, 'detail') === 'chapter');

  const tmpRoot = path.join(os.tmpdir(), 'mycomic-rules-test-' + Date.now());
  const userDir = path.join(tmpRoot, 'userrules');
  const dataDir = path.join(tmpRoot, 'userdata');
  fs.mkdirSync(userDir, { recursive: true });
  const builtinDir = path.join(__dirname, '..', 'rules');
  const store = new R.RuleStore({ builtinDir, userDir, log: () => {} });
  const builtinGzm = store.list().find((r) => r.id === 'guazimanhua');
  ok('规则仓库：内置瓜子漫画规则可加载且无解析错误', !!builtinGzm && builtinGzm.origin === 'builtin' && store.errors.length === 0 && store.list().length === 1, JSON.stringify({ rules: store.list().map((r) => r.id), errors: store.errors }));
  const imp = store.importPayload({ rules: [rule, { id: 'broken-rule' }] });
  ok('规则仓库：导入有效规则并报告无效项', imp.imported.length === 1 && imp.imported[0].id === 'rule-site' && imp.errors.length === 1 && store.list().find((r) => r.id === 'rule-site').origin === 'user' && store.list().length === 2, JSON.stringify({ imported: imp.imported, errors: imp.errors }));
  ok('规则仓库：按域名后缀匹配规则', store.match('https://rule.test/r/9').length === 1 && store.match('https://m.rule.test/r/9').length === 1 && store.match('https://other.test/r/9').length === 0 && store.match('https://www.guazimanhua.com/comic.php?id=1').length === 1);

  // 真实站点规则：瓜子漫画（样本为真实页面）
  const gzmRule = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules', 'guazimanhua.json'), 'utf8'));
  const gzmDetailUrl = 'https://www.guazimanhua.com/comic.php?id=18741';
  const gzmChapterUrl = 'https://www.guazimanhua.com/chapter.php?id=2631909';
  const gd = E.parseRuleDetail(gzmRule, fx('gzm_detail.html'), gzmDetailUrl);
  ok('瓜子漫画规则：作品标题/作者/封面/简介', gd.title === '重生水浒世界之最强武大郎' && gd.author === '喵喵动漫,喵喵文化' && gd.authors.join(',') === '喵喵动漫,喵喵文化' && gd.cover === 'https://img.guazicdn.com/th/comics/cover/16118/260421/cover.webp' && gd.description.startsWith('现代青年武植穿越水浒世界') && gd.sourceName === '瓜子漫画' && gd.ruleId === 'guazimanhua', JSON.stringify({ t: gd.title, a: gd.author, c: gd.cover, s: gd.sourceName }));
  ok('瓜子漫画规则：章节列表 121 章且按站点顺序', gd.chapterCount === 121 && gd.chapters[0].title === '118 忠肝义胆' && gd.chapters[0].id === gzmChapterUrl && gd.chapters[120].title === '0 预告' && gd.chapters.every((c) => c.id.startsWith('https://www.guazimanhua.com/chapter.php?id=') && c.available), JSON.stringify({ n: gd.chapterCount, first: gd.chapters[0], last: gd.chapters[120] }));
  const gc = E.parseRuleChapter(gzmRule, fx('gzm_chapter.html'), gzmChapterUrl);
  ok('瓜子漫画规则：章节标题/所属作品/56 页图片', gc.chapterTitle === '118 忠肝义胆' && gc.comicTitle === '重生水浒世界之最强武大郎' && gc.pageCount === 56 && gc.images[0].index === 1 && gc.images[0].ext === 'webp' && gc.images[0].url === 'https://img.guazicdn.com/mh1234/comics/44399/4045157/0000-f9316e4ceef738aa.webp' && gc.images[55].url.endsWith('/0055-d3026d3a298d89c7.webp') && gc.ruleId === 'guazimanhua', JSON.stringify({ t: gc.chapterTitle, c: gc.comicTitle, n: gc.pageCount, first: gc.images[0] }));
  ok('瓜子漫画规则：URL 模式区分作品页与章节页', E.chooseRuleKind(gzmRule, gzmDetailUrl, 'chapter') === 'comic' && E.chooseRuleKind(gzmRule, gzmChapterUrl, 'detail') === 'chapter');
  // 用户规则覆盖内置同名规则
  const dupBuiltinDir = path.join(tmpRoot, 'builtin');
  fs.mkdirSync(dupBuiltinDir, { recursive: true });
  fs.writeFileSync(path.join(dupBuiltinDir, 'dup.json'), JSON.stringify({ ...rule, id: 'dup-site', name: '内置版本', domains: ['dup.test'] }));
  const storeDup = new R.RuleStore({ builtinDir: dupBuiltinDir, userDir: path.join(tmpRoot, 'user2'), log: () => {} });
  storeDup.importPayload({ ...rule, id: 'dup-site', name: '用户版本', domains: ['dup.test'] });
  const dupEntry = storeDup.list().find((r) => r.id === 'dup-site');
  ok('规则仓库：用户规则优先于内置同名规则', dupEntry && dupEntry.name === '用户版本' && dupEntry.origin === 'user' && storeDup.list().length === 1, JSON.stringify(storeDup.list()));

  // 接入通用适配器的规则优先与回退
  const mockSession = { async fetchHtml(url) {
    if (url === baseUrl) return { html: ruleDetailHtml, finalUrl: url };
    if (url === chapterUrl) return { html: ruleChapterHtml, finalUrl: url };
    if (url === 'https://rule.test/r/7') return { html: '<html><head><title>回退作品 - 站</title><meta property="og:title" content="回退作品"></head><body><h1>回退作品</h1><div class="chapter-list"><a href="/r/7/1">第1话</a><a href="/r/7/2">第2话</a></div></body></html>', finalUrl: url };
    if (url === 'https://other.test/blank') return { html: fx('generic_unknown.html'), finalUrl: url };
    throw new Error('unexpected: ' + url);
  } };
  const brokenRule = { id: 'broken-fallback', name: '失效规则站', domains: ['rule.test'], comic: { chapters: { selector: '.never-match' } } };
  store.importPayload(brokenRule);
  const adapter = G.createGenericAdapter({ session: mockSession, dataDir: dataDir, rules: store });
  const dRule = await adapter.detail(baseUrl);
  ok('规则接入：命中规则时使用规则解析', dRule.ruleId === 'rule-site' && dRule.chapters.length === 3 && dRule.author === '作者乙' && adapter.isAllowedImageUrl('https://img.rule.test/c/9.jpg'), JSON.stringify({ id: dRule.ruleId, n: dRule.chapters.length }));
  const cRule = await adapter.chapter(chapterUrl);
  ok('规则接入：章节图片与规则 Referer 生效', cRule.ruleId === 'rule-site' && cRule.pageCount === 3 && adapter.imageRequest('https://img.rule.test/2/3.webp').headers.Referer === 'https://www.rule.test/', JSON.stringify(adapter.imageRequest('https://img.rule.test/2/3.webp')));
  // 规则命中但选择器失配 -> 回退启发式
  const dFallback = await adapter.detail('https://rule.test/r/7');
  ok('规则接入：规则解析失败时回退通用启发式', !dFallback.ruleId && dFallback.title === '回退作品' && dFallback.chapters.length === 2, JSON.stringify({ title: dFallback.title, n: dFallback.chapters.length, rid: dFallback.ruleId }));
  const svc = new ComicService(mockSession, () => {}, { dataDir, rules: store });
  const rAuto = svc.resolve(baseUrl);
  const sDetail = await svc.detail(baseUrl, { sourceId: rAuto.sourceId });
  ok('规则接入：服务路由到 generic:host 并命中规则', rAuto.type === 'auto' && rAuto.sourceId === 'generic:rule.test' && sDetail.ruleId === 'rule-site' && svc.clearGenericCache() === undefined, JSON.stringify({ sid: sDetail.sourceId, rid: sDetail.ruleId }));
  const removed = store.removeUserRule('rule-site');
  ok('规则仓库：用户规则可删除且缓存清理后不再命中', removed.rules.every((r) => r.id !== 'rule-site'), JSON.stringify(removed.rules.map((r) => r.id)));
  adapter.clearCache();
  const afterRemove = await adapter.detail(baseUrl);
  ok('规则仓库：删除后回退启发式或规则列表不再包含该规则', afterRemove.ruleId === undefined || afterRemove.ruleId !== 'rule-site', JSON.stringify({ rid: afterRemove.ruleId, n: afterRemove.chapters && afterRemove.chapters.length }));
  let rmErr = '';
  try { store.removeUserRule('rule-site'); } catch (e) { rmErr = e.message; }
  ok('规则仓库：删除不存在的规则报错', /未找到/.test(rmErr), rmErr);

  // 远程更新（本地 HTTP 服务）
  const http = require('http');
  const remotePack = { name: 'remote-test', version: 2, updatedAt: '2026-12-16', rules: [{ ...rule, id: 'remote-site', name: '远程规则站', domains: ['remote.test'] }, { id: 'bad remote', name: '无效' }] };
  const server = http.createServer((req, res) => {
    if (req.url === '/pack.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(remotePack)); }
    else { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const srvBase = 'http://127.0.0.1:' + server.address().port;
  try {
    const remoteStore = new R.RuleStore({ builtinDir: path.join(tmpRoot, 'none'), userDir: path.join(tmpRoot, 'user3'), log: () => {} });
    const up = await remoteStore.updateRemote({ url: srvBase + '/pack.json', proxy: '' });
    ok('远程规则更新：拉取并筛选有效规则', up.total === 2 && up.valid === 1 && up.errors.length === 1 && up.rules.length === 1 && up.rules[0].id === 'remote-site' && up.rules[0].origin === 'remote', JSON.stringify({ t: up.total, v: up.valid, e: up.errors.length, r: up.rules }));
    ok('远程规则更新：规则包持久化并匹配域名', fs.existsSync(path.join(tmpRoot, 'user3', 'remote-pack.json')) && remoteStore.match('https://remote.test/comic/1').some((r) => r.id === 'remote-site'));
    let nf = '';
    try { await remoteStore.updateRemote({ url: srvBase + '/missing.json', proxy: '' }); } catch (e) { nf = e.message; }
    ok('远程规则更新：无法下载时报错', /HTTP 404/.test(nf), nf);
  } finally { server.close(); }

  // 内置 pack 与规则文件格式错误不阻塞加载
  const errDir = path.join(tmpRoot, 'errdir');
  fs.mkdirSync(errDir, { recursive: true });
  fs.writeFileSync(path.join(errDir, 'bad.json'), '{broken');
  const storeErr = new R.RuleStore({ builtinDir: path.join(tmpRoot, 'none'), userDir: errDir, log: () => {} });
  ok('规则仓库：损坏 JSON 记为错误并继续', storeErr.list().length === 0 && storeErr.errors.length === 1 && /JSON/.test(storeErr.errors[0].message), JSON.stringify(storeErr.errors));
}


async function testJmcomic() {
  section('禁漫天堂适配器（18comic.vip）');
  const J = require('../src/sources/jmcomic');
  const albumUrl = 'https://18comic.vip/album/1448845/test-work';
  const photoUrl = 'https://18comic.vip/photo/1448845';

  const album = J.parseAlbum(fx('jm_album.html'), albumUrl);
  ok('禁漫：作品元数据（标题/作者/封面/页数与日期）', album.id === 1448845 && album.title === '测试禁漫作品' && album.author === 'AuthorA' && album.cover === 'https://cdn-msp2.18comic.vip/media/albums/1448845.jpg?u=1782524291' && album.updatedAt === '2026-06-27' && album.year === 2026 && album.tags.join(',') === '全彩,CG,英文', JSON.stringify({ id: album.id, t: album.title, a: album.author, c: album.cover, u: album.updatedAt, tags: album.tags }));
  ok('禁漫：单章作品回退为第1話并忽略评论区链接', album.chapters.length === 1 && album.chapters[0].id === '1448845' && album.chapters[0].title === '第1話' && album.chapterGroups.length === 1, JSON.stringify(album.chapters));

  const photo = J.parsePhoto(fx('jm_photo.html'), photoUrl);
  ok('禁漫：阅读页变量与作品关联', photo.aid === 1448845 && photo.scrambleId === 220980 && photo.comicId === 1448845 && photo.chapterId === '1448845' && photo.comicTitle === '测试禁漫作品' && photo.chapterTitle === '第1話', JSON.stringify({ aid: photo.aid, sid: photo.scrambleId, cid: photo.comicId, ct: photo.comicTitle, cht: photo.chapterTitle }));
  ok('禁漫：按 page_arr 生成图片清单并标注解扰信息', photo.pageCount === 3 && photo.images.map((x) => x.index).join(',') === '1,2,3' && photo.images[0].url === 'https://cdn-msp.18comic.vip/media/photos/1448845/00001.webp' && photo.images[1].url === 'https://cdn-msp2.18comic.vip/media/photos/1448845/00002.webp' && photo.images[2].url === 'https://cdn-msp.18comic.vip/media/photos/1448845/00029.webp' && photo.images.every((x) => x.ext === 'webp' && x.scramble.type === 'jmcomic' && x.scramble.aid === 1448845 && x.scramble.scrambleId === 220980) && photo.images[2].scramble.fileName === '00029', JSON.stringify(photo.images.map((x) => ({ u: x.url, s: x.scramble }))));

  ok('禁漫解扰：分割数公式（真实页面参数）', J.getScrambleNum(1448845, '00001', 220980) === 4 && J.getScrambleNum(1448845, '00029', 220980) === 2 && J.getScrambleNum(100000, '00001', 220980) === 0 && J.getScrambleNum(250000, '00001', 220980) === 10 && J.getScrambleNum(1448845, '00001.webp', 220980) === 4);
  const rows = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const decoded = J.descrambleRaw(rows, 1, 10, 1, 4);
  ok('禁漫解扰：像素分段还原顺序正确', Array.from(decoded).join(',') === '6,7,8,9,4,5,2,3,0,1', Array.from(decoded).join(','));
  const sharp = require('sharp');
  const little = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } }).webp().toBuffer();
  ok('禁漫解扰：无需解扰的图片原样返回', (await J.decodeJmImage(little, { url: 'https://cdn-msp.18comic.vip/media/photos/100000/00001.webp', ext: 'webp' })) === little);

  const session = { calls: [], async fetchHtml(url) {
    this.calls.push(url);
    if (/\/album\/1448845/.test(url)) return { html: fx('jm_album.html'), finalUrl: url };
    if (/\/photo\/1448845/.test(url)) return { html: fx('jm_photo.html'), finalUrl: url };
    throw new Error('unexpected: ' + url);
  } };
  const svc = new ComicService(session, () => {});
  const rAlbum = svc.resolve(albumUrl);
  const rPhoto = svc.resolve(photoUrl);
  const rDigits = svc.resolve('1448845');
  ok('禁漫：链接与车号路由', rAlbum.type === 'comic' && rAlbum.id === 1448845 && rAlbum.sourceId === 'jmcomic' && rPhoto.type === 'chapter' && rPhoto.id === '1448845' && rPhoto.sourceId === 'jmcomic' && rDigits.type === 'comic' && rDigits.id === 1448845, JSON.stringify([rAlbum, rPhoto, rDigits]));
  let bad = '';
  try { svc.resolve('https://18comic.vip/albums/meiman'); } catch (e) { bad = e.message; }
  ok('禁漫：无法识别的站内页给出明确错误', /無法識別/.test(bad), bad);
  ok('禁漫：图片域名白名单与 Referer', svc.isAllowedImageUrl('https://cdn-msp.18comic.vip/media/photos/1448845/00001.webp') && svc.isAllowedImageUrl('https://cdn-msp2.18comic.vip/media/photos/1448845/00002.webp') && !svc.isAllowedImageUrl('https://evil.test/x.jpg') && (await svc.imageRequest('https://cdn-msp.18comic.vip/media/photos/1448845/00001.webp')).headers.Referer === 'https://18comic.vip/', JSON.stringify(await svc.imageRequest('https://cdn-msp.18comic.vip/x.webp')));
  const d = await svc.detail(1448845, { sourceId: 'jmcomic' });
  const ch = await svc.chapter('1448845', { sourceId: 'jmcomic' });
  ok('禁漫：适配器 detail/chapter 经服务返回规范化数据', d.title === '测试禁漫作品' && d.sourceId === 'jmcomic' && ch.pageCount === 3 && ch.sourceId === 'jmcomic' && session.calls.length === 2, JSON.stringify({ calls: session.calls }));
  ok('禁漫：服务按来源调用解扰钩子（无需解扰数据保持原样）', (await svc.decodeImage(little, { url: 'https://cdn-msp.18comic.vip/media/photos/100000/00001.webp', ext: 'webp' }, { comic: { sourceId: 'jmcomic' } })) === little);
}


async function testMultiBatch() {
  section('分批次下载合并与跨批次导出顺序');
  const http = require('http');
  const { downloadComic, readMeta } = require('../src/downloader');
  const { loadBook } = require('../src/exporter/book');
  const png = await sharp({ create: { width: 12, height: 16, channels: 3, background: { r: 90, g: 140, b: 210 } } }).png().toBuffer();
  const srv = http.createServer((req, res) => {
    if (String(req.url).startsWith('/img/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const fakeSvc = { async chapter(id) { return { chapterTitle: String(id), images: [{ index: 1, url: `${base}/img/${encodeURIComponent(String(id))}.png`, ext: 'png', width: 12, height: 16 }] }; } };
  const tmp = path.join(os.tmpdir(), 'mycomic-batch-test-' + Date.now());
  const dlDir = path.join(tmp, 'library');
  const opts = { downloadDir: dlDir, chapterDirTpl: '{comic}/{chapterIndex:3} - {chapter}', imageNameTpl: '{pageIndex:3}', concurrency: 1, proxy: '', userAgent: 'test', referer: '' };
  try {
    // 字符串 ID（如 copy4000 的 slug 与 slug/uuid）：两批下载必须合并到同一 manga.json
    const comic = { id: 'mod', title: '多批测试漫画', author: '作者甲', sourceId: 'copy4000', sourceName: '拷贝漫画', url: 'https://copy4000.com/comic/mod' };
    const bookDir = path.join(dlDir, comic.title);
    await downloadComic({ comic, chapters: [{ id: 'mod/ch-a', title: '第01话', group: '章節', comicOrder: 1 }, { id: 'mod/ch-b', title: '第02话', group: '章節', comicOrder: 2 }], options: opts, service: fakeSvc });
    let meta = readMeta(bookDir);
    ok('分批下载：第一批写入 2 章', meta && meta.comic.id === 'mod' && meta.chapters.length === 2 && meta.chapters[0].comicOrder === 1 && meta.chapters[1].comicOrder === 2, JSON.stringify(meta && meta.chapters.map((c) => [c.id, c.comicOrder])));
    await downloadComic({ comic, chapters: [{ id: 'mod/ch-c', title: '第03话', group: '章節', comicOrder: 3 }], options: opts, service: fakeSvc });
    meta = readMeta(bookDir);
    ok('分批下载：第二批追加而非覆盖（字符串 ID 不重置）', meta.chapters.length === 3 && meta.chapters.map((c) => c.title).join(',') === '第01话,第02话,第03话' && meta.comic.id === 'mod', JSON.stringify(meta.chapters.map((c) => [c.id, c.orderIndex, c.comicOrder])));
    // 重复下载同一章不产生重复记录
    await downloadComic({ comic, chapters: [{ id: 'mod/ch-c', title: '第03话', group: '章節', comicOrder: 3 }], options: opts, service: fakeSvc });
    meta = readMeta(bookDir);
    ok('分批下载：重复章节按字符串 ID 去重', meta.chapters.length === 3 && meta.chapters.filter((c) => c.id === 'mod/ch-c').length === 1, JSON.stringify(meta.chapters.map((c) => c.id)));
    const book = await loadBook(bookDir);
    ok('分批下载：导出读取全部 3 章且顺序正确', book.chapters.length === 3 && book.chapters.map((c) => c.title).join(',') === '第01话,第02话,第03话' && book.chapters.every((c) => c.images.length === 1), JSON.stringify(book.chapters.map((c) => [c.title, c.comicOrder])));
    const exp = await exportBook({ bookDir, formats: ['cbz', 'epub', 'pdf'], exportDir: path.join(tmp, 'export'), proxy: '', userAgent: 'test' });
    ok('分批下载：三种格式导出全部 3 章', exp.errors.length === 0 && exp.results.filter((r) => r.format === 'cbz').length === 3 && exp.results.filter((r) => r.format === 'epub' && r.chapters === 3 && r.pages === 3).length === 1 && exp.results.filter((r) => r.format === 'pdf' && r.pages === 3).length === 1, JSON.stringify(exp.results.map((r) => [r.format, r.chapters, r.pages])));
    const cbzNames = exp.results.filter((r) => r.format === 'cbz').map((r) => path.basename(r.path)).sort();
    ok('分批下载：CBZ 文件名按全局章节序号排列', cbzNames.join('|') === '多批测试漫画 - 001 第01话.cbz|多批测试漫画 - 002 第02话.cbz|多批测试漫画 - 003 第03话.cbz', cbzNames.join('|'));
    ok('分批下载：目录名按真实章节顺序编号', meta.chapters.map((c) => c.dir).join('|') === '多批测试漫画/001 - 第01话|多批测试漫画/002 - 第02话|多批测试漫画/003 - 第03话', meta.chapters.map((c) => c.dir).join('|'));

    // 数字 ID：先下第 2 章再下第 1 章，最终导出按作品章节顺序（comicOrder）而非批次顺序
    const comic2 = { id: 77001, title: '数字ID多批测试', author: '作者乙', sourceId: 'mycomic', sourceName: 'mycomic' };
    const bookDir2 = path.join(dlDir, comic2.title);
    await downloadComic({ comic: comic2, chapters: [{ id: 5002, title: '第二话', comicOrder: 2 }], options: opts, service: fakeSvc });
    await downloadComic({ comic: comic2, chapters: [{ id: 5001, title: '第一话', comicOrder: 1 }], options: opts, service: fakeSvc });
    const meta2 = readMeta(bookDir2);
    ok('分批下载：数字 ID 两批合并并按 comicOrder 排序', meta2.chapters.length === 2 && meta2.chapters.map((c) => c.title).join(',') === '第一话,第二话' && meta2.chapters.every((c) => c.comicOrder > 0), JSON.stringify(meta2.chapters.map((c) => [c.id, c.orderIndex, c.comicOrder])));
    const book2 = await loadBook(bookDir2);
    ok('分批下载：数字 ID 导出顺序按 comicOrder', book2.chapters.map((c) => c.title).join(',') === '第一话,第二话');
    ok('分批下载：数字 ID 目录名按真实章节序号（先下第 2 章仍为 002）', book2.chapters[0].dir === '数字ID多批测试/001 - 第一话' && book2.chapters[1].dir === '数字ID多批测试/002 - 第二话', book2.chapters.map((c) => c.dir).join('|'));

    // 旧版本生成的错位目录：下载新章节时自动重命名为真实章节序号，已下载图片保持可用
    const comic3 = { id: 'migslug', title: '旧目录迁移测试', author: '作者丙', sourceId: 'copy4000', sourceName: '拷贝漫画' };
    const bookDir3 = path.join(dlDir, comic3.title);
    const oldDir = path.join(bookDir3, '001 - 第172话');
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(path.join(oldDir, '001.png'), png);
    const oldMeta = {
      schema: 1, downloadDir: dlDir, comic: { id: 'migslug', title: comic3.title, author: '作者丙', sourceId: 'copy4000', sourceName: '拷贝漫画' }, updatedAt: new Date().toISOString(),
      chapters: [{ id: 'migslug/ch-172', title: '第172话', group: '章節', orderIndex: 1, comicOrder: 172, dir: '旧目录迁移测试/001 - 第172话', pageCount: 1, expectedPages: 1, missingPages: [], images: [{ index: 1, file: '001.png', ext: 'png', width: 12, height: 16 }] }],
    };
    fs.writeFileSync(path.join(bookDir3, 'manga.json'), JSON.stringify(oldMeta, null, 2));
    await downloadComic({ comic: comic3, chapters: [{ id: 'migslug/ch-173', title: '第173话', group: '章節', comicOrder: 173 }], options: opts, service: fakeSvc });
    const meta3 = readMeta(bookDir3);
    const rec172 = meta3.chapters.find((c) => c.id === 'migslug/ch-172');
    ok('旧目录迁移：按 comicOrder 重命名旧目录并保留文件', rec172.dir === '旧目录迁移测试/172 - 第172话' && fs.existsSync(path.join(bookDir3, '172 - 第172话', '001.png')) && !fs.existsSync(path.join(bookDir3, '001 - 第172话')), JSON.stringify(rec172.dir));
    ok('旧目录迁移：新章节按真实序号 173 命名', meta3.chapters.find((c) => c.id === 'migslug/ch-173').dir === '旧目录迁移测试/173 - 第173话', meta3.chapters.map((c) => c.dir).join('|'));
  } finally {
    srv.close();
  }
}


async function testEpubStreaming() {
  section('流式 EPUB 导出与 ZIP64');
  const { ZipWriter } = require('../src/exporter/zip-stream');
  const tmp = path.join(os.tmpdir(), 'mycomic-epubstream-test-' + Date.now());
  fs.mkdirSync(tmp, { recursive: true });
  // 强制使用 ZIP64 偏移与 ZIP64 结束记录，验证结构可被标准读取器解析
  const zipPath = path.join(tmp, 'zip64.zip');
  const zw = new ZipWriter(zipPath, { offsetLimit: 0, entryLimit: 0 });
  await zw.addFile('mimetype', 'application/epub+zip');
  await zw.addFile('a/b.txt', 'hello-world');
  await zw.addFile('bin.dat', Buffer.from([1, 2, 3, 4, 5]));
  await zw.finalize();
  const z64 = await JSZip.loadAsync(fs.readFileSync(zipPath));
  const binBack = await z64.file('bin.dat').async('nodebuffer');
  ok('流式 ZIP：ZIP64 写入后可读且内容一致', Object.keys(z64.files).join(',') === 'mimetype,a/b.txt,bin.dat' && (await z64.file('a/b.txt').async('string')) === 'hello-world' && binBack.length === 5 && binBack[4] === 5, Object.keys(z64.files).join(','));

  // webp 页面直接打包（不转码）并声明 image/webp
  const dlDir = path.join(tmp, 'lib');
  const title = 'WebP流式导出测试';
  const chDir = path.join(dlDir, title, '001 - 第1话');
  fs.mkdirSync(chDir, { recursive: true });
  const webp = await sharp({ create: { width: 20, height: 30, channels: 3, background: { r: 20, g: 160, b: 90 } } }).webp().toBuffer();
  fs.writeFileSync(path.join(chDir, '001.webp'), webp);
  const meta = {
    schema: 1, downloadDir: dlDir, comic: { id: 'w1', title, author: '作者', sourceId: 'mycomic', sourceName: 'mycomic' }, updatedAt: new Date().toISOString(),
    chapters: [{ id: 'w1/1', title: '第1话', orderIndex: 1, comicOrder: 1, dir: `${title}/001 - 第1话`, pageCount: 1, missingPages: [], images: [{ index: 1, file: '001.webp', ext: 'webp', width: 20, height: 30 }] }],
  };
  fs.mkdirSync(path.join(dlDir, title), { recursive: true });
  fs.writeFileSync(path.join(dlDir, title, 'manga.json'), JSON.stringify(meta, null, 2));
  const res = await exportBook({ bookDir: path.join(dlDir, title), formats: ['epub'], exportDir: path.join(tmp, 'exp'), proxy: '', userAgent: 'test' });
  ok('流式 EPUB：含 webp 页面的小书导出成功', res.errors.length === 0 && res.results.length === 1 && res.results[0].pages === 1, JSON.stringify(res.errors));
  const z = await JSZip.loadAsync(fs.readFileSync(res.results[0].path));
  const names = Object.keys(z.files);
  const opf = await z.file('OEBPS/content.opf').async('string');
  const orig = await z.file('OEBPS/images/c001-p001.webp')?.async('nodebuffer');
  ok('流式 EPUB：webp 原样打包并声明 image/webp', names[0] === 'mimetype' && names.includes('OEBPS/images/c001-p001.webp') && opf.includes('href="images/c001-p001.webp" media-type="image/webp"') && orig && orig.length === webp.length, names.slice(0, 4).join(','));
  ok('流式 EPUB：mimetype 为首条且未压缩', (await z.file('mimetype').async('string')) === 'application/epub+zip');
}

(async () => {
  await testParsers();
  testTemplate();
  await testExport();
  await testEpubStreaming();
  await testMultiBatch();
  await testLibrary();
  await testSources();
  await testMoreSources();
  await testGeneric();
  await testRules();
  await testJmcomic();
  console.log('\n' + passed + ' 项通过' + (process.exitCode ? '，存在失败项' : '，全部通过'));
})().catch((e) => { console.error('TEST ERROR', e); process.exit(1); });
