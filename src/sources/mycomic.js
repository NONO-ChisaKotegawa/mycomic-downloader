'use strict';
const cheerio = require('cheerio');
const { hostMatches, isHttpUrl } = require('./contract');

const BASE = 'https://mycomic.com';
const SITE_SUFFIX = /\s*-\s*MYCOMIC\s*-\s*我的漫畫\s*$/;

function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function absUrl(u) {
  if (!u) return '';
  u = String(u).trim();
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return BASE + u;
  return u;
}

function parseIdFromHref(href, kind) {
  const m = String(href || '').match(new RegExp('/' + kind + '/(\\d+)(?:$|[?#/])'));
  return m ? Number(m[1]) : null;
}

/** Parse list / search result cards (also used for any page with the 6-col grid). */
function parseComicList(html) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  $('a[href*="/comics/"]').each((_, a) => {
    const $a = $(a);
    const id = parseIdFromHref($a.attr('href'), 'comics');
    if (!id || seen.has(id)) return;
    const $img = $a.find('img').first();
    const $card = $a.closest('div.group');
    if (!$img.length || !$card.length) return; // sidebar / random / recommended links
    const cover = absUrl($img.attr('data-src') || $img.attr('src') || '');
    const title = norm($img.attr('alt') || $card.find('.mt-2 .truncate').first().text());
    if (!title) return;
    const latestText = norm($card.find('.absolute .truncate').first().text());
    seen.add(id);
    items.push({
      id,
      title,
      cover,
      url: `${BASE}/comics/${id}`,
      latest: latestText,
      status: /\[完\]/.test(latestText) ? '完結' : (/\[連載/.test(latestText) ? '連載中' : ''),
    });
  });

  // max page from pagination links
  let maxPage = 1;
  $('a[href*="page="]').each((_, a) => {
    const m = String($(a).attr('href') || '').match(/[?&]page=(\d+)/);
    if (m) maxPage = Math.max(maxPage, Number(m[1]));
  });
  return { items, maxPage };
}

/** Parse /rank?... table. */
function parseRank(html) {
  const $ = cheerio.load(html);
  const items = [];
  $('tr[data-flux-row]').each((_, tr) => {
    const $tr = $(tr);
    const $comic = $tr.find('a[href*="/comics/"]').filter((_, a) => parseIdFromHref($(a).attr('href'), 'comics')).first();
    if (!$comic.length) return;
    const id = parseIdFromHref($comic.attr('href'), 'comics');
    const $cells = $tr.find('td');
    const cellTexts = $cells.map((_, td) => norm($(td).text())).get();
    const rank = parseInt(cellTexts[0], 10) || items.length + 1;
    const $author = $tr.find('a[href*="author"]').first();
    const $chap = $tr.find('a[href*="/chapters/"]').first();
    const date = cellTexts.find((t) => /^\d{4}-\d{2}-\d{2}$/.test(t)) || '';
    const ratingStr = [...cellTexts].reverse().find((t) => /^\d+(\.\d+)?$/.test(t) && t !== String(rank));
    const cover = absUrl($tr.find('img').first().attr('data-src') || $tr.find('img').first().attr('src') || '');
    items.push({
      rank,
      id,
      title: norm($comic.text()),
      url: `${BASE}/comics/${id}`,
      author: norm($author.text()),
      latest: norm($chap.text()),
      latestChapterId: parseIdFromHref($chap.attr('href'), 'chapters'),
      updatedAt: date,
      rating: ratingStr != null ? Number(ratingStr) : null,
      cover,
    });
  });
  return { items };
}

