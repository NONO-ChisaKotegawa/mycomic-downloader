'use strict';
/**
 * 声明式站点规则引擎（阶段 C）。
 *
 * 规则包为 JSON，只包含选择器、属性、正则与少量开关，不执行任意脚本。
 * 规则命中时优先于通用启发式解析；规则解析失败时由 GenericAdapter 回退到启发式。
 */
const cheerio = require('cheerio');
const { hostMatches, isHttpUrl } = require('../sources/contract');

let _generic = null;
function G() {
  if (!_generic) _generic = require('../sources/generic');
  return _generic;
}

const RULE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/i;
const RULE_ORIGIN_ORDER = { builtin: 0, remote: 1, user: 2 };

function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function asArray(v) { if (v == null) return []; return Array.isArray(v) ? v : [v]; }

function compileRegex(src, field) {
  if (src == null || src === '') return null;
  if (typeof src !== 'string') throw new Error(`${field} 必须为正则字符串`);
  try { return new RegExp(src, 'i'); } catch (e) { throw new Error(`${field} 正则无效：${src}`); }
}

function isSelectorExpr(v) {
  if (typeof v === 'string') return !!v.trim();
  if (v && typeof v === 'object' && !Array.isArray(v)) return !!String(v.selector || '').trim() || !!String(v.attr || '').trim();
  return false;
}

function validateFieldExpr(expr, field) {
  if (expr == null) return;
  for (const item of asArray(expr)) {
    if (typeof item === 'string' && item.trim()) continue;
    if (item && typeof item === 'object' && !Array.isArray(item) && (String(item.selector || '').trim() || String(item.attr || '').trim())) {
      if (item.regex != null && item.regex !== '') compileRegex(item.regex, field + '.regex');
      continue;
    }
    throw new Error(`${field} 必须为选择器字符串或 { selector, attr } 对象`);
  }
}

