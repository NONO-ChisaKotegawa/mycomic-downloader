'use strict';

/**
 * 站点适配器契约（SourceAdapter）
 *
 * 每个漫画站点实现一个适配器对象，并向 SourceRegistry 注册。核心下载、书库与导出
 * 只依赖本契约定义的字段和规范化数据结构，不直接依赖任何站点页面结构。
 *
 * 适配器元数据：
 * @typedef {Object} SourceAdapter
 * @property {string} id                 站点唯一标识（如 'mycomic'）
 * @property {string} name               界面显示名称
 * @property {string} baseUrl            站点根地址
 * @property {string[]} domains          归属该站点的域名后缀（用于 URL 路由）
 * @property {string[]} imageHosts       允许下载图片的域名后缀
 * @property {{rank:boolean, list:boolean, search:boolean}} capabilities 能力声明
 * @property {(input:string) => boolean} matches 输入是否指向本日站点（URL / 站内相对路径）
 * @property {(input:string) => ResolvedTarget} resolve 解析输入为统一目标
 * @property {(opts?:Object) => Promise<{items:Array, url:string}>} rank 排行榜
 * @property {(opts?:Object) => Promise<{items:Array, maxPage?:number, url:string}>} list 列表/搜索
 * @property {(target:number|string) => Promise<ComicDetail>} detail 作品详情
 * @property {(target:number|string) => Promise<ChapterDetail>} chapter 章节与图片列表
 * @property {(url:string, context?:Object) => {url:string, headers:Object<string,string>}|Promise<{url:string, headers:Object<string,string>}>} imageRequest 返回图片请求地址与请求头
 * @property {(url:string) => boolean} isAllowedImageUrl 判断图片地址是否属于本站允许的图床
 *
 * 统一规范化数据（各适配器 detail / chapter / resolve 必须遵守）：
 * @typedef {Object} ResolvedTarget
 * @property {'comic'|'chapter'|'rank'|'list'} type
 * @property {number|string} [id]
 * @property {string} url
 * @property {string} [q]
 *
 * @typedef {Object} ChapterSummary
 * @property {number|string} id
 * @property {string} title
 * @property {string} group
 * @property {boolean} available
 * @property {boolean} [missing]
 *
 * @typedef {Object} ComicDetail
 * @property {number|string} id
 * @property {string} title
 * @property {string} author
 * @property {string[]} authors
 * @property {string} cover
 * @property {string} url
 * @property {string} status
 * @property {string} description
 * @property {string[]} tags
 * @property {Array<{name:string, chapters:ChapterSummary[]}>} chapterGroups
 * @property {ChapterSummary[]} chapters
 *
 * @typedef {Object} ChapterImage
 * @property {number} index
 * @property {string} url
 * @property {string} ext
 * @property {number} width
 * @property {number} height
 *
 * @typedef {Object} ChapterDetail
 * @property {number|string} chapterId
 * @property {string} chapterUrl
 * @property {string} chapterTitle
 * @property {number|string|null} comicId
 * @property {string} comicTitle
 * @property {ChapterImage[]} images
 * @property {number} pageCount
 */

const REQUIRED_METHODS = ['matches', 'resolve', 'rank', 'list', 'detail', 'chapter', 'imageRequest', 'isAllowedImageUrl'];
const CAPABILITIES = ['rank', 'list', 'search'];

function hostMatches(hostname, suffixes) {
  const host = String(hostname || '').toLowerCase();
  return (suffixes || []).some((suffix) => {
    const s = String(suffix || '').toLowerCase().replace(/^\.+/, '');
    return !!s && (host === s || host.endsWith('.' + s));
  });
}

function isHttpUrl(value) {
  try {
    const u = new URL(String(value || ''));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (e) {
    return false;
  }
}

function looksLikeUrl(value) {
  const s = String(value || '').trim();
  if (!s) return false;
  return /^https?:\/\//i.test(s) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/|$)/i.test(s);
}

function validateAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new Error('站点适配器必须为对象');
  for (const key of ['id', 'name', 'baseUrl']) {
    if (typeof adapter[key] !== 'string' || !adapter[key].trim()) throw new Error(`站点适配器缺少字段：${key}`);
  }
  if (!isHttpUrl(adapter.baseUrl)) throw new Error(`站点适配器 baseUrl 无效：${adapter.baseUrl}`);
  for (const key of ['domains', 'imageHosts']) {
    const list = adapter[key];
    const allowEmpty = !!adapter.generic;
    if (!Array.isArray(list) || (!allowEmpty && !list.length) || list.some((d) => typeof d !== 'string' || !d.trim())) {
      throw new Error(`站点适配器字段 ${key} 必须是非空字符串数组`);
    }
  }
  if (!adapter.capabilities || typeof adapter.capabilities !== 'object') throw new Error('站点适配器缺少 capabilities');
  for (const key of CAPABILITIES) {
    if (typeof adapter.capabilities[key] !== 'boolean') throw new Error(`站点适配器 capabilities.${key} 必须为布尔值`);
  }
  for (const method of REQUIRED_METHODS) {
    if (typeof adapter[method] !== 'function') throw new Error(`站点适配器缺少方法：${method}`);
  }
  return adapter;
}

module.exports = { hostMatches, isHttpUrl, looksLikeUrl, validateAdapter, REQUIRED_METHODS, CAPABILITIES };
