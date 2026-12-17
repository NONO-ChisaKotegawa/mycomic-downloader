'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const https = require('https');
const http = require('http');
const { HttpsProxyAgent } = require('https-proxy-agent');
const T = require('./template');

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Minimal GET returning a Buffer, supporting an HTTP(S) proxy and redirects.
 */
function httpGetBuffer(url, { proxy = '', headers = {}, timeoutMs = 45000, maxRedirects = 4 } = {}) {
  return new Promise((resolve, reject) => {
    let redirects = 0;
    const go = (target) => {
      let u;
      try { u = new URL(target); } catch (e) { return reject(new Error('圖片網址無效：' + target)); }
      const mod = u.protocol === 'http:' ? http : https;
      const opts = { method: 'GET', headers: { ...headers, Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' } };
      if (proxy && u.protocol === 'https:') {
        opts.agent = new HttpsProxyAgent(proxy);
      }
      const req = mod.request(u, opts, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (++redirects > maxRedirects) return reject(new Error('圖片網址重新導向次數過多'));
          const next = new URL(res.headers.location, u).toString();
          return go(next);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const ct = String(res.headers['content-type'] || '').toLowerCase();
          if (status !== 200) {
            const bodyTxt = buf.slice(0, 300).toString('utf8').replace(/\s+/g, ' ');
            const code = (bodyTxt.match(/<Code>([^<]+)<\/Code>/) || [])[1];
            return reject(Object.assign(new Error(`HTTP ${status}${code ? ' (' + code + ')' : ''}`), { status, body: bodyTxt }));
          }
          resolve({ buffer: buf, contentType: ct, status });
        });
        res.on('error', reject);
      });
      req.setTimeout(timeoutMs, () => { req.destroy(new Error('請求逾時')); });
      req.on('error', (e) => reject(e));
      req.end();
    };
    go(url);
  });
}

async function fetchImageWithRetry(url, opts, { retries = 3, isCancelled } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (isCancelled && isCancelled()) { const e = new Error('已取消'); e.cancelled = true; throw e; }
    try {
      const r = await httpGetBuffer(url, opts);
      if (!/^image\//.test(r.contentType)) {
        const e = new Error(`圖片伺服器回傳非圖片內容（${r.contentType || 'unknown'}），可能被防盜鏈攔截`);
        e.status = 'not-image';
        throw e;
      }
      if (!r.buffer.length) throw new Error('圖片內容為空');
      return r;
    } catch (e) {
      lastErr = e;
      if (e.cancelled) throw e;
      if (attempt < retries) {
        const base = (e.status === 403 || e.status === 429) ? 1800 : 400;
        await sleep(base * (attempt + 1) + Math.floor(Math.random() * 250));
      }
    }
  }
  throw lastErr;
}

function comicMeta(comic) {
  return {
    id: comic.id,
    title: comic.title,
    author: comic.author || (comic.authors || []).join(', '),
    authors: comic.authors || [],
    tags: comic.tags || [],
    region: comic.region || '',
    status: comic.status || '',
    year: comic.year || null,
    description: comic.description || '',
    cover: comic.cover || '',
    url: comic.url || '',
    sourceId: comic.sourceId || '',
    sourceName: comic.sourceName || '',
    updatedAt: comic.updatedAt || '',
    rating: comic.rating != null ? comic.rating : null,
  };
}

function bookDirFor(downloadDir, comic) {
  return path.join(downloadDir, T.safeName(comic.title || ('comic-' + comic.id)));
}