function validateRule(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('规则必须为 JSON 对象');
  const id = String(raw.id || '').trim();
  if (!RULE_ID_RE.test(id)) throw new Error('规则 id 无效（仅允许字母数字与 . _ -，最长 48 字符）');
  const name = String(raw.name || '').trim();
  if (!name) throw new Error('规则缺少 name');
  if (!Array.isArray(raw.domains) || !raw.domains.length || raw.domains.some((d) => typeof d !== 'string' || !d.trim())) {
    throw new Error('规则 domains 必须为非空字符串数组');
  }
  for (const d of raw.domains) {
    if (/^https?:\/\//i.test(d) || /[\/\s]/.test(d)) throw new Error(`规则 domains 只能填写域名后缀：${d}`);
  }
  if (raw.imageHosts != null) {
    if (!Array.isArray(raw.imageHosts) || raw.imageHosts.some((d) => typeof d !== 'string' || !d.trim())) throw new Error('规则 imageHosts 必须为字符串数组');
  }
  if (raw.referer != null && raw.referer !== '' && !isHttpUrl(raw.referer)) throw new Error('规则 referer 必须为 http/https 地址');
  if (!raw.comic && !raw.chapter) throw new Error('规则至少需要 comic（作品页）或 chapter（章节页）之一');
  if (raw.comic != null && (typeof raw.comic !== 'object' || Array.isArray(raw.comic))) throw new Error('规则 comic 必须为对象');
  if (raw.chapter != null && (typeof raw.chapter !== 'object' || Array.isArray(raw.chapter))) throw new Error('规则 chapter 必须为对象');

  if (raw.comic) {
    const c = raw.comic;
    compileRegex(c.urlPattern, 'comic.urlPattern');
    validateFieldExpr(c.title, 'comic.title');
    validateFieldExpr(c.cover, 'comic.cover');
    validateFieldExpr(c.author, 'comic.author');
    validateFieldExpr(c.description, 'comic.description');
    validateFieldExpr(c.status, 'comic.status');
    validateFieldExpr(c.tags, 'comic.tags');
    const cl = c.chapters || c.chapterList || {};
    if (typeof cl !== 'object' || Array.isArray(cl)) throw new Error('comic.chapters 必须为对象');
    const sel = cl.selector != null ? cl.selector : c.chaptersSelector;
    if (!asArray(sel).length || asArray(sel).some((s) => typeof s !== 'string' || !s.trim())) {
      throw new Error('comic.chapters.selector 必须为非空选择器');
    }
    validateFieldExpr(cl.title != null ? cl.title : '@text', 'comic.chapters.title');
    validateFieldExpr(cl.url != null ? cl.url : '@href', 'comic.chapters.url');
    if (cl.filter) {
      compileRegex(cl.filter.urlRegex, 'comic.chapters.filter.urlRegex');
      compileRegex(cl.filter.textRegex, 'comic.chapters.filter.textRegex');
    }
    compileRegex(cl.urlRegex, 'comic.chapters.urlRegex');
    compileRegex(cl.textRegex, 'comic.chapters.textRegex');
  }
  if (raw.chapter) {
    const ch = raw.chapter;
    compileRegex(ch.urlPattern, 'chapter.urlPattern');
    validateFieldExpr(ch.title, 'chapter.title');
    validateFieldExpr(ch.comicTitle, 'chapter.comicTitle');
    const im = ch.images || {};
    if (typeof im !== 'object' || Array.isArray(im)) throw new Error('chapter.images 必须为对象');
    if (im.selector != null && (!asArray(im.selector).length || asArray(im.selector).some((s) => typeof s !== 'string' || !s.trim()))) {
      throw new Error('chapter.images.selector 必须为选择器字符串');
    }
    if (im.url != null) {
      const urls = asArray(im.url);
      if (!urls.length || urls.some((u) => typeof u !== 'string' || !u.trim())) throw new Error('chapter.images.url 必须为属性表达式数组');
    }
    compileRegex(im.urlRegex, 'chapter.images.urlRegex');
    compileRegex(im.excludeUrlRegex, 'chapter.images.excludeUrlRegex');
    for (const k of ['minWidth', 'minHeight']) {
      if (im[k] != null && (typeof im[k] !== 'number' || im[k] < 0)) throw new Error(`chapter.images.${k} 必须为非负数字`);
    }
  }
  return raw;
}

/* ---------------- 选择器表达式求值 ---------------- */

function pickSrcset(value) {
  const parts = String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
  let best = '';
  let bestW = -1;
  for (const p of parts) {
    const m = p.match(/^(\S+)(?:\s+(\d+)w)?/);
    if (!m) continue;
    const w = m[2] ? Number(m[2]) : 0;
    if (w >= bestW) { bestW = w; best = m[1]; }
  }
  return best;
}

function readAttr($node, attr) {
  const a = String(attr || '').trim();
  if (!a || a === 'text') return norm($node.text());
  if (a === 'srcset' || a === 'data-srcset') return pickSrcset($node.attr(a));
  if (a === 'html') return String($node.html() || '').trim();
  const v = $node.attr(a);
  return v == null ? '' : String(v).trim();
}

function splitSelectorAttr(expr) {
  const s = String(expr || '').trim();
  if (s.startsWith('@')) return { selector: '', attr: s.slice(1).trim() };
  const i = s.lastIndexOf('@');
  if (i > 0) {
    const sel = s.slice(0, i).trim();
    const attr = s.slice(i + 1).trim();
    if (sel && attr && !/[\]['"]/.test(attr)) return { selector: sel, attr };
  }
  return { selector: s, attr: 'text' };
}

/** 在页面（或给定节点）上求值字段表达式，返回第一个非空结果。 */
function extractField($, root, expr) {
  const exprs = asArray(expr);
  for (const item of exprs) {
    let selector = '';
    let attr = 'text';
    let regex = null;
    if (typeof item === 'string') {
      const p = splitSelectorAttr(item);
      selector = p.selector;
      attr = p.attr;
    } else if (item && typeof item === 'object') {
      selector = String(item.selector || '').trim();
      attr = String(item.attr || 'text').trim() || 'text';
      if (item.regex) { try { regex = new RegExp(item.regex, 'i'); } catch (e) { regex = null; } }
    } else continue;
    let $nodes;
    if (selector) $nodes = root && root.find ? root.find(selector) : $(selector);
    else $nodes = root || $();
    if (!$nodes || !$nodes.length) continue;
    let val = readAttr($nodes.first(), attr);
    if (regex) {
      const m = val.match(regex);
      val = m ? (m[1] != null ? m[1] : m[0]) : '';
    }
    val = norm(val);
    if (val) return val;
  }
  return '';
}

function extractList($, expr) {
  const out = [];
  for (const item of asArray(expr)) {
    let selector = '';
    let attr = 'text';
    if (typeof item === 'string') {
      const p = splitSelectorAttr(item);
      selector = p.selector;
      attr = p.attr;
    } else if (item && typeof item === 'object') {
      selector = String(item.selector || '').trim();
      attr = String(item.attr || 'text').trim() || 'text';
    }
    if (!selector) continue;
    $(selector).each((_, el) => {
      const v = norm(readAttr($(el), attr));
      if (v && !out.includes(v)) out.push(v);
    });
  }
  return out;
}

/** 在给定元素上求值（章节链接 / 图片属性），支持 '@attr'、'attr' 或 { attr }。 */
function readElementExpr($el, expr) {
  if (expr == null) return norm($el.text());
  if (typeof expr === 'string') {
    const s = expr.trim();
    if (!s || s === '@text' || s === 'text') return norm($el.text());
    const attr = s.startsWith('@') ? s.slice(1).trim() : s;
    return readAttr($el, attr);
  }
  if (typeof expr === 'object') {
    let $node = $el;
    if (expr.selector) {
      const $found = $el.find(String(expr.selector));
      if ($found.length) $node = $found.first();
    }
    return readAttr($node, String(expr.attr || 'text'));
  }
  return '';
}

function resolveAssetUrl(raw, pageUrl) {
  const v = String(raw || '').trim();
  if (!v || /^(?:data:|blob:|javascript:)/i.test(v)) return '';
  try {
    const u = new URL(v, pageUrl);
    if (!/^https?:$/.test(u.protocol)) return '';
    u.hash = '';
    return u.toString();
  } catch (e) { return ''; }
}

function ruleReferer(rule, pageUrl) {
  if (rule && rule.referer) {
    try { return new URL(rule.referer).origin; } catch (e) { /* ignore */ }
  }
  try { return new URL(pageUrl).origin; } catch (e) { return ''; }
}

function chooseRuleKind(rule, url, heuristicKind) {
  const matches = (sec) => {
    if (!sec) return null;
    if (!sec.urlPattern) return null;
    try { return new RegExp(sec.urlPattern, 'i').test(String(url || '')); } catch (e) { return false; }
  };
  const c = matches(rule.comic);
  const h = matches(rule.chapter);
  if (h === true) return 'chapter';
  if (c === true) return 'comic';
  if (rule.comic && !rule.chapter) return 'comic';
  if (rule.chapter && !rule.comic) return 'chapter';
  if (heuristicKind === 'detail') return 'comic';
  if (heuristicKind === 'chapter') return 'chapter';
  return '';
}

function parseRuleDetail(rule, html, url, analysis) {
  const g = G();
  const $ = cheerio.load(String(html || ''));
  const a = analysis || g.analyzePage(html, url);
  const c = rule.comic || {};
  const host = g.hostOf(url);
  const title = extractField($, null, c.title) || a.title || host;
  const coverRaw = extractField($, null, c.cover) || a.cover;
  const cover = resolveAssetUrl(coverRaw, url);
  const author = extractField($, null, c.author) || extractField($, null, c.authors) || '';
  const description = extractField($, null, c.description) || a.description || '';
  const status = extractField($, null, c.status) || '';
  const tags = extractList($, c.tags);
  const cl = c.chapters || c.chapterList || {};
  const selector = cl.selector != null ? cl.selector : c.chaptersSelector;
  const filterUrl = compileRegex((cl.filter && cl.filter.urlRegex) || cl.urlRegex, 'comic.chapters.urlRegex');
  const filterText = compileRegex((cl.filter && cl.filter.textRegex) || cl.textRegex, 'comic.chapters.textRegex');
  const titleExpr = cl.title != null ? cl.title : '@text';
  const urlExpr = cl.url != null ? cl.url : '@href';
  const unavailableRe = compileRegex(cl.unavailableTextRegex || '暂缺|暫缺', 'comic.chapters.unavailableTextRegex');
  const groupName = String(cl.group || '章节');
  const chapters = [];
  const seen = new Set();
  if (selector) {
    $(asArray(selector).join(',')).each((_, el) => {
      const $el = $(el);
      const rawUrl = readElementExpr($el, urlExpr);
      if (!rawUrl) return;
      const abs = resolveAssetUrl(rawUrl, url);
      if (!abs) return;
      const ctitle = norm(readElementExpr($el, titleExpr)).slice(0, 160);
      if (!ctitle) return;
      if (filterUrl && !filterUrl.test(abs)) return;
      if (filterText && !filterText.test(ctitle)) return;
      if (seen.has(abs)) return;
      seen.add(abs);
      const unavailable = unavailableRe ? unavailableRe.test(ctitle) : false;
      chapters.push({ id: abs, title: ctitle, group: groupName, available: !unavailable, missing: false });
    });
  }
  if (cl.reverse) chapters.reverse();
  return {
    id: url,
    url,
    title,
    cover,
    authors: author ? author.split(/\s*[,，、/]\s*/).filter(Boolean) : [],
    author,
    status,
    year: null,
    updatedAt: '',
    tags,
    region: '',
    description,
    rating: null,
    sourceId: g.sourceIdForUrl(url),
    sourceName: rule.name || host,
    generic: true,
    ruleId: rule.id,
    chapterGroups: chapters.length ? [{ name: groupName, chapters }] : [],
    chapters,
    chapterCount: chapters.length,
  };
}

function parseRuleChapter(rule, html, url, analysis) {
  const g = G();
  const $ = cheerio.load(String(html || ''));
  const a = analysis || g.analyzePage(html, url);
  const ch = rule.chapter || {};
  const host = g.hostOf(url);
  const chapterTitle = extractField($, null, ch.title) || a.title || '当前章节';
  const comicTitle = extractField($, null, ch.comicTitle) || '';
  const im = ch.images || {};
  const selector = im.selector || 'img';
  const urlExprs = im.url != null ? asArray(im.url) : ['@data-original', '@data-src', '@data-lazy-src', '@src'];
  const filterUrl = compileRegex(im.urlRegex, 'chapter.images.urlRegex');
  const filterExclude = compileRegex(im.excludeUrlRegex, 'chapter.images.excludeUrlRegex');
  const useDefaultFilters = im.useDefaultFilters !== false;
  const minW = Number(im.minWidth) || 0;
  const minH = Number(im.minHeight) || 0;
  const images = [];
  const seen = new Set();
  $(asArray(selector).join(',')).each((_, el) => {
    const $el = $(el);
    if (useDefaultFilters && $el.closest('header, nav, footer').length) return;
    let raw = '';
    let usedExpr = '';
    for (const ex of urlExprs) {
      const v = String(readElementExpr($el, ex) || '').trim();
      if (v && !/^(?:data:|blob:)/i.test(v)) { raw = v; usedExpr = String(ex); break; }
    }
    if (!raw) return;
    const abs = resolveAssetUrl(raw, url);
    if (!abs) return;
    if (filterUrl && !filterUrl.test(abs)) return;
    if (filterExclude && filterExclude.test(abs)) return;
    const w = Number($el.attr('width')) || 0;
    const h = Number($el.attr('height')) || 0;
    if (minW && w && w < minW) return;
    if (minH && h && h < minH) return;
    if (useDefaultFilters) {
      const alt = norm($el.attr('alt'));
      if (alt && /logo|icon|avatar|二维码|qrcode/i.test(alt)) return;
      if (!g.isLikelyContentImage(abs)) return;
    }
    if (seen.has(abs)) return;
    seen.add(abs);
    images.push({ index: images.length + 1, url: abs, ext: g.extFromUrl(abs) || 'jpg', width: w, height: h });
  });
  return {
    chapterId: url,
    chapterUrl: url,
    chapterTitle,
    comicId: comicTitle || url,
    comicTitle: comicTitle || host,
    sourceId: g.sourceIdForUrl(url),
    sourceName: rule.name || host,
    generic: true,
    ruleId: rule.id,
    prevId: null,
    nextId: null,
    images,
    pageCount: images.length,
  };
}

module.exports = {
  validateRule, parseRuleDetail, parseRuleChapter, chooseRuleKind, ruleReferer,
  extractField, readElementExpr, RULE_ORIGIN_ORDER,
};
