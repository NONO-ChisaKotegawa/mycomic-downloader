'use strict';
const assert = require('assert');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');

const P = require('../src/scraper/parse');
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

  // --- missing file resilience ---
  fs.renameSync(path.join(imgDir2, '002.jpg'), path.join(imgDir2, '002.jpg.bak'));
  const res2 = await exportBook({ bookDir: path.join(dlDir, comic.title), formats: ['epub'], exportDir: path.join(root, 'export2'), proxy: '', userAgent: '' });
  ok('缺页时导出剩余页面', res2.errors.length === 0 && res2.results[0].pages === 3, JSON.stringify(res2.results));

  console.log('（测试输出目录：' + root + '）');
}

(async () => {
  await testParsers();
  testTemplate();
  await testExport();
  console.log('\n' + passed + ' 项通过' + (process.exitCode ? '，存在失败项' : '，全部通过'));
})().catch((e) => { console.error('TEST ERROR', e); process.exit(1); });
