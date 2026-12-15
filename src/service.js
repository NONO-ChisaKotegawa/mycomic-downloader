'use strict';
const P = require('./scraper/parse');

const BASE = P.BASE;

class MyComicService {
  constructor(session, log) {
    this.session = session;
    this.log = log || (() => {});
  }

  /**
   * Resolve user input (URL / id / keyword) into a typed target.
   * @returns {{type:'comic'|'chapter'|'rank'|'list', id?:number, url:string}}
   */
  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入 mycomic 連結、漫畫 ID 或關鍵字');
    let url = raw;
    if (/^\d+$/.test(raw)) return { type: 'comic', id: Number(raw), url: `${BASE}/comics/${raw}` };
    if (!/^https?:\/\//i.test(raw)) {
      if (/^(www\.)?mycomic\.com\//i.test(raw)) url = 'https://' + raw.replace(/^https?:\/\//i, '');
      else if (/^\/?(comics|chapters|rank)\b/i.test(raw)) url = BASE + '/' + raw.replace(/^\/+/, '');
      else return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw };
    }
    let u;
    try { u = new URL(url); } catch (e) { return { type: 'list', url: this.buildListUrl({ q: raw }), q: raw }; }
    if (!/(^|\.)mycomic\.com$/i.test(u.hostname)) {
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

  buildListUrl({ q = '', sort = '', page = 1, author = '', tag = '' } = {}) {
    const u = new URL(BASE + '/comics');
    if (q) u.searchParams.set('q', q);
    if (sort) u.searchParams.set('sort', sort);
    if (author) u.searchParams.set('filter[author]', author);
    if (tag) u.searchParams.set('filter[tag]', tag);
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

  async rank(opts = {}) {
    const url = opts.url || this.buildRankUrl(opts);
    const { html, finalUrl } = await this.session.fetchHtml(url);
    return { ...P.parseRank(html), url: finalUrl };
  }

  async list(opts = {}) {
    const url = opts.url || this.buildListUrl(opts);
    const { html, finalUrl } = await this.session.fetchHtml(url);
    const parsed = P.parseComicList(html);
    return { ...parsed, url: finalUrl };
  }

  async detail(id) {
    const url = `${BASE}/comics/${id}`;
    const { html, finalUrl } = await this.session.fetchHtml(url);
    const d = P.parseDetail(html);
    if (!d.id) d.id = Number(id);
    if (!d.url) d.url = finalUrl || url;
    return d;
  }

  async chapter(id) {
    const url = `${BASE}/chapters/${id}`;
    const { html, finalUrl } = await this.session.fetchHtml(url);
    const c = P.parseChapter(html, finalUrl || url);
    if (!c.chapterId) c.chapterId = Number(id);
    if (!c.images.length) throw new Error('章節頁面中沒有找到漫畫圖片，該章節可能已下架或需要登入。');
    return c;
  }
}

module.exports = { MyComicService, BASE };