function readMeta(bookDir) {
  const p = path.join(bookDir, 'manga.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

function writeMetaAtomic(bookDir, meta) {
  fs.mkdirSync(bookDir, { recursive: true });
  const p = path.join(bookDir, 'manga.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

function sameId(a, b) {
  return String(a == null ? '' : a) === String(b == null ? '' : b);
}

function chapterSortKey(c) {
  const co = Number(c && c.comicOrder);
  if (Number.isFinite(co) && co > 0) return co;
  return Number(c && c.orderIndex) || 0;
}

/** 章节模板序号：优先使用作品完整目录中的真实位置（comicOrder），缺省回退本批序号。 */
function templateChapterIndex(ch, orderIndex) {
  const co = Number(ch && ch.comicOrder);
  return Number.isFinite(co) && co > 0 ? co : orderIndex;
}

function upsertChapter(meta, record) {
  const list = (meta.chapters || []).filter((c) => !sameId(c.id, record.id));
  list.push(record);
  list.sort((a, b) => chapterSortKey(a) - chapterSortKey(b) || (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0));
  meta.chapters = list;
}

async function mapPool(items, limit, worker) {
  let next = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

/**
 * 兼容 1.7.1 及更早版本生成的旧目录名（例如第二批仍命名为 001 - 第172话）：
 * 若章节已有全局 comicOrder 且旧目录唯一、新目录不存在，则把旧目录重命名为按真实章节序号命名的目录，
 * 并同步更新 manga.json 的 dir 字段。重命名失败或冲突时保持原样。
 */
function migrateChapterDirs({ meta, comic, downloadDir, prevBase, chapterDirTpl }) {
  if (!meta || !Array.isArray(meta.chapters) || !meta.chapters.length) return 0;
  if (/\{chapterTotal(?::\d+)?\}/.test(String(chapterDirTpl || ''))) return 0;
  const dirCounts = new Map();
  for (const c of meta.chapters) {
    const key = String((c && c.dir) || '').toLowerCase();
    dirCounts.set(key, (dirCounts.get(key) || 0) + 1);
  }
  const base = prevBase || downloadDir;
  const co = meta.comic || {};
  let moved = 0;
  for (const rec of meta.chapters) {
    const orderIdx = Number(rec && rec.comicOrder);
    if (!Number.isFinite(orderIdx) || orderIdx <= 0) continue;
    const oldRel = String(rec.dir || '');
    if (!oldRel) continue;
    if ((dirCounts.get(oldRel.toLowerCase()) || 0) > 1) continue;
    const vars = {
      comic: comic.title || co.title || '',
      source: comic.sourceName || comic.sourceId || co.sourceName || co.sourceId || '',
      sourceId: comic.sourceId || co.sourceId || '',
      author: comic.author || (comic.authors || [])[0] || co.author || '',
      year: comic.year || co.year || '',
      chapter: rec.title || '',
      chapterId: rec.id,
      chapterIndex: orderIdx,
      group: rec.group || '',
    };
    let newRel;
    try { newRel = T.renderChapterDir(chapterDirTpl, vars); } catch (e) { continue; }
    if (newRel.toLowerCase() === oldRel.toLowerCase()) continue;
    const oldAbs = path.isAbsolute(oldRel) ? oldRel : path.join(base, ...oldRel.split('/'));
    const newAbs = path.join(downloadDir, ...newRel.split('/'));
    try {
      if (!fs.existsSync(oldAbs) || fs.existsSync(newAbs)) continue;
      fs.mkdirSync(path.dirname(newAbs), { recursive: true });
      fs.renameSync(oldAbs, newAbs);
      rec.dir = newRel;
      moved++;
    } catch (e) { /* 保持原样 */ }
  }
  return moved;
}

/**
 * Download selected chapters in the exact given order.
 * @param {object} params
 * @param {object} params.comic     parsed comic detail (needs id, title, author, cover...)
 * @param {Array<{id:number,title:string,group?:string}>} params.chapters  selected chapters in download order
 * @param {object} params.options   { downloadDir, chapterDirTpl, imageNameTpl, concurrency, proxy, userAgent, referer }
 * @param {object} params.service   ComicService instance
 * @param {object} params.hooks     { onEvent, isCancelled }
 */
async function downloadComic({ comic, chapters, options, service, hooks = {} }) {
  const emit = (evt) => { try { hooks.onEvent && hooks.onEvent(evt); } catch (e) { /* ignore */ } };
  const isCancelled = hooks.isCancelled || (() => false);
  const downloadDir = options.downloadDir;
  if (!downloadDir) throw new Error('尚未設定下載目錄');
  const chapterDirTpl = options.chapterDirTpl || T.DEFAULT_CHAPTER_DIR_TPL;
  const imageNameTpl = options.imageNameTpl || T.DEFAULT_IMAGE_NAME_TPL;
  const concurrency = Math.max(1, Math.min(8, Number(options.concurrency) || 4));
  const proxy = (options.proxy || '').trim();
  const userAgent = options.userAgent || DEFAULT_UA;
  const referer = options.referer || '';
  const resolveImage = options.resolveImage || null;
  const decodeImage = options.decodeImage || null;

  const bookDir = bookDirFor(downloadDir, comic);
  fs.mkdirSync(bookDir, { recursive: true });
  let meta = readMeta(bookDir);
  const prevBase = meta && meta.downloadDir ? meta.downloadDir : downloadDir;
  if (!meta || !meta.comic || !sameId(meta.comic.id, comic.id)) {
    meta = { schema: 1, downloadDir, comic: comicMeta(comic), chapters: [], updatedAt: new Date().toISOString() };
  } else {
    meta.downloadDir = downloadDir; // keep current base dir
    meta.comic = { ...meta.comic, ...comicMeta(comic) };
    if (migrateChapterDirs({ meta, comic, downloadDir, prevBase, chapterDirTpl })) meta.updatedAt = new Date().toISOString();
  }
  writeMetaAtomic(bookDir, meta);

  const summary = { total: chapters.length, done: 0, failed: 0, pages: 0, skippedFiles: 0, errors: [], cancelled: false };
  emit({ type: 'start', bookDir, total: chapters.length, comicTitle: comic.title });

  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const orderIndex = i + 1;
    if (isCancelled()) { summary.cancelled = true; break; }
    emit({ type: 'chapter-start', chapterId: ch.id, title: ch.title, index: orderIndex, total: chapters.length });
    try {
      const vars = {
        comic: comic.title || '',
        source: comic.sourceName || comic.sourceId || '',
        sourceId: comic.sourceId || '',
        author: comic.author || (comic.authors || [])[0] || '',
        year: comic.year || '',
        chapter: ch.title || '',
        chapterId: ch.id,
        chapterIndex: templateChapterIndex(ch, orderIndex),
        chapterTotal: chapters.length,
        group: ch.group || '',
      };
      const dirRel = T.renderChapterDir(chapterDirTpl, vars);
      const absDir = path.join(downloadDir, ...dirRel.split('/'));
      fs.mkdirSync(absDir, { recursive: true });

      const detail = await service.chapter(ch.id, { sourceId: comic.sourceId });
      const pages = detail.images;
      if (!pages.length) throw new Error('章節沒有圖片');

      // pre-compute names and de-duplicate
      const usedNames = new Map();
      const pagePlans = pages.map((p, idx) => {
        let fileName = T.renderImageName(imageNameTpl, { ...vars, pageIndex: p.index, page: p.index, ext: p.ext }, p.ext);
        const key = fileName.toLowerCase();
        const count = usedNames.get(key) || 0;
        usedNames.set(key, count + 1);
        if (count > 0) {
          const ext = path.extname(fileName);
          const stem = fileName.slice(0, fileName.length - ext.length);
          fileName = `${stem}-${count + 1}${ext}`;
        }
        return { page: p, fileName, abs: path.join(absDir, fileName), pos: idx };
      });

      const pageRecords = new Array(pagePlans.length);
      const pageErrors = [];
      let chapterPagesDone = 0;
      let chapterSkipped = 0;

      const fetchPageTo = async (plan, retries) => {
        const req = resolveImage
          ? await resolveImage(plan.page.url, { purpose: 'page', comic, chapter: ch })
          : { url: plan.page.url, headers: referer ? { Referer: referer } : {} };
        const r = await fetchImageWithRetry(req.url || plan.page.url, {
          proxy, timeoutMs: 45000,
          headers: { 'User-Agent': userAgent, ...(req.headers || {}) },
        }, { retries, isCancelled });
        const buffer = decodeImage ? (await decodeImage(r.buffer, plan.page, { comic, chapter: ch })) || r.buffer : r.buffer;
        const tmp = plan.abs + '.part';
        await fsp.writeFile(tmp, buffer);
        await fsp.rename(tmp, plan.abs);
        return { index: plan.page.index, file: plan.fileName, width: plan.page.width || 0, height: plan.page.height || 0, ext: plan.page.ext };
      };
      const emitPageError = (plan, e) => {
        const msg = e && e.message ? e.message : String(e);
        pageErrors.push({ page: plan.page.index, file: plan.fileName, url: plan.page.url, message: msg, pos: plan.pos });
        emit({ type: 'page-error', chapterId: ch.id, title: ch.title, index: orderIndex, page: plan.page.index, message: msg });
      };

      await mapPool(pagePlans, concurrency, async (plan) => {
        if (isCancelled()) { const e = new Error('已取消'); e.cancelled = true; throw e; }
        try {
          let ok = false;
          try {
            const st = await fsp.stat(plan.abs).catch(() => null);
            if (st && st.size > 512) {
              ok = true; chapterSkipped++; summary.skippedFiles++;
            }
          } catch (e) { /* ignore */ }
          pageRecords[plan.pos] = ok
            ? { index: plan.page.index, file: plan.fileName, width: plan.page.width || 0, height: plan.page.height || 0, ext: plan.page.ext }
            : await fetchPageTo(plan, 3);
          chapterPagesDone++;
          summary.pages++;
          emit({ type: 'page', chapterId: ch.id, title: ch.title, index: orderIndex, done: chapterPagesDone, total: pagePlans.length, skipped: chapterSkipped });
        } catch (e) {
          if (e && e.cancelled) throw e;
          emitPageError(plan, e);
        }
      });

      // 第二輪「補頁」：第一輪失敗的頁面多半是圖床瞬時 403，稍等後逐頁放慢重試
      if (pageErrors.length) {
        const pending = pageErrors.splice(0, pageErrors.length);
        emit({ type: 'retry-pass', chapterId: ch.id, title: ch.title, index: orderIndex, count: pending.length });
        await sleep(1200);
        for (const fail of pending) {
          if (isCancelled()) { const e = new Error('已取消'); e.cancelled = true; throw e; }
          const plan = pagePlans[fail.pos];
          try {
            pageRecords[plan.pos] = await fetchPageTo(plan, 2);
            chapterPagesDone++;
            summary.pages++;
            emit({ type: 'page', chapterId: ch.id, title: ch.title, index: orderIndex, done: chapterPagesDone, total: pagePlans.length, skipped: chapterSkipped });
            emit({ type: 'page-recovered', chapterId: ch.id, title: ch.title, index: orderIndex, page: plan.page.index });
            await sleep(300);
          } catch (e2) {
            if (e2 && e2.cancelled) throw e2;
            emitPageError(plan, e2);
          }
        }
      }

      const okRecords = pageRecords.filter(Boolean);
      if (!okRecords.length) {
        throw new Error(`全部 ${pagePlans.length} 頁下載失敗：${pageErrors[0] ? pageErrors[0].message : '未知錯誤'}`);
      }

      const comicOrder = Number(ch.comicOrder) > 0 ? Number(ch.comicOrder) : 0;
      const record = {
        id: ch.id,
        title: ch.title || detail.chapterTitle || '',
        group: ch.group || '',
        orderIndex,
        comicOrder,
        dir: dirRel,
        pageCount: okRecords.length,
        expectedPages: pagePlans.length,
        missingPages: pageErrors.map((p) => p.page).sort((a, b) => a - b),
        missingDetail: pageErrors.map((p) => {
          const src = pagePlans[p.pos] && pagePlans[p.pos].page;
          return { page: p.page, file: p.file, url: p.url, message: p.message, scramble: (src && src.scramble) || null, ext: (src && src.ext) || '' };
        }).sort((a, b) => a.page - b.page),
        images: okRecords,
        chapterUrl: detail.chapterUrl || '',
        comicId: comic.id,
        downloadedAt: new Date().toISOString(),
      };
      upsertChapter(meta, record);
      meta.updatedAt = new Date().toISOString();
      writeMetaAtomic(bookDir, meta);
      summary.done++;
      emit({
        type: 'chapter-done', chapterId: ch.id, title: ch.title, index: orderIndex,
        pages: okRecords.length, expected: pagePlans.length, missingPages: record.missingPages, skipped: chapterSkipped, dir: dirRel,
      });
    } catch (e) {
      if (e && e.cancelled) { summary.cancelled = true; break; }
      summary.failed++;
      const msg = e && e.message ? e.message : String(e);
      summary.errors.push({ chapterId: ch.id, title: ch.title, message: msg });
      emit({ type: 'chapter-error', chapterId: ch.id, title: ch.title, index: orderIndex, message: msg });
    }
  }

  emit({ type: 'finished', ...summary, bookDir });
  return { ...summary, bookDir, meta };
}

module.exports = {
  downloadComic, fetchImageWithRetry, httpGetBuffer, bookDirFor, readMeta, writeMetaAtomic, DEFAULT_UA, sameId, chapterSortKey, templateChapterIndex,
};