/** Parse /comics/{id}. */
function parseDetail(html) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');

  // find the info card that contains the author label
  let $card = null;
  $('div[data-flux-card]').each((_, el) => {
    const $el = $(el);
    if (!$card && norm($el.text()).includes('原創作者')) $card = $el;
  });
  if (!$card) $card = $('body');

  let title = norm($card.find('[data-flux-heading]').first().text());
  if (!title) title = meta('og:title').replace(SITE_SUFFIX, '');
  const cover = absUrl(meta('og:image')) || absUrl($('img[alt="' + title + '"]').first().attr('src') || '');

  const fields = {};
  $card.find('label').each((_, el) => {
    const $l = $(el);
    const key = norm($l.text()).replace(/[:：]\s*$/, '');
    const val = norm($l.next('span').text());
    if (key && val && fields[key] == null) fields[key] = val;
  });
  const tagsRaw = fields['作品類型'] || '';
  const tags = tagsRaw ? tagsRaw.split(/\s*[,，]\s*/).filter(Boolean) : [];
  const authors = (fields['原創作者'] || meta('author') || '').split(/\s*[,，]\s*/).filter(Boolean);

  const $desc = $card.find('div[class*="md:w-4/5"]').first();
  let description = norm($desc.text());
  if (!description) description = meta('og:description') || meta('description');

  const status = norm($card.find('[data-flux-badge]').first().text());
  const subheading = norm($card.find('[data-flux-subheading]').first().text());
  let year = null;
  const ym = subheading.match(/(\d{4})/);
  if (ym) year = Number(ym[1]);
  const totalMatch = subheading.match(/共\s*(\d+)\s*話/);

  const ratingMatch = norm($('body').text()).match(/評價\s*(\d+(?:\.\d+)?)/);

  // chapter groups stored in Alpine x-data
  const groups = [];
  const seenChapterIds = new Set();
  $('[x-data]').each((_, el) => {
    const xd = $(el).attr('x-data') || '';
    if (!xd.includes('chapters:')) return;
    const cm = xd.match(/chapters:\s*(\[[\s\S]*?\])\s*,\s*decending/);
    if (!cm) return;
    let arr;
    try { arr = JSON.parse(cm[1]); } catch (e) { return; }
    if (!Array.isArray(arr) || !arr.length) return;
    const $heading = $(el).find('.text-lg').first();
    let groupName = norm($heading.children('div').first().text());
    if (!groupName) groupName = norm($heading.text()).replace(/(?:倒序排列|升序排列).*$/, '').trim() || '章節';
    const rendered = new Set();
    $(el).find('a[href*="/chapters/"]').each((_, a) => {
      const id = parseIdFromHref($(a).attr('href'), 'chapters');
      if (id) rendered.add(id);
    });
    const chapters = [];
    for (const ch of arr) {
      const id = Number(ch.id);
      const ctitle = norm(ch.title);
      if (!id || seenChapterIds.has(id)) continue;
      const available = !/暫缺/.test(ctitle) && (rendered.size === 0 || rendered.has(id));
      seenChapterIds.add(id);
      chapters.push({ id, title: ctitle, group: groupName, available, missing: /暫缺/.test(ctitle) });
    }
    if (chapters.length) groups.push({ name: groupName, chapters });
  });

  // fallback: plain anchors if x-data parsing failed
  if (!groups.length) {
    const $scope = $('body');
    const chs = [];
    const seen = new Set();
    $scope.find('a[href*="/chapters/"]').each((_, a) => {
      const id = parseIdFromHref($(a).attr('href'), 'chapters');
      if (!id || seen.has(id)) return;
      const t = norm($(a).text());
      if (!t) return;
      seen.add(id);
      chs.push({ id, title: t, group: '章節', available: true, missing: false });
    });
    if (chs.length) groups.push({ name: '章節', chapters: chs });
  }

  const allChapters = groups.flatMap((g) => g.chapters);
  return {
    id: parseIdFromHref(meta('og:url'), 'comics') || null,
    url: meta('og:url') || '',
    title,
    cover,
    authors,
    author: authors.join(', '),
    status,
    year,
    totalChaptersHint: totalMatch ? Number(totalMatch[1]) : null,
    updatedAt: fields['最後更新'] || '',
    tags,
    region: fields['作品地區'] || '',
    description,
    rating: ratingMatch ? Number(ratingMatch[1]) : null,
    chapterGroups: groups,
    chapters: allChapters,
    chapterCount: allChapters.length,
  };
}

