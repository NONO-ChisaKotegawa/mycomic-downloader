'use strict';
/**
 * 禁漫天堂（18comic.vip）专用适配器。
 *
 * 该站页面经过 Cloudflare 校验，需用真实浏览器会话抓取；阅读页图片按 aid 与
 * 文件名做分段乱序，下载后需在写盘前按 getScrambleNum / descrambleRaw 还原。
 */
const crypto = require('crypto');
const cheerio = require('cheerio');
const sharp = require('sharp');
const { hostMatches, isHttpUrl } = require('./contract');

const BASE = 'https://18comic.vip';
const DEFAULT_SCRAMBLE_ID = 220980;
const SCRAMBLE_10 = 268850;
const SCRAMBLE_NUM_8 = 421926;
const DEFAULT_CDN = 'https://cdn-msp.18comic.vip';

function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function absUrl(u, base = BASE) {
  const s = String(u || '').trim();
  if (!s) return '';
  try { return new URL(s, base).toString(); } catch (e) { return ''; }
}
function extOf(url) {
  try {
    const m = new URL(String(url)).pathname.match(/\.([a-z0-9]+)$/i);
    if (!m) return '';
    const e = m[1].toLowerCase();
    return e === 'jpeg' ? 'jpg' : e;
  } catch (e) { return ''; }
}
function cloneJson(raw) {
  try { return JSON.parse(raw); } catch (e) { return null; }
}
function scriptVar(html, name) {
  const re = new RegExp(`var\\s+${name}\\s*=\\s*([^;]+);`);
  const m = String(html || '').match(re);
  return m ? m[1].trim() : '';
}
function uniqueList(arr) {
  const out = [];
  for (const x of arr) { const v = norm(x); if (v && !out.includes(v)) out.push(v); }
  return out;
}

/* ---------------- 图片解扰算法 ---------------- */

/**
 * 计算乱序分割数（num=0 表示未乱序）。
 * 该公式依据 18comic 页面脚本与公开 JMComic 实现，并用真实图片的切片边界连续性验证过。
 */
function getScrambleNum(aid, fileName, scrambleId = DEFAULT_SCRAMBLE_ID) {
  const a = Number(aid);
  const sid = Number(scrambleId) || DEFAULT_SCRAMBLE_ID;
  if (!Number.isFinite(a) || a <= 0) return 0;
  if (a < sid) return 0;
  if (a < SCRAMBLE_10) return 10;
  const x = a < SCRAMBLE_NUM_8 ? 10 : 8;
  const base = String(fileName || '').replace(/\.[^.]+$/, '');
  if (!base) return 0;
  const hex = crypto.createHash('md5').update(String(a) + base).digest('hex');
  const code = hex.charCodeAt(hex.length - 1);
  return (code % x) * 2 + 2;
}

/**
 * 把乱序的原始像素按 num 段还原（与官方页面 canvas 及 JMComic decode 的逆序切片一致）。
 */
function descrambleRaw(data, width, height, channels, num) {
  if (!num || num <= 1 || !width || !height) return Buffer.from(data);
  const out = Buffer.alloc(data.length);
  const over = height % num;
  for (let i = 0; i < num; i++) {
    let move = Math.floor(height / num);
    const ySrc = height - move * (i + 1) - over;
    let yDst = move * i;
    if (i === 0) move += over; else yDst += over;
    if (ySrc < 0 || yDst < 0 || move <= 0 || ySrc + move > height || yDst + move > height) continue;
    data.copy(out, yDst * width * channels, ySrc * width * channels, (ySrc + move) * width * channels);
  }
  return out;
}

function scrambleInfoFromUrl(url) {
  try {
    const m = new URL(String(url)).pathname.match(/\/media\/photos\/(\d+)\/([^/]+)$/);
    if (!m) return null;
    return { type: 'jmcomic', aid: Number(m[1]), fileName: m[2].replace(/\.[^.]+$/, ''), scrambleId: DEFAULT_SCRAMBLE_ID };
  } catch (e) { return null; }
}

/**
 * 将下载到的乱序图片还原为正常图片（保持原扩展名/格式）；无需解扰时原样返回。
 */
