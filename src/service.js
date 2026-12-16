'use strict';
const { createDefaultRegistry } = require('./sources');
const { looksLikeUrl } = require('./sources/contract');

const CAPABILITY_NAMES = { rank: '排行榜', list: '列表', search: '搜索' };

/**
 * 站点无关的抓取门面：输入路由到具体 SourceAdapter，并给结果补充 sourceId。
 * 默认只注册 mycomic；后续新增站点通过 registry.register(adapter) 接入。
 */
class ComicService {
  constructor(session, log, options = {}) {
    this.session = session;
    this.log = log || (() => {});
    this.registry = options.registry || createDefaultRegistry({ session, log: this.log, dataDir: options.dataDir, rules: options.rules });
  }

  get defaultSourceId() {
    return this.registry.default().id;
  }

  getSource(sourceId) {
    return this.registry.get(sourceId);
  }

  listSources() {
    return this.registry.list().map((s) => ({
      id: s.id,
      name: s.name,
      baseUrl: s.baseUrl,
      domains: s.domains.slice(),
      imageHosts: s.imageHosts.slice(),
      capabilities: { ...s.capabilities },
    }));
  }

  _ensureCapability(src, capability) {
    if (!src.capabilities || !src.capabilities[capability]) {
      throw new Error(`${src.name} 暂不支持${CAPABILITY_NAMES[capability] || capability}`);
    }
  }

  _sourceForOptions(opts = {}) {
    if (opts.sourceId) return this.registry.get(opts.sourceId);
    if (opts.url) {
      const found = this.registry.findByUrl(opts.url);
      if (found) return found;
    }
    return this.registry.default();
  }

  _sourceForTarget(target, opts = {}) {
    if (opts.sourceId) return this.registry.get(opts.sourceId);
    if (looksLikeUrl(target)) {
      const found = this.registry.findByUrl(String(target).trim());
      if (!found) throw new Error('目前尚未支援此网站的链接');
      return found;
    }
    return this.registry.default();
  }

  /**
   * 解析用户输入（URL / ID / 关键词）为统一目标。
   * @returns {{type:'comic'|'chapter'|'rank'|'list', id?:number, url:string, q?:string, sourceId:string}}
   */
  _enrich(src, result) {
    const sid = (result && result.sourceId) || src.id;
    const sname = (result && result.sourceName) || (String(sid).startsWith('generic:') ? String(sid).slice(8) : src.name);
    return { ...result, sourceId: sid, sourceName: sname };
  }

  /** 记住通用解析/嗅探遇到的图片域名，供图片白名单与 Referer 使用。 */
  rememberImageHosts(urls, pageUrl, refererOrigin) {
    const fallback = this.registry._fallback;
    if (fallback && typeof fallback.rememberImageHosts === 'function') fallback.rememberImageHosts(urls, pageUrl, refererOrigin);
  }

  /** 下载落盘前的图片后处理（如禁漫图片解扰）；无对应处理时原样返回。 */
  async decodeImage(buffer, image, context = {}) {
    let src = null;
    const sid = context && context.comic && context.comic.sourceId;
    if (sid) {
      try { src = this.registry.get(sid); } catch (e) { src = null; }
    }
    if (!src) src = this.registry.findByImageUrl((image && image.url) || '');
    if (src && typeof src.decodeImage === 'function') return src.decodeImage(buffer, image || {}, context);
    return buffer;
  }

  /** 规则包重新加载后清空通用解析的页面缓存。 */
  clearGenericCache() {
    const fallback = this.registry._fallback;
    if (fallback && typeof fallback.clearCache === 'function') fallback.clearCache();
  }

  resolve(input, options = {}) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) throw new Error('請輸入漫畫連結、作品 ID 或關鍵字');
    const src = this.registry.findForInput(raw, options.sourceId);
    if (src) return this._enrich(src, src.resolve(raw));
    if (looksLikeUrl(raw)) throw new Error('目前尚未支援此网站的链接');
    const fallback = this.registry.get(options.sourceId);
    return this._enrich(fallback, fallback.resolve(raw));
  }

  async rank(opts = {}) {
    const src = this._sourceForOptions(opts);
    if (!opts.url) this._ensureCapability(src, 'rank');
    return this._enrich(src, await src.rank(opts));
  }

  async list(opts = {}) {
    const src = this._sourceForOptions(opts);
    if (!opts.url) this._ensureCapability(src, opts.q ? 'search' : 'list');
    return this._enrich(src, await src.list(opts));
  }

  async detail(target, opts = {}) {
    const src = this._sourceForTarget(target, opts);
    return this._enrich(src, await src.detail(target));
  }

  async chapter(target, opts = {}) {
    const src = this._sourceForTarget(target, opts);
    return this._enrich(src, await src.chapter(target));
  }

  isAllowedImageUrl(url) {
    return !!this.registry.findByImageUrl(url);
  }

  async imageRequest(url, context = {}) {
    const src = this.registry.findByImageUrl(url);
    if (!src) throw new Error('不支持的圖片地址');
    return src.imageRequest(url, context);
  }
}

// 兼容旧引用名称（1.2.x 及以前使用 MyComicService）
const MyComicService = ComicService;

module.exports = { ComicService, MyComicService };
