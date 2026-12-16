'use strict';
const cheerio = require('cheerio');
const { hostMatches, isHttpUrl } = require('./contract');

const BASE = 'https://dogemanga.com';
const HOME_SUFFIX = /\s+-\s+漫畫狗\s*$/;

function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}
function absUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('/')) return BASE + s;
  return s;
}
function idFromHref(href, kind) {
  const m = String(href || '').match(new RegExp('/' + kind + '/([A-Za-z0-9_-]+)'));
  return m ? m[1] : '';
}

function parseCards(html) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  $('a.site-card__manga-title').each((_, a) => {
    const $a = $(a);
    const id = idFromHref($a.attr('href'), 'm');
    if (!id || seen.has(id)) return;
    const title = norm($a.text());
    if (!title) return;
    seen.add(id);
    const $card = $a.closest('.site-card, .card, .col-12, .my-4');
    const cover = absUrl($card.find('img.card-img-top, img.site-card__thumbnail, img').first().attr('src') || $card.find('img.card-img-top, img.site-card__thumbnail, img').first().attr('data-src') || '');
    const author = norm($card.find('.card-subtitle, .site-card__author').first().text());
    items.push({ id, title, cover, author, url: `${BASE}/m/${id}`, latest: '', status: '' });
  });
  return { items, maxPage: 1 };
}

function parseDetail(html, id) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');
  const rawTitle = meta('og:title') || norm($('title').text());
  const title = rawTitle.replace(HOME_SUFFIX, '').replace(/\s*-\s*漫畫狗\s*$/, '');
  const cover = absUrl(meta('og:image') || '');
  const authors = [];
  $('a[href*="?q="]').each((_, a) => {
    const text = norm($(a).text());
    if (text && !text.includes('漫畫狗') && !authors.includes(text)) authors.push(text);
  });
  const statusMatch = html.match(/連載狀態：\s*([^<\s]+)/);
  const status = statusMatch ? norm(statusMatch[1]) : '';
  let description = meta('description') || '';
  if (description.startsWith(title + ' - ')) description = description.slice(title.length + 3);
  const updatedMatch = html.match(/最近更新：\s*([^<]+)/);
  const updatedAt = updatedMatch ? norm(updatedMatch[1]) : '';

  const chapters = [];
  const seen = new Set();
  $('a[href*="/p/"]').each((_, a) => {
    const $a = $(a);
    const chapId = idFromHref($a.attr('href'), 'p');
    if (!chapId || seen.has(chapId)) return;
    const titleText = norm($a.text()) || norm($a.find('img').first().attr('alt') || '');
    if (!titleText) return;
    seen.add(chapId);
    chapters.push({ id: chapId, title: titleText, group: '章節', available: true, missing: false });
  });

  return {
    id: String(id || ''),
    url: `${BASE}/m/${id}`,
    title,
    cover,
    authors,
    author: authors.join(', '),
    status,
    year: null,
    updatedAt,
    tags: [],
    region: '',
    description,
    rating: null,
    chapterGroups: chapters.length ? [{ name: '章節', chapters }] : [],
    chapters,
    chapterCount: chapters.length,
  };
}

