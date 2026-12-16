'use strict';
/**
 * 站点规则包仓库：加载内置（安装目录 rules/）、远程更新（用户目录 remote-pack.json）
 * 与用户导入（用户目录 *.json）的声明式规则，按优先级 user > remote > builtin 去重。
 */
const fs = require('fs');
const path = require('path');
const { validateRule, RULE_ORIGIN_ORDER } = require('./engine');
const { hostOf } = require('../sources/generic');

const DEFAULT_REMOTE_RULES_URL = 'https://raw.githubusercontent.com/NONO-ChisaKotegawa/mycomic-downloader/main/rules/remote-pack.json';

function errMsg(e) { return e && e.message ? String(e.message).split('\n')[0] : String(e); }

function packItems(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray(raw.rules)) return raw.rules;
  if (raw && typeof raw === 'object' && raw.id) return [raw];
  throw new Error('规则文件格式无效：应为单个规则、规则数组或 { rules: [...] }');
}

class RuleStore {
  constructor({ builtinDir = '', userDir = '', log = () => {} } = {}) {
    this.builtinDir = builtinDir;
    this.userDir = userDir;
    this.log = log;
    this.rules = [];
    this.errors = [];
    this.reload();
  }

  _readPackFile(file, origin, add) {
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { this.errors.push({ file, message: '读取或解析 JSON 失败：' + errMsg(e) }); return; }
    let items;
    try { items = packItems(raw); } catch (e) { this.errors.push({ file, message: errMsg(e) }); return; }
    for (const item of items) add(item, origin, file);
  }

