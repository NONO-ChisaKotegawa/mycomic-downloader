'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const T = require('../template');
const { loadBook } = require('./book');
const { buildEpub } = require('./epub');
const { buildCbz } = require('./cbz');
const { buildPdf } = require('./pdf');

/**
 * Export the downloaded book (bookDir/manga.json) into selected formats.
 * @param {object} params { bookDir, formats:['epub','cbz','pdf'], exportDir?, proxy?, userAgent?, onProgress? }
 */
async function exportBook({ bookDir, formats = ['epub'], exportDir, proxy = '', userAgent = '', onProgress = () => {} }) {
  const book = await loadBook(bookDir);
  const comic = book.comic;
  const outDir = exportDir || book.meta.downloadDir || path.dirname(bookDir);
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  const errors = [];
  const wanted = formats.filter((f) => ['epub', 'cbz', 'pdf'].includes(f));
  if (!wanted.length) throw new Error('請至少選擇一種匯出格式');

  for (const fmt of wanted) {
    try {
      onProgress({ type: 'format-start', format: fmt });
      if (fmt === 'epub') {
        const outPath = path.join(outDir, `${T.safeName(comic.title)}.epub`);
        onProgress({ type: 'progress', format: 'epub', percent: 2, text: '整理頁面與目錄…' });
        const r = await buildEpub({
          book, outPath,
          opts: {
            proxy, userAgent,
            onProgress: (p) => {
              if (p.phase === 'pages') {
                const pct = 2 + Math.round((p.done / p.total) * 88);
                onProgress({ type: 'progress', format: 'epub', percent: pct, text: `打包頁面 ${p.done}/${p.total}` });
              } else if (p.phase === 'zip') {
                onProgress({ type: 'progress', format: 'epub', percent: 92, text: '壓縮 EPUB…' });
              }
            },
          },
        });
        results.push({ format: 'epub', path: r.path, size: r.size, pages: r.pageCount, chapters: r.chapterCount, cover: r.hasCover });
        onProgress({ type: 'format-done', format: 'epub', percent: 100, result: results[results.length - 1] });
      } else if (fmt === 'pdf') {
        const outPath = path.join(outDir, `${T.safeName(comic.title)}.pdf`);
        const r = await buildPdf({
          book, outPath,
          opts: {
            onProgress: (p) => onProgress({ type: 'progress', format: 'pdf', percent: p.percent, text: `${p.done}/${p.total} 頁` }),
          },
        });
        results.push({ format: 'pdf', path: r.path, size: r.size, pages: r.pageCount });
        onProgress({ type: 'format-done', format: 'pdf', percent: 100, result: results[results.length - 1] });
      } else if (fmt === 'cbz') {
        const r = await buildCbz({
          book, exportDir: outDir,
          opts: {
            onProgress: (p) => onProgress({ type: 'progress', format: 'cbz', percent: p.percent || 0, text: p.current ? `打包 ${p.current}（${p.done}/${p.total}）` : '' }),
          },
        });
        for (const f of r.files) results.push({ format: 'cbz', ...f, pages: f.pageCount });
        onProgress({ type: 'format-done', format: 'cbz', percent: 100, count: r.files.length });
      }
    } catch (e) {
      errors.push({ format: fmt, message: e && e.message ? e.message : String(e) });
      onProgress({ type: 'format-error', format: fmt, message: e && e.message ? e.message : String(e) });
    }
  }
  return { outDir, results, errors, chapters: book.chapters.length };
}

function bookDirFrom(downloadDir, comicTitle) {
  return path.join(downloadDir, T.safeName(comicTitle));
}

module.exports = { exportBook, bookDirFrom, loadBook };