async function decodeJmImage(buffer, image = {}) {
  const info = (image && image.scramble && image.scramble.type === 'jmcomic') ? image.scramble : scrambleInfoFromUrl(image && image.url);
  if (!info) return buffer;
  const ext = String(image.ext || extOf(image.url) || '').toLowerCase();
  if (ext === 'gif') return buffer;
  const num = getScrambleNum(info.aid, info.fileName, info.scrambleId || DEFAULT_SCRAMBLE_ID);
  if (!num) return buffer;
  let meta;
  try { meta = await sharp(buffer).metadata(); } catch (e) { return buffer; }
  if (!meta.width || !meta.height || (meta.pages && meta.pages > 1)) return buffer;
  const { data, info: rawInfo } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const out = descrambleRaw(data, rawInfo.width, rawInfo.height, rawInfo.channels, num);
  const base = sharp(out, { raw: { width: rawInfo.width, height: rawInfo.height, channels: rawInfo.channels } });
  const targetExt = ext || (meta.format === 'jpeg' ? 'jpg' : (meta.format || 'jpg'));
  if (targetExt === 'webp') return base.webp({ quality: 95 }).toBuffer();
  if (targetExt === 'png') return base.png().toBuffer();
  if (targetExt === 'jpg' || targetExt === 'jpeg') return base.jpeg({ quality: 95 }).toBuffer();
  if (targetExt === 'avif') return base.avif({ quality: 80 }).toBuffer();
  return buffer;
}

/* ---------------- 页面解析 ---------------- */

function parseAlbum(html, pageUrl = BASE) {
  const $ = cheerio.load(String(html || ''));
  const urlMatch = String(pageUrl || '').match(/\/album\/(\d+)/);
  const inputId = Number($('#album_id').val()) || 0;
  const aid = Number((urlMatch && urlMatch[1]) || inputId || 0) || null;

  let title = norm($('#book-name').first().text()) || norm($('h1.book-name').first().text());
  if (!title) {
    title = norm($('title').first().text())
      .replace(/\s*Comics\s*-\s*禁漫天堂\s*$/i, '')
      .replace(/\s*-\s*禁漫天堂\s*$/, '');
  }

  let cover = '';
  $('img[itemprop="image"], img').each((_, el) => {
    if (cover) return;
    const src = String($(el).attr('src') || $(el).attr('data-original') || '');
    if (src.includes('/media/albums/') && !/blank\.jpg/i.test(src)) cover = absUrl(src, pageUrl);
  });
  if (!cover && aid) cover = `https://cdn-msp2.18comic.vip/media/albums/${aid}.jpg`;

  let authors = uniqueList($('span[itemprop="author"][data-type="author"] a').map((i, e) => $(e).text()).get());
  if (!authors.length) {
    const authorBlock = norm($('[data-type="author"]').first().text());
    if (authorBlock) authors = uniqueList(authorBlock.split(/[,，、]/).map((x) => x.trim()));
  }
  if (!authors.length) {
    const m = norm($('body').text()).match(/作者\s*[:：]\s*(.+?)\s*(?:顯示全部|顯示較少|搜尋|票選|$)/);
    if (m) authors = uniqueList(m[1].split(/[,，、]/).map((x) => x.trim()));
  }
  const works = uniqueList($('span[itemprop="author"][data-type="works"] a').map((i, e) => $(e).text()).get());
  const tags = uniqueList($('.tags a.tag, a.tag').map((i, e) => $(e).text()).get());

  const bodyText = norm($('body').text());
  const updatedMatch = bodyText.match(/更新日期\s*[:：]\s*(\d{4}-\d{2}-\d{2})/);
  const createdMatch = bodyText.match(/上架日期\s*[:：]\s*(\d{4}-\d{2}-\d{2})/);

  const chapters = [];
  const seen = new Set();
  $('a[href*="/photo/"]').each((_, el) => {
    const $a = $(el);
    if ($a.closest('[class*="timeline"], [class*="comment"], #comments').length) return;
    const m = String($a.attr('href') || '').match(/\/photo\/(\d+)/);
    if (!m) return;
    const text = norm($a.text());
    if (!text || !/第\s*\d+\s*[話话回]|番外|全一/.test(text)) return;
    if (seen.has(m[1])) return;
    seen.add(m[1]);
    chapters.push({ id: m[1], title: text.slice(0, 120), group: '章節', available: true, missing: false });
  });
  if (!chapters.length && aid) {
    chapters.push({ id: String(aid), title: '第1話', group: '章節', available: true, missing: false });
  }

  const author = authors.join(', ');
  return {
    id: aid,
    url: `${BASE}/album/${aid || ''}`,
    title: title || (aid ? `JM${aid}` : '禁漫作品'),
    cover,
    authors,
    author,
    works,
    status: '',
    year: createdMatch ? Number(createdMatch[1].slice(0, 4)) : null,
    updatedAt: updatedMatch ? updatedMatch[1] : '',
    tags,
    region: '',
    description: '',
    rating: null,
    chapterGroups: chapters.length ? [{ name: '章節', chapters }] : [],
    chapters,
    chapterCount: chapters.length,
  };
}

