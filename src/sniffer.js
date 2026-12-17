'use strict';
/**
 * 通用嗅探：在独立的内置浏览器窗口中打开任意公开网页，记录网络图片响应并读取
 * 当前页面 DOM 中的图片，保存为作品库章节（与专用/通用解析共用下载与导出流程）。
 * 仅在 Electron 主进程中使用。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { BrowserWindow, net } = require('electron');
const T = require('./template');
const { readMeta, writeMetaAtomic, bookDirFor } = require('./downloader');
const { normalizeSniffCandidates, pickNextChapterUrl } = require('./sniffer-core');
const { hostOf, cleanDocumentTitle, sourceIdForUrl } = require('./sources/generic');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function errMsg(e) {
  return e && e.message ? String(e.message).split('\n')[0] : String(e);
}

class Sniffer {
  /**
   * @param {{userDataDir:string,getConfig:()=>object,log?:(m:string)=>void,onEvent?:(evt:object)=>void,onImages?:(urls:string[],pageUrl:string)=>void}} opts
   */
  constructor(opts = {}) {
    this.userDataDir = opts.userDataDir || '';
    this.getConfig = opts.getConfig || (() => ({}));
    this.log = opts.log || (() => {});
    this.onEvent = opts.onEvent || (() => {});
    this.onImages = opts.onImages || (() => {});
    this.win = null;
    this.wc = null;
    this.ses = null;
    this._captureBound = false;
    this._proxyApplied = null;
    this._pageUrl = '';
    this._title = '';
    this._captured = [];
    this._loading = false;
    this.busy = false;
    this.cancelAuto = false;
  }

  state() {
    const open = !!(this.win && !this.win.isDestroyed());
    return {
      open,
      busy: this.busy,
      pageUrl: this._pageUrl,
      title: this._title,
      capturedCount: this._captured.length,
    };
  }

  _emit(evt) {
    try { this.onEvent(evt); } catch (e) { /* ignore */ }
  }

  _emitState() {
    this._emit({ type: 'state', ...this.state() });
  }

  _ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return;
    const win = new BrowserWindow({
      width: 1040,
      height: 960,
      title: '嗅探阅读 — MyComic',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        partition: 'persist:sniff',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    try { win.setMenuBarVisibility(false); } catch (e) { /* ignore */ }
    this.win = win;
    this.wc = win.webContents;
    this.ses = this.wc.session;
    try { this.wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) Promise.resolve(this.wc.loadURL(url)).catch(() => {});
      return { action: 'deny' };
    }); } catch (e) { /* ignore */ }
    this.wc.on('will-navigate', (e, url) => {
      if (!/^https?:\/\//i.test(url)) e.preventDefault();
    });
    this.wc.on('did-start-navigation', (_e, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return;
      this._captured = [];
      this._pageUrl = url || '';
      this._emitState();
    });
    this.wc.on('did-navigate', (_e, url) => {
      this._pageUrl = url || this._pageUrl;
      this._emitState();
    });
    this.wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) { this._pageUrl = url || this._pageUrl; this._emitState(); }
    });
    this.wc.on('page-title-updated', (_e, title) => {
      this._title = title || '';
      this._emitState();
    });
    win.on('closed', () => {
      this.win = null;
      this.wc = null;
      this.cancelAuto = true;
      this.busy = false;
      this._emit({ type: 'closed' });
      this._emitState();
    });

    if (!this._captureBound && this.ses) {
      this.ses.webRequest.onCompleted({ urls: ['<all_urls>'] }, (details) => {
        if (!details || details.statusCode !== 200) return;
        if (details.resourceType !== 'image') return;
        const u = details.url || '';
        if (!/^https?:\/\//i.test(u)) return;
        if (this._captured.length >= 800) return;
        if (!this._captured.includes(u)) {
          this._captured.push(u);
          this._emitState();
        }
      });
      this._captureBound = true;
    }
  }

  async _applyProxy() {
    if (!this.ses) return;
    const proxy = String((this.getConfig() || {}).proxy || '').trim();
    if (this._proxyApplied === proxy) return;
    try {
      if (proxy) await this.ses.setProxy({ proxyRules: proxy });
      else await this.ses.setProxy({ mode: 'direct' });
      this._proxyApplied = proxy;
    } catch (e) {
      this.log(`[嗅探] 代理設定失敗：${errMsg(e)}`);
    }
  }

  async _navigate(url) {
    if (!this.wc || (this.win && this.win.isDestroyed())) throw new Error('嗅探窗口未打开');
    let target;
    try { target = new URL(String(url || '').trim()); } catch (e) { throw new Error('请输入有效的网页链接'); }
    if (!/^https?:$/.test(target.protocol)) throw new Error('仅支持打开 http/https 网页');
    this._loading = true;
    try {
      this.log(`[嗅探] 開啟 ${target.toString()}`);
      await this.wc.loadURL(target.toString());
    } catch (e) {
      throw new Error('打开网页失败：' + errMsg(e));
    } finally {
      this._loading = false;
    }
    this._pageUrl = this.wc.getURL() || target.toString();
    try { this._title = this.wc.getTitle() || ''; } catch (e) { this._title = ''; }
    await sleep(1000);
    this._emitState();
  }

  async open(url) {
    this._ensureWindow();
    await this._applyProxy();
    if (this.win && this.win.isMinimized()) this.win.restore();
    if (this.win) { this.win.show(); this.win.focus(); }
    if (url) await this._navigate(url);
    this._emitState();
    return this.state();
  }

  close() {
    this.cancelAuto = true;
    if (this.win && !this.win.isDestroyed()) this.win.close();
    return { open: false };
  }

  async _scrollPage() {
    if (!this.wc) return;
    await this.wc.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const step = Math.max(500, Math.floor((window.innerHeight || 800) * 0.85));
      let y = 0;
      for (let i = 0; i < 80; i++) {
        const h = Math.max(document.documentElement ? document.documentElement.scrollHeight : 0, document.body ? document.body.scrollHeight : 0);
        if (y >= h || y > 120000) break;
        y += step;
        window.scrollTo(0, y);
        await sleep(160);
      }
      const end = Math.max(document.documentElement ? document.documentElement.scrollHeight : 0, document.body ? document.body.scrollHeight : 0);
      for (let i = 0; i < 20 && y < end; i++) {
        y += step;
        window.scrollTo(0, y);
        await sleep(200);
      }
    })()`, true).catch(() => {});
    await sleep(350);
  }

  async _collectDom() {
    if (!this.wc) return { dom: [], html: '' };
    const dom = await this.wc.executeJavaScript(
      `Array.from(document.images || []).map((img) => {
        let ad = false;
        let el = img;
        const adRe = /(?:^|[\\s_-])(?:ads?|advert\\w*|banner|sponsor\\w*|promo\\w*|recommend\\w*|related|sidebar|share|social|comment\\w*|popup|modal|float\\w*|widget)(?:[\\s_-]|$)/i;
        for (let k = 0; k < 8 && el && el !== document.body && el !== document.documentElement; k++) {
          if (/^(?:HEADER|NAV|FOOTER|ASIDE)$/.test(el.tagName || '')) { ad = true; break; }
          const cls = String(el.className || '') + ' ' + String(el.id || '');
          if (cls.trim() && adRe.test(cls)) { ad = true; break; }
          el = el.parentElement;
        }
        if (!ad) {
          const a = img.closest ? img.closest('a[href]') : null;
          if (a) {
            const href = String(a.getAttribute('href') || '').trim();
            if (href && !/^(?:javascript:|#|mailto:|tel:)/i.test(href)) {
              try {
                const u = new URL(href, location.href);
                if (u.origin !== location.origin) ad = true;
              } catch (e) { /* ignore */ }
            }
            if ((a.getAttribute('target') || '').toLowerCase() === '_blank') ad = true;
            if (/sponsor|nofollow/i.test(a.getAttribute('rel') || '')) ad = true;
          }
        }
        return {
          src: img.getAttribute('src') || '',
          currentSrc: img.currentSrc || img.src || '',
          dataOriginal: img.getAttribute('data-original') || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || '',
          w: img.naturalWidth || 0,
          h: img.naturalHeight || 0,
          aw: Number(img.getAttribute('width')) || 0,
          ah: Number(img.getAttribute('height')) || 0,
          alt: img.alt || '',
          ad: ad,
        };
      })`,
      true,
    ).catch(() => []);
    const html = await this.wc.executeJavaScript('document.documentElement ? document.documentElement.outerHTML : ""', true).catch(() => '');
    return { dom: Array.isArray(dom) ? dom : [], html: String(html || '') };
  }

  async inspect({ scroll = true } = {}) {
    if (!this.win || this.win.isDestroyed() || !this.wc) throw new Error('嗅探窗口尚未打开，请先输入链接并点击「打开网页」');
    const pageUrl = this.wc.getURL() || this._pageUrl || '';
    if (!/^https?:\/\//i.test(pageUrl)) throw new Error('嗅探窗口尚未打开任何网页');
    if (scroll) await this._scrollPage();
    const { dom, html } = await this._collectDom();
    const images = normalizeSniffCandidates(dom, this._captured, pageUrl);
    let title = '';
    try { title = this.wc.getTitle() || ''; } catch (e) { title = this._title || ''; }
    const nextUrl = pickNextChapterUrl(html, pageUrl);
    if (images.length) {
      try { this.onImages(images.map((im) => im.url), pageUrl); } catch (e) { /* ignore */ }
    }
    const docName = cleanDocumentTitle(title);
    this._emitState();
    return { pageUrl, title, docName, images, nextUrl, capturedCount: this._captured.length };
  }

  _downloadBuffer(url, referer) {
    return new Promise((resolve, reject) => {
      let req;
      try {
        req = net.request({ url, session: this.ses, useSessionCookies: true, redirect: 'follow' });
      } catch (e) { return reject(e); }
      const headers = { Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' };
      if (referer) {
        try { headers.Referer = new URL(referer).origin + '/'; } catch (e) { /* ignore */ }
      }
      for (const [k, v] of Object.entries(headers)) {
        try { req.setHeader(k, v); } catch (e) { /* ignore restricted header */ }
      }
      let settled = false;
      const fail = (e) => { if (settled) return; settled = true; reject(e); };
      req.on('error', fail);
      req.on('response', (res) => {
        const status = res.statusCode || 0;
        const ct = String((res.headers && res.headers['content-type']) || '').toLowerCase();
        if (status !== 200) {
          res.on('data', () => {});
          fail(new Error('HTTP ' + status));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > 80 * 1024 * 1024) { try { req.abort(); } catch (e) { /* ignore */ } fail(new Error('图片过大')); return; }
          chunks.push(c);
        });
        res.on('end', () => {
          if (settled) return;
          const buf = Buffer.concat(chunks);
          if (!buf.length) return fail(new Error('图片内容为空'));
          if (ct && !/^image\//.test(ct) && !/octet-stream/.test(ct)) return fail(new Error('非图片内容：' + ct));
          settled = true;
          resolve({ buffer: buf, contentType: ct });
        });
        res.on('error', fail);
      });
      req.end();
    });
  }

  async _downloadWithRetry(url, referer) {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await this._downloadBuffer(url, referer); }
      catch (e) { lastErr = e; if (attempt === 0) await sleep(350); }
    }
    throw lastErr;
  }

  async _mapPool(items, limit, worker) {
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

  async saveChapter({ downloadDir, comicTitle, chapterTitle, _preInfo = null } = {}) {
    if (!downloadDir) throw new Error('尚未设定下载目录');
    if (this.busy && !_preInfo) throw new Error('自动捕获正在进行中，请稍候');
    const info = _preInfo || await this.inspect({ scroll: true });
    if (!info.images.length) throw new Error('当前页面没有识别到可保存的漫画图片；可先滚动加载图片后重试');
    const cfg = this.getConfig() || {};
    const host = hostOf(info.pageUrl);
    const title = String(comicTitle || '').trim() || info.docName || host;
    const bookDir = bookDirFor(downloadDir, { title });
    const prev = readMeta(bookDir);
    const prevChapters = prev && Array.isArray(prev.chapters) ? prev.chapters.slice() : [];
    const chTitle = String(chapterTitle || '').trim() || info.docName || `第 ${prevChapters.length + 1} 话`;
    const chapterId = info.pageUrl;
    const existing = prevChapters.find((c) => String(c.id) === chapterId);
    const orderIndex = existing && existing.orderIndex ? existing.orderIndex : (prevChapters.length + 1);
    const vars = {
      comic: title, source: host, sourceId: sourceIdForUrl(info.pageUrl), author: '', year: '',
      chapter: chTitle, chapterId, chapterIndex: orderIndex, chapterTotal: Math.max(orderIndex, prevChapters.length),
      group: '嗅探',
    };
    const relDir = T.renderChapterDir(cfg.chapterDirTpl || T.DEFAULT_CHAPTER_DIR_TPL, vars);
    const absDir = path.join(downloadDir, ...relDir.split('/'));
    await fsp.mkdir(absDir, { recursive: true });

    const usedNames = new Map();
    const plans = info.images.map((im, pos) => {
      let fileName = T.renderImageName(cfg.imageNameTpl || T.DEFAULT_IMAGE_NAME_TPL, { ...vars, pageIndex: im.index, page: im.index, ext: im.ext }, im.ext);
      const key = fileName.toLowerCase();
      const count = usedNames.get(key) || 0;
      usedNames.set(key, count + 1);
      if (count > 0) {
        const ext = path.extname(fileName);
        fileName = `${fileName.slice(0, fileName.length - ext.length)}-${count + 1}${ext}`;
      }
      return { im, fileName, abs: path.join(absDir, fileName), pos };
    });
    const records = new Array(plans.length);
    const failDetails = [];
    let done = 0;
    await this._mapPool(plans, 3, async (plan) => {
      try {
        const st = await fsp.stat(plan.abs).catch(() => null);
        if (!(st && st.size > 512)) {
          const r = await this._downloadWithRetry(plan.im.url, info.pageUrl);
          const tmp = plan.abs + '.part';
          await fsp.writeFile(tmp, r.buffer);
          await fsp.rename(tmp, plan.abs);
        }
        records[plan.pos] = { index: plan.im.index, file: plan.fileName, width: plan.im.width || 0, height: plan.im.height || 0, ext: plan.im.ext };
        done++;
        this._emit({ type: 'save-progress', done, total: plans.length });
      } catch (e) {
        failDetails.push({ page: plan.im.index, file: plan.fileName, url: plan.im.url, message: errMsg(e), pos: plan.pos });
      }
    });
    const okRecords = records.filter(Boolean);
    if (!okRecords.length) {
      throw new Error(`全部 ${plans.length} 张图片下载失败：${failDetails[0] ? failDetails[0].message : '未知错误'}`);
    }
    failDetails.sort((a, b) => a.pos - b.pos);
    const now = new Date().toISOString();
    const record = {
      id: chapterId,
      title: chTitle,
      group: '嗅探',
      orderIndex,
      dir: relDir,
      pageCount: okRecords.length,
      expectedPages: plans.length,
      missingPages: failDetails.map((f) => f.page),
      missingDetail: failDetails.map((f) => ({ page: f.page, file: f.file, url: f.url, message: f.message })),
      images: okRecords,
      chapterUrl: info.pageUrl,
      comicId: (prev && prev.comic && prev.comic.id) || info.pageUrl,
      downloadedAt: now,
    };
    const chapters = prevChapters.filter((c) => String(c.id) !== chapterId);
    chapters.push(record);
    chapters.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
    const prevComic = (prev && prev.comic) || {};
    const meta = {
      schema: 1,
      downloadDir,
      comic: {
        id: prevComic.id || info.pageUrl,
        title,
        author: prevComic.author || '',
        authors: prevComic.authors || [],
        tags: prevComic.tags || [],
        region: prevComic.region || '',
        status: prevComic.status || '',
        year: prevComic.year || null,
        description: prevComic.description || '',
        cover: prevComic.cover || '',
        url: prevComic.url || info.pageUrl,
        sourceId: sourceIdForUrl(info.pageUrl),
        sourceName: host,
        updatedAt: prevComic.updatedAt || '',
        rating: prevComic.rating != null ? prevComic.rating : null,
      },
      chapters,
      updatedAt: now,
    };
    writeMetaAtomic(bookDir, meta);
    try { this.onImages(okRecords.length ? info.images.map((im) => im.url) : [], info.pageUrl); } catch (e) { /* ignore */ }
    return {
      bookDir,
      chapterId,
      chapterTitle: chTitle,
      comicTitle: title,
      pages: okRecords.length,
      expected: plans.length,
      missingPages: record.missingPages,
      pageUrl: info.pageUrl,
      nextUrl: info.nextUrl,
    };
  }

  async autoCapture({ downloadDir, comicTitle, maxChapters = 100 } = {}) {
    if (this.busy) throw new Error('已有自动捕获任务正在进行中');
    if (!this.win || this.win.isDestroyed() || !this.wc) throw new Error('嗅探窗口尚未打开，请先输入链接并点击「打开网页」');
    await this._applyProxy();
    this.busy = true;
    this.cancelAuto = false;
    const saved = [];
    const visited = new Set();
    let reason = '';
    let error = '';
    let cancelled = false;
    try {
      if (maxChapters < 1) maxChapters = 1;
      for (let n = 0; n < maxChapters; n++) {
        if (this.cancelAuto) { cancelled = true; reason = '用户已停止'; break; }
        const info = await this.inspect({ scroll: true });
        if (!/^https?:\/\//i.test(info.pageUrl)) throw new Error('嗅探窗口尚未打开任何网页');
        if (visited.has(info.pageUrl)) { reason = '检测到已访问过的页面，自动停止'; break; }
        visited.add(info.pageUrl);
        if (!info.images.length) throw new Error(`当前页面没有识别到图片：${info.docName || info.pageUrl}`);
        const chTitle = info.docName || `第 ${n + 1} 话`;
        const r = await this.saveChapter({ downloadDir, comicTitle, chapterTitle: chTitle, _preInfo: info });
        saved.push({ title: r.chapterTitle, pages: r.pages, missing: r.missingPages.length, pageUrl: r.pageUrl });
        this._emit({ type: 'auto-progress', savedCount: saved.length, chapterTitle: r.chapterTitle, pages: r.pages, missing: r.missingPages.length, pageUrl: r.pageUrl });
        if (this.cancelAuto) { cancelled = true; reason = '用户已停止'; break; }
        if (!info.nextUrl) { reason = '没有找到「下一章」链接'; break; }
        if (visited.has(info.nextUrl)) { reason = '下一章链接指向已保存的页面'; break; }
        await this._navigate(info.nextUrl);
        await sleep(700);
      }
    } catch (e) {
      error = errMsg(e);
    } finally {
      this.busy = false;
      this.cancelAuto = false;
    }
    const result = { savedCount: saved.length, chapters: saved, cancelled, reason, error };
    this._emit({ type: error ? 'auto-error' : 'auto-done', ...result });
    return result;
  }

  stopAuto() {
    if (this.busy) { this.cancelAuto = true; return true; }
    return false;
  }
}

module.exports = { Sniffer };
