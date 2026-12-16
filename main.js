'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const T = require('./src/template');
const { BrowserSession, findBrowser } = require('./src/browser/session');
const { ComicService } = require('./src/service');
const { downloadComic, readMeta, bookDirFor, DEFAULT_UA, fetchImageWithRetry } = require('./src/downloader');
const { exportBook } = require('./src/exporter');
const { scanLibrary, repairBook } = require('./src/library');
const { Sniffer } = require('./src/sniffer');
const { RuleStore, DEFAULT_REMOTE_RULES_URL } = require('./src/rules/store');

const userDataDir = process.env.MYCOMIC_USER_DATA || app.getPath('userData');
app.setPath('userData', userDataDir);
// 虚拟化 / 无独立显卡环境下避免 GPU 进程崩溃导致白屏或退出
app.disableHardwareAcceleration();

let mainWindow = null;
let config = null;
let session = null;
let service = null;
let sniffer = null;
let ruleStore = null;
const state = { downloading: false, cancel: false, exporting: false, currentTask: null, currentTaskProgress: null, tasks: [] };

function configPath() { return path.join(userDataDir, 'config.json'); }

function defaultConfig() {
  return {
    proxy: '',
    browserPath: '',
    downloadDir: path.join(app.getPath('downloads'), 'MyComic'),
    exportDir: '',
    chapterDirTpl: T.DEFAULT_CHAPTER_DIR_TPL,
    imageNameTpl: T.DEFAULT_IMAGE_NAME_TPL,
    concurrency: 4,
    ruleSourceUrl: DEFAULT_REMOTE_RULES_URL,
  };
}

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    return { ...defaultConfig(), ...raw };
  } catch (e) {
    return defaultConfig();
  }
}

function saveConfig() {
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf8');
  } catch (e) { /* ignore */ }
}

/* ---------------- 下载任务记录（持久化在用户数据目录） ---------------- */
const TASKS_FILE = 'download-tasks.json';
const TASKS_LIMIT = 30;

function loadTasks() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(userDataDir, TASKS_FILE), 'utf8'));
    if (raw && Array.isArray(raw.tasks)) return raw.tasks.filter((t) => t && typeof t === 'object' && t.id).slice(0, TASKS_LIMIT);
  } catch (e) { /* ignore */ }
  return [];
}

function saveTasks() {
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const file = path.join(userDataDir, TASKS_FILE);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ tasks: state.tasks.slice(0, TASKS_LIMIT) }, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) { /* ignore */ }
}

function newTaskId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function send(channel, payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  } catch (e) { /* ignore */ }
}
function pushLog(msg) { send('app:log', msg); }

function ensureRuleStore() {
  if (ruleStore) return ruleStore;
  ruleStore = new RuleStore({
    builtinDir: path.join(__dirname, 'rules'),
    userDir: path.join(userDataDir, 'rules'),
    log: pushLog,
  });
  return ruleStore;
}

function ensureService(force = false) {
  if (service && !force) return service;
  if (session) { session.close().catch(() => {}); session = null; }
  session = new BrowserSession({
    profileDir: path.join(userDataDir, 'browser-profile'),
    proxy: config.proxy,
    executablePath: config.browserPath,
    log: pushLog,
  });
  service = new ComicService(session, pushLog, { dataDir: userDataDir, rules: ensureRuleStore() });
  return service;
}

