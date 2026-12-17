'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const sharp = require('sharp');
const { readMeta, fetchImageWithRetry, DEFAULT_UA, chapterSortKey } = require('../downloader');

async function probeImage(buffer) {
  try {
    const m = await sharp(buffer).metadata();
    return { width: m.width || 0, height: m.height || 0, format: (m.format || '').toLowerCase() };
  } catch (e) {
    return { width: 0, height: 0, format: '' };
  }
}

async function toJpeg(buffer) {
  return sharp(buffer).jpeg({ quality: 92 }).toBuffer();
}

async function loadBook(bookDir) {
  const meta = readMeta(bookDir);
  if (!meta || !meta.comic) throw new Error('找不到 manga.json，請先下載章節');
  const base = meta.downloadDir || path.dirname(bookDir);
  const chapters = [];
  for (const rec of (meta.chapters || []).slice().sort((a, b) => chapterSortKey(a) - chapterSortKey(b) || (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0))) {
    const absDir = path.isAbsolute(rec.dir) ? rec.dir : path.join(base, ...String(rec.dir).split('/'));
    const images = [];
    for (const img of rec.images || []) {
      const abs = path.join(absDir, img.file);
      const st = await fsp.stat(abs).catch(() => null);
      if (!st || !st.size) continue;
      images.push({ ...img, abs, size: st.size });
    }
    if (images.length) chapters.push({ ...rec, absDir, images });
  }
  if (!chapters.length) throw new Error('沒有已下載的章節圖片，請先完成下載');
  return { bookDir, meta, comic: meta.comic, chapters };
}

async function fetchCover(book, { proxy = '', userAgent = DEFAULT_UA, resolveImage = null } = {}) {
  const candidates = [];
  if (book.comic.cover) candidates.push({ kind: 'url', url: book.comic.cover });
  const first = book.chapters[0] && book.chapters[0].images[0];
  if (first) candidates.push({ kind: 'file', file: first.abs });
  for (const c of candidates) {
    try {
      let buffer;
      if (c.kind === 'url') {
        const req = resolveImage ? await resolveImage(c.url, { purpose: 'cover', comic: book.comic }) : { url: c.url, headers: {} };
        const r = await fetchImageWithRetry(req.url || c.url, { proxy, timeoutMs: 30000, headers: { 'User-Agent': userAgent, ...(req.headers || {}) } }, { retries: 1 });
        buffer = r.buffer;
      } else {
        buffer = await fsp.readFile(c.file);
      }
      let info = await probeImage(buffer);
      let ext = info.format === 'jpeg' ? 'jpg' : info.format;
      if (!['jpg', 'png'].includes(ext)) {
        buffer = await toJpeg(buffer);
        ext = 'jpg';
        info = await probeImage(buffer);
      }
      return { buffer, ext, width: info.width || 1200, height: info.height || 1600 };
    } catch (e) { /* try next candidate */ }
  }
  return null;
}

module.exports = { loadBook, probeImage, toJpeg, fetchCover };
