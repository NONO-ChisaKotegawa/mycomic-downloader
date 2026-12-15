'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const CHALLENGE_RE = /請稍候|請稍候\.\.\.|just a moment|稍候/i;

function candidateBrowsers() {
  const env = process.env;
  const list = [];
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const pf = env.ProgramFiles || 'C:/Program Files';
    const pf86 = env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
    list.push(
      path.join(pf, 'Google/Chrome/Application/chrome.exe'),
      path.join(pf86, 'Google/Chrome/Application/chrome.exe'),
      path.join(local, 'Google/Chrome/Application/chrome.exe'),
      path.join(pf, 'Microsoft/Edge/Application/msedge.exe'),
      path.join(pf86, 'Microsoft/Edge/Application/msedge.exe'),
      path.join(local, 'Microsoft/Edge/Application/msedge.exe'),
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    list.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return list;
}

function findBrowser(overridePath) {
  if (overridePath && fs.existsSync(overridePath)) return overridePath;
  for (const p of candidateBrowsers()) {
    try { if (fs.existsSync(p)) return p; } catch (e) { /* ignore */ }
  }
  return null;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

class BrowserSession {
  /**
   * @param {{profileDir:string, proxy?:string, executablePath?:string, log?:(msg:string)=>void, headless?:boolean}} opts
   */
  constructor(opts) {
    this.profileDir = opts.profileDir;
    this.proxy = (opts.proxy || '').trim();
    this.executablePath = opts.executablePath || '';
    this.log = opts.log || (() => {});
    this.headless = !!opts.headless;
    this.ctx = null;
    this.page = null;
    this.launching = null;
    this.queue = Promise.resolve();
    this.userAgent = '';
  }

  status() {
    return { running: !!this.ctx, browser: this.executablePath || '', proxy: this.proxy };
  }

  async ensure() {
    if (this.ctx) {
      // make sure the page is still usable
      try { if (this.page && !this.page.isClosed()) return this.page; } catch (e) { /* relaunch */ }
      await this.close();
    }
    if (this.launching) { await this.launching; return this.page; }
    this.launching = this._launch();
    try { await this.launching; } finally { this.launching = null; }
    return this.page;
  }

  async _launch() {
    const exe = findBrowser(this.executablePath);
    if (!exe) {
      throw new Error('找不到可用的 Chrome/Edge 瀏覽器，請在設定中指定瀏覽器執行檔路徑。');
    }
    this.executablePath = exe;
    fs.mkdirSync(this.profileDir, { recursive: true });
    const args = [
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate,msEdgeTranslate',
      '--window-size=1280,920',
    ];
    const launchOpts = {
      executablePath: exe,
      headless: this.headless,
      locale: 'zh-TW',
      viewport: { width: 1280, height: 900 },
      args,
      acceptDownloads: false,
      downloadsPath: undefined,
    };
    if (this.proxy) launchOpts.proxy = { server: this.proxy };
    this.log(`[browser] 啟動 ${path.basename(exe)}${this.proxy ? '，代理 ' + this.proxy : ''}`);
    let ctx;
    try {
      ctx = await chromium.launchPersistentContext(this.profileDir, launchOpts);
    } catch (e) {
      if (/ProcessSingleton|SingletonLock|user data directory is already in use|正在使用/i.test(String(e && e.message))) {
        throw new Error('瀏覽器設定檔正被其他程式佔用，請關閉已開啟的驗證視窗後重試。');
      }
      throw new Error('啟動瀏覽器失敗：' + (e && e.message ? e.message.split('\n')[0] : e));
    }
    await ctx.addInitScript(() => {
      try { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); } catch (e) { /* ignore */ }
    });
    this.ctx = ctx;
    ctx.on('close', () => { if (this.ctx === ctx) { this.ctx = null; this.page = null; } });
    this.page = ctx.pages()[0] || await ctx.newPage();
    try { this.userAgent = await this.page.evaluate(() => navigator.userAgent); } catch (e) { this.userAgent = ''; }
  }

  async _passChallenge(page, timeoutMs) {
    const started = Date.now();
    let clicks = 0;
    let lastClick = 0;
    while (Date.now() - started < timeoutMs) {
      let title = '';
      try { title = await page.title(); } catch (e) { title = ''; }
      if (title && !CHALLENGE_RE.test(title)) return true;
      // The managed challenge shows a Turnstile checkbox inside a cross-origin iframe.
      // Clicking the body coordinates works reliably (the inner input is not directly clickable).
      if (clicks < 5 && Date.now() - lastClick > 3500) {
        let did = false;
        for (const f of page.frames()) {
          try {
            if (/challenges\.cloudflare\.com/.test(f.url()) && /turnstile\/f\//.test(f.url())) {
              const body = await f.$('body');
              const box = body && await body.boundingBox();
              if (box && box.width > 40 && box.height > 20) {
                await page.mouse.click(box.x + Math.min(30, box.width / 2), box.y + box.height / 2);
                clicks++; lastClick = Date.now(); did = true;
                break;
              }
            }
          } catch (e) { /* frame detached */ }
        }
        if (!did) {
          for (const f of page.frames()) {
            try {
              const cb = await f.$('input[type=checkbox], label.ctp-checkbox-label');
              if (cb) {
                await cb.click({ timeout: 1500 }).catch(() => {});
                clicks++; lastClick = Date.now();
                break;
              }
            } catch (e) { /* frame detached */ }
          }
        }
      }
      await sleep(1200);
    }
    return false;
  }

  /**
   * Navigate to url in the real browser and return the rendered HTML.
   * Serialized through an internal queue.
   */
  fetchHtml(url, { timeoutMs = 60000, challengeTimeoutMs = 45000, settleMs = 350 } = {}) {
    const task = async () => {
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const page = await this.ensure();
        try {
          this.log(`[browser] 開啟 ${url}${attempt ? '（重試）' : ''}`);
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          const ok = await this._passChallenge(page, challengeTimeoutMs);
          if (!ok) {
            throw new Error('Cloudflare 安全驗證未通過，請在彈出的瀏覽器視窗中完成驗證後重試，或檢查代理設定。');
          }
          if (settleMs) await sleep(settleMs);
          try { await page.waitForLoadState('networkidle', { timeout: 3500 }); } catch (e) { /* dynamic page: ignore */ }
          const html = await page.content();
          const finalUrl = page.url();
          if (CHALLENGE_RE.test(await page.title())) {
            throw new Error('Cloudflare 安全驗證未通過，請稍後重試。');
          }
          return { html, finalUrl };
        } catch (e) {
          lastErr = e;
          const msg = String(e && e.message ? e.message : e);
          const transient = /ERR_CONNECTION|ERR_PROXY|ERR_TIMED_OUT|ERR_TUNNEL|ERR_EMPTY_RESPONSE|net::|Timeout|Target page, context or browser has been closed/i.test(msg);
          this.log(`[browser] 失敗：${msg.split('\n')[0]}`);
          if (!transient || attempt === 1) break;
          await this.close().catch(() => {});
          await sleep(1200);
        }
      }
      throw new Error(lastErr && lastErr.message ? lastErr.message.split('\n')[0] : String(lastErr));
    };
    const p = this.queue.then(task, task);
    this.queue = p.then(() => {}, () => {});
    return p;
  }

  async cookies() {
    try { return this.ctx ? await this.ctx.cookies() : []; } catch (e) { return []; }
  }

  async close() {
    const ctx = this.ctx;
    this.ctx = null;
    this.page = null;
    if (ctx) {
      try { await ctx.close(); } catch (e) { /* ignore */ }
      this.log('[browser] 已關閉');
    }
  }
}

module.exports = { BrowserSession, findBrowser };