function downloadReferer(svc, comic) {
  try {
    if (comic && comic.url && /^https?:\/\//i.test(comic.url)) return new URL(comic.url).origin + '/';
  } catch (e) { /* ignore */ }
  try {
    const src = svc.getSource(comic && comic.sourceId);
    return src && /^https?:\/\//i.test(src.baseUrl || '') ? src.baseUrl.replace(/\/+$/, '') + '/' : '';
  } catch (e) { return ''; }
}

function wrap(handler) {
  return async (_event, ...args) => {
    try {
      const data = await handler(...args);
      return { ok: true, data };
    } catch (err) {
      let msg = err && err.message ? err.message : String(err);
      msg = msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
      return { ok: false, error: msg };
    }
  };
}

function registerIpc() {
  ipcMain.handle('config:get', wrap(async () => ({
    ...config,
    detectedBrowser: findBrowser(config.browserPath) || '',
  })));

  ipcMain.handle('config:set', wrap(async (patch) => {
    if (!patch || typeof patch !== 'object') return config;
    const prev = { proxy: config.proxy, browserPath: config.browserPath };
    const allowed = ['proxy', 'browserPath', 'downloadDir', 'exportDir', 'chapterDirTpl', 'imageNameTpl', 'concurrency', 'ruleSourceUrl'];
    for (const k of allowed) if (Object.prototype.hasOwnProperty.call(patch, k)) config[k] = patch[k];
    config.proxy = String(config.proxy || '').trim();
    config.browserPath = String(config.browserPath || '').trim();
    config.ruleSourceUrl = String(config.ruleSourceUrl || '').trim() || DEFAULT_REMOTE_RULES_URL;
    config.concurrency = Math.max(1, Math.min(8, Number(config.concurrency) || 4));
    if (!config.chapterDirTpl) config.chapterDirTpl = T.DEFAULT_CHAPTER_DIR_TPL;
    if (!config.imageNameTpl) config.imageNameTpl = T.DEFAULT_IMAGE_NAME_TPL;
    saveConfig();
    if (prev.proxy !== config.proxy || prev.browserPath !== config.browserPath) {
      ensureService(true); // rebuild session with new settings (lazy launch)
      pushLog(`[設定] 代理／瀏覽器已變更，工作階段將於下次操作時重新啟動`);
    }
    return config;
  }));

  ipcMain.handle('browser:test', wrap(async () => {
    const svc = ensureService();
    const t0 = Date.now();
    await session.ensure();
    const r = await svc.rank({ period: 'week' });
    return {
      ok: true, count: r.items.length, ms: Date.now() - t0,
      firstTitle: r.items[0] ? r.items[0].title : '',
      browser: session.executablePath, proxy: config.proxy,
      profileDir: session.profileDir,
    };
  }));

  ipcMain.handle('discover:rank', wrap(async (opts) => ensureService().rank(opts || {})));
  ipcMain.handle('discover:list', wrap(async (opts) => ensureService().list(opts || {})));
  ipcMain.handle('resolve:target', wrap(async (input) => ensureService().resolve(input)));
  ipcMain.handle('comic:detail', wrap(async (id, sourceId) => ensureService().detail(id, { sourceId })));
  ipcMain.handle('chapter:info', wrap(async (id, sourceId) => ensureService().chapter(id, { sourceId })));
  ipcMain.handle('template:preview', wrap(async (payload) => T.previewPaths(payload || {})));

  ipcMain.handle('dialog:chooseDir', wrap(async ({ title, defaultPath } = {}) => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: title || '選擇目錄',
      defaultPath: defaultPath || config.downloadDir || app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
  }));

  ipcMain.handle('book:status', wrap(async ({ downloadDir, comicTitle } = {}) => {
    const baseDir = downloadDir || config.downloadDir;
    if (!baseDir || !comicTitle) return { exists: false };
    const bookDir = bookDirFor(baseDir, { title: comicTitle });
    const meta = readMeta(bookDir);
    if (!meta || !meta.comic) return { exists: false, bookDir };
    const chapters = meta.chapters || [];
    let totalPages = 0;
    let missingTotal = 0;
    for (const c of chapters) {
      totalPages += c.pageCount || (c.images || []).length;
      missingTotal += (c.missingPages || []).length;
    }
    return { exists: chapters.length > 0, bookDir, chapterCount: chapters.length, totalPages, missingTotal };
  }));

  ipcMain.handle('download:start', wrap(async ({ comic, chapters, options } = {}) => {
    if (state.downloading) throw new Error('已有下載任務正在進行，請等待完成或先取消');
    if (!comic || !Array.isArray(chapters) || !chapters.length) throw new Error('沒有選擇要下載的章節');
    if (!options || !options.downloadDir) throw new Error('尚未設定下載目錄');
    state.downloading = true;
    state.cancel = false;

    const task = {
      id: newTaskId(),
      comicId: comic.id,
      comicTitle: comic.title || '',
      cover: comic.cover || '',
      downloadDir: options.downloadDir,
      bookDir: bookDirFor(options.downloadDir, comic),
      totalChapters: chapters.length,
      doneChapters: 0,
      failedChapters: 0,
      pages: 0,
      skippedFiles: 0,
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      errors: [],
    };
    state.currentTask = task;
    state.currentTaskProgress = { chapterIndex: 0, chapterTitle: '', chapterDone: 0, chapterTotal: 0, pageDone: 0, pageTotal: 0, percent: 0, phase: '准备中' };

    const finishTask = (status, extra = {}) => {
      Object.assign(task, extra, { status, finishedAt: new Date().toISOString() });
      if (state.currentTask === task) state.currentTask = null;
      state.currentTaskProgress = null;
      const idx = state.tasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) state.tasks.splice(idx, 1);
      state.tasks.unshift({ ...task });
      if (state.tasks.length > TASKS_LIMIT) state.tasks.length = TASKS_LIMIT;
      saveTasks();
    };

    const onEvent = (evt) => {
      const p = state.currentTaskProgress;
      if (p && evt) {
        const total = task.totalChapters || 1;
        if (evt.type === 'chapter-start') {
          p.chapterIndex = evt.index || 0;
          p.chapterTitle = evt.title || '';
          p.chapterDone = 0;
          p.chapterTotal = 0;
          p.pageDone = 0;
          p.pageTotal = 0;
          p.phase = `第 ${evt.index}/${evt.total} 章：${evt.title || ''}`;
          p.percent = Math.max(0, Math.min(100, (((evt.index || 1) - 1) / total) * 100));
        } else if (evt.type === 'page') {
          p.chapterIndex = evt.index || p.chapterIndex;
          p.chapterTitle = evt.title || p.chapterTitle;
          p.chapterDone = evt.done || 0;
          p.chapterTotal = evt.total || 0;
          p.pageDone = evt.done || 0;
          p.pageTotal = evt.total || 0;
          p.phase = `第 ${evt.index}/${evt.total} 章 · 页 ${evt.done}/${evt.total}`;
          p.percent = Math.max(0, Math.min(100, ((((evt.index || 1) - 1) + (evt.done || 0) / Math.max(1, evt.total || 1)) / total) * 100));
        } else if (evt.type === 'retry-pass') {
          p.phase = `补页重试（${evt.count} 页）`;
        } else if (evt.type === 'chapter-done') {
          task.doneChapters = Math.max(task.doneChapters, evt.index || 0);
          p.phase = `已完成：${evt.title || ''}`;
        } else if (evt.type === 'chapter-error') {
          task.failedChapters++;
          p.phase = `失败：${evt.title || ''}`;
        }
      }
      send('download:event', evt);
    };

    try {
      const svc = ensureService();
      await session.ensure();
      const res = await downloadComic({
        comic, chapters,
        options: {
          downloadDir: options.downloadDir,
          chapterDirTpl: options.chapterDirTpl || config.chapterDirTpl,
          imageNameTpl: options.imageNameTpl || config.imageNameTpl,
          concurrency: options.concurrency || config.concurrency,
          proxy: config.proxy,
          userAgent: session.userAgent || DEFAULT_UA,
          referer: downloadReferer(svc, comic),
          resolveImage: (url, ctx) => svc.imageRequest(url, ctx),
          decodeImage: (buf, img, ctx) => svc.decodeImage(buf, img, ctx),
        },
        service: svc,
        hooks: { onEvent, isCancelled: () => state.cancel },
      });
      finishTask(res.cancelled ? 'cancelled' : (res.failed > 0 ? 'partial' : 'completed'), {
        doneChapters: res.done,
        failedChapters: res.failed,
        pages: res.pages,
        skippedFiles: res.skippedFiles,
        errors: (res.errors || []).map((e) => ({ title: e.title, message: e.message })),
      });
      return res;
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      finishTask('failed', { error: msg, errors: [{ title: task.comicTitle, message: msg }] });
      throw err;
    } finally {
      state.downloading = false;
      state.cancel = false;
    }
  }));

  ipcMain.handle('tasks:list', wrap(async () => ({
    active: state.currentTask ? { task: { ...state.currentTask }, progress: { ...(state.currentTaskProgress || {}) } } : null,
    history: state.tasks.map((t) => ({ ...t })),
    downloading: state.downloading,
  })));

  ipcMain.handle('tasks:clear', wrap(async () => {
    state.tasks = [];
    saveTasks();
    return { cleared: true };
  }));

  ipcMain.handle('tasks:remove', wrap(async (id) => {
    state.tasks = state.tasks.filter((t) => t.id !== id);
    saveTasks();
    return { removed: true };
  }));

  ipcMain.handle('library:scan', wrap(async ({ downloadDir } = {}) => {
    const dir = downloadDir || config.downloadDir;
    const books = await scanLibrary(dir);
    return { downloadDir: dir, books };
  }));

  ipcMain.handle('book:repair', wrap(async ({ bookDir } = {}) => {
    if (!bookDir) throw new Error('缺少作品目录');
    const resolved = path.resolve(bookDir);
    const root = path.resolve(config.downloadDir || '');
    if (!root || (resolved !== root && !resolved.startsWith(root + path.sep))) {
      throw new Error('只能补当前下载目录下的作品');
    }
    const svc = ensureService();
    return repairBook({
      bookDir: resolved,
      proxy: config.proxy,
      userAgent: (session && session.userAgent) || DEFAULT_UA,
      referer: svc.getSource().baseUrl + '/',
      resolveImage: (url, ctx) => svc.imageRequest(url, ctx),
      decodeImage: (buf, img, ctx) => svc.decodeImage(buf, img, ctx),
    });
  }));

  ipcMain.handle('download:cancel', wrap(async () => {
    if (state.downloading) { state.cancel = true; return true; }
    return false;
  }));

  ipcMain.handle('export:start', wrap(async ({ bookDir, formats, exportDir } = {}) => {
    if (state.exporting) throw new Error('已有導出任務正在進行');
    if (!bookDir) throw new Error('找不到已下載的書籍目錄，請先下載章節');
    state.exporting = true;
    try {
      const svc = ensureService();
      const res = await exportBook({
        bookDir,
        formats: formats || ['epub'],
        exportDir: exportDir || config.exportDir || undefined,
        proxy: config.proxy,
        userAgent: (session && session.userAgent) || DEFAULT_UA,
        resolveImage: (url, ctx) => svc.imageRequest(url, ctx),
        onProgress: (evt) => send('export:event', evt),
      });
      return res;
    } finally {
      state.exporting = false;
    }
  }));

  const imgCache = new Map();
  ipcMain.handle('image:fetch', wrap(async (url) => {
    const svc = ensureService();
    if (!svc.isAllowedImageUrl(url)) throw new Error('不支持的图片地址');
    if (imgCache.has(url)) return imgCache.get(url);
    const req = await svc.imageRequest(url, { purpose: 'image' });
    const r = await fetchImageWithRetry(req.url || url, {
      proxy: config.proxy, timeoutMs: 25000,
      headers: { 'User-Agent': (session && session.userAgent) || DEFAULT_UA, ...(req.headers || {}) },
    }, { retries: 1 });
    const dataUrl = `data:${r.contentType};base64,${r.buffer.toString('base64')}`;
    imgCache.set(url, dataUrl);
    if (imgCache.size > 400) imgCache.delete(imgCache.keys().next().value);
    return dataUrl;
  }));

  ipcMain.handle('shell:reveal', wrap(async (p) => { if (p) shell.showItemInFolder(p); return true; }));
  ipcMain.handle('shell:openPath', wrap(async (p) => { if (p) return shell.openPath(p); return ''; }));

  ipcMain.handle('sniff:open', wrap(async (url) => ensureSniffer().open(url || '')));
  ipcMain.handle('sniff:state', wrap(async () => ensureSniffer().state()));
  ipcMain.handle('sniff:close', wrap(async () => ensureSniffer().close()));
  ipcMain.handle('sniff:inspect', wrap(async (opts) => ensureSniffer().inspect(opts || {})));
  ipcMain.handle('sniff:save', wrap(async (payload) => ensureSniffer().saveChapter(payload || {})));
  ipcMain.handle('sniff:auto', wrap(async (payload) => ensureSniffer().autoCapture(payload || {})));
  ipcMain.handle('sniff:stop', wrap(async () => ({ stopped: ensureSniffer().stopAuto() })));

  ipcMain.handle('rules:list', wrap(async () => ensureRuleStore().summary()));
  ipcMain.handle('rules:reload', wrap(async () => {
    const sum = ensureRuleStore().reload();
    try { ensureService().clearGenericCache(); } catch (e) { /* ignore */ }
    pushLog(`[規則] 已重新載入：${sum.rules.length} 條有效規則${sum.errors.length ? '，' + sum.errors.length + ' 條錯誤' : ''}`);
    return sum;
  }));
  ipcMain.handle('rules:import', wrap(async (payload) => {
    let summary;
    const store = ensureRuleStore();
    if (payload && payload.raw != null) summary = store.importPayload(payload.raw);
    else {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '導入規則文件（JSON）',
        defaultPath: path.join(userDataDir, 'rules'),
        filters: [{ name: '規則文件', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (r.canceled || !r.filePaths.length) return { cancelled: true, ...store.summary() };
      summary = store.importFile(r.filePaths[0]);
    }
    try { ensureService().clearGenericCache(); } catch (e) { /* ignore */ }
    return summary;
  }));
  ipcMain.handle('rules:remove', wrap(async (id) => {
    const summary = ensureRuleStore().removeUserRule(String(id || ''));
    try { ensureService().clearGenericCache(); } catch (e) { /* ignore */ }
    return summary;
  }));
  ipcMain.handle('rules:updateRemote', wrap(async ({ url } = {}) => {
    const target = String(url || config.ruleSourceUrl || DEFAULT_REMOTE_RULES_URL).trim();
    const res = await ensureRuleStore().updateRemote({ url: target, proxy: config.proxy });
    try { ensureService().clearGenericCache(); } catch (e) { /* ignore */ }
    return res;
  }));
  ipcMain.handle('rules:openDir', wrap(async () => {
    const dir = path.join(userDataDir, 'rules');
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  }));
}

function ensureSniffer() {
  if (sniffer) return sniffer;
  sniffer = new Sniffer({
    userDataDir,
    getConfig: () => config || {},
    log: pushLog,
    onEvent: (evt) => send('sniff:event', evt),
    onImages: (urls, pageUrl) => {
      try { ensureService().rememberImageHosts(urls, pageUrl); } catch (e) { /* ignore */ }
    },
  });
  return sniffer;
}

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#f5f6f8',
    title: 'MyComic 下載器',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    config = loadConfig();
    state.tasks = loadTasks();
    registerIpc();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { app.quit(); });
  app.on('before-quit', () => {
    if (sniffer) { try { sniffer.close(); } catch (e) { /* ignore */ } }
    if (session) session.close().catch(() => {});
  });
}
