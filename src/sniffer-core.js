'use strict';
const cheerio = require('cheerio');
const { isLikelyContentImage, extFromUrl } = require('./sources/generic');

function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

/**
 * Merge DOM images (document order) with network-captured image URLs.
 * @param {Array<{src?:string,currentSrc?:string,w?:number,h?:number,alt?:string}>} domImages
 * @param {string[]} capturedUrls
 * @param {string} pageUrl
 */
function normalizeSniffCandidates(domImages, capturedUrls, pageUrl) {
  const out = [];
  const seen = new Set();
  const push = (url, width, height) => {
    if (!url) return;
    let abs;
    try { abs = new URL(String(url), pageUrl).toString(); } catch (e) { return; }
    if (!/^https?:/i.test(abs)) return;
    if (!isLikelyContentImage(abs)) return;
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push({ index: out.length + 1, url: abs, ext: extFromUrl(abs) || 'jpg', width: Math.max(0, Math.round(Number(width) || 0)), height: Math.max(0, Math.round(Number(height) || 0)) });
  };
  for (const im of domImages || []) {
    const url = String((im && (im.currentSrc || im.src)) || '').trim();
    if (!url || /^(?:data:|blob:)/i.test(url)) continue;
    const alt = norm(im.alt);
    if (alt && /logo|icon|avatar|二维码|qrcode/i.test(alt)) continue;
    const w = Number(im.w) || 0;
    const h = Number(im.h) || 0;
    if ((w && w < 120) || (h && h < 120)) continue;
    push(url, w, h);
  }
  for (const u of capturedUrls || []) {
    if (!u || /^(?:data:|blob:)/i.test(String(u))) continue;
    push(u, 0, 0);
  }
  return out;
}

function pickNextChapterUrl(html, pageUrl) {
  const $ = cheerio.load(String(html || ''));
  let pageHost = '';
  try { pageHost = new URL(pageUrl).hostname.toLowerCase(); } catch (e) { return ''; }
  let best = null;
  $('a[href]').each((_, el) => {
    const $a = $(el);
    const href = String($a.attr('href') || '').trim();
    if (!href || /^(?:#|javascript:|mailto:|tel:)/i.test(href)) return;
    let abs;
    try { abs = new URL(href, pageUrl); } catch (e) { return; }
    if (!/^https?:$/.test(abs.protocol)) return;
    const host = abs.hostname.toLowerCase();
    if (host !== pageHost && host.split('.').slice(-2).join('.') !== pageHost.split('.').slice(-2).join('.')) return;
    abs.hash = '';
    const text = norm($a.text() || $a.attr('title') || $a.attr('aria-label') || $a.find('img').attr('alt') || '');
    const rel = String($a.attr('rel') || '').toLowerCase();
    const idcls = `${$a.attr('id') || ''} ${$a.attr('class') || ''}`.toLowerCase();
    let score = 0;
    if (/\bnext\b/.test(rel)) score += 10;
    if (/^(?:下一[章话話页頁回集]|下壹[章话話页頁]|下一页|下一頁|next(?:\s*(?:chapter|page))?|next\s*[›»→>]?)$/i.test(text)) score += 8;
    else if (/(?:下一[章话話页頁回集]|next\s*(?:chapter|page))/i.test(text) && text.length <= 14) score += 5;
    if (/^(?:›|»|→|>|>>)$/.test(text)) score += 2;
    if (/(?:^|[\s_-])(?:next|next-chapter|next-page)(?:[\s_-]|$)/i.test(idcls)) score += 4;
    if (/上一[章话話页頁]|prev|previous|返回|目录|目錄|home/i.test(`${text} ${idcls}`)) score -= 20;
    if (score <= 0) return;
    const url = abs.toString();
    if (url === pageUrl) return;
    if (!best || score > best.score) best = { url, score };
  });
  return best ? best.url : '';
}

module.exports = { normalizeSniffCandidates, pickNextChapterUrl };
