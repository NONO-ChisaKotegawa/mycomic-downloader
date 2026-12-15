'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { PDFDocument, PDFName, PDFHexString, PDFNumber } = require('pdf-lib');
const { toJpeg } = require('./book');

const MAX_PAGE_BOOKMARKS = 2500; // 超过此页数仅写章节书签，与 EPUB 目录策略一致

function addOutline(pdf, toc, includePages) {
  if (!toc.length) return;
  const ctx = pdf.context;
  const outlinesRef = ctx.nextRef();
  const outlines = ctx.obj({ Type: 'Outlines' });
  ctx.assign(outlinesRef, outlines);
  pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));

  const makeItem = (title, pageRef, parentRef) => {
    const ref = ctx.nextRef();
    const dest = ctx.obj([]);
    dest.push(pageRef);
    dest.push(PDFName.of('Fit'));
    const dict = ctx.obj({ Title: PDFHexString.fromText(title), Parent: parentRef, Dest: dest });
    ctx.assign(ref, dict);
    return { ref, dict };
  };
  const linkSiblings = (items) => {
    items.forEach((it, i) => {
      if (i > 0) it.dict.set(PDFName.of('Prev'), items[i - 1].ref);
      if (i < items.length - 1) it.dict.set(PDFName.of('Next'), items[i + 1].ref);
    });
  };

  const topItems = toc.map((c) => makeItem(`${c.no}. ${c.title}`, c.pages[0], outlinesRef));
  linkSiblings(topItems);
  let bookmarks = topItems.length;
  topItems.forEach((item, i) => {
    const ch = toc[i];
    const kids = includePages && ch.pages.length > 1
      ? ch.pages.map((pageRef, pi) => makeItem(`第 ${pi + 1} 頁`, pageRef, item.ref))
      : [];
    if (!kids.length) return;
    linkSiblings(kids);
    item.dict.set(PDFName.of('First'), kids[0].ref);
    item.dict.set(PDFName.of('Last'), kids[kids.length - 1].ref);
    item.dict.set(PDFName.of('Count'), PDFNumber.of(kids.length));
    bookmarks += kids.length;
  });
  outlines.set(PDFName.of('First'), topItems[0].ref);
  outlines.set(PDFName.of('Last'), topItems[topItems.length - 1].ref);
  outlines.set(PDFName.of('Count'), PDFNumber.of(bookmarks));
}

/**
 * Build a single PDF containing all downloaded chapters/pages in custom order,
 * with chapter/page bookmarks (outline) for reader navigation.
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
  const toc = [];
  for (let ci = 0; ci < chapters.length; ci++) {
    const ch = chapters[ci];
    const pageRefs = [];
    for (const img of ch.images) {
      let buf = await fsp.readFile(img.abs);
      const ext = String(img.ext || path.extname(img.file).slice(1) || 'jpg').toLowerCase();
      let embedded;
      if (ext === 'jpg' || ext === 'jpeg') {
        embedded = await pdf.embedJpg(buf);
      } else if (ext === 'png') {
        embedded = await pdf.embedPng(buf);
      } else {
        buf = await toJpeg(buf);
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
      pageRefs.push(page.ref);
      done++;
      if (done % 3 === 0 || done === total) {
        onProgress({ phase: 'pdf', format: 'pdf', done, total, percent: Math.round((done / total) * 100), current: ch.title });
      }
    }
    if (pageRefs.length) toc.push({ no: ci + 1, title: ch.title || `第${ci + 1}章`, pages: pageRefs });
  }
  addOutline(pdf, toc, total <= MAX_PAGE_BOOKMARKS);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  onProgress({ phase: 'pdf', format: 'pdf', done, total, total, percent: 99, current: '寫入檔案' });
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false });
  await fsp.writeFile(outPath, bytes);
  onProgress({ phase: 'done', format: 'pdf', done: total, total, percent: 100 });
  return { path: outPath, size: bytes.length, pageCount: total };
}

module.exports = { buildPdf, addOutline, MAX_PAGE_BOOKMARKS };
