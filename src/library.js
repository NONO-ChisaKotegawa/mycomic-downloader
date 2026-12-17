'use strict';
/**
 * 下载管理用到的本地库能力：
 *  - scanLibrary(downloadDir)  扫描下载目录下各作品目录的 manga.json
 *  - repairBook({ bookDir })   对已下载作品中记录的缺页（missingDetail）逐页重试下载
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { readMeta, writeMetaAtomic, fetchImageWithRetry, DEFAULT_UA, chapterSortKey } = require('./downloader');

function summarizeBook(bookDir, meta, mtimeMs) {
  const chapters = (meta.chapters || []).slice().sort((a, b) => chapterSortKey(a) - chapterSortKey(b) || (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0));
  let pageCount = 0;
  let missingPages = 0;
  let expectedPages = 0;
  let lastDownloadedAt = '';
  for (const c of chapters) {
    const pc = Number(c.pageCount) || (c.images || []).length || 0;
    const mp = (c.missingPages || []).length;
    pageCount += pc;
    missingPages += mp;
    expectedPages += Number(c.expectedPages) || (pc + mp);
    if (c.downloadedAt && c.downloadedAt > lastDownloadedAt) lastDownloadedAt = c.downloadedAt;
  }
  const comic = meta.comic || {};
  return {
    bookDir,
    dirName: path.basename(bookDir),
    comic: {
      id: comic.id,
      title: comic.title || path.basename(bookDir),
      author: comic.author || (comic.authors || []).join(', ') || '',
      cover: comic.cover || '',
      url: comic.url || '',
      sourceId: comic.sourceId || '',
      sourceName: comic.sourceName || '',
      tags: comic.tags || [],
    },
    chapterCount: chapters.length,
    pageCount,
    expectedPages,
    missingPages,
    updatedAt: meta.updatedAt || lastDownloadedAt || (mtimeMs ? new Date(mtimeMs).toISOString() : ''),
    downloadDir: meta.downloadDir || path.dirname(bookDir),
  };
}

/**
 * Scan `<downloadDir>/<作品目录>/manga.json`. Invalid folders are skipped silently.
 * @returns {Promise<Array>} books sorted by updatedAt desc
 */
async function scanLibrary(downloadDir) {
  if (!downloadDir) return [];
  let entries;
  try { entries = await fsp.readdir(downloadDir, { withFileTypes: true }); } catch (e) { return []; }
  const books = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const bookDir = path.join(downloadDir, ent.name);
    const metaPath = path.join(bookDir, 'manga.json');
    let st;
    try { st = await fsp.stat(metaPath); } catch (e) { continue; }
    const meta = readMeta(bookDir);
    // 0 章的记录是下载刚开始/未完成时的占位，不纳入作品库
    if (!meta || !meta.comic || typeof meta.comic.title !== 'string' || !Array.isArray(meta.chapters) || !meta.chapters.length) continue;
    try { books.push(summarizeBook(bookDir, meta, st.mtimeMs)); } catch (e) { /* skip broken record */ }
  }
  books.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return books;
}

function extFromFileOrUrl(file, url) {
  const fromFile = path.extname(String(file || '')).slice(1).toLowerCase();
  if (fromFile) return fromFile;
  const m = String(url || '').split('?')[0].match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toLowerCase() : 'jpg';
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/**
 * Retry pages recorded in each chapter's `missingDetail` (needs the source URL stored by newer downloads).
 * Successfully fetched pages are written and merged back into the chapter record; still-failing pages remain listed.
 * @returns {Promise<{repaired:number, stillMissing:number, chaptersFixed:number, book:object}>}
 */
async function repairBook({ bookDir, proxy = '', userAgent = DEFAULT_UA, referer = '', resolveImage = null, decodeImage = null } = {}) {
  if (!bookDir) throw new Error('缺少作品目录');
  const meta = readMeta(bookDir);
  if (!meta || !meta.comic || !Array.isArray(meta.chapters)) throw new Error('找不到 manga.json，无法补缺页');
  const base = meta.downloadDir || path.dirname(bookDir);
  let repaired = 0;
  let chaptersFixed = 0;
  let changed = false;

  for (const rec of meta.chapters) {
    const beforeMissing = Array.isArray(rec.missingPages) ? rec.missingPages.slice() : [];
    const details = Array.isArray(rec.missingDetail) ? rec.missingDetail.slice() : [];
    if (!beforeMissing.length && !details.length) continue;
    const absDir = path.isAbsolute(rec.dir) ? rec.dir : path.join(base, ...String(rec.dir || '').split('/'));
    try { await fsp.mkdir(absDir, { recursive: true }); } catch (e) { /* ignore */ }
    const images = Array.isArray(rec.images) ? rec.images.slice() : [];
    const knownIndexes = new Set(images.map((i) => Number(i.index)));
    const recovered = new Set();
    const remainingDetail = [];

    for (const md of details) {
      const page = Number(md && md.page);
      const url = md && md.url;
      if (!page || !url) { remainingDetail.push(md); continue; }
      try {
        const req = resolveImage
          ? await resolveImage(url, { purpose: 'repair' })
          : { url, headers: referer ? { Referer: referer } : {} };
        const r = await fetchImageWithRetry(req.url || url, {
          proxy, timeoutMs: 45000,
          headers: { 'User-Agent': userAgent, ...(req.headers || {}) },
        }, { retries: 2 });
        const fileName = md.file || `${String(page).padStart(3, '0')}.${extFromFileOrUrl('', url)}`;
        const target = path.join(absDir, fileName);
        const tmp = target + '.part';
        const buffer = decodeImage
          ? (await decodeImage(r.buffer, { url, page, file: fileName, ext: md.ext || extFromFileOrUrl(fileName, url), scramble: md.scramble || null }, { purpose: 'repair' })) || r.buffer
          : r.buffer;
        await fsp.writeFile(tmp, buffer);
        await fsp.rename(tmp, target);
        if (!knownIndexes.has(page)) {
          images.push({ index: page, file: fileName, width: 0, height: 0, ext: extFromFileOrUrl(fileName, url) });
          knownIndexes.add(page);
        }
        recovered.add(page);
        repaired++;
      } catch (e) {
        remainingDetail.push(md);
      }
      await sleep(200);
    }

    if (recovered.size) {
      images.sort((a, b) => Number(a.index) - Number(b.index));
      rec.images = images;
      rec.pageCount = images.length;
      rec.missingPages = beforeMissing.filter((p) => !recovered.has(Number(p))).sort((a, b) => a - b);
      rec.missingDetail = remainingDetail.sort((a, b) => Number(a.page) - Number(b.page));
      if (!rec.missingPages.length) { rec.missingPages = []; rec.missingDetail = []; }
      chaptersFixed++;
      changed = true;
    }
  }

  if (changed) {
    meta.updatedAt = new Date().toISOString();
    writeMetaAtomic(bookDir, meta);
  }
  const stillMissing = (meta.chapters || []).reduce((s, c) => s + (Array.isArray(c.missingPages) ? c.missingPages.length : 0), 0);
  return { repaired, stillMissing, chaptersFixed, book: summarizeBook(bookDir, meta) };
}

module.exports = { scanLibrary, repairBook, summarizeBook };
