'use strict';
const path = require('path');

const TOKEN_RE = /\{(\w+)(?::(\d+))?\}/g;
const ILLEGAL_RE = /[<>:"/\\|?*\u0000-\u001f]/g;
const RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Sanitize a single path segment for Windows/macOS/Linux. */
function sanitizeSegment(seg, { maxLen = 120 } = {}) {
  let s = String(seg == null ? '' : seg);
  s = s.replace(ILLEGAL_RE, '_');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/[. ]+$/g, ''); // Windows disallows trailing dots/spaces
  if (RESERVED_RE.test(s)) s = '_' + s;
  if (s.length > maxLen) {
    const ext = path.extname(s);
    const keep = Math.max(1, maxLen - ext.length);
    s = s.slice(0, keep).trimEnd() + ext.slice(0, 20);
  }
  return s || '_';
}

function formatValue(value, pad) {
  let s = String(value == null ? '' : value);
  if (pad && /^\d+$/.test(s)) s = s.padStart(Number(pad), '0');
  return s;
}

/** Render a single template string (no path splitting). */
function renderTemplate(tpl, vars) {
  return String(tpl == null ? '' : tpl).replace(TOKEN_RE, (m, name, pad) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) return formatValue(vars[name], pad);
    return m;
  });
}

/** Render a chapter directory template into safe relative path segments. */
function renderChapterDir(tpl, vars) {
  const segs = renderTemplate(tpl, vars).split(/[\\/]+/).map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .map((s) => sanitizeSegment(s))
    .filter((s) => s && s !== '.' && s !== '..');
  if (!segs.length) throw new Error('章節目錄模板渲染後為空，請檢查模板設定');
  return segs.join('/');
}

/** Render a page file name (without directory). Returns "001.jpg" style names. */
function renderImageName(tpl, vars, ext) {
  const e = String(ext || vars.ext || 'jpg').toLowerCase().replace(/^\./, '');
  const source = String(tpl == null ? '' : tpl);
  let rendered = renderTemplate(source, { ...vars, ext: e });
  if (!/\{ext(?::\d+)?\}/.test(source)) {
    // append extension if the template does not already end with it
    rendered = rendered.replace(/\.$/, '');
    if (!rendered.toLowerCase().endsWith('.' + e)) rendered = rendered + '.' + e;
  }
  return sanitizeSegment(rendered);
}

function safeName(name) {
  return sanitizeSegment(String(name || '未命名').replace(/\s+/g, ' '));
}

/** Sample preview for UI. */
function previewPaths({ downloadDir, chapterDirTpl, imageNameTpl, comic = {}, chapter = {}, ext = 'jpg' }) {
  const vars = {
    comic: comic.title || '作品名',
    source: comic.sourceName || comic.sourceId || '來源',
    sourceId: comic.sourceId || '',
    author: comic.author || comic.authors && comic.authors[0] || '作者',
    year: comic.year || '',
    chapter: chapter.title || '第001話',
    chapterId: chapter.id || 100001,
    chapterIndex: Number(chapter.comicOrder) > 0 ? Number(chapter.comicOrder) : 1,
    group: chapter.group || '單話',
    pageIndex: 1,
    page: 1,
    ext,
  };
  const relDir = renderChapterDir(chapterDirTpl, vars);
  const fileName = renderImageName(imageNameTpl, vars, ext);
  return { relDir, fileName, fullPath: path.join(downloadDir || 'D:/下載', relDir, fileName) };
}

const DEFAULT_CHAPTER_DIR_TPL = '{comic}/{chapterIndex:3} - {chapter}';
const DEFAULT_IMAGE_NAME_TPL = '{pageIndex:3}';

module.exports = {
  sanitizeSegment,
  renderTemplate,
  renderChapterDir,
  renderImageName,
  safeName,
  previewPaths,
  DEFAULT_CHAPTER_DIR_TPL,
  DEFAULT_IMAGE_NAME_TPL,
};
