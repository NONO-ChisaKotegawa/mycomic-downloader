'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const { fetchCover, probeImage, toJpeg } = require('./book');

const MAX_PAGE_LINKS = 2500; // beyond this, TOC lists chapters only (keeps nav usable)

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function pad(n, w = 3) { return String(n).padStart(w, '0'); }
function mediaType(ext) {
  switch (ext) {
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    default: return 'image/jpeg';
  }
}
function uuidFrom(seed) {
  const h = crypto.createHash('md5').update(String(seed)).digest('hex');
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function modifiedStamp(d = new Date()) {
  return d.toISOString().replace(/\.\d+Z$/, 'Z');
}

function pageXhtml({ title, imgHref, width, height, alt }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-Hant" lang="zh-Hant">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
<meta name="viewport" content="width=${width}, height=${height}"/>
<link rel="stylesheet" type="text/css" href="../styles/page.css"/>
</head>
<body class="page-body">
<div class="page"><img class="page-img" src="${esc(imgHref)}" alt="${esc(alt)}"/></div>
</body>
</html>
`;
}

/**
 * Build a single-file fixed-layout EPUB 3 (with NCX for EPUB2 readers) for the whole downloaded book.
 * @param {object} params
 * @param {object} params.book       result of loadBook()
 * @param {string} params.outPath    output .epub path
 * @param {object} [params.opts]     { proxy, userAgent, onProgress }
 */
async function buildEpub({ book, outPath, opts = {} }) {
  const { comic, chapters } = book;
  const onProgress = opts.onProgress || (() => {});
  const totalPages = chapters.reduce((s, c) => s + c.images.length, 0);
  const includePageLinks = totalPages <= MAX_PAGE_LINKS;

  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`);

  zip.file('OEBPS/styles/page.css', `@charset "utf-8";
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
.page-body { display: block; }
.page { width: 100%; height: 100%; }
.page-img { display: block; width: 100%; height: 100%; object-fit: contain; }
`);

  // ---- cover ----
  let cover = await fetchCover(book, { proxy: opts.proxy, userAgent: opts.userAgent });
  const manifest = [];
  const spine = [];
  const images = []; // {id, href, mediaType}
  let coverHref = '';
  if (cover) {
    const coverFile = `images/cover.${cover.ext}`;
    zip.file('OEBPS/' + coverFile, cover.buffer, { binary: true });
    manifest.push(`<item id="cover-image" href="${coverFile}" media-type="${mediaType(cover.ext)}" properties="cover-image"/>`);
    zip.file('OEBPS/text/cover.xhtml', pageXhtml({
      title: comic.title + ' - 封面', imgHref: '../' + coverFile, width: cover.width, height: cover.height, alt: comic.title + ' 封面',
    }));
    manifest.push('<item id="cover-page" href="text/cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover-page"/>');
    coverHref = 'text/cover.xhtml';
  }

  // ---- pages ----
  const toc = []; // {label, href, pages:[{label, href}]}
  let done = 0;
  for (let ci = 0; ci < chapters.length; ci++) {
    const ch = chapters[ci];
    const cno = ci + 1;
    const pages = [];
    for (let pi = 0; pi < ch.images.length; pi++) {
      const img = ch.images[pi];
      const pno = pi + 1;
      let buf = await fsp.readFile(img.abs);
      let ext = String(img.ext || path.extname(img.file).slice(1) || 'jpg').toLowerCase();
      if (ext === 'jpeg') ext = 'jpg';
      if (!['jpg', 'png'].includes(ext)) {
        buf = await toJpeg(buf);
        ext = 'jpg';
      }
      let w = Number(img.width) || 0;
      let h = Number(img.height) || 0;
      if (!w || !h) {
        const info = await probeImage(buf);
        w = info.width || 1200; h = info.height || 1600;
      }
      const base = `c${pad(cno)}-p${pad(pno)}`;
      const imgHref = `images/${base}.${ext}`;
      const pageHref = `text/${base}.xhtml`;
      zip.file('OEBPS/' + imgHref, buf, { binary: true });
      manifest.push(`<item id="img-${base}" href="${imgHref}" media-type="${mediaType(ext)}"/>`);
      images.push({ id: `img-${base}`, href: imgHref });
      zip.file('OEBPS/' + pageHref, pageXhtml({
        title: `${comic.title} ${ch.title} 第${pno}頁`,
        imgHref: '../' + imgHref, width: w, height: h,
        alt: `${comic.title} ${ch.title} 第${pno}頁`,
      }));
      manifest.push(`<item id="${base}" href="${pageHref}" media-type="application/xhtml+xml"/>`);
      spine.push(`<itemref idref="${base}"/>`);
      pages.push({ label: `第 ${pno} 頁`, href: pageHref });
      done++;
      if (done % 5 === 0 || done === totalPages) onProgress({ phase: 'pages', done, total: totalPages });
    }
    if (pages.length) toc.push({ label: `${cno}. ${ch.title}`, href: pages[0].href, pages });
  }
  if (!toc.length) throw new Error('沒有可匯出的頁面');

  // ---- nav.xhtml ----
  const navItems = toc.map((t) => {
    const sub = includePageLinks && t.pages.length > 1
      ? `\n<ol>\n${t.pages.map((p) => `<li><a href="${p.href}">${esc(p.label)}</a></li>`).join('\n')}\n</ol>\n`
      : '';
    return `<li><a href="${t.href}">${esc(t.label)}</a>${sub}</li>`;
  }).join('\n');
  const firstBody = toc[0].href;
  const landmarks = [
    coverHref ? `<li><a epub:type="cover" href="${coverHref}">封面</a></li>` : '',
    `<li><a epub:type="toc" href="nav.xhtml">目錄</a></li>`,
    `<li><a epub:type="bodymatter" href="${firstBody}">正文</a></li>`,
  ].filter(Boolean).join('\n');
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-Hant" lang="zh-Hant">
<head><meta charset="utf-8"/><title>目錄</title></head>
<body>
<nav epub:type="toc" id="toc">
<h1>目錄</h1>
<ol>
${navItems}
</ol>
</nav>
<nav epub:type="landmarks" hidden="hidden">
<h2>導覽</h2>
<ol>
${landmarks}
</ol>
</nav>
</body>
</html>
`);
  manifest.unshift('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
  manifest.unshift('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');

  // ---- toc.ncx ----
  const uid = uuidFrom(`mycomic.com:comic:${comic.id || comic.title}`);
  let order = 0;
  const ncxPoints = [];
  ncxPoints.push(`<navPoint id="nav-cover" playOrder="${++order}"><navLabel><text>封面</text></navLabel><content src="${coverHref || firstBody}"/></navPoint>`);
  toc.forEach((t, ti) => {
    const chapOrder = ++order;
    let inner = '';
    if (includePageLinks && t.pages.length > 1) {
      inner = '\n' + t.pages.map((p, pi) => `<navPoint id="nav-c${ti + 1}-p${pi + 1}" playOrder="${++order}"><navLabel><text>${esc(p.label)}</text></navLabel><content src="${p.href}"/></navPoint>`).join('\n') + '\n';
    }
    ncxPoints.push(`<navPoint id="nav-c${ti + 1}" playOrder="${chapOrder}"><navLabel><text>${esc(t.label)}</text></navLabel><content src="${t.href}"/>${inner}</navPoint>`);
  });
  const author = comic.author || (comic.authors || []).join(', ') || '';
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="zh-Hant">
<head>
<meta name="dtb:uid" content="${esc(uid)}"/>
<meta name="dtb:depth" content="${includePageLinks ? 2 : 1}"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${esc(comic.title)}</text></docTitle>
<docAuthor><text>${esc(author)}</text></docAuthor>
<navMap>
${ncxPoints.join('\n')}
</navMap>
</ncx>
`);

  // ---- content.opf ----
  const subjects = (comic.tags || []).slice(0, 12).map((t) => `<dc:subject>${esc(t)}</dc:subject>`).join('\n');
  const pubDate = /^\d{4}-\d{2}-\d{2}/.test(comic.updatedAt || '') ? comic.updatedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const creators = (comic.authors && comic.authors.length ? comic.authors : [author]).filter(Boolean);
  const creatorXml = creators.length
    ? creators.map((a, i) => `<dc:creator id="creator-${i + 1}">${esc(a)}</dc:creator>\n<meta refines="#creator-${i + 1}" property="role" scheme="marc:relators">aut</meta>`).join('\n')
    : '';
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-Hant" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${esc(uid)}</dc:identifier>
<dc:title>${esc(comic.title)}</dc:title>
${creatorXml}
<dc:language>zh-Hant</dc:language>
<dc:publisher>MYCOMIC</dc:publisher>
<dc:date>${esc(pubDate)}</dc:date>
${comic.description ? `<dc:description>${esc(comic.description)}</dc:description>` : ''}
${subjects}
${comic.url ? `<dc:source>${esc(comic.url)}</dc:source>` : ''}
<meta property="dcterms:modified">${modifiedStamp()}</meta>
<meta property="rendition:layout">pre-paginated</meta>
<meta property="rendition:orientation">auto</meta>
<meta property="rendition:spread">none</meta>
${cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx" page-progression-direction="rtl">
${spine.join('\n')}
</spine>
</package>
`;
  zip.file('OEBPS/content.opf', opf);

  // ---- write ----
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const totalBytes = Object.values(zip.files).reduce((s, f) => s + (f._data ? (f._data.uncompressedSize || f._data.length || 0) : 0), 0);
  if (totalBytes > 900 * 1024 * 1024) {
    await new Promise((resolve, reject) => {
      const stream = zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } });
      const out = fs.createWriteStream(outPath);
      stream.pipe(out);
      out.on('finish', resolve);
      out.on('error', reject);
      stream.on('error', reject);
    });
  } else {
    onProgress({ phase: 'zip', done: 0, total: 1 });
    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    await fsp.writeFile(outPath, buf);
  }
  onProgress({ phase: 'done', done: 1, total: 1 });
  return { path: outPath, size: fs.statSync(outPath).size, pageCount: totalPages, chapterCount: chapters.length, hasCover: !!cover };
}

module.exports = { buildEpub, esc, pad, uuidFrom };
