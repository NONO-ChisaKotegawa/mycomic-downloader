'use strict';
const { validateAdapter, hostMatches } = require('./contract');
const { createMyComicAdapter } = require('./mycomic');
const { createWmh1234Adapter } = require('./wmh1234');
const { createDogemangaAdapter } = require('./dogemanga');
const { createCopy4000Adapter } = require('./copy4000');
const { createGenericAdapter } = require('./generic');
const { createJmComicAdapter } = require('./jmcomic');

class SourceRegistry {
  constructor() {
    this._adapters = [];
    this._fallback = null;
  }

  register(adapter, opts = {}) {
    validateAdapter(adapter);
    if (opts.fallback || adapter.generic) {
      if (this._fallback) throw new Error('通用解析适配器只能注册一个');
      this._fallback = adapter;
      return adapter;
    }
    if (this._adapters.some((a) => a.id === adapter.id)) {
      throw new Error(`站点适配器 id 重复：${adapter.id}`);
    }
    this._adapters.push(adapter);
    return adapter;
  }

  hasFallback() { return !!this._fallback; }

  list() {
    return this._adapters.slice();
  }

  default() {
    if (!this._adapters.length) throw new Error('尚未注册任何站点适配器');
    return this._adapters[0];
  }

  get(id) {
    if (!id) return this.default();
    const sid = String(id);
    if ((sid === 'generic' || sid.startsWith('generic:')) && this._fallback) return this._fallback;
    const adapter = this._adapters.find((a) => a.id === id);
    if (!adapter) throw new Error(`未知的站点来源：${id}`);
    return adapter;
  }

  findForInput(input, preferredId) {
    if (preferredId) return this.get(preferredId);
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    const specific = this._adapters.find((a) => a.matches(raw));
    if (specific) return specific;
    if (this._fallback && this._fallback.matches(raw)) return this._fallback;
    return null;
  }

  findByUrl(url) {
    return this.findForInput(url);
  }

  findByImageUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return null;
    const specific = this._adapters.find((a) => a.isAllowedImageUrl(raw));
    if (specific) return specific;
    if (this._fallback && this._fallback.isAllowedImageUrl(raw)) return this._fallback;
    return null;
  }

  findByComic(comic) {
    if (comic && comic.sourceId) {
      try { return this.get(comic.sourceId); } catch (e) { return this.default(); }
    }
    return (comic && comic.url && this.findByUrl(comic.url)) || this.default();
  }
}

function createDefaultRegistry(context = {}) {
  const registry = new SourceRegistry();
  registry.register(createMyComicAdapter(context));
  registry.register(createWmh1234Adapter(context));
  registry.register(createDogemangaAdapter(context));
  registry.register(createCopy4000Adapter(context));
  registry.register(createJmComicAdapter(context));
  if (context.generic !== false) registry.register(createGenericAdapter(context), { fallback: true });
  return registry;
}

module.exports = { SourceRegistry, createDefaultRegistry, hostMatches };
