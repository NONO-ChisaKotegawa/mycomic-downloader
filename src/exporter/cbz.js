'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const JSZip = require('jszip');
const T = require('../template');

function escXml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function pad(n, w = 3) { return String(n).padStart(w, '0'); }

/**
 * Build one .cbz per chapter in exportDir, each containing page images + ComicInfo.xml.
 */
async function buildCbz({ book, exportDir, opts = {} }) {
  const { comic, chapters } = book;
  const onProgress = opts.onProgress || (() => {});
  fs.mkdirSync(exportDir, { recursive: true });
  const files = [];
  const used = new Set();
  let done = 0;
  const total = chapters.length;
  for (let ci = 0; ci < chapters.length; ci++) {
    const ch = chapters[ci];
    const cno = ci + 1;
    const zip = new JSZip();
    const pageNames = [];
    for (let pi = 0; pi < ch.images.length; pi++) {
      const img = ch.images[pi];
      const ext = String(img.ext || path.extname(img.file).slice(1) || 'jpg').toLowerCase();
      const name = `${pad(pi + 1)}.${ext}`;
      const buf = await fsp.readFile(img.abs);
      zip.file(name, buf, { compression: 'STORE', binary: true });
      pageNames.push(name);
    }
    const info = `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>${escXml(ch.title)}</Title>
  <Series>${escXml(comic.title)}</Series>
  <Number>${cno}</Number>
  <Count>${total}</Count>
  <Writer>${escXml(comic.author || (comic.authors || []).join(', '))}</Writer>
  <Summary>${escXml(comic.description || '')}</Summary>
  <PageCount>${ch.images.length}</PageCount>
  <LanguageISO>zh-Hant</LanguageISO>
  <Manga>YesAndRightToLeft</Manga>
  <Source>${escXml(comic.url || '')}</Source>
</ComicInfo>
`;
    zip.file('ComicInfo.xml', info);
    const baseName = `${T.safeName(comic.title)} - ${pad(ch.orderIndex || cno)} ${T.safeName(ch.title)}`;
    let outPath = path.join(exportDir, `${baseName}.cbz`);
    let n = 2;
    while (used.has(outPath.toLowerCase())) outPath = path.join(exportDir, `${baseName} (${n++}).cbz`);
    used.add(outPath.toLowerCase());
    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    await fsp.writeFile(outPath, buf);
    files.push({ format: 'cbz', path: outPath, size: buf.length, chapterId: ch.id, title: ch.title, pageCount: ch.images.length });
    done++;
    onProgress({ phase: 'cbz', format: 'cbz', done, total, percent: Math.round((done / total) * 100), current: ch.title });
  }
  onProgress({ phase: 'done', format: 'cbz', done: total, total, percent: 100 });
  return { files };
}

module.exports = { buildCbz };
