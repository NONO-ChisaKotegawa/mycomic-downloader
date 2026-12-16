'use strict';
const cheerio = require('cheerio');
const { hostMatches, isHttpUrl } = require('./contract');

const BASE = 'https://reader.hqread.cc';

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
function splitList(text) {
  return String(text || '').split(/\s*[,，、]\s*/).map((s) => s.trim()).filter(Boolean);
}

function parseCards(html) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  $('article.comic-card').each((_, el) => {
    const $el = $(el);
    const href = $el.find('a.comic-card__link').first().attr('href') || $el.find('a[href*="/comic/"]').first().attr('href') || '';
    const m = href.match(/\/comic\/(\d+)(?:\.html)?/);
    if (!m) return;
    const id = Number(m[1]);
    if (seen.has(id)) return;
    seen.add(id);
    const $img = $el.find('img').first();
    const title = norm($el.find('.comic-card__title').first().text() || $img.attr('alt') || '');
    if (!title) return;
    items.push({
      id,
      title,
      cover: absUrl($img.attr('data-src') || $img.attr('src') || ''),
      url: `${BASE}/comic/${id}.html`,
      latest: norm($el.find('.comic-card__chapter').first().text()),
      status: '',
    });
  });
  return { items, maxPage: 1 };
}

function parseDetail(html, { comicId, url } = {}) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');
  const idMatch = String(url || meta('og:url') || '').match(/\/comic\/(\d+)/);
  const id = Number(comicId || (idMatch && idMatch[1]) || 0) || null;
  const title = norm($('#mintWorkTitle').text()) || meta('og:title').replace(/\s*-\s*漫画1234网\s*$/, '');
  const cover = absUrl($('#mintWorkCover').attr('src') || $('#mintWorkCover').attr('data-src') || meta('og:image'));
  const $info = $('.mint-work-info').first();
  const authorRaw = norm($info.find('p').first().text()).replace(/\s*著\s*$/, '');
  const authors = splitList(authorRaw);
  const status = norm($('.mint-tag').first().text());
  const tagsText = norm($info.find('p').eq(1).text());
  const tags = tagsText ? tagsText.replace(status, '').split(/\s+/).filter(Boolean) : [];
  const updatedText = norm($('.mint-work-meta').first().text());
  const updatedAt = (updatedText.match(/\d{4}-\d{2}-\d{2}/) || updatedText.match(/\d{1,2}-\d{1,2}/) || [''])[0];
  const description = meta('description') || norm($('#mintIntroPanel').text());

  const chapters = [];
  const seen = new Set();
  $('[data-mint-chapters] a[data-chapter-id]').each((_, a) => {
    const chapterId = norm($(a).attr('data-chapter-id'));
    if (!chapterId || seen.has(chapterId)) return;
    const ctitle = norm($(a).text());
    if (!ctitle) return;
    seen.add(chapterId);
    const composite = id ? `${id}/${chapterId}` : chapterId;
    chapters.push({ id: composite, title: ctitle, group: '章節', available: true, missing: false });
  });

  return {
    id,
    url: `${BASE}/comic/${id}.html`,
    title,
    cover,
    authors,
    author: authors.join(', '),
    status,
    year: null,
    updatedAt,
    tags,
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
  const comicTitle = norm($('[data-mint-comic-name]').first().text());
  const chapterTitle = norm($('.reader-header__title').first().text());
  const pathMatch = String(url || '').match(/\/comic\/(\d+)\/(\d+)\.html/);
  const comicId = pathMatch ? Number(pathMatch[1]) : null;
  const chapterIdRaw = pathMatch ? pathMatch[2] : '';
  const chapterId = comicId && chapterIdRaw ? `${comicId}/${chapterIdRaw}` : chapterIdRaw;

  const images = [];
  $('img.reader-image').each((_, el) => {
    const $img = $(el);
    const src = absUrl($img.attr('data-src') || $img.attr('src') || '');
    if (!/^https?:\/\//.test(src)) return;
    const alt = norm($img.attr('alt'));
    const m = alt.match(/第\s*(\d+)\s*页/);
    const index = m ? Number(m[1]) + 1 : images.length + 1;
    const clean = src.split('?')[0];
    const ext = (clean.match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
    images.push({ index, url: src, ext: ext.toLowerCase(), width: 0, height: 0 });
  });
  images.sort((a, b) => a.index - b.index);

  return {
    chapterId,
    chapterUrl: url || '',
    chapterTitle,
    comicId,
    comicTitle,
    images,
    pageCount: images.length,
  };
}

class Wmh1234Adapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.id = 'wmh1234';
    this.name = '漫画1234网';
    this.baseUrl = BASE;
    this.domains = ['wmh1234.com', 'hqread.cc'];
    this.imageHosts = ['wszwhg.net', 'wmh1234.com', 'hqread.cc'];
    this.capabilities = { rank: true, list: true, search: true };
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    if (/^\/?(comic|search|custom)\b/i.test(raw)) return true;
    let candidate = null;
    if (/^https?:\/\//i.test(raw)) candidate = raw;
    else if (/^(www\.|m\.|reader\.)?(wmh1234\.com|hqread\.cc)\b/i.test(raw)) candidate = 'https://' + raw.replace(/^https?:\/\//i, '');
    if (!candidate) return false;
    try { return hostMatches(new URL(candidate).hostname, this.domains); } catch (e) { return false; }
  }

  buildListUrl({ q = '', url = '' } = {}) {
    if (url) return url;
    if (q) return `${BASE}/search?key=${encodeURIComponent(q)}`;
    return `${BASE}/custom/update`;
  }

  buildRankUrl({ url = '' } = {}) {
    return url || `${BASE}/custom/top`;
  }

  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入連結或關鍵字');
    if (/^\d+$/.test(raw)) return { type: 'comic', id: Number(raw), url: `${BASE}/comic/${raw}.html` };
    let url = raw;
    if (!/^https?:\/\//i.test(raw)) {
      if (/^\/?(comic|search|custom)\b/i.test(raw)) url = BASE + '/' + raw.replace(/^\/+/, '');
      else if (/^(www\.|m\.|reader\.)?(wmh1234\.com|hqread\.cc)\b/i.test(raw)) url = 'https://' + raw.replace(/^https?:\/\//i, '');
      else return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw };
    }
    let u;
    try { u = new URL(url); } catch (e) { return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw }; }
    if (!hostMatches(u.hostname, this.domains)) throw new Error('目前僅支援漫画1234网站的链接');
    const chap = u.pathname.match(/^\/comic\/(\d+)\/(\d+)\.html/);
    if (chap) return { type: 'chapter', id: `${chap[1]}/${chap[2]}`, url: `${BASE}/comic/${chap[1]}/${chap[2]}.html` };
    const comic = u.pathname.match(/^\/comic\/(\d+)(?:\.html)?(?:\/|$)/);
    if (comic) return { type: 'comic', id: Number(comic[1]), url: `${BASE}/comic/${comic[1]}.html` };
    if (/^\/search\b/.test(u.pathname)) return { type: 'list', url: u.toString(), q: u.searchParams.get('key') || u.searchParams.get('q') || '' };
    if (/^\/custom\/update\b/.test(u.pathname)) return { type: 'list', url: u.toString() };
    if (/^\/(custom\/top|rank|category\b|$)/.test(u.pathname)) return { type: 'rank', url: u.toString() };
    throw new Error('無法識別的漫画1234链接，請貼上作品、章節、排行或搜尋頁面連結');
  }

  async _fetchHtml(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('站点适配器缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  async rank(opts = {}) {
    const url = opts.url || this.buildRankUrl(opts);
    const { html, finalUrl } = await this._fetchHtml(url);
    const parsed = parseCards(html);
    return {
      url: finalUrl || url,
      items: parsed.items.map((it, i) => ({
        rank: i + 1, id: it.id, title: it.title, url: it.url, author: '', latest: it.latest,
        updatedAt: '', rating: null, cover: it.cover,
      })),
    };
  }

  async list(opts = {}) {
    const url = opts.url || this.buildListUrl(opts);
    const { html, finalUrl } = await this._fetchHtml(url);
    return { ...parseCards(html), url: finalUrl || url };
  }

  async detail(target) {
    const raw = String(target || '').trim();
    let url = null;
    let comicId = null;
    if (isHttpUrl(raw)) {
      url = raw;
      const m = raw.match(/\/comic\/(\d+)/);
      if (m) comicId = Number(m[1]);
    } else {
      const m = raw.match(/^(\d+)/);
      if (m) { comicId = Number(m[1]); url = `${BASE}/comic/${comicId}.html`; }
    }
    if (!url) throw new Error('無效的漫画1234作品連結');
    const { html, finalUrl } = await this._fetchHtml(url);
    return parseDetail(html, { comicId, url: finalUrl || url });
  }

  async chapter(target) {
    const raw = String(target || '').trim();
    let url = null;
    if (isHttpUrl(raw)) url = raw;
    else {
      const m = raw.match(/^(\d+)\/(\d+)$/);
      if (m) url = `${BASE}/comic/${m[1]}/${m[2]}.html`;
    }
    if (!url) throw new Error('無效的漫画1234章節連結');
    const { html, finalUrl } = await this._fetchHtml(url);
    const c = parseChapter(html, finalUrl || url);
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

function createWmh1234Adapter(context = {}) {
  return new Wmh1234Adapter(context);
}

module.exports = {
  BASE, Wmh1234Adapter, createWmh1234Adapter, parseCards, parseDetail, parseChapter,
};