  reload() {
    const byId = new Map();
    const errors = [];
    this.errors = errors;
    const add = (raw, origin, file) => {
      let rule;
      try { rule = validateRule(raw); }
      catch (e) { errors.push({ file, ruleId: raw && raw.id ? String(raw.id) : '', message: errMsg(e) }); return; }
      const id = rule.id;
      if (byId.has(id)) {
        const prev = byId.get(id);
        if (RULE_ORIGIN_ORDER[origin] > RULE_ORIGIN_ORDER[prev.origin]) {
          byId.set(id, { rule, origin, file });
        } else if (RULE_ORIGIN_ORDER[origin] === RULE_ORIGIN_ORDER[prev.origin]) {
          errors.push({ file, ruleId: id, message: '规则 id 重复，已忽略后一个' });
        }
        return;
      }
      byId.set(id, { rule, origin, file });
    };

    const listJson = (dir) => {
      try { return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json')).sort(); }
      catch (e) { return []; }
    };

    // 1) 内置规则（rules/*.json，不递归 templates/；remote-pack.json 是远程规则清单，仅由远程更新加载）
    for (const f of listJson(this.builtinDir)) {
      if (f.toLowerCase() === 'remote-pack.json') continue;
      this._readPackFile(path.join(this.builtinDir, f), 'builtin', add);
    }
    // 2) 远程更新的规则包
    const remoteFile = path.join(this.userDir, 'remote-pack.json');
    if (fs.existsSync(remoteFile)) this._readPackFile(remoteFile, 'remote', add);
    // 3) 用户导入的规则（用户目录下其余 *.json）
    for (const f of listJson(this.userDir)) {
      if (f.toLowerCase() === 'remote-pack.json') continue;
      this._readPackFile(path.join(this.userDir, f), 'user', add);
    }

    this.rules = Array.from(byId.values());
    return this.summary();
  }

  list() {
    return this.rules.map((it) => {
      const r = it.rule;
      return {
        id: r.id,
        name: r.name,
        version: r.version != null ? r.version : 1,
        domains: r.domains.slice(),
        imageHosts: (r.imageHosts || []).slice(),
        sections: [r.comic ? 'comic' : '', r.chapter ? 'chapter' : ''].filter(Boolean),
        origin: it.origin,
      };
    });
  }

  summary() {
    return {
      rules: this.list(),
      errors: this.errors.slice(),
      builtinDir: this.builtinDir,
      userDir: this.userDir,
    };
  }

  /** 返回按域名匹配的规则（域名越长越优先；同级 user > remote > builtin）。 */
  match(url) {
    const host = hostOf(url);
    if (!host) return [];
    const hits = [];
    for (const it of this.rules) {
      const domains = it.rule.domains.map((d) => String(d).toLowerCase());
      if (!domains.some((d) => host === d || host.endsWith('.' + d))) continue;
      let spec = 0;
      for (const d of domains) if (host === d || host.endsWith('.' + d)) spec = Math.max(spec, d.length);
      hits.push({ it, spec });
    }
    hits.sort((a, b) => (b.spec - a.spec) || (RULE_ORIGIN_ORDER[b.it.origin] - RULE_ORIGIN_ORDER[a.it.origin]));
    return hits.map((h) => h.it.rule);
  }

  _ensureUserDir() {
    if (!this.userDir) throw new Error('未配置用户规则目录');
    fs.mkdirSync(this.userDir, { recursive: true });
  }

  _userFileFor(id) {
    return path.join(this.userDir, `${id}.json`);
  }

  importPayload(raw, { fileName = '' } = {}) {
    let items;
    try { items = packItems(raw); } catch (e) { throw new Error(errMsg(e)); }
    const imported = [];
    const errors = [];
    this._ensureUserDir();
    for (const item of items) {
      try {
        const rule = validateRule(item);
        fs.writeFileSync(this._userFileFor(rule.id), JSON.stringify(rule, null, 2), 'utf8');
        imported.push({ id: rule.id, name: rule.name });
      } catch (e) {
        errors.push({ ruleId: item && item.id ? String(item.id) : '', message: errMsg(e) });
      }
    }
    if (!imported.length) {
      throw new Error('没有可导入的有效规则：' + (errors.map((e) => `${e.ruleId ? e.ruleId + '：' : ''}${e.message}`).join('；') || '未知错误'));
    }
    this.reload();
    this.log(`[規則] 已導入 ${imported.length} 條規則${fileName ? '（' + path.basename(fileName) + '）' : ''}`);
    const summary = this.summary();
    return { ...summary, imported, errors: [...errors, ...summary.errors] };
  }

  importFile(file) {
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { throw new Error('读取规则文件失败：' + errMsg(e)); }
    return this.importPayload(raw, { fileName: file });
  }

  removeUserRule(id) {
    const entry = this.rules.find((it) => it.rule.id === id);
    if (!entry) throw new Error('未找到规则：' + id);
    if (entry.origin !== 'user') throw new Error('只能删除用户导入的规则；内置与远程规则请通过更新管理');
    const file = entry.file;
    const resolved = path.resolve(file);
    const root = path.resolve(this.userDir);
    if (!resolved.startsWith(root + path.sep)) throw new Error('规则文件不在用户规则目录内，已拒绝删除');
    fs.unlinkSync(resolved);
    this.reload();
    this.log(`[規則] 已刪除用戶規則 ${id}`);
    return this.summary();
  }

  async updateRemote({ url = DEFAULT_REMOTE_RULES_URL, proxy = '' } = {}) {
    const target = String(url || '').trim() || DEFAULT_REMOTE_RULES_URL;
    if (!/^https?:\/\//i.test(target)) throw new Error('远程规则地址必须为 http/https 链接');
    const { httpGetBuffer } = require('../downloader');
    const r = await httpGetBuffer(target, {
      proxy,
      headers: { Accept: 'application/json,text/plain,*/*', 'User-Agent': 'MyComic-Downloader rules-updater' },
      timeoutMs: 20000,
    });
    let raw;
    try { raw = JSON.parse(r.buffer.toString('utf8')); }
    catch (e) { throw new Error('远程规则不是有效的 JSON'); }
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rules)) throw new Error('远程规则包格式无效：缺少 rules 数组');
    const valid = [];
    const errors = [];
    const seen = new Set();
    for (const item of raw.rules) {
      try {
        const rule = validateRule(item);
        if (seen.has(rule.id)) { errors.push({ ruleId: rule.id, message: '规则 id 重复，已忽略' }); continue; }
        seen.add(rule.id);
        valid.push(rule);
      } catch (e) {
        errors.push({ ruleId: item && item.id ? String(item.id) : '', message: errMsg(e) });
      }
    }
    this._ensureUserDir();
    const pack = {
      name: raw.name || 'remote-rules',
      version: raw.version != null ? raw.version : 1,
      updatedAt: raw.updatedAt || '',
      sourceUrl: target,
      fetchedAt: new Date().toISOString(),
      rules: valid,
    };
    const file = path.join(this.userDir, 'remote-pack.json');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(pack, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    this.reload();
    this.log(`[規則] 遠端規則更新完成：${valid.length} 條有效${errors.length ? '，' + errors.length + ' 條無效' : ''}`);
    const summary = this.summary();
    return {
      ...summary,
      source: target,
      fetchedAt: pack.fetchedAt,
      total: raw.rules.length,
      valid: valid.length,
      errors: [...errors, ...summary.errors],
    };
  }
}

module.exports = { RuleStore, DEFAULT_REMOTE_RULES_URL };