/** Parse /chapters/{id}. */
function parseChapter(html, url) {
  const $ = cheerio.load(html);
  const meta = (name) => norm($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content') || '');
  const pageTitle = norm($('title').text()).replace(SITE_SUFFIX, '');

  // breadcrumbs: 主頁 > ... > 作品名 > 章節名
  let comicId = null; let comicTitle = ''; let chapterTitle = '';
  $('[data-flux-breadcrumbs-item]').each((_, el) => {
    const $el = $(el);
    const $a = $el.find('a[href]').first();
    const href = $a.attr('href') || '';
    const text = norm($el.text());
    if (!text) return;
    const cid = parseIdFromHref(href, 'comics');
    if (cid) { comicId = cid; comicTitle = text; return; }
    if (parseIdFromHref(href, 'chapters')) chapterTitle = text;
  });
  if (!comicId) {
    const $back = $('a[href*="/comics/"]').filter((_, a) => parseIdFromHref($(a).attr('href'), 'comics')).first();
    if ($back.length) {
      comicId = parseIdFromHref($back.attr('href'), 'comics');
      if (!comicTitle) comicTitle = norm($back.text());
    }
  }

  // images
  const images = [];
  $('img.page').each((_, el) => {
    const $img = $(el);
    const src = absUrl($img.attr('data-src') || $img.attr('src') || '');
    if (!/^https?:\/\//.test(src)) return;
    const ref = $img.attr('x-ref') || '';
    const alt = $img.attr('alt') || '';
    let index = Number((ref.match(/page-(\d+)/) || [])[1] || 0);
    if (!index) index = Number((alt.match(/第(\d+)頁/) || [])[1] || 0);
    if (!index) index = images.length + 1;
    const cleanUrl = src.split('?')[0];
    const ext = (cleanUrl.match(/\.([a-z0-9]+)$/i) || [])[1] || 'jpg';
    images.push({
      index,
      url: src.split('#')[0],
      ext: ext.toLowerCase(),
      width: Number($img.attr('width')) || 0,
      height: Number($img.attr('height')) || 0,
      alt,
    });
  });
  images.sort((a, b) => a.index - b.index);

  // titles from first image alt: "作品名 - 章節名: 第1頁"
  if (images[0] && images[0].alt) {
    const m = images[0].alt.match(/^(.*?)\s+-\s+(.*?):\s*第\d+頁\s*$/);
    if (m) {
      if (!comicTitle) comicTitle = norm(m[1]);
      if (!chapterTitle) chapterTitle = norm(m[2]);
    }
  }
  if (!comicTitle || !chapterTitle) {
    const parts = pageTitle.split(/\s+-\s+/);
    if (parts.length >= 2) {
      if (!comicTitle) comicTitle = norm(parts[0]);
      if (!chapterTitle) chapterTitle = norm(parts[1]);
    }
  }
  if (!chapterTitle) {
    const $bc = $('[data-flux-breadcrumbs-item]').last();
    chapterTitle = norm($bc.text());
  }

  let prevId = null; let nextId = null;
  $('a[href*="/chapters/"]').each((_, a) => {
    const t = norm($(a).text());
    const id = parseIdFromHref($(a).attr('href'), 'chapters');
    if (!id) return;
    if (/上一話/.test(t) && !prevId) prevId = id;
    if (/下一話/.test(t) && !nextId) nextId = id;
  });

  const chapterId = parseIdFromHref(url || meta('og:url'), 'chapters') || null;
  return {
    chapterId,
    chapterUrl: url || meta('og:url') || '',
    chapterTitle: chapterTitle || (meta('og:title').split(/\s+-\s+/).pop() || ''),
    comicId,
    comicTitle,
    description: meta('og:description') || meta('description'),
    images,
    pageCount: images.length,
    prevId,
    nextId,
  };
}

class MyComicAdapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.id = 'mycomic';
    this.name = 'MYCOMIC 我的漫畫';
    this.baseUrl = BASE;
    this.domains = ['mycomic.com'];
    this.imageHosts = ['mycomic.com', 'biccam.com'];
    this.capabilities = { rank: true, list: true, search: true };
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    if (/^\/?(comics|chapters|rank)\b/i.test(raw)) return true;
    let candidate = null;
    if (/^https?:\/\//i.test(raw)) candidate = raw;
    else if (/^(www\.)?mycomic\.com\b/i.test(raw)) candidate = 'https://' + raw.replace(/^https?:\/\//i, '');
    if (!candidate) return false;
    try {
      return hostMatches(new URL(candidate).hostname, this.domains);
    } catch (e) {
      return false;
    }
  }

  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入漫畫連結、作品 ID 或關鍵字');
    let url = raw;
    if (/^\d+$/.test(raw)) return { type: 'comic', id: Number(raw), url: `${BASE}/comics/${raw}` };
    if (!/^https?:\/\//i.test(raw)) {
      if (/^(www\.)?mycomic\.com\//i.test(raw)) url = 'https://' + raw.replace(/^https?:\/\//i, '');
      else if (/^\/?(comics|chapters|rank)\b/i.test(raw)) url = BASE + '/' + raw.replace(/^\/+/, '');
      else return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw };
    }
    let u;
    try { u = new URL(url); } catch (e) { return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw }; }
    if (!hostMatches(u.hostname, this.domains)) {
      throw new Error('目前僅支援 mycomic.com 網域的連結');
    }
    const comicM = u.pathname.match(/^\/comics\/(\d+)/);
    if (comicM) return { type: 'comic', id: Number(comicM[1]), url: `${BASE}/comics/${comicM[1]}` };
    const chapM = u.pathname.match(/^\/chapters\/(\d+)/);
    if (chapM) return { type: 'chapter', id: Number(chapM[1]), url: `${BASE}/chapters/${chapM[1]}` };
    if (/^\/rank\b/.test(u.pathname)) return { type: 'rank', url: u.toString() };
    if (/^\/comics\b/.test(u.pathname)) return { type: 'list', url: u.toString(), q: u.searchParams.get('q') || '' };
    throw new Error('無法識別的 mycomic 連結，請貼上作品、章節、排行或搜尋頁面連結');
  }

  buildListUrl({ q = '', page = 1 } = {}) {
    const u = new URL(BASE + '/comics');
    if (q) u.searchParams.set('q', q);
    if (page && Number(page) > 1) u.searchParams.set('page', String(page));
    return u.toString();
  }

  buildRankUrl({ sort = '-views', period } = {}) {
    const u = new URL(BASE + '/rank');
    // period: 'week' | 'month' | 'all' -> site params -week / -month / -views
    const s = period ? ({ week: '-week', month: '-month', all: '-views' }[period] || sort) : sort;
    if (s) u.searchParams.set('sort', s);
    return u.toString();
  }

  async _fetchHtml(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('站点适配器缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  async rank(opts = {}) {
    const url = opts.url || this.buildRankUrl(opts);
    const { html, finalUrl } = await this._fetchHtml(url);
    return { ...parseRank(html), url: finalUrl };
  }

  async list(opts = {}) {
    const url = opts.url || this.buildListUrl(opts);
    const { html, finalUrl } = await this._fetchHtml(url);
    return { ...parseComicList(html), url: finalUrl };
  }

  async detail(target) {
    const url = isHttpUrl(target) ? String(target) : `${BASE}/comics/${target}`;
    const { html, finalUrl } = await this._fetchHtml(url);
    const d = parseDetail(html);
    const fallbackId = isHttpUrl(target) ? parseIdFromHref(url, 'comics') : Number(target);
    if (!d.id && fallbackId) d.id = fallbackId;
    if (!d.url) d.url = finalUrl || url;
    return d;
  }

  async chapter(target) {
    const url = isHttpUrl(target) ? String(target) : `${BASE}/chapters/${target}`;
    const { html, finalUrl } = await this._fetchHtml(url);
    const c = parseChapter(html, finalUrl || url);
    const fallbackId = isHttpUrl(target) ? parseIdFromHref(url, 'chapters') : Number(target);
    if (!c.chapterId && fallbackId) c.chapterId = fallbackId;
    if (!c.images.length) throw new Error('章節頁面中沒有找到漫畫圖片，該章節可能已下架或需要登入。');
    return c;
  }

  imageRequest(url) {
    return { url: String(url || ''), headers: { Referer: this.baseUrl + '/' } };
  }

  isAllowedImageUrl(url) {
    try {
      const u = new URL(String(url || ''));
      return u.protocol === 'https:' && hostMatches(u.hostname, this.imageHosts);
    } catch (e) {
      return false;
    }
  }
}

function createMyComicAdapter(context = {}) {
  return new MyComicAdapter(context);
}

module.exports = {
  BASE, parseComicList, parseRank, parseDetail, parseChapter, norm, parseIdFromHref, absUrl,
  MyComicAdapter, createMyComicAdapter,
};
