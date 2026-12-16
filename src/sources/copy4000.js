'use strict';
const crypto = require('crypto');
const cheerio = require('cheerio');
const { hostMatches, isHttpUrl } = require('./contract');

const BASE = 'https://copy4000.com';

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
function slugFromHref(href) {
  const m = String(href || '').match(/\/comic\/([A-Za-z0-9_-]+)(?:[\/?#]|$)/);
  return m ? m[1] : '';
}
function extOf(url) {
  const clean = String(url || '').split(/[?#]/)[0];
  const m = clean.match(/\.([a-z0-9]+)$/i);
  return (m ? m[1] : 'jpg').toLowerCase();
}

function parseCards(html) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  const add = (slug, title, cover, author) => {
    const t = norm(title);
    if (!slug || !t || seen.has(slug)) return;
    seen.add(slug);
    items.push({ id: slug, title: t, cover: absUrl(cover), author: norm(author || ''), url: `${BASE}/comic/${slug}`, latest: '', status: '' });
  };
  $('.exemptComic_Item').each((_, el) => {
    const $el = $(el);
    const $a = $el.find('a[href*="/comic/"]').filter((_, a) => !String($(a).attr('href')).includes('/chapter/')).first();
    const slug = slugFromHref($a.attr('href'));
    if (!slug) return;
    const $img = $el.find('img').first();
    const title = $el.find('p.twoLines').first().attr('title') || $el.find('p').first().text() || $a.attr('title') || $img.attr('alt') || '';
    const author = norm($el.find('.exemptComicItem-txt-span').first().text()).replace(/^作者[:：]\s*/, '');
    add(slug, title, $img.attr('data-src') || $img.attr('src'), author);
  });
  if (!items.length) {
    $('a[href*="/comic/"]').each((_, a) => {
      const $a = $(a);
      const href = $a.attr('href') || '';
      if (href.includes('/chapter/')) return;
      const slug = slugFromHref(href);
      if (!slug) return;
      const $img = $a.find('img').first();
      let title = $a.attr('title') || $a.text();
      let cover = $img.attr('data-src') || $img.attr('src') || '';
      if (!norm(title)) title = $img.attr('alt') || '';
      if (!norm(title)) return;
      if (!cover) {
        const $box = $a.closest('li, .item, .card, .col-auto, .col-12');
        cover = $box.find('img').first().attr('data-src') || $box.find('img').first().attr('src') || '';
      }
      add(slug, title, cover, '');
    });
  }
  return { items, maxPage: 1 };
}

function parseRank(html) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  $('#rankingListbox .tab-pane.active li a[href*="/comic/"], #rankingListbox .tab-pane li a[href*="/comic/"]').each((_, a) => {
    const $a = $(a);
    const slug = slugFromHref($a.attr('href'));
    const title = norm($a.attr('title') || $a.text());
    if (!slug || !title || seen.has(slug)) return;
    seen.add(slug);
    items.push({
      rank: items.length + 1, id: slug, title, url: `${BASE}/comic/${slug}`,
      author: '', latest: '', updatedAt: '', rating: null, cover: '',
    });
  });
  if (items.length) return { items };
  const cards = parseCards(html);
  return {
    items: cards.items.map((it, i) => ({
      rank: i + 1, id: it.id, title: it.title, url: it.url, author: it.author,
      latest: '', updatedAt: '', rating: null, cover: it.cover,
    })),
  };
}

function parseDetail(html, slug) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');
  const $info = $('.comicParticulars-title-right');
  const title = norm($info.find('h6').first().attr('title') || $info.find('h6').first().text()) || meta('og:title');
  const cover = absUrl($('.comicParticulars-left-img img').first().attr('data-src') || $('.comicParticulars-left-img img').first().attr('src') || '');
  const fieldValue = (label) => {
    let out = '';
    $info.find('li').each((_, li) => {
      const $li = $(li);
      const labelText = norm($li.find('span').first().text()).replace(/[:：]\s*$/, '');
      if (labelText !== label) return;
      out = norm($li.find('.comicParticulars-right-txt').first().text() || $li.text().replace(label, ''));
      return false;
    });
    return out;
  };
  const authors = [];
  $info.find('li').each((_, li) => {
    const $li = $(li);
    const labelText = norm($li.find('span').first().text()).replace(/[:：]\s*$/, '');
    if (labelText !== '作者') return;
    const links = $li.find('a');
    if (links.length) links.each((_, a) => { const t = norm($(a).text()); if (t) authors.push(t); });
    else { const t = norm($li.find('.comicParticulars-right-txt').first().text()); if (t) authors.push(t); }
  });
  const tags = [];
  $info.find('a[href*="/comics?theme="]').each((_, a) => { const t = norm($(a).text()).replace(/^#/, ''); if (t) tags.push(t); });
  const status = fieldValue('狀態');
  const updatedAt = fieldValue('最後更新');
  const description = norm($('.comicParticulars-synopsis p.intro').first().text()) || meta('description');

  const chapters = [];
  const seen = new Set();
  let $anchors = $('.upLoop .tab-pane').first().find('a[href*="/chapter/"]');
  if (!$anchors.length) $anchors = $('a[href*="/chapter/"]');
  $anchors.each((_, a) => {
    const $a = $(a);
    const href = $a.attr('href') || '';
    const m = href.match(/\/comic\/([A-Za-z0-9_-]+)\/chapter\/([A-Za-z0-9-]+)/);
    if (!m || m[1] !== slug || seen.has(m[2])) return;
    const ctitle = norm($a.attr('title') || $a.text() || $a.find('li').text());
    if (!ctitle || ctitle === '開始閱讀') return;
    seen.add(m[2]);
    chapters.push({ id: `${slug}/${m[2]}`, title: ctitle, group: '章節', available: true, missing: false });
  });
  chapters.reverse();

  return {
    id: slug,
    url: `${BASE}/comic/${slug}`,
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

function decryptImages(html) {
  const cct = (html.match(/var\s+cct\s*=\s*['"]([^'"]+)['"]/) || [])[1];
  const ck = (html.match(/var\s+contentKey\s*=\s*['"]([^'"]+)['"]/) || [])[1];
  if (!cct || !ck || ck.length <= 16) return null;
  try {
    const key = Buffer.from(cct, 'utf8');
    if (![16, 24, 32].includes(key.length)) return null;
    const iv = Buffer.from(ck.slice(0, 16), 'utf8');
    if (iv.length !== 16) return null;
    const data = Buffer.from(ck.slice(16), 'hex');
    const decipher = crypto.createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const arr = JSON.parse(plain);
    return Array.isArray(arr) ? arr.map((x) => x && x.url).filter(Boolean) : null;
  } catch (e) {
    return null;
  }
}

function parseChapter(html, url) {
  const $ = cheerio.load(html);
  const pageTitle = norm($('title').text());
  let comicTitle = '';
  let chapterTitle = '';
  const tm = pageTitle.match(/^(.*?)\s+-\s+(.*?)\s+-\s+/);
  if (tm) { comicTitle = norm(tm[1]); chapterTitle = norm(tm[2]); }
  const header = norm($('.header').first().text());
  if (header.includes('/')) {
    const parts = header.split('/');
    if (!comicTitle) comicTitle = norm(parts[0]);
    if (!chapterTitle) chapterTitle = norm(parts.slice(1).join('/'));
  }
  const pathMatch = String(url || '').match(/\/comic\/([A-Za-z0-9_-]+)\/chapter\/([A-Za-z0-9-]+)/);
  const comicId = pathMatch ? pathMatch[1] : '';
  const uuid = pathMatch ? pathMatch[2] : '';
  const chapterId = comicId && uuid ? `${comicId}/${uuid}` : (uuid || String(url || ''));

  let urls = decryptImages(html);
  if (!urls || !urls.length) {
    urls = [];
    $('.comicContent-list img').each((_, el) => {
      const src = $(el).attr('data-src') || $(el).attr('src') || '';
      if (/^https?:\/\//.test(src)) urls.push(src);
    });
  }
  const images = urls.map((u, i) => ({
    index: i + 1, url: String(u), ext: extOf(u), width: 0, height: 0,
  }));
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

class Copy4000Adapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.id = 'copy4000';
    this.name = '拷贝漫画';
    this.baseUrl = BASE;
    this.domains = ['copy4000.com'];
    this.imageHosts = ['mangafunb.fun', 'mangashot.com'];
    this.capabilities = { rank: true, list: true, search: true };
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    if (/^\/(comic|search|comics|rank)\b/.test(raw)) return true;
    let candidate = null;
    if (/^https?:\/\//i.test(raw)) candidate = raw;
    else if (/^(www\.)?copy4000\.com\b/i.test(raw)) candidate = 'https://' + raw.replace(/^https?:\/\//i, '');
    if (!candidate) return false;
    try {
      const u = new URL(candidate);
      return hostMatches(u.hostname, this.domains) && (/^\/(comic|search|comics|rank)\b/.test(u.pathname) || u.pathname === '/');
    } catch (e) { return false; }
  }

  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入連結或關鍵字');
    let url = raw;
    if (!/^https?:\/\//i.test(raw)) {
      if (/^\/(comic|search|comics|rank)\b/.test(raw)) url = BASE + raw;
      else if (/^(www\.)?copy4000\.com\b/i.test(raw)) url = 'https://' + raw.replace(/^https?:\/\//i, '');
      else if (/^[a-z0-9_-]{3,}$/i.test(raw)) return { type: 'comic', id: raw, url: `${BASE}/comic/${raw}` };
      else return { type: 'list', url: `${BASE}/search?q=${encodeURIComponent(raw)}`, q: raw };
    }
    let u;
    try { u = new URL(url); } catch (e) { return { type: 'list', url: `${BASE}/search?q=${encodeURIComponent(raw)}`, q: raw }; }
    if (!hostMatches(u.hostname, this.domains)) throw new Error('目前僅支援拷贝漫画网站的链接');
    const chap = u.pathname.match(/^\/comic\/([A-Za-z0-9_-]+)\/chapter\/([A-Za-z0-9-]+)/);
    if (chap) return { type: 'chapter', id: `${chap[1]}/${chap[2]}`, url: `${BASE}/comic/${chap[1]}/chapter/${chap[2]}` };
    const comic = u.pathname.match(/^\/comic\/([A-Za-z0-9_-]+)\/?$/);
    if (comic) return { type: 'comic', id: comic[1], url: `${BASE}/comic/${comic[1]}` };
    if (/^\/search\b/.test(u.pathname)) return { type: 'list', url: u.toString(), q: u.searchParams.get('q') || '' };
    if (/^\/comics\b/.test(u.pathname)) return { type: 'list', url: u.toString(), q: u.searchParams.get('q') || '' };
    if (/^\/rank\b/.test(u.pathname) || u.pathname === '/') return { type: 'rank', url: u.toString() };
    throw new Error('無法識別的拷贝漫画链接，請貼上作品、章節、排行或搜尋頁面連結');
  }

  async _fetchHtml(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('站点适配器缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  async rank(opts = {}) {
    const url = opts.url || BASE + '/';
    const { html, finalUrl } = await this._fetchHtml(url);
    const parsed = parseRank(html);
    return { url: finalUrl || url, items: parsed.items };
  }

  async list(opts = {}) {
    let url = opts.url;
    if (!url) url = opts.q ? `${BASE}/search?q=${encodeURIComponent(opts.q)}` : `${BASE}/comics`;
    const { html, finalUrl } = await this._fetchHtml(url);
    return { ...parseCards(html), url: finalUrl || url };
  }

  async detail(target) {
    const raw = String(target || '').trim();
    const slug = isHttpUrl(raw) ? slugFromHref(raw) : raw.replace(/^\/+/, '');
    if (!slug) throw new Error('無效的拷贝漫画作品連結');
    const url = isHttpUrl(raw) ? raw : `${BASE}/comic/${slug}`;
    const { html } = await this._fetchHtml(url);
    return parseDetail(html, slug);
  }

  async chapter(target) {
    const raw = String(target || '').trim();
    let url = null;
    if (isHttpUrl(raw)) url = raw;
    else {
      const m = raw.match(/^([A-Za-z0-9_-]+)\/([A-Za-z0-9-]+)$/);
      if (m) url = `${BASE}/comic/${m[1]}/chapter/${m[2]}`;
    }
    if (!url) throw new Error('無效的拷贝漫画章節連結');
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

function createCopy4000Adapter(context = {}) {
  return new Copy4000Adapter(context);
}

module.exports = {
  BASE, Copy4000Adapter, createCopy4000Adapter, parseCards, parseRank, parseDetail, parseChapter, decryptImages,
};