function parseChapter(html, url) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');
  const rawTitle = (meta('og:title') || norm($('title').text())).replace(HOME_SUFFIX, '');
  const parts = rawTitle.split(/\s+-\s+/);
  let comicTitle = '';
  let chapterTitle = '';
  if (parts.length >= 2) {
    comicTitle = norm(parts[0]);
    chapterTitle = norm(parts[1]);
  } else {
    comicTitle = norm($('a[href*="/m/"]').first().text());
    chapterTitle = norm(rawTitle);
  }
  let comicId = '';
  $('a[href*="/m/"]').each((_, a) => {
    if (comicId) return;
    comicId = idFromHref($(a).attr('href'), 'm');
  });
  const chapterId = idFromHref(url, 'p');

  const images = [];
  const seen = new Set();
  $('img.site-reader__image').each((_, el) => {
    const $img = $(el);
    const src = absUrl($img.attr('data-page-image-url') || $img.attr('data-src') || $img.attr('src') || '');
    if (!/^https?:\/\//.test(src)) return;
    let index = Number($img.attr('data-page-index'));
    index = Number.isFinite(index) ? index + 1 : images.length + 1;
    if (seen.has(index)) return;
    seen.add(index);
    const clean = src.split('?')[0];
    const ext = (clean.match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
    images.push({ index, url: src, ext: ext.toLowerCase(), width: 0, height: 0 });
  });
  images.sort((a, b) => a.index - b.index);

  return {
    chapterId: chapterId || String(url || ''),
    chapterUrl: url || '',
    chapterTitle,
    comicId,
    comicTitle,
    images,
    pageCount: images.length,
  };
}

class DogemangaAdapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.id = 'dogemanga';
    this.name = '漫画狗';
    this.baseUrl = BASE;
    this.domains = ['dogemanga.com'];
    this.imageHosts = ['dogemanga.com'];
    this.capabilities = { rank: true, list: true, search: true };
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    if (/^\/(m|p)\//.test(raw)) return true;
    let candidate = null;
    if (/^https?:\/\//i.test(raw)) candidate = raw;
    else if (/^(www\.)?dogemanga\.com\b/i.test(raw)) candidate = 'https://' + raw.replace(/^https?:\/\//i, '');
    if (!candidate) return false;
    try {
      const u = new URL(candidate);
      return hostMatches(u.hostname, this.domains) && (/^\/(m|p)\//.test(u.pathname) || u.pathname === '/' || /^\/(latest|subscription|history)\b/.test(u.pathname));
    } catch (e) { return false; }
  }

  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入連結或關鍵字');
    let url = raw;
    if (!/^https?:\/\//i.test(raw)) {
      if (/^\/(m|p)\//.test(raw)) url = BASE + raw;
      else if (/^(www\.)?dogemanga\.com\b/i.test(raw)) url = 'https://' + raw.replace(/^https?:\/\//i, '');
      else if (/^[A-Za-z0-9_-]{6,}$/.test(raw)) return { type: 'comic', id: raw, url: `${BASE}/m/${raw}` };
      else return { type: 'list', url: `${BASE}/?q=${encodeURIComponent(raw)}`, q: raw };
    }
    let u;
    try { u = new URL(url); } catch (e) { return { type: 'list', url: `${BASE}/?q=${encodeURIComponent(raw)}`, q: raw }; }
    if (!hostMatches(u.hostname, this.domains)) throw new Error('目前僅支援漫画狗网站的链接');
    const comic = u.pathname.match(/^\/m\/([A-Za-z0-9_-]+)/);
    if (comic) return { type: 'comic', id: comic[1], url: `${BASE}/m/${comic[1]}` };
    const chapter = u.pathname.match(/^\/p\/([A-Za-z0-9_-]+)/);
    if (chapter) return { type: 'chapter', id: chapter[1], url: `${BASE}/p/${chapter[1]}` };
    if (u.pathname === '/' || /^\/(latest)\b/.test(u.pathname)) {
      const q = u.searchParams.get('q') || '';
      if (q) return { type: 'list', url: u.toString(), q };
      if (u.searchParams.get('s') === '1' || /^\/latest/.test(u.pathname)) return { type: 'list', url: u.toString() };
      return { type: 'rank', url: u.toString() };
    }
    throw new Error('無法識別的漫画狗链接，請貼上作品、章節或排行頁面連結');
  }

  async _fetchHtml(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('站点适配器缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  async rank(opts = {}) {
    const url = opts.url || BASE + '/';
    const { html, finalUrl } = await this._fetchHtml(url);
    const parsed = parseCards(html);
    return {
      url: finalUrl || url,
      items: parsed.items.map((it, i) => ({
        rank: i + 1, id: it.id, title: it.title, url: it.url, author: it.author,
        latest: '', updatedAt: '', rating: null, cover: it.cover,
      })),
    };
  }

  async list(opts = {}) {
    let url = opts.url;
    if (!url) url = opts.q ? `${BASE}/?q=${encodeURIComponent(opts.q)}` : `${BASE}/?s=1`;
    const { html, finalUrl } = await this._fetchHtml(url);
    return { ...parseCards(html), url: finalUrl || url };
  }

  async detail(target) {
    const raw = String(target || '').trim();
    const id = isHttpUrl(raw) ? idFromHref(raw, 'm') : raw;
    if (!id) throw new Error('無效的漫画狗作品連結');
    const url = isHttpUrl(raw) ? raw : `${BASE}/m/${id}`;
    const { html } = await this._fetchHtml(url);
    return parseDetail(html, id);
  }

  async chapter(target) {
    const raw = String(target || '').trim();
    const id = isHttpUrl(raw) ? idFromHref(raw, 'p') : raw;
    if (!id) throw new Error('無效的漫画狗章節連結');
    const url = isHttpUrl(raw) ? raw : `${BASE}/p/${id}`;
    const { html, finalUrl } = await this._fetchHtml(url);
    const c = parseChapter(html, finalUrl || url);
    c.chapterId = id;
    c.chapterUrl = url;
    if (!c.images.length) throw new Error('該章節頁面沒有找到漫畫圖片，可能已下架或需要登入。');
    return c;
  }

  imageRequest(url) {
    return { url: String(url || ''), headers: { Referer: this.baseUrl + '/' } };
  }

  isAllowedImageUrl(url) {
    try {
      const u = new URL(String(url || ''));
      return (u.protocol === 'https:' || u.protocol === 'http:') && hostMatches(u.hostname, this.imageHosts);
    } catch (e) { return false; }
  }
}

function createDogemangaAdapter(context = {}) {
  return new DogemangaAdapter(context);
}

module.exports = {
  BASE, DogemangaAdapter, createDogemangaAdapter, parseCards, parseDetail, parseChapter,
};
