'use strict';
const cheerio = require('cheerio');
const { isLikelyContentImage, extFromUrl, sameSite, hostOf } = require('./sources/generic');

function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

/**
 * 合并 DOM 图片（文档顺序）与网络捕获的图片地址。
 * 过滤规则：跳过广告容器/外链跳转（im.ad）、logo/头像/二维码、小图标、横条广告、
 * 广告域名与广告路径；网络捕获图仅在 DOM 无图时兜底，或只补充与页面同站的地址。
 * @param {Array<{src?:string,currentSrc?:string,dataOriginal?:string,w?:number,h?:number,aw?:number,ah?:number,alt?:string,ad?:boolean}>} domImages
 * @param {string[]} capturedUrls
 * @param {string} pageUrl
 */
function normalizeSniffCandidates(domImages, capturedUrls, pageUrl) {
  const out = [];
  const seen = new Set();
  const pageHost = hostOf(pageUrl);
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
  const pickDomUrl = (im) => {
    const candidates = [im.currentSrc, im.src, im.dataOriginal];
    for (const c of candidates) {
      const raw = String(c || '').trim();
      if (!raw || /^(?:data:|blob:|about:)/i.test(raw)) continue;
      let abs;
      try { abs = new URL(raw, pageUrl).toString(); } catch (e) { continue; }
      if (!/^https?:/i.test(abs)) continue;
      if (!isLikelyContentImage(abs)) continue;
      return abs;
    }
    return '';
  };
  for (const im of domImages || []) {
    if (!im) continue;
    if (im.ad) continue;
    const url = pickDomUrl(im);
    if (!url) continue;
    const alt = norm(im.alt);
    if (alt && /logo|icon|avatar|二维码|qrcode|广告/i.test(alt)) continue;
    const w = Number(im.w) || 0;
    const h = Number(im.h) || 0;
    const cw = w || Number(im.aw) || 0;
    const ch = h || Number(im.ah) || 0;
    if ((cw && cw < 120) || (ch && ch < 120)) continue;
    // 横条广告（如 728x90、970x90、300x100）
    if (cw >= 250 && ch > 0 && ch <= 120 && cw / ch >= 2.4) continue;
    push(url, w, h);
  }
  for (const u of capturedUrls || []) {
    if (!u || /^(?:data:|blob:)/i.test(String(u))) continue;
    let abs;
    try { abs = new URL(String(u), pageUrl).toString(); } catch (e) { continue; }
    if (!/^https?:/i.test(abs)) continue;
    if (out.length > 0) {
      // 已有 DOM 图片时，只把同站网络图作为补充，丢弃第三方广告/统计图片
      if (!pageHost || !sameSite(hostOf(abs), pageHost)) continue;
    }
    push(abs, 0, 0);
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
