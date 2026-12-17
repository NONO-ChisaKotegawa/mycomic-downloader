'use strict';
/**
 * 通用（启发式）站点适配器。
 *
 * 不属于已注册专用适配器的任意 http(s) 链接会回退到这里：用真实浏览器取渲染后的
 * HTML，自动判断是「作品页」还是「章节页」，再从通用结构里提取标题、封面、章节链接
 * 与章节图片。它是专用适配器的兜底，不保证覆盖所有站点。
 */
const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const { isHttpUrl, looksLikeUrl } = require('./contract');
const { parseRuleDetail, parseRuleChapter, chooseRuleKind, ruleReferer } = require('../rules/engine');

const CHAPTER_TEXT_RE = /第\s*[0-9０-９零〇一二三四五六七八九十百千两]+\s*[话話回集卷章頁页节節幕篇部]|^(?:chapter|chap|ch|episode|ep|vol|volume)\s*[._-]?\s*\d+|^\d+(?:\.\d+)?$/i;
const CHAPTER_HREF_RE = /(?:chapter|chapters|episode|chap[-_/]|ch[-_/]\d|read[-_/]|chapterid=|chapid=)/i;
const NOISE_TEXT_RE = /^(?:首页|首頁|登录|登入|註冊|注册|排行榜|排行|分类|分類|搜索|搜尋|作者|最新|更新|评论|評論|上一[章话話页頁]|下一[章话話页頁]|目录|目錄|返回|home|login|register|search|category)$/i;
const ACTION_TEXT_RE = /^(?:开始阅读|立即阅读|免费阅读|在线观看|在线阅读|继续阅读|开始观看|立即观看|开始看|read(?:\s+now)?|start\s+reading|read\s+online|read\s+comic)$/i;
const NOISE_IMAGE_RE = /(?:^|[\/._-])(?:logo|icon|favicon|avatar|emoji|sprite|sprites|banner|advert\w*|adserver|ads?|sponsor\w*|promo\w*|affiliate|loading|loader|placeholder|blank|spacer|pixel|qrcode|qr-code|qr|share|arrow|close|search|btn|button|weibo|wechat|weixin)(?:[\/._-]|$)/i;
const AD_IMAGE_HOST_RE = /(?:^|\.)(?:doubleclick\.net|googlesyndication\.com|googletagservices\.com|googleadservices\.com|adservice\.google\.[a-z.]+|adnxs\.com|taboola\.com|outbrain\.com|criteo\.(?:com|net)|pubmatic\.com|openx\.net|rubiconproject\.com|casalemedia\.com|juicyads\.com|exoclick\.com|trafficjunky\.(?:com|net)|adsterra\.com|propellerads\.com|popads\.net|mgid\.com|revcontent\.com|zergnet\.com|7v7\.com|adform\.net|smartadserver\.com|yieldmo\.com|teads\.tv)$/i;
const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|avif|gif|bmp)$/i;