function parsePhoto(html, pageUrl = BASE) {
  const $ = cheerio.load(String(html || ''));
  const urlMatch = String(pageUrl || '').match(/\/photo\/(\d+)/);
  const aidVar = Number(String(scriptVar(html, 'aid')).replace(/['"]/g, '')) || 0;
  const aid = Number((urlMatch && urlMatch[1]) || aidVar || 0) || null;
  const scrambleId = Number(String(scriptVar(html, 'scramble_id')).replace(/['"]/g, '')) || DEFAULT_SCRAMBLE_ID;

  let files = [];
  const pageArrRaw = scriptVar(html, 'page_arr');
  if (pageArrRaw) {
    try { const parsed = JSON.parse(pageArrRaw); if (Array.isArray(parsed)) files = parsed.map(String); } catch (e) { files = []; }
  }

  const domMap = new Map();
  const domOrder = [];
  $('img[id^="album_photo_"]').each((_, el) => {
    const $img = $(el);
    const id = String($img.attr('id') || '');
    const fileName = id.replace(/^album_photo_/, '');
    if (!fileName) return;
    const raw = String($img.attr('data-original') || $img.attr('data-src') || $img.attr('src') || '');
    if (!domOrder.includes(fileName)) domOrder.push(fileName);
    if (raw && !/blank\.jpg/i.test(raw)) {
      const abs = absUrl(raw, pageUrl);
      if (abs && /^https?:\/\//i.test(abs)) domMap.set(fileName, abs);
    }
  });
  if (!files.length) files = domOrder;

  let cdnOrigin = '';
  for (const u of domMap.values()) {
    try { const x = new URL(u); if (x.hostname.includes('18comic')) { cdnOrigin = x.origin; break; } } catch (e) { /* ignore */ }
  }
  if (!cdnOrigin) cdnOrigin = DEFAULT_CDN;

  const images = [];
  const seen = new Set();
  for (const fileName of files) {
    if (!fileName || seen.has(fileName)) continue;
    seen.add(fileName);
    const url = domMap.get(fileName) || (aid ? `${cdnOrigin}/media/photos/${aid}/${fileName}` : '');
    if (!url) continue;
    const ext = extOf(url) || 'jpg';
    if (['gif', 'svg', 'ico'].includes(ext)) {
      // gif 等动态图不参与乱序
    }
    images.push({
      index: images.length + 1,
      url,
      ext,
      width: 0,
      height: 0,
      scramble: { type: 'jmcomic', aid, fileName: fileName.replace(/\.[^.]+$/, ''), scrambleId },
    });
  }

  let albumId = null;
  let albumHref = $('.top-menu-link a[href^="/album/"]').first().attr('href') || '';
  if (!albumHref) {
    $('a[href^="/album/"]').each((_, el) => {
      if (albumHref) return;
      const $a = $(el);
      if (/^(?:返回|返回列表|back)$/i.test(norm($a.text()))) albumHref = String($a.attr('href') || '');
    });
  }
  if (!albumHref && aid) {
    const currentRe = new RegExp('^/album/' + aid + '(?:/|$)');
    $('a[href^="/album/"]').each((_, el) => {
      if (albumHref) return;
      const h = String($(el).attr('href') || '');
      if (currentRe.test(h)) albumHref = h;
    });
  }
  const am = albumHref.match(/\/album\/(\d+)/);
  if (am) albumId = Number(am[1]);
  if (!albumId && aid) albumId = aid;

  let comicTitle = norm($('h1').first().text()).replace(/\s*\|\s*$/, '').trim();
  if (!comicTitle) comicTitle = norm($('.panel-heading').first().text()).replace(/\|.*$/, '').trim();

  let chapterTitle = '';
  if (albumId) {
    $(`a[href*="/album/${albumId}"]`).each((_, el) => {
      if (chapterTitle) return;
      const t = norm($(el).text());
      if (/第\s*\d+\s*[話话回]|番外|全一/.test(t)) chapterTitle = t;
    });
  }
  if (!chapterTitle) chapterTitle = '第1話';

  return {
    chapterId: aid ? String(aid) : '',
    chapterUrl: `${BASE}/photo/${aid || ''}`,
    chapterTitle,
    comicId: albumId,
    comicTitle: comicTitle || (albumId ? `JM${albumId}` : ''),
    images,
    pageCount: images.length,
    scrambleId,
    aid,
    albumId,
  };
}

class JmComicAdapter {
  constructor(context = {}) {
    this.session = context.session || null;
    this.log = context.log || (() => {});
    this.id = 'jmcomic';
    this.name = '禁漫天堂';
    this.baseUrl = BASE;
    this.domains = ['18comic.vip', '18comic.org'];
    this.imageHosts = ['cdn-msp.18comic.vip', 'cdn-msp2.18comic.vip', '18comic.vip'];
    this.capabilities = { rank: false, list: false, search: false };
  }

  matches(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return false;
    if (/^\/(album|photo)\/\d+/i.test(raw)) return true;
    let candidate = null;
    if (/^https?:\/\//i.test(raw)) candidate = raw;
    else if (/^(www\.)?18comic\.(vip|org)\b/i.test(raw)) candidate = 'https://' + raw.replace(/^https?:\/\//i, '');
    if (!candidate) return false;
    try { return hostMatches(new URL(candidate).hostname, this.domains); } catch (e) { return false; }
  }

  resolve(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('請輸入禁漫連結或車號');
    if (/^\d{4,}$/.test(raw)) return { type: 'comic', id: Number(raw), url: `${BASE}/album/${raw}` };
    let url = raw;
    if (!/^https?:\/\//i.test(url)) {
      if (/^\/(album|photo)\//i.test(url)) url = BASE + url;
      else if (/^(www\.)?18comic\.(vip|org)\b/i.test(url)) url = 'https://' + url;
    }
    let u;
    try { u = new URL(url); } catch (e) { throw new Error('無法識別的禁漫連結'); }
    if (!hostMatches(u.hostname, this.domains)) throw new Error('目前僅支援禁漫天堂（18comic.vip）的連結');
    const album = u.pathname.match(/^\/album\/(\d+)/);
    if (album) return { type: 'comic', id: Number(album[1]), url: `${BASE}/album/${album[1]}` };
    const photo = u.pathname.match(/^\/photo\/(\d+)/);
    if (photo) return { type: 'chapter', id: photo[1], url: `${BASE}/photo/${photo[1]}` };
    throw new Error('無法識別的禁漫連結，請貼上作品（/album/）或閱讀頁（/photo/）連結');
  }

  async _fetchHtml(url) {
    if (!this.session || typeof this.session.fetchHtml !== 'function') throw new Error('站点适配器缺少浏览器会话');
    return this.session.fetchHtml(url);
  }

  async rank() { throw new Error('禁漫天堂适配器暂不支持排行榜'); }
  async list() { throw new Error('禁漫天堂适配器暂不支持列表/搜索'); }

  _albumUrlFromTarget(target) {
    const raw = String(target == null ? '' : target).trim();
    if (/^\d+$/.test(raw)) return `${BASE}/album/${raw}`;
    if (isHttpUrl(raw)) {
      const m = raw.match(/\/album\/(\d+)/);
      if (m) return `${BASE}/album/${m[1]}`;
    }
    const m = raw.match(/\/album\/(\d+)/) || raw.match(/^(\d+)/);
    if (m) return `${BASE}/album/${m[1]}`;
    throw new Error('無效的禁漫作品連結');
  }

  _photoUrlFromTarget(target) {
    const raw = String(target == null ? '' : target).trim();
    if (/^\d+$/.test(raw)) return `${BASE}/photo/${raw}`;
    if (isHttpUrl(raw)) {
      const m = raw.match(/\/photo\/(\d+)/);
      if (m) return `${BASE}/photo/${m[1]}`;
    }
    const m = raw.match(/\/photo\/(\d+)/) || raw.match(/^(\d+)/);
    if (m) return `${BASE}/photo/${m[1]}`;
    throw new Error('無效的禁漫閱讀頁連結');
  }

  async detail(target) {
    const url = this._albumUrlFromTarget(target);
    const { html, finalUrl } = await this._fetchHtml(url);
    const parsed = parseAlbum(html, finalUrl || url);
    if (!parsed.id) throw new Error('無法從頁面識別禁漫作品編號');
    return parsed;
  }

  async chapter(target) {
    const url = this._photoUrlFromTarget(target);
    const { html, finalUrl } = await this._fetchHtml(url);
    const parsed = parsePhoto(html, finalUrl || url);
    if (!parsed.images.length) throw new Error('該閱讀頁沒有找到漫畫圖片，可能已下架或需要登入。');
    return parsed;
  }

  async decodeImage(buffer, image) {
    return decodeJmImage(buffer, image || {});
  }

  imageRequest(url) {
    return { url: String(url || ''), headers: { Referer: this.baseUrl + '/' } };
  }

  isAllowedImageUrl(url) {
    try {
      const u = new URL(String(url || ''));
      if (!/^https?:$/.test(u.protocol)) return false;
      const host = u.hostname.toLowerCase();
      if (hostMatches(host, this.imageHosts)) return true;
      return /(^|\.)(18comic\.(vip|org)|jmapiproxy\.(com|net|cc))$/.test(host);
    } catch (e) { return false; }
  }
}

function createJmComicAdapter(context = {}) {
  return new JmComicAdapter(context);
}

module.exports = {
  BASE, JmComicAdapter, createJmComicAdapter,
  parseAlbum, parsePhoto, getScrambleNum, descrambleRaw, decodeJmImage, scrambleInfoFromUrl,
  DEFAULT_SCRAMBLE_ID,
};
