'use strict';
const { validateAdapter, hostMatches } = require('./contract');
const { createMyComicAdapter } = require('./mycomic');
const { createWmh1234Adapter } = require('./wmh1234');
const { createDogemangaAdapter } = require('./dogemanga');
const { createCopy4000Adapter } = require('./copy4000');

class SourceRegistry {
  constructor() {
    this._adapters = [];
  }

  register(adapter) {
    validateAdapter(adapter);
    if (this._adapters.some((a) => a.id === adapter.id)) {
      throw new Error(`站点适配器 id 重复：${adapter.id}`);
    }
    this._adapters.push(adapter);
    return adapter;
  }

  list() {
    return this._adapters.slice();
  }

  default() {
    if (!this._adapters.length) throw new Error('尚未注册任何站点适配器');
    return this._adapters[0];
  }

  get(id) {
    if (!id) return this.default();
    const adapter = this._adapters.find((a) => a.id === id);
    if (!adapter) throw new Error(`未知的站点来源：${id}`);
    return adapter;
  }

  findForInput(input, preferredId) {
    if (preferredId) return this.get(preferredId);
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    return this._adapters.find((a) => a.matches(raw)) || null;
  }

  findByUrl(url) {
    return this.findForInput(url);
  }

  findByImageUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return null;
    return this._adapters.find((a) => a.isAllowedImageUrl(raw)) || null;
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
  return registry;
}

module.exports = { SourceRegistry, createDefaultRegistry, hostMatches };