function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function normalizeUrl(input) {
  let raw = String(input == null ? '' : input).trim();
  if (!raw) throw new Error('链接为空');
  if (!/^https?:\/\//i.test(raw)) {
    if (!looksLikeUrl(raw)) throw new Error('无效的链接');
    raw = 'https://' + raw.replace(/^\/+/, '');
  }
  let u;
  try { u = new URL(raw); } catch (e) { throw new Error('无效的链接：' + raw); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('仅支持 http/https 链接');
  u.hash = '';
  return u.toString();
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
}

function siteOf(host) {
  const parts = String(host || '').toLowerCase().split('.');
  return parts.length <= 2 ? parts.join('.') : parts.slice(-2).join('.');
}

function sourceIdForUrl(url) {
  const h = hostOf(url);
  return h ? `generic:${h}` : 'generic';
}

function sameSite(hostA, hostB) {
  if (!hostA || !hostB) return false;
  if (hostA === hostB) return true;
  return siteOf(hostA) === siteOf(hostB) && siteOf(hostA).includes('.');
}

function extFromUrl(url) {
  try {
    const m = new URL(String(url)).pathname.match(/\.([a-z0-9]+)$/i);
    if (m) {
      const e = m[1].toLowerCase();
      return e === 'jpeg' ? 'jpg' : e;
    }
  } catch (e) { /* ignore */ }
  return '';
}

function isLikelyContentImage(url) {
  try {
    const u = new URL(String(url));
    if (!/^https?:$/.test(u.protocol)) return false;
    if (AD_IMAGE_HOST_RE.test(u.hostname.toLowerCase())) return false;
    const pathname = u.pathname.toLowerCase();
    if (/\.(?:svg|ico)$/.test(pathname)) return false;
    if (NOISE_IMAGE_RE.test(pathname)) return false;
    return true;
  } catch (e) { return false; }
}

function pickFromSrcset(srcset) {
  const parts = String(srcset || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return '';
  // srcset may contain commas inside URLs; keep entries that look like URLs with optional descriptor
  let best = parts[parts.length - 1];
  let bestW = -1;
  for (const p of parts) {
    const m = p.match(/^(\S+)(?:\s+(\d+)w)?/);
    if (!m) continue;
    const w = m[2] ? Number(m[2]) : 0;
    if (w >= bestW) { bestW = w; best = m[1]; }
  }
  return best.split(/\s+/)[0];
}

function cleanDocumentTitle(title) {
  const t = norm(title);
  if (!t) return '';
  const parts = t.split(/\s*[-_|—–·]\s*/).filter(Boolean);
  return parts.length > 1 ? parts[0] : t;
}

function metaContent($, names) {
  for (const name of names) {
    const el = $(`meta[property="${name}"], meta[name="${name}"]`).first();
    const c = norm(el.attr('content'));
    if (c) return c;
  }
  return '';
}

function cleanChapterTitle(text) {
  let t = norm(text).replace(/^[▶►▷•·\-\s]+/, '');
  // 去除链接文字末尾附带的更新日期（如站点在章节名下追加 <time>2026-12-09</time>）
  const noDate = t.replace(/\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\s*$/, '').trim();
  if (noDate) t = noDate;
  // 相邻两个相同标题（响应式组件同时输出可见与隐藏副本）合并为一个
  const n = t.length;
  if (n >= 4 && n % 2 === 0 && t.slice(0, n / 2) === t.slice(n / 2)) {
    t = t.slice(0, n / 2);
  } else {
    const m = t.match(/^(.{2,})\s+\1$/);
    if (m) t = m[1];
  }
  return t.slice(0, 120);
}

function collectChapterGroups($, pageUrl) {
  const pageHost = hostOf(pageUrl);
  const seen = new Map();
  const groups = new Map();
  $('a[href]').each((_, el) => {
    const $a = $(el);
    const href = String($a.attr('href') || '').trim();
    if (!href || /^(?:#|javascript:|mailto:|tel:)/i.test(href)) return;
    let abs;
    try { abs = new URL(href, pageUrl); } catch (e) { return; }
    if (!/^https?:$/.test(abs.protocol)) return;
    if (!sameSite(abs.hostname.toLowerCase(), pageHost)) return;
    abs.hash = '';
    const text = cleanChapterTitle($a.text() || $a.attr('title') || $a.attr('aria-label') || $a.find('img').attr('alt') || '');
    if (!text || NOISE_TEXT_RE.test(text)) return;
    const isAction = ACTION_TEXT_RE.test(text);
    const hrefStr = abs.toString();
    if (hrefStr === pageUrl) return;
    const textIsChapter = CHAPTER_TEXT_RE.test(text);
    const hrefIsChapter = CHAPTER_HREF_RE.test(abs.pathname + abs.search);
    if (!textIsChapter && !hrefIsChapter) return;
    if (/^\d+$/.test(text) && !hrefIsChapter) {
      // 纯数字链接需要处于章节容器中才认为有效
      let ctx = '';
      let cur = $a;
      for (let i = 0; i < 4 && cur && cur.length; i++) {
        ctx += ' ' + (cur.attr('class') || '') + ' ' + (cur.attr('id') || '');
        cur = cur.parent();
      }
      if (!/chapter|episode|list|catalog|目录|章節|章节/i.test(ctx)) return;
    }
    if (seen.has(hrefStr)) {
      // 同一链接出现多次：后面的真实章节名覆盖前面的“开始阅读”等按钮文案
      const prev = seen.get(hrefStr);
      if (prev.action && !isAction) { prev.title = text; prev.action = false; }
      return;
    }
    const entry = { url: hrefStr, title: text, action: isAction };
    seen.set(hrefStr, entry);
    const key = (abs.origin + abs.pathname + abs.search)
      .replace(/[0-9a-f]{8,}/gi, '#')
      .replace(/\d+/g, '#');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  });
  let best = null;
  for (const [key, links] of groups) {
    if (links.length < 2) continue;
    const real = links.filter((l) => !l.action);
    const chapterish = real.filter((l) => CHAPTER_TEXT_RE.test(l.title) || CHAPTER_HREF_RE.test(l.url)).length;
    const score = real.length * 10 + links.length * 2 + chapterish;
    if (!best || score > best.score) best = { key, links, score };
  }
  return { groups, best };
}

function collectImages($, pageUrl) {
  const raw = [];
  $('img').each((_, el) => {
    const $img = $(el);
    if ($img.closest('header, nav, footer').length) return;
    const attrs = ['data-original', 'data-src', 'data-lazy-src', 'data-original-src', 'data-url', 'data-echo', 'data-lazy', 'src'];
    let src = '';
    for (const a of attrs) {
      const v = String($img.attr(a) || '').trim();
      if (v && !/^(?:data:|blob:|about:)/i.test(v)) { src = v; break; }
    }
    if (!src) {
      const srcset = $img.attr('data-srcset') || $img.attr('srcset') || '';
      if (srcset) src = pickFromSrcset(srcset);
    }
    if (!src || /^(?:data:|blob:|about:|javascript:)/i.test(src)) return;
    let abs;
    try { abs = new URL(src, pageUrl).toString(); } catch (e) { return; }
    if (!/^https?:/i.test(abs)) return;
    const alt = norm($img.attr('alt'));
    if (alt && /logo|icon|avatar|二维码|qrcode/i.test(alt)) return;
    const w = Number($img.attr('width')) || 0;
    const h = Number($img.attr('height')) || 0;
    if (w && h && (w < 100 || h < 100)) return;
    raw.push({ url: abs, width: w, height: h });
  });
  const seen = new Set();
  const images = [];
  for (const it of raw) {
    if (seen.has(it.url)) continue;
    if (!isLikelyContentImage(it.url)) continue;
    seen.add(it.url);
    const ext = extFromUrl(it.url) || 'jpg';
    images.push({ index: images.length + 1, url: it.url, ext, width: it.width, height: it.height });
  }
  let dominant = { key: '', count: 0 };
  const clusters = new Map();
  for (const im of images) {
    let key = '';
    try { const u = new URL(im.url); key = u.hostname + u.pathname.replace(/[^/]*$/, ''); } catch (e) { key = ''; }
    const c = (clusters.get(key) || 0) + 1;
    clusters.set(key, c);
    if (c > dominant.count) dominant = { key, count: c };
  }
  return { images, dominant };
}

function analyzePage(html, url) {
  const $ = cheerio.load(String(html || ''));
  const metaTitle = metaContent($, ['og:title', 'twitter:title']);
  const docTitle = cleanDocumentTitle($('title').first().text());
  const h1 = norm($('h1').first().text());
  const title = h1 || metaTitle || docTitle || '';
  const description = metaContent($, ['og:description', 'description']);
  const coverUrl = metaContent($, ['og:image', 'twitter:image']);
  let cover = '';
  if (coverUrl) {
    try { cover = new URL(coverUrl, url).toString(); } catch (e) { cover = ''; }
  }
  if (cover && !isLikelyContentImage(cover)) cover = '';
  const chapterData = collectChapterGroups($, url);
  const chapterLinks = chapterData.best ? chapterData.best.links : [];
  const imgData = collectImages($, url);
  const images = imgData.images;
  const dominantCount = imgData.dominant.count;
  // 作品页/章节页判定：章节链接数量与图片数量对比（推荐位封面常与内容图同目录，不能只看图片聚集数）
  const linkCount = chapterLinks.length;
  const manyChapters = linkCount >= 5 && linkCount * 3 >= images.length;

  let kind = '';
  if (linkCount >= 1 && linkCount < 2 && images.length < 3 && /第\s*\d+\s*[话話回集]/.test(chapterLinks[0].title)) {
    kind = 'detail';
  } else if (linkCount >= 2 && (images.length < 3 || (dominantCount < 3 && linkCount >= 5) || manyChapters)) {
    kind = 'detail';
  } else if (images.length >= 3 && dominantCount >= 3) {
    kind = 'chapter';
  } else if (images.length >= 1 && chapterLinks.length <= 1) {
    kind = 'chapter';
  } else if (chapterLinks.length >= 2) {
    kind = 'detail';
  } else if (images.length >= 1) {
    kind = 'chapter';
  }
  return { kind, title, docTitle, h1, description, cover, chapterLinks, images, dominantCount };
}

function authorFrom($) {
  const meta = metaContent($, ['author', 'og:novel:author', 'novel:author']);
  if (meta) return norm(meta);
  const txt = norm($('body').text()).slice(0, 4000);
  const m = txt.match(/(?:作者|作画|原作|漫畫作者|漫画作者)\s*[:：]\s*([^\s|/、,，]{1,30})/);
  return m ? m[1] : '';
}

function parseGenericDetail(html, url, analysis) {
  const $ = cheerio.load(String(html || ''));
  const a = analysis || analyzePage(html, url);
  const host = hostOf(url);
  const chapters = a.chapterLinks.map((l) => ({
    id: l.url, title: l.title, group: '章节', available: true, missing: false,
  }));
  const author = authorFrom($);
  return {
    id: url,
    url,
    title: a.title || host,
    cover: a.cover,
    authors: author ? [author] : [],
    author,
    status: '',
    year: null,
    updatedAt: '',
    tags: [],
    region: '',
    description: a.description,
    rating: null,
    sourceId: sourceIdForUrl(url),
    sourceName: host,
    generic: true,
    chapterGroups: chapters.length ? [{ name: '章节', chapters }] : [],
    chapters,
    chapterCount: chapters.length,
  };
}

function parseGenericChapter(html, url, analysis) {
  const $ = cheerio.load(String(html || ''));
  const a = analysis || analyzePage(html, url);
  const host = hostOf(url);
  const chapterTitle = a.title || cleanDocumentTitle($('title').first().text()) || '当前章节';
  const comicTitle = norm(metaContent($, ['og:novel:book_name', 'og:novel:comic_name']) || $('[class*="comic-title"], [class*="book-name"]').first().text()) || '';
  const images = a.images.map((im, idx) => ({ ...im, index: idx + 1 }));
  return {
    chapterId: url,
    chapterUrl: url,
    chapterTitle,
    comicId: comicTitle || url,
    comicTitle: comicTitle || host,
    sourceId: sourceIdForUrl(url),
    sourceName: host,
    generic: true,
    prevId: null,
    nextId: null,
    images,
    pageCount: images.length,
  };
}

function detailFromChapter(chapter, pageUrl) {
  const host = hostOf(pageUrl);
  const chapterTitle = chapter.chapterTitle || '当前章节';
  const chapters = [{ id: chapter.chapterUrl || pageUrl, title: chapterTitle, group: '章节', available: true, missing: false }];
  return {
    id: pageUrl,
    url: pageUrl,
    title: chapter.comicTitle && chapter.comicTitle !== host ? chapter.comicTitle : (chapterTitle || host),
    cover: '',
    authors: [],
    author: '',
    status: '',
    year: null,
    updatedAt: '',
    tags: [],
    region: '',
    description: '',
    rating: null,
    sourceId: sourceIdForUrl(pageUrl),
    sourceName: host,
    generic: true,
    chapterGroups: [{ name: '章节', chapters }],
    chapters,
    chapterCount: 1,
  };
}

class GenericAdapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.dataDir = context.dataDir || '';
    this.ruleStore = context.rules || null;
    this.id = 'generic';
    this.name = '通用解析';
    this.baseUrl = 'https://generic.invalid';
    this.domains = [];
    this.imageHosts = [];
    this.generic = true;
    this.capabilities = { rank: false, list: false, search: false };
    this._hostMap = this._loadHosts();
    this._cache = new Map();
  }

  _hostFile() {
    return this.dataDir ? path.join(this.dataDir, 'generic-hosts.json') : '';
  }

  _loadHosts() {
    const f = this._hostFile();
    if (!f) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (e) { return {}; }
  }

  _saveHosts() {
    const f = this._hostFile();
    if (!f) return;
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const keys = Object.keys(this._hostMap);
      if (keys.length > 600) for (const k of keys.slice(0, keys.length - 600)) delete this._hostMap[k];
      const tmp = f + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this._hostMap, null, 2), 'utf8');
      fs.renameSync(tmp, f);
    } catch (e) { /* ignore persistence errors */ }
  }

  rememberImageHosts(urls, pageUrl, refererOrigin) {
    let origin = '';
    let pageHost = '';
    try { const u = new URL(pageUrl); origin = u.origin; pageHost = u.hostname.toLowerCase(); } catch (e) { return; }
    if (refererOrigin) {
      try { const r = new URL(refererOrigin); if (/^https?:$/.test(r.protocol)) origin = r.origin; } catch (e) { /* ignore */ }
    }
    if (!origin) return;
    let changed = false;
    const add = (host) => {
      const h = String(host || '').toLowerCase();
      if (!h || this._hostMap[h] === origin) return;
      this._hostMap[h] = origin;
      changed = true;
    };
    add(pageHost);
    for (const u of urls || []) {
      try {
        const x = new URL(u);
        if (/^https?:$/.test(x.protocol)) add(x.hostname);
      } catch (e) { /* ignore */ }
    }
    if (changed) this._saveHosts();
  }

  _rulesFor(url) {
    if (!this.ruleStore || typeof this.ruleStore.match !== 'function') return [];
    try { return this.ruleStore.match(url); } catch (e) { return []; }
  }

  clearCache() { this._cache.clear(); }

  _ruleHostSeeds(rule) {
    return (rule && Array.isArray(rule.imageHosts) ? rule.imageHosts : []).map((h) => `https://${String(h).replace(/^[.]+/, '')}/`);
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    return isHttpUrl(raw) || looksLikeUrl(raw);
  }

  resolve(input) {
    const url = normalizeUrl(input);
    const host = hostOf(url);
    return { type: 'auto', id: url, url, sourceId: `generic:${host}`, sourceName: host };
  }

  async _fetch(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('通用解析缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  _cached(url, kind) {
    const hit = this._cache.get(url + '|' + kind);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.data;
    return null;
  }

  _store(url, kind, data) {
    this._cache.set(url + '|' + kind, { at: Date.now(), data });
    if (this._cache.size > 40) this._cache.delete(this._cache.keys().next().value);
  }

  async detail(target) {
    const url = normalizeUrl(target);
    const cached = this._cached(url, 'detail');
    if (cached) return cached;
    const { html, finalUrl } = await this._fetch(url);
    const pageUrl = normalizeUrl(finalUrl || url);
    const a = analyzePage(html, pageUrl);

    // 1) 声明式规则包优先
    for (const rule of this._rulesFor(pageUrl)) {
      const pref = chooseRuleKind(rule, pageUrl, a.kind);
      const kinds = [];
      if (rule.comic) kinds.push('comic');
      if (rule.chapter) kinds.push('chapter');
      kinds.sort((x, y) => (x === pref ? 0 : 1) - (y === pref ? 0 : 1));
      for (const kind of kinds) {
        if (kind === 'chapter') {
          const ch = parseRuleChapter(rule, html, pageUrl, a);
          if (ch.images.length) {
            this.rememberImageHosts([...ch.images.map((im) => im.url), ...this._ruleHostSeeds(rule)], pageUrl, ruleReferer(rule, pageUrl));
            this._store(pageUrl, 'chapter', ch);
            const detail = detailFromChapter(ch, pageUrl);
            detail.ruleId = rule.id;
            this._store(url, 'detail', detail);
            this.log(`[通用解析] 命中规则 ${rule.id}（章节页）`);
            return detail;
          }
        } else {
          const d = parseRuleDetail(rule, html, pageUrl, a);
          if (d.chapters.length) {
            this.rememberImageHosts([...(d.cover ? [d.cover] : []), ...this._ruleHostSeeds(rule)], pageUrl, ruleReferer(rule, pageUrl));
            this._store(url, 'detail', d);
            if (pageUrl !== url) this._store(pageUrl, 'detail', d);
            this.log(`[通用解析] 命中规则 ${rule.id}（作品页，${d.chapters.length} 章）`);
            return d;
          }
        }
      }
    }

    // 2) 通用启发式回退
    if (a.kind === 'chapter') {
      const chapter = parseGenericChapter(html, pageUrl, a);
      this.rememberImageHosts(chapter.images.map((im) => im.url), pageUrl);
      this._store(pageUrl, 'chapter', chapter);
      const detail = detailFromChapter(chapter, pageUrl);
      this._store(url, 'detail', detail);
      return detail;
    }
    if (a.kind === 'detail') {
      const detail = parseGenericDetail(html, pageUrl, a);
      this.rememberImageHosts(detail.cover ? [detail.cover] : [], pageUrl);
      this._store(url, 'detail', detail);
      if (pageUrl !== url) this._store(pageUrl, 'detail', detail);
      return detail;
    }
    throw new Error('通用解析未能在该页面识别出章节列表或漫画图片；可改用「嗅探阅读」打开网页并手动保存章节。');
  }

  async chapter(target) {
    const url = normalizeUrl(target);
    const cached = this._cached(url, 'chapter');
    if (cached) return cached;
    const { html, finalUrl } = await this._fetch(url);
    const pageUrl = normalizeUrl(finalUrl || url);
    const a = analyzePage(html, pageUrl);
    for (const rule of this._rulesFor(pageUrl)) {
      if (!rule.chapter) continue;
      const ch = parseRuleChapter(rule, html, pageUrl, a);
      if (!ch.images.length) continue;
      this.rememberImageHosts([...ch.images.map((im) => im.url), ...this._ruleHostSeeds(rule)], pageUrl, ruleReferer(rule, pageUrl));
      this._store(url, 'chapter', ch);
      if (pageUrl !== url) this._store(pageUrl, 'chapter', ch);
      this.log(`[通用解析] 命中规则 ${rule.id}（章节页，${ch.images.length} 张图）`);
      return ch;
    }
    if (a.kind !== 'chapter') throw new Error('该链接不是可识别的章节图片页');
    const chapter = parseGenericChapter(html, pageUrl, a);
    if (!chapter.images.length) throw new Error('该章节页没有找到可下载的漫画图片');
    this.rememberImageHosts(chapter.images.map((im) => im.url), pageUrl);
    this._store(url, 'chapter', chapter);
    if (pageUrl !== url) this._store(pageUrl, 'chapter', chapter);
    return chapter;
  }

  async rank() { throw new Error('通用解析不支持排行榜，请使用内置站点或直接粘贴作品链接'); }
  async list() { throw new Error('通用解析不支持列表浏览，请直接粘贴作品或章节链接'); }

  imageRequest(url) {
    const headers = {};
    try {
      const h = new URL(String(url)).hostname.toLowerCase();
      const origin = this._hostMap[h];
      if (origin) headers.Referer = origin.endsWith('/') ? origin : origin + '/';
    } catch (e) { /* ignore */ }
    return { url: String(url || ''), headers };
  }

  isAllowedImageUrl(url) {
    try {
      const u = new URL(String(url));
      if (!/^https?:$/.test(u.protocol)) return false;
      const h = u.hostname.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(this._hostMap, h)) return true;
      return Object.keys(this._hostMap).some((k) => h.endsWith('.' + k) || k.endsWith('.' + h));
    } catch (e) { return false; }
  }
}

function createGenericAdapter(context = {}) {
  return new GenericAdapter(context);
}

module.exports = {
  GenericAdapter, createGenericAdapter,
  analyzePage, parseGenericDetail, parseGenericChapter, detailFromChapter,
  normalizeUrl, hostOf, sourceIdForUrl, sameSite, extFromUrl, isLikelyContentImage, cleanDocumentTitle,
};
