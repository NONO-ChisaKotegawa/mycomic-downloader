'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const sharp = require('sharp');
const T = require('../template');

/**
 * Build a single PDF containing all downloaded chapters/pages in custom order.
 */
async function buildPdf({ book, outPath, opts = {} }) {
  const { comic, chapters } = book;
  const onProgress = opts.onProgress || (() => {});
  const total = chapters.reduce((s, c) => s + c.images.length, 0);
  const pdf = await PDFDocument.create();
  pdf.setTitle(comic.title || 'MYCOMIC');
  pdf.setAuthor(comic.author || (comic.authors || []).join(', ') || '');
  if (comic.description) pdf.setSubject(comic.description.slice(0, 500));
  if (comic.tags && comic.tags.length) pdf.setKeywords(comic.tags.slice(0, 12));
  pdf.setCreator('MyComic Downloader');
  pdf.setProducer('MyComic Downloader (pdf-lib)');
  pdf.setLanguage('zh-Hant');
  const now = new Date();
  pdf.setCreationDate(now);
  pdf.setModificationDate(now);

  let done = 0;
  for (const ch of chapters) {
    for (const img of ch.images) {
      let buf = await fsp.readFile(img.abs);
      const ext = String(img.ext || path.extname(img.file).slice(1) || 'jpg').toLowerCase();
      let embedded;
      if (ext === 'jpg' || ext === 'jpeg') {
        embedded = await pdf.embedJpg(buf);
      } else if (ext === 'png') {
        embedded = await pdf.embedPng(buf);
      } else {
        buf = await sharp(buf).jpeg({ quality: 92 }).toBuffer();
        embedded = await pdf.embedJpg(buf);
      }
      let w = Number(img.width) || embedded.width;
      let h = Number(img.height) || embedded.height;
      // guard against absurd page sizes
      const maxSide = 4000;
      const scale = Math.min(1, maxSide / Math.max(w, h));
      w = Math.round(w * scale); h = Math.round(h * scale);
      const page = pdf.addPage([w, h]);
      page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
      done++;
      if (done % 3 === 0 || done === total) {
        onProgress({ phase: 'pdf', format: 'pdf', done, total, percent: Math.round((done / total) * 100), current: ch.title });
      }
    }
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  onProgress({ phase: 'pdf', format: 'pdf', done, total, total, percent: 99, current: '寫入檔案' });
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false });
  await fsp.writeFile(outPath, bytes);
  onProgress({ phase: 'done', format: 'pdf', done: total, total, percent: 100 });
  return { path: outPath, size: bytes.length, pageCount: total };
}

module.exports = { buildPdf };
