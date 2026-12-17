(function () {
  'use strict';
  const api = window.api;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const baseName = (p) => String(p || '').split(/[\\/]/).pop();
  const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : n >= 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B';

  const state = {
    config: null,
    detail: null,
    groups: [],
    chapterMap: new Map(),
    checked: new Set(),
    orderMode: 'asc',
    manualOrder: [],
    chapterStatus: new Map(),
    book: null,
    bookDir: '',
    downloading: false,
    exporting: false,
    dlCtx: { total: 0, index: 0, done: 0, pages: 0 },
    search: { q: '', page: 1, maxPage: 1, url: null },
    logLines: [],
    sourceId: '',
    rankSourceId: '',
    manager: { active: null, history: [], library: [], libraryDir: '', loaded: false },
    managerExportBook: null,
    expTarget: 'detail',
    cancelRequested: false,
    mgrTimer: null,
    mgrRefreshFull: false,
    sniff: { open: false, busy: false, pageUrl: '', title: '', capturedCount: 0 },
    rules: null,
    view: 'rank',
    rankUrl: '',
    rankPeriod: 'all',
    pins: [],
  };

  let toastTimer = null;
  function toast(msg, type = '', ms = 2800) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast ' + type; }, ms);
  }

  /* ---------------- views ---------------- */
  function switchView(name) {
    state.view = name;
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'settings') { $('#appLog').scrollTop = $('#appLog').scrollHeight; loadRules().catch(() => {}); }
    updatePinUI();
  }
  function showDetailView() {
    state.view = 'detail';
    $$('.nav-btn').forEach((b) => b.classList.remove('active'));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-detail'));
    updatePinUI();
  }

  /* ---------------- app log ---------------- */
  function appendAppLog(msg) {
    const t = new Date().toTimeString().slice(0, 8);
    state.logLines.push(`[${t}] ${msg}`);
    if (state.logLines.length > 400) state.logLines.splice(0, state.logLines.length - 400);
    const el = $('#appLog');
    if (el) { el.textContent = state.logLines.join('\n'); el.scrollTop = el.scrollHeight; }
  }
  function setSideBrowser(text) { const el = $('#sideBrowser'); if (el) el.innerHTML = '浏览器：<b>' + esc(text) + '</b>'; }

  /* ---------------- rank ---------------- */
  async function loadRank(url) {
    switchView('rank');
    state.rankUrl = url || '';
    state.rankPeriod = url ? '' : ($('#rankPeriod') ? $('#rankPeriod').value : 'all');
    updatePinUI();
    const body = $('#rankBody');
    body.innerHTML = '<tr><td colspan="6" class="empty">正在加载排行榜…</td></tr>';
    try {
      const data = await api.rank(url ? { url } : { period: $('#rankPeriod').value });
      state.rankSourceId = data.sourceId || '';
      setSideBrowser('已连接');
      renderRank(data.items || []);
    } catch (e) {
      body.innerHTML = `<tr><td colspan="6" class="empty">加载失败：${esc(e.message)}</td></tr>`;
      setSideBrowser('未连接');
      toast(e.message, 'err', 4500);
    }
  }
  function renderRank(items) {
    const body = $('#rankBody');
    if (!items.length) { body.innerHTML = '<tr><td colspan="6" class="empty">暂无数据</td></tr>'; return; }
    body.innerHTML = items.map((r) => `
      <tr>
        <td><span class="rank-no ${r.rank <= 3 ? 'top' : ''}">${r.rank}</span></td>
        <td><a class="link-title" data-comic="${r.id}">${esc(r.title)}</a></td>
        <td>${esc(r.author || '—')}</td>
        <td>${esc(r.latest || '—')}</td>
        <td>${esc(r.updatedAt || '—')}</td>
        <td>${r.rating != null ? Number(r.rating).toFixed(1) : '—'}</td>
      </tr>`).join('');
  }

  /* ---------------- search / list ---------------- */
  async function doSearch(page = 1, url = null) {
    switchView('search');
    const q = $('#searchInput').value.trim();
    const grid = $('#searchGrid');
    grid.innerHTML = '<div class="muted">正在加载…</div>';
    $('#searchPager').style.display = 'none';
    try {
      const data = url ? await api.list({ url }) : await api.list({ q, page });
      const items = data.items || [];
      state.search = { q, page, maxPage: data.maxPage || 1, url, items, sourceId: data.sourceId || '' };
      updatePinUI();
      $('#searchTitle').textContent = q ? `搜索「${q}」` : (url ? '链接列表结果' : '漫画列表');
      renderCards(items);
      if (!url && (data.maxPage || 1) > 1 && items.length) {
        $('#searchPager').style.display = 'flex';
        $('#pageInfo').textContent = `第 ${page} / ${data.maxPage} 页`;
        $('#pagePrev').disabled = page <= 1;
        $('#pageNext').disabled = page >= data.maxPage;
      }
    } catch (e) {
      grid.innerHTML = '';
      toast(e.message, 'err', 4500);
    }
  }
  function renderCards(items) {
    const grid = $('#searchGrid');
    if (!items.length) { grid.innerHTML = '<div class="muted">没有找到漫画</div>'; return; }
    grid.innerHTML = items.map((c) => `
      <div class="comic-card" data-comic="${c.id}">
        <div class="thumb">${c.cover ? `<img data-cover="${esc(c.cover)}" alt="${esc(c.title)}">` : '<span class="ph">📖</span>'}</div>
        <div class="cbody">
          <div class="ctitle" title="${esc(c.title)}">${esc(c.title)}</div>
          <div class="clatest">${esc(c.latest || '')}</div>
        </div>
      </div>`).join('');
    loadCovers(grid);
  }
  async function loadCovers(root) {
    const imgs = $$('img[data-cover]', root);
    let i = 0;
    const worker = async () => {
      while (i < imgs.length) {
        const img = imgs[i++];
        const url = img.dataset.cover;
        try {
          const dataUrl = await api.fetchImage(url);
          img.src = dataUrl;
          img.removeAttribute('data-cover');
        } catch (e) { img.replaceWith(Object.assign(document.createElement('span'), { className: 'ph', textContent: '📖' })); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }

  /* ---------------- top resolve ---------------- */
  async function resolveInput() {
    const raw = $('#urlInput').value.trim();
    if (!raw) { toast('请输入链接、作品 ID 或关键词', 'err'); return; }
    const btn = $('#resolveBtn');
    btn.disabled = true; btn.textContent = '解析中…';
    try {
      const t = await api.resolveTarget(raw);
      if (t.type === 'auto') {
        toast('使用通用解析：' + (t.sourceName || t.sourceId || ''), 'ok');
        await openComic(t.id, { sourceId: t.sourceId });
      } else if (t.type === 'comic') {
        await openComic(t.id, { sourceId: t.sourceId });
      } else if (t.type === 'chapter') {
        const c = await api.chapterInfo(t.id, t.sourceId);
        await openComic(c.comicId, { focusChapterId: String(c.chapterId || t.id), chapterTitle: c.chapterTitle, sourceId: c.sourceId || t.sourceId });
        toast(`已定位章节：${c.comicTitle} · ${c.chapterTitle}`, 'ok');
      } else if (t.type === 'rank') {
        await loadRank(t.url);
      } else if (t.type === 'list') {
        if (t.q) $('#searchInput').value = t.q;
        switchView('search');
        await doSearch(1, t.url);
      }
      setSideBrowser('已连接');
    } catch (e) {
      toast(e.message, 'err', 5000);
    } finally {
      btn.disabled = false; btn.textContent = '解析';
    }
  }

  /* ---------------- pinned pages (sidebar) ---------------- */
  const PIN_KEY = 'mc.pinnedPages';
  function loadPins() {
    try {
      const arr = JSON.parse(localStorage.getItem(PIN_KEY) || '[]');
      state.pins = Array.isArray(arr) ? arr.filter((p) => p && p.key && p.type && p.title) : [];
    } catch (e) { state.pins = []; }
  }
  function savePins() {
    try { localStorage.setItem(PIN_KEY, JSON.stringify(state.pins)); } catch (e) { /* ignore */ }
  }
  function currentPagePin() {
    if (state.view === 'detail' && state.detail) {
      const d = state.detail;
      const sid = d.sourceId || state.sourceId || '';
      return { key: `comic:${sid}:${d.id}`, type: 'comic', id: String(d.id), sourceId: sid, title: d.title || String(d.id) };
    }
    if (state.view === 'rank') {
      const period = state.rankPeriod || ($('#rankPeriod') ? $('#rankPeriod').value : 'all');
      const labels = { week: '周榜', month: '月榜', all: '总榜' };
      const url = state.rankUrl || '';
      return { key: 'rank:' + (url || period), type: 'rank', url, period, title: '排行榜 · ' + (url ? '链接' : (labels[period] || '总榜')) };
    }
    if (state.view === 'search' && (state.search.q || state.search.url)) {
      if (state.search.url) return { key: 'list:' + state.search.url, type: 'list', url: state.search.url, title: '列表结果' };
      return { key: 'search:' + state.search.q, type: 'search', q: state.search.q, title: '搜索：' + state.search.q };
    }
    return null;
  }
  function updatePinUI() {
    const cur = currentPagePin();
    const btn = $('#pinBtn');
    if (btn) {
      const pinned = !!(cur && state.pins.some((p) => p.key === cur.key));
      btn.disabled = !cur;
      btn.textContent = pinned ? '📌 已固定' : '📌 固定页面';
      btn.classList.toggle('pinned', pinned);
      btn.title = cur ? (pinned ? '点击取消固定当前页面' : '把当前页面固定到左侧列表') : '当前页面不可固定（解析出页面后可用）';
    }
    renderPins();
  }
  function renderPins() {
    const list = $('#pinList');
    if (!list) return;
    if (!state.pins.length) {
      list.innerHTML = '<div class="pin-empty">解析出页面后点击「📌 固定页面」，即可把页面固定在这里，点击可重新打开。</div>';
      return;
    }
    const cur = currentPagePin();
    list.innerHTML = state.pins.map((p) => {
      const active = cur && cur.key === p.key ? ' active' : '';
      const tip = p.type === 'comic' ? '作品：' + p.title : (p.type === 'rank' ? '排行：' + p.title : '列表：' + p.title);
      return `<div class="pin-item${active}" data-pin="${esc(p.key)}"><button class="pin-open" data-pin-open="${esc(p.key)}" title="${esc(tip)}">📌 ${esc(p.title)}</button><button class="pin-del" data-pin-del="${esc(p.key)}" title="取消固定">✕</button></div>`;
    }).join('');
  }
  function togglePin() {
    const cur = currentPagePin();
    if (!cur) { toast('当前页面不可固定，请先解析出漫画或列表页面', 'err'); return; }
    const i = state.pins.findIndex((p) => p.key === cur.key);
    if (i >= 0) {
      state.pins.splice(i, 1);
      savePins();
      updatePinUI();
      toast('已取消固定', 'ok');
      return;
    }
    state.pins.unshift({ ...cur, pinnedAt: Date.now() });
    if (state.pins.length > 30) state.pins.length = 30;
    savePins();
    updatePinUI();
    toast('已固定：' + cur.title, 'ok');
  }
  async function openPinned(key) {
    const p = state.pins.find((x) => x.key === key);
    if (!p) return;
    try {
      if (p.type === 'comic') {
        await openComic(p.id, { sourceId: p.sourceId });
      } else if (p.type === 'rank') {
        if (p.period && $('#rankPeriod')) $('#rankPeriod').value = p.period;
        await loadRank(p.url || '');
      } else if (p.type === 'search') {
        if ($('#searchInput')) $('#searchInput').value = p.q || '';
        await doSearch(1);
      } else if (p.type === 'list') {
        await doSearch(1, p.url);
      }
      updatePinUI();
    } catch (e) {
      toast(e.message, 'err', 4500);
    }
  }

  /* ---------------- detail ---------------- */
  function ascFlatIds() {
    return state.groups.flatMap((g) => g.chapters.slice().reverse().map((c) => c.id));
  }
  function getDisplayGroups() {
    if (state.orderMode === 'asc') return state.groups.map((g) => ({ name: g.name, chapters: g.chapters.slice().reverse() }));
    if (state.orderMode === 'desc') return state.groups.map((g) => ({ name: g.name, chapters: g.chapters.slice() }));
    return [{ name: '', chapters: state.manualOrder.map((id) => state.chapterMap.get(id)).filter(Boolean) }];
  }
  function displayFlat() {
    return getDisplayGroups().flatMap((g) => g.chapters);
  }
  function orderedSelected() {
    return displayFlat().filter((c) => c.available && state.checked.has(c.id));
  }
  function canonicalOrderMap() {
    const map = new Map();
    let n = 0;
    for (const g of state.groups) {
      for (const c of (g.chapters || []).slice().reverse()) {
        const key = String(c.id);
        if (!map.has(key)) map.set(key, ++n);
      }
    }
    for (const c of state.chapterMap.values()) {
      const key = String(c.id);
      if (!map.has(key)) map.set(key, ++n);
    }
    return map;
  }
  function comicPayload(d) {
    return {
      id: d.id, title: d.title, author: d.author, authors: d.authors, tags: d.tags, region: d.region,
      status: d.status, year: d.year, description: d.description, cover: d.cover, url: d.url,
      sourceId: d.sourceId || state.sourceId || '', sourceName: d.sourceName || '',
      updatedAt: d.updatedAt, rating: d.rating,
    };
  }

  async function openComic(id, opts = {}) {
    state.detail = null;
    showDetailView();
    $('#detailLoading').style.display = 'inline';
    $('#detailLoading').textContent = '正在解析作品信息，请稍候…';
    $('#detailBody').style.display = 'none';
    try {
      const detail = await api.comicDetail(id, opts.sourceId || state.sourceId || undefined);
      setSideBrowser('已连接');
      state.detail = detail;
      state.sourceId = detail.sourceId || opts.sourceId || 'mycomic';
      state.chapterMap = new Map();
      state.groups = (detail.chapterGroups && detail.chapterGroups.length ? detail.chapterGroups : [{ name: '章节', chapters: detail.chapters || [] }])
        .map((g) => ({ name: g.name, chapters: g.chapters.map((c) => ({ ...c, id: String(c.id), group: c.group || g.name })) }));
      for (const g of state.groups) for (const c of g.chapters) state.chapterMap.set(c.id, c);
      state.checked = new Set();
      for (const c of state.chapterMap.values()) if (c.available) state.checked.add(c.id);
      state.orderMode = 'asc';
      state.manualOrder = ascFlatIds();
      state.chapterStatus = new Map();
      state.book = null; state.bookDir = '';
      $('#orderMode').value = 'asc';
      $('#dlDir').value = state.config.downloadDir || '';
      $('#expDir').value = state.config.exportDir || state.config.downloadDir || '';
      $('#chapterDirTpl').value = state.config.chapterDirTpl;
      $('#imageNameTpl').value = state.config.imageNameTpl;
      $('#concurrency').value = String(state.config.concurrency || 4);
      $('#expProgressBox').style.display = 'none';
      $('#expResults').innerHTML = '';
      $('#expLogBox').innerHTML = '';
      $('#dlLog').innerHTML = '';
      $('#dlProgressBox').style.display = 'none';
      renderDetail();
      updatePinUI();
      $('#detailLoading').style.display = 'none';
      $('#detailBody').style.display = 'block';
      $('#chapterList').scrollTop = 0;
      await refreshBookStatus();
      if (opts.focusChapterId != null) focusChapter(opts.focusChapterId);
    } catch (e) {
      $('#detailLoading').textContent = '解析失败：' + e.message;
      toast(e.message, 'err', 5000);
    }
  }

  function renderDetail() {
    const d = state.detail;
    if (!d) return;
    const cover = $('#comicCover');
    cover.removeAttribute('src');
    if (d.cover) api.fetchImage(d.cover).then((u) => { cover.src = u; }).catch(() => {});
    $('#comicTitle').textContent = d.title;
    const stCls = /完/.test(d.status || '') ? 'done' : '';
    $('#comicMeta').innerHTML = [
      d.status ? `<span class="badge ${stCls}">${esc(d.status)}</span>` : '',
      d.author ? `作者：${esc(d.author)}` : '',
      d.region ? `地区：${esc(d.region)}` : '',
      d.year ? `年份：${d.year}` : '',
      d.updatedAt ? `更新：${esc(d.updatedAt)}` : '',
      d.rating != null ? `评分：${Number(d.rating).toFixed(1)}` : '',
    ].filter(Boolean).map((x) => `<span>${x}</span>`).join('');
    $('#comicTags').innerHTML = (d.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    $('#comicDesc').textContent = d.description || '';
    const longDesc = (d.description || '').length > 180;
    $('#comicDesc').classList.toggle('collapsed', longDesc);
    $('#descToggle').style.display = longDesc ? '' : 'none';
    $('#descToggle').textContent = '展开简介 ▾';
    const avail = [...state.chapterMap.values()].filter((c) => c.available).length;
    $('#comicExtra').textContent = `共 ${state.chapterMap.size} 章，其中可下载 ${avail} 章 · 作品 ID ${d.id} · 来源 ${d.url || ''}`;
    renderChapters();
    updateSelCount();
    updatePreview();
  }

  function renderChapters() {
    const container = $('#chapterList');
    if (!container) return;
    const groups = getDisplayGroups();
    let html = '';
    let idx = 0;
    const manual = state.orderMode === 'manual';
    for (const g of groups) {
      if (g.name) html += `<div class="group-head">${esc(g.name)}（${g.chapters.length}）</div>`;
      for (const ch of g.chapters) {
        idx++;
        const checked = state.checked.has(ch.id);
        const st = state.chapterStatus.get(String(ch.id));
        const cls = ['chapter-row', checked ? 'checked' : '', ch.available ? '' : 'unavailable'].join(' ');
        html += `<div class="${cls}" data-ch="${ch.id}" ${manual ? 'draggable="true"' : ''}>
          <input type="checkbox" data-check="${ch.id}" ${checked ? 'checked' : ''} ${ch.available ? '' : 'disabled'}>
          <span class="ch-idx">${idx}</span>
          <span class="ch-name" title="${esc(ch.title)}">${esc(ch.title)}</span>
          ${manual && ch.group ? `<span class="ch-group-tag">${esc(ch.group)}</span>` : ''}
          ${ch.missing ? '<span class="ch-missing">站点暂缺</span>' : ''}
          ${manual ? `<span class="drag-handle" title="拖拽排序">⋮⋮</span><span class="move-btns"><button data-move="-1" title="上移">▲</button><button data-move="1" title="下移">▼</button></span>` : ''}
          <span class="ch-status ${st ? st.cls : ''}" data-status="${ch.id}">${st ? esc(st.text) : ''}</span>
        </div>`;
      }
    }
    container.innerHTML = html;
  }

  function setStatus(id, cls, text) {
    id = String(id);
    state.chapterStatus.set(id, { cls, text });
    const cell = $(`[data-status="${id}"]`);
    if (cell) { cell.className = 'ch-status ' + cls; cell.textContent = text; }
  }
  function updateSelCount() {
    const avail = [...state.chapterMap.values()].filter((c) => c.available).length;
    $('#selCount').textContent = `已选 ${state.checked.size} / 可下载 ${avail} 章`;
  }
  function toggleChapter(id, force) {
    id = String(id);
    const ch = state.chapterMap.get(id);
    if (!ch || !ch.available) return;
    const on = force != null ? force : !state.checked.has(id);
    if (on) state.checked.add(id); else state.checked.delete(id);
    const row = $(`.chapter-row[data-ch="${id}"]`);
    if (row) {
      row.classList.toggle('checked', on);
      const cb = $('input[data-check]', row);
      if (cb) cb.checked = on;
    }
    updateSelCount();
    updatePreview();
  }
  function focusChapter(id) {
    const ch = state.chapterMap.get(String(id));
    if (!ch) return;
    if (!ch.available) { toast('该章节在站点标记为暂缺，无法下载', 'err'); return; }
    state.checked = new Set([String(id)]);
    state.orderMode = 'desc';
    $('#orderMode').value = 'desc';
    renderChapters();
    updateSelCount();
    updatePreview();
    const row = $(`.chapter-row[data-ch="${id}"]`);
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('highlight'); }
  }

  /* ---------------- template preview ---------------- */
  let previewTimer = null;
  let previewSeq = 0;
  function updatePreview() {
    if (!state.detail) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const el = $('#pathPreview');
      if (!el) return;
      const seq = ++previewSeq;
      const selected = orderedSelected();
      const ch = selected[0] || displayFlat().find((c) => c.available) || { id: 0, title: '第001话', group: '' };
      const chWithOrder = { ...ch, comicOrder: canonicalOrderMap().get(String(ch.id)) || 0 };
      try {
        const r = await api.previewPaths({
          downloadDir: $('#dlDir').value.trim() || state.config.downloadDir || '',
          chapterDirTpl: $('#chapterDirTpl').value.trim() || '{comic}/{chapterIndex:3} - {chapter}',
          imageNameTpl: $('#imageNameTpl').value.trim() || '{pageIndex:3}',
          comic: state.detail,
          chapter: chWithOrder,
          ext: 'jpg',
        });
        if (seq === previewSeq) el.textContent = r.fullPath;
      } catch (e) {
        if (seq === previewSeq) el.textContent = '(模板无效)';
      }
    }, 80);
  }

  /* ---------------- download ---------------- */
  function dlLog(text, cls) {
    const el = $('#dlLog');
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }
  function dlProgress(pct, text) {
    $('#dlBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('#dlPct').textContent = text || (Math.round(pct) + '%');
  }
  function setDownloadUI(on) {
    state.downloading = on;
    $('#downloadBtn').disabled = on;
    $('#downloadBtn').textContent = on ? '下载中…' : '下载选中章节';
    $('#cancelBtn').style.display = on ? '' : 'none';
    $('#dlProgressBox').style.display = 'flex';
    updateNavBadge();
    updateExportBtn();
  }
  function updateExportBtn() {
    $('#exportBtn').disabled = !(state.book && state.book.exists) || state.downloading || state.exporting;
  }

  async function requestCancel(btn) {
    if (state.cancelRequested) return;
    state.cancelRequested = true;
    if (btn) { btn.disabled = true; btn.textContent = '正在取消…'; }
    try {
      await api.downloadCancel();
      toast('已请求取消，等待当前页面完成…', 'warn');
      scheduleManagerRefresh(false);
      if (btn && btn.id === 'cancelBtn') dlLog('已请求取消，等待当前页面完成…', 'warn');
    } catch (e) {
      toast(e.message, 'err');
      state.cancelRequested = false;
      if (btn) btn.disabled = false;
    }
    setTimeout(() => {
      if (btn && btn.isConnected) { btn.disabled = false; if (btn.id === 'cancelBtn') btn.textContent = '取消'; }
    }, 1500);
  }

  async function startDownload() {
    if (state.downloading) return;
    const ordered = orderedSelected();
    if (!ordered.length) { toast('请先勾选要下载的章节', 'err'); return; }
    const downloadDir = $('#dlDir').value.trim();
    const chapterDirTpl = $('#chapterDirTpl').value.trim();
    const imageNameTpl = $('#imageNameTpl').value.trim();
    const concurrency = Number($('#concurrency').value) || 4;
    if (!downloadDir) { toast('请设置下载目录', 'err'); return; }
    if (!chapterDirTpl || !imageNameTpl) { toast('章节目录模板与图片名模板不能为空', 'err'); return; }
    try {
      await api.setConfig({ downloadDir, chapterDirTpl, imageNameTpl, concurrency, exportDir: $('#expDir').value.trim() });
      state.config = await api.getConfig();
    } catch (e) { /* ignore config save failure */ }

    state.chapterStatus = new Map();
    state.cancelRequested = false;
    renderChapters();
    $('#dlLog').innerHTML = '';
    dlLog(`开始下载 ${ordered.length} 章（顺序即列表当前顺序）`);
    dlProgress(0, '0%');
    setDownloadUI(true);
    state.dlCtx = { total: ordered.length, index: 0, pages: 0 };
    const comic = comicPayload(state.detail);
    const allOrder = canonicalOrderMap();
    try {
      const res = await api.downloadStart({
        comic,
        chapters: ordered.map((c) => ({ id: c.id, title: c.title, group: c.group || '', comicOrder: allOrder.get(String(c.id)) || 0 })),
        options: { downloadDir, chapterDirTpl, imageNameTpl, concurrency },
      });
      setDownloadUI(false);
      state.cancelRequested = false;
      dlProgress(100, '100%');
      dlLog(`完成：成功 ${res.done} 章，失败 ${res.failed} 章，共下载 ${res.pages} 页`
        + (res.skippedFiles ? `（跳过已存在 ${res.skippedFiles} 页）` : '') + (res.cancelled ? '，任务已取消' : ''),
        res.failed ? 'warn' : 'ok');
      for (const er of res.errors || []) dlLog(`失败：${er.title} — ${er.message}`, 'err');
      await refreshBookStatus();
      if (isManagerView()) await refreshManager(true);
      toast(res.failed ? `下载完成，${res.failed} 章失败` : '下载完成', res.failed ? 'err' : 'ok');
    } catch (e) {
      setDownloadUI(false);
      state.cancelRequested = false;
      if (isManagerView()) await refreshManager(true);
      dlLog('下载中断：' + e.message, 'err');
      toast(e.message, 'err', 5000);
      await refreshBookStatus();
    }
  }

  function onDownloadEvent(evt) {
    if (!evt) return;
    const ctx = state.dlCtx;
    switch (evt.type) {
      case 'start':
        ctx.total = evt.total || ctx.total;
        break;
      case 'chapter-start':
        setStatus(evt.chapterId, 'downloading', '下载中 0/?');
        dlLog(`▶ ${evt.index}/${evt.total} ${evt.title}`);
        ctx.index = evt.index;
        break;
      case 'page': {
        setStatus(evt.chapterId, 'downloading', `下载中 ${evt.done}/${evt.total}`);
        const pct = ctx.total ? ((Math.max(1, evt.index) - 1 + evt.done / Math.max(1, evt.total)) / ctx.total) * 100 : 0;
        dlProgress(pct, Math.round(pct) + '%');
        break;
      }
      case 'page-error':
        dlLog(`  ! 第 ${evt.page} 页失败：${evt.message}`, 'warn');
        break;
      case 'retry-pass':
        setStatus(evt.chapterId, 'downloading', `补页重试 0/${evt.count}`);
        dlLog(`  ↻ ${evt.title} 有 ${evt.count} 页失败，稍候逐页重试…`, 'warn');
        break;
      case 'page-recovered': {
        const cur = state.chapterStatus.get(evt.chapterId);
        const m = cur && cur.text.match(/(\d+)\/(\d+)/);
        setStatus(evt.chapterId, 'downloading', m ? `补页重试 ${m[1]}/${m[2]}` : '补页成功');
        dlLog(`  ✓ 第 ${evt.page} 页重试成功`, 'ok');
        break;
      }
      case 'chapter-done': {
        const miss = (evt.missingPages || []).length;
        setStatus(evt.chapterId, miss ? 'warn' : 'done', miss ? `完成 ${evt.pages}/${evt.expected} 页（缺 ${miss} 页）` : `完成 ${evt.pages} 页`);
        dlLog(`✓ ${evt.title}：${evt.pages}/${evt.expected} 页` + (miss ? `，站点缺页 ${evt.missingPages.join(', ')}` : ''), miss ? 'warn' : 'ok');
        break;
      }
      case 'chapter-error':
        setStatus(evt.chapterId, 'error', '失败');
        dlLog(`✗ ${evt.title}：${evt.message}`, 'err');
        break;
      default:
        break;
    }
    if (evt.type === 'finished') {
      state.cancelRequested = false;
      scheduleManagerRefresh(true);
    } else if (['start', 'chapter-start', 'page', 'chapter-done', 'chapter-error', 'retry-pass', 'page-recovered'].includes(evt.type)) {
      scheduleManagerRefresh(false);
    }
  }

  /* ---------------- download manager ---------------- */
  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function isManagerView() {
    const el = $('#view-manager');
    return !!(el && el.classList.contains('active'));
  }
  function updateNavBadge() {
    const badge = $('#navMgrBadge');
    if (badge) badge.style.display = state.downloading ? '' : 'none';
  }
  const TASK_STATUS = {
    running: ['下载中', 'downloading'],
    completed: ['已完成', 'done'],
    partial: ['部分失败', 'warn'],
    failed: ['失败', 'error'],
    cancelled: ['已取消', 'muted'],
  };

  async function refreshManager(full = false, light = false) {
    try {
      const t = await api.tasksList();
      state.manager.active = t.active || null;
      state.manager.history = t.history || [];
      if (light) {
        if (t.active) { renderManagerActive(); return; }
        full = true;
        light = false;
      }
      if (full || !state.manager.loaded) {
        const lib = await api.scanLibrary();
        state.manager.library = lib.books || [];
        state.manager.libraryDir = lib.downloadDir || '';
        state.manager.loaded = true;
        try { state.config = await api.getConfig(); } catch (e) { /* ignore */ }
        updateExportBtn();
      }
      if (isManagerView()) {
        updateNavBadge();
        renderManager();
      }
    } catch (e) {
      console.error(e);
    }
  }

  function scheduleManagerRefresh(full = false) {
    if (!isManagerView()) return;
    state.mgrRefreshFull = state.mgrRefreshFull || full;
    if (state.mgrTimer) return;
    state.mgrTimer = setTimeout(() => {
      state.mgrTimer = null;
      const f = state.mgrRefreshFull;
      state.mgrRefreshFull = false;
      refreshManager(f, !f);
    }, 300);
  }

  function renderManager() {
    const dir = state.manager.libraryDir || (state.config && state.config.downloadDir) || '';
    const dl = $('#managerDirLabel');
    if (dl) { dl.textContent = dir ? `当前下载目录：${dir}` : ''; dl.title = dir; }
    renderManagerActive();
    renderLibrary();
    renderTasks();
  }

  function renderManagerActive() {
    const box = $('#managerActive');
    if (!box) return;
    const a = state.manager.active;
    if (!a) {
      box.innerHTML = `<div class="mgr-idle"><div class="mgr-idle-title">当前没有正在进行的下载任务</div>
        <div class="muted">在作品详情页勾选章节并点击「下载选中章节」后，这里会显示实时进度并可随时取消；下载期间也可以切换到其他页面继续浏览。</div></div>`;
      return;
    }
    const task = a.task || {};
    const p = a.progress || {};
    const pct = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
    const cancelling = !!state.cancelRequested;
    box.innerHTML = `
      <div class="mgr-active-head">
        <div class="mgr-active-title"><span class="badge">下载中</span><b>${esc(task.comicTitle || '')}</b>
          <span class="muted">已完成 ${task.doneChapters || 0} / ${task.totalChapters || 0} 章</span></div>
        <button id="mgrCancelBtn" class="btn danger small" ${cancelling ? 'disabled' : ''}>${cancelling ? '正在取消…' : '取消下载'}</button>
      </div>
      <div class="mgr-active-phase" id="mgrActivePhase">${esc(p.phase || '准备中')}</div>
      <div class="progress"><div class="bar"><i id="mgrBar" style="width:${pct}%"></i></div><div class="ptext">${pct}%</div></div>
      <div class="mgr-active-path muted">${esc(task.bookDir || '')}</div>`;
    const btn = $('#mgrCancelBtn');
    if (btn) btn.addEventListener('click', () => requestCancel(btn));
  }

  function renderLibrary() {
    const box = $('#libraryList');
    if (!box) return;
    const books = state.manager.library || [];
    const kw = ($('#libraryFilter').value || '').trim().toLowerCase();
    const list = kw ? books.filter((b) => `${b.comic.title} ${b.comic.author || ''}`.toLowerCase().includes(kw)) : books;
    $('#libraryCount').textContent = books.length ? `（${books.length} 部${kw ? `，匹配 ${list.length} 部` : ''}）` : '';
    if (!books.length) {
      box.innerHTML = `<div class="empty-box">还没有已下载的作品。下载至少一章后，作品会自动出现在这里。
        <div class="muted" style="margin-top:6px">下载目录：${esc(state.manager.libraryDir || (state.config && state.config.downloadDir) || '未设置')}</div></div>`;
      return;
    }
    if (!list.length) { box.innerHTML = '<div class="empty-box">没有匹配的作品</div>'; return; }
    box.innerHTML = list.map((b) => {
      const c = b.comic || {};
      const cover = c.cover ? `<img data-cover="${esc(c.cover)}" alt="">` : '<span class="ph">📖</span>';
      return `<div class="library-item card" data-book="${esc(b.bookDir)}">
        <div class="lib-cover">${cover}</div>
        <div class="lib-main">
          <div class="lib-title">${esc(c.title || '未命名')}</div>
          <div class="lib-meta">
            ${c.author ? `<span>${esc(c.author)}</span><span>·</span>` : ''}
            <span>已下载 <b>${b.chapterCount}</b> 章</span><span>·</span>
            <span><b>${b.pageCount}</b> / ${b.expectedPages} 页</span>
            ${b.missingPages ? `<span class="badge warn">缺 ${b.missingPages} 页</span>` : '<span class="badge done">完整</span>'}
            <span>· 更新 ${esc(fmtTime(b.updatedAt))}</span>
          </div>
          <div class="lib-path" title="${esc(b.bookDir)}">${esc(b.bookDir)}</div>
          <div class="lib-actions">
            <button class="btn small" data-lib-act="open">打开目录</button>
            ${c.id ? '<button class="btn small" data-lib-act="detail">查看详情</button>' : ''}
            <button class="btn small" data-lib-act="export">导出…</button>
            ${b.missingPages ? `<button class="btn small" data-lib-act="repair">补缺页（${b.missingPages}）</button>` : ''}
          </div>
        </div>
      </div>`;
    }).join('');
    loadCovers(box);
  }

  function renderTasks() {
    const box = $('#taskList');
    if (!box) return;
    const list = state.manager.history || [];
    const clearBtn = $('#clearTasks');
    if (clearBtn) clearBtn.disabled = !list.length;
    if (!list.length) {
      box.innerHTML = '<div class="empty-box">暂无下载记录。完成或取消一次下载后，这里会保留最近 30 条任务摘要（只记录任务，不删除磁盘文件）。</div>';
      return;
    }
    box.innerHTML = list.map((t) => {
      const st = TASK_STATUS[t.status] || [t.status || '未知', 'muted'];
      const errTxt = t.errors && t.errors.length
        ? ` · 中断/失败：${esc(t.errors[0].title || '')} ${esc(t.errors[0].message || '')}` : '';
      return `<div class="task-item" data-task="${esc(t.id)}">
        <div class="task-main">
          <div class="task-title">${esc(t.comicTitle || '未命名')}<span class="task-status ${st[1]}">${esc(st[0])}</span></div>
          <div class="task-meta">${esc(fmtTime(t.startedAt))} → ${esc(fmtTime(t.finishedAt))} · 章节 ${t.doneChapters || 0}/${t.totalChapters || 0}${t.failedChapters ? `（失败 ${t.failedChapters}）` : ''} · 本次下载 ${t.pages || 0} 页${t.skippedFiles ? ` · 跳过已存在 ${t.skippedFiles} 页` : ''}${errTxt}</div>
        </div>
        ${t.bookDir ? `<button class="btn small" data-task-open="${esc(t.bookDir)}">打开目录</button>` : ''}
        <button class="btn ghost small" data-task-del="${esc(t.id)}" title="仅删除这条记录，不删除磁盘文件">删除</button>
      </div>`;
    }).join('');
  }

  function mExpLog(text, cls) {
    const el = $('#mExpLog');
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  function collectFormats(pairs) {
    return pairs.filter(([sel]) => $(sel).checked).map(([, fmt]) => fmt);
  }
  function exportResultsHtml(res) {
    const parts = [];
    for (const r of res.results || []) {
      parts.push(`<div class="exp-item">
        <span class="exp-name" title="${esc(r.path)}">${esc(baseName(r.path))}</span>
        <span class="exp-meta">${esc(r.format.toUpperCase())}${r.pages ? ' · ' + r.pages + ' 页' : ''} · ${fmtSize(r.size)}</span>
        <button class="btn small" data-reveal="${esc(r.path)}">打开位置</button>
      </div>`);
    }
    for (const er of res.errors || []) {
      parts.push(`<div class="exp-item" style="border-color:#f2c4bf;background:#fff5f4"><span class="exp-name" style="color:#b03225">${esc(er.format.toUpperCase())} 失败：${esc(er.message)}</span></div>`);
    }
    return parts.join('');
  }

  function openManagerExport(book) {
    state.managerExportBook = book;
    const c = book.comic || {};
    $('#mExpTitle').textContent = `导出《${c.title || '作品'}》`;
    $('#mExpSub').textContent = `已下载 ${book.chapterCount} 章 · ${book.pageCount} 页`
      + (book.missingPages ? `（缺页 ${book.missingPages} 页会在导出时自动跳过）` : '');
    $('#mFmtEpub').checked = true;
    $('#mFmtCbz').checked = false;
    $('#mFmtPdf').checked = false;
    $('#mExpDir').value = (state.config && (state.config.exportDir || state.config.downloadDir)) || book.bookDir || '';
    $('#mExpResults').innerHTML = '';
    $('#mExpLog').innerHTML = '';
    $('#mExpProgressBox').style.display = 'none';
    $('#mExpBar').style.width = '0%';
    $('#mExpText').textContent = '';
    $('#mExpStart').disabled = false;
    $('#mExpStart').textContent = '开始导出';
    $('#exportModal').hidden = false;
  }
  function closeManagerExport() {
    if (state.exporting && state.expTarget === 'manager') { toast('正在导出，请等待完成后再关闭', 'warn'); return; }
    $('#exportModal').hidden = true;
    state.managerExportBook = null;
  }
  async function startManagerExport() {
    const book = state.managerExportBook;
    if (!book || state.exporting) return;
    const formats = collectFormats([['#mFmtEpub', 'epub'], ['#mFmtCbz', 'cbz'], ['#mFmtPdf', 'pdf']]);
    if (!formats.length) { toast('请至少选择一种导出格式', 'err'); return; }
    const exportDir = $('#mExpDir').value.trim();
    try {
      await api.setConfig({ exportDir });
      state.config = await api.getConfig();
    } catch (e) { /* ignore */ }
    state.exporting = true;
    state.expTarget = 'manager';
    const btn = $('#mExpStart');
    btn.disabled = true;
    btn.textContent = '导出中…';
    $('#mExpResults').innerHTML = '';
    $('#mExpLog').innerHTML = '';
    $('#mExpProgressBox').style.display = 'flex';
    $('#mExpBar').style.width = '0%';
    $('#mExpText').textContent = '准备中…';
    try {
      const res = await api.exportStart({ bookDir: book.bookDir, formats, exportDir: exportDir || undefined });
      $('#mExpBar').style.width = '100%';
      $('#mExpText').textContent = '完成';
      mExpLog(`导出完成：生成 ${(res.results || []).length} 个文件` + ((res.errors || []).length ? `，${res.errors.length} 项失败` : ''), (res.errors || []).length ? 'warn' : 'ok');
      for (const er of res.errors || []) mExpLog(`✗ ${er.format.toUpperCase()}：${er.message}`, 'err');
      $('#mExpResults').innerHTML = exportResultsHtml(res);
      toast((res.errors || []).length ? '导出完成，部分格式失败' : '导出完成', (res.errors || []).length ? 'err' : 'ok');
    } catch (e) {
      mExpLog('导出失败：' + e.message, 'err');
      toast(e.message, 'err', 5000);
    } finally {
      state.exporting = false;
      state.expTarget = 'detail';
      btn.disabled = false;
      btn.textContent = '开始导出';
    }
  }

  /* ---------------- book status & export ---------------- */
  async function refreshBookStatus() {
    if (!state.detail) return;
    const downloadDir = $('#dlDir').value.trim();
    try {
      const b = await api.bookStatus({ downloadDir, comicTitle: state.detail.title });
      const el = $('#bookStatus');
      if (b.exists) {
        state.book = b; state.bookDir = b.bookDir;
        el.classList.add('has');
        el.innerHTML = `已下载 <b>${b.chapterCount}</b> 章 · <b>${b.totalPages}</b> 页`
          + (b.missingTotal ? `（站点缺页 ${b.missingTotal} 页）` : '')
          + `<br><span class="muted">${esc(b.bookDir)}</span>`;
      } else {
        state.book = null; state.bookDir = b.bookDir || '';
        el.classList.remove('has');
        el.textContent = '尚未下载章节';
      }
    } catch (e) { /* ignore */ }
    updateExportBtn();
  }

  function expLog(text, cls) {
    const el = $('#expLogBox');
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }
  function expProgress(pct, text) {
    $('#expBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('#expText').textContent = text || '';
  }

  async function startExport() {
    if (state.exporting) return;
    state.expTarget = 'detail';
    if (!state.book || !state.book.exists) { toast('请先下载章节', 'err'); return; }
    const formats = collectFormats([['#fmtEpub', 'epub'], ['#fmtCbz', 'cbz'], ['#fmtPdf', 'pdf']]);
    if (!formats.length) { toast('请至少选择一种导出格式', 'err'); return; }
    const exportDir = $('#expDir').value.trim();
    state.exporting = true; updateExportBtn();
    $('#exportBtn').textContent = '导出中…';
    $('#expResults').innerHTML = '';
    $('#expLogBox').innerHTML = '';
    $('#expProgressBox').style.display = 'flex';
    expProgress(0, '准备中…');
    try {
      await api.setConfig({ exportDir });
      const res = await api.exportStart({ bookDir: state.bookDir, formats, exportDir: exportDir || undefined });
      expProgress(100, '完成');
      for (const r of res.results || []) {
        expLog(`✓ ${r.format.toUpperCase()}：${baseName(r.path)}（${fmtSize(r.size)}${r.pages ? '，' + r.pages + ' 页' : ''}）`, 'ok');
      }
      for (const er of res.errors || []) expLog(`✗ ${er.format.toUpperCase()}：${er.message}`, 'err');
      renderExportResults(res);
      toast(res.errors.length ? '导出完成，部分格式失败' : '导出完成', res.errors.length ? 'err' : 'ok');
    } catch (e) {
      expLog('导出失败：' + e.message, 'err');
      toast(e.message, 'err', 5000);
    } finally {
      state.exporting = false; updateExportBtn();
      $('#exportBtn').textContent = '导出已下载章节';
    }
  }
  function renderExportResults(res) {
    $('#expResults').innerHTML = exportResultsHtml(res);
  }
  function handleExportProgress(evt, ui) {
    const fmt = (evt.format || '').toUpperCase();
    if (evt.type === 'format-start') { ui.log(`开始导出 ${fmt}…`); ui.progress(2, `${fmt} 准备中`); }
    else if (evt.type === 'progress') ui.progress(evt.percent || 0, `${fmt} · ${evt.text || ''}`);
    else if (evt.type === 'format-done') ui.progress(100, `${fmt} 完成`);
    else if (evt.type === 'format-error') ui.log(`${fmt} 失败：${evt.message}`, 'err');
  }
  function onExportEvent(evt) {
    if (!evt) return;
    if (state.expTarget === 'manager') {
      handleExportProgress(evt, {
        log: (text, cls) => mExpLog(text, cls),
        progress: (pct, text) => {
          $('#mExpBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
          $('#mExpText').textContent = text || '';
        },
      });
      return;
    }
    handleExportProgress(evt, { log: expLog, progress: expProgress });
  }

    /* ---------------- sniff ---------------- */
  function sniffLog(text, cls) {
    const el = $('#sniffLog');
    if (!el) return;
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }
  function renderSniff() {
    const el = $('#sniffStatus');
    if (!el) return;
    const st = state.sniff;
    if (!st.open) { el.className = 'sniff-status'; el.textContent = '嗅探窗口尚未打开'; return; }
    el.className = 'sniff-status open';
    el.textContent = `嗅探窗口已打开：${st.title || '（无标题）'} · 已捕获网络图片 ${st.capturedCount || 0} 张` + (st.busy ? ' · 自动捕获进行中…' : '') + `\n${st.pageUrl || ''}`;
  }
  async function sniffRefreshState() {
    try { const s = await api.sniffState(); state.sniff = { ...state.sniff, ...s }; renderSniff(); } catch (e) { /* ignore */ }
  }
  async function sniffInspect(silent) {
    btnBusy($('#sniffInspect'), true, '检查中…');
    try {
      const info = await api.sniffInspect({ scroll: true });
      state.sniff.open = true;
      state.sniff.pageUrl = info.pageUrl;
      state.sniff.title = info.title;
      state.sniff.capturedCount = info.capturedCount;
      renderSniff();
      if (!$('#sniffComicTitle').value.trim() && info.docName) $('#sniffComicTitle').value = info.docName;
      if (!$('#sniffChapterTitle').value.trim() && info.docName) $('#sniffChapterTitle').value = info.docName;
      $('#sniffPreview').textContent = `当前页面识别到 ${info.images.length} 张图片（网络捕获 ${info.capturedCount} 张）` + (info.nextUrl ? ` · 下一章链接：${info.nextUrl}` : ' · 未找到下一章链接');
      if (!silent) sniffLog(`检查完成：识别到 ${info.images.length} 张图片`, info.images.length ? 'ok' : 'warn');
      return info;
    } catch (e) {
      if (!silent) { sniffLog('检查失败：' + e.message, 'err'); toast(e.message, 'err', 5000); }
      throw e;
    } finally { btnBusy($('#sniffInspect'), false, '检查当前页图片'); }
  }
  async function sniffOpen() {
    const url = $('#sniffUrl').value.trim();
    if (!url) { toast('请输入要打开的网页链接', 'err'); return; }
    btnBusy($('#sniffOpen'), true, '打开中…');
    try {
      const s = await api.sniffOpen(url);
      state.sniff = { ...state.sniff, ...s };
      renderSniff();
      sniffLog('已打开：' + url, 'ok');
      $('#sniffComicTitle').value = '';
      $('#sniffChapterTitle').value = '';
      try { await sniffInspect(true); } catch (e) { /* inspect failure reported on demand */ }
    } catch (e) {
      sniffLog('打开失败：' + e.message, 'err');
      toast(e.message, 'err', 5000);
    } finally { btnBusy($('#sniffOpen'), false, '打开网页'); }
  }
  async function sniffSaveCurrent() {
    const downloadDir = (state.config && state.config.downloadDir) || '';
    if (!downloadDir) { toast('请先在设置中填写默认下载目录', 'err'); return; }
    const payload = {
      downloadDir,
      comicTitle: $('#sniffComicTitle').value.trim(),
      chapterTitle: $('#sniffChapterTitle').value.trim(),
    };
    const auto = $('#sniffAutoMode').checked;
    btnBusy($('#sniffSave'), true, auto ? '自动捕获中…' : '保存中…');
    if (auto) { $('#sniffStop').style.display = ''; state.sniff.busy = true; renderSniff(); sniffLog('开始自动翻章捕获（沿页面「下一章」链接连续保存）…'); }
    try {
      if (auto) {
        const r = await api.sniffAuto({ ...payload, maxChapters: 200 });
        if (r.error) {
          sniffLog('自动捕获停止：' + r.error, 'err');
          toast('自动捕获失败：' + r.error, 'err', 5000);
        } else {
          sniffLog(`自动捕获结束：共保存 ${r.savedCount} 章` + (r.reason ? `（${r.reason}）` : ''), r.savedCount ? 'ok' : 'warn');
          toast(`自动捕获完成，共保存 ${r.savedCount} 章`, r.savedCount ? 'ok' : 'err');
        }
      } else {
        const r = await api.sniffSave(payload);
        const miss = (r.missingPages || []).length;
        sniffLog(`已保存《${r.comicTitle}》· ${r.chapterTitle}：${r.pages}/${r.expected} 张` + (miss ? `（缺 ${miss} 张）` : '') + ` → ${r.bookDir}`, miss ? 'warn' : 'ok');
        toast(`已保存章节：${r.pages} 张图片`, 'ok');
      }
      await refreshManager(true);
    } catch (e) {
      sniffLog((auto ? '自动捕获失败：' : '保存失败：') + e.message, 'err');
      toast(e.message, 'err', 5000);
    } finally {
      state.sniff.busy = false;
      $('#sniffStop').style.display = 'none';
      btnBusy($('#sniffSave'), false, '保存当前页为章节');
      renderSniff();
    }
  }
  function onSniffEvent(evt) {
    if (!evt) return;
    if (evt.type === 'state') {
      state.sniff.open = !!evt.open;
      state.sniff.busy = !!evt.busy;
      state.sniff.pageUrl = evt.pageUrl || '';
      state.sniff.title = evt.title || '';
      state.sniff.capturedCount = evt.capturedCount || 0;
      renderSniff();
    } else if (evt.type === 'closed') {
      state.sniff.open = false;
      state.sniff.busy = false;
      renderSniff();
      sniffLog('嗅探窗口已关闭', 'warn');
    } else if (evt.type === 'save-progress') {
      const el = $('#sniffPreview');
      if (el) el.textContent = `正在下载图片 ${evt.done}/${evt.total}…`;
    } else if (evt.type === 'auto-progress') {
      sniffLog(`✓ 第 ${evt.savedCount} 章 ${evt.chapterTitle}：${evt.pages} 张` + (evt.missing ? `（缺 ${evt.missing} 张）` : ''), evt.missing ? 'warn' : 'ok');
    }
  }

  /* ---------------- rule packs ---------------- */
  const RULE_ORIGIN_LABEL = { builtin: '内置', remote: '远程', user: '用户' };
  function renderRules(sum) {
    state.rules = sum || state.rules;
    if (!state.rules) return;
    const list = $('#rulesList');
    const summary = $('#rulesSummary');
    const rules = state.rules.rules || [];
    const errs = state.rules.errors || [];
    if (summary) summary.textContent = `已加载 ${rules.length} 条规则` + (errs.length ? `，${errs.length} 条错误` : '');
    if (!list) return;
    const items = rules.map((r) => `
      <div class="rule-item">
        <div class="rule-main">
          <div class="rule-title">${esc(r.name)} <span class="muted">(${esc(r.id)})</span> <span class="badge">${esc(RULE_ORIGIN_LABEL[r.origin] || r.origin)}</span></div>
          <div class="rule-meta">域名：${esc((r.domains || []).join(', '))} · 页面：${esc((r.sections || []).map((x) => (x === 'comic' ? '作品页' : '章节页')).join(' / '))}${r.imageHosts && r.imageHosts.length ? ' · 图片域名：' + esc(r.imageHosts.join(', ')) : ''}</div>
        </div>
        ${r.origin === 'user' ? `<button class="btn small" data-rule-remove="${esc(r.id)}">删除</button>` : ''}
      </div>`).join('');
    const errHtml = errs.map((e) => `<div class="rule-err">${esc(e.ruleId ? e.ruleId + '：' : '')}${esc(e.message)}${e.file ? '（' + esc(baseName(e.file)) + '）' : ''}</div>`).join('');
    list.innerHTML = (items || '<div class="rule-empty">暂无规则包。可导入 JSON 规则文件，或在“测试连接”后点击“更新远程规则”。</div>') + errHtml;
  }
  async function loadRules() {
    try { renderRules(await api.rulesList()); }
    catch (e) { toast('读取规则失败：' + e.message, 'err', 4000); }
  }
  async function rulesReload() {
    btnBusy($('#rulesReload'), true, '加载中…');
    try { renderRules(await api.rulesReload()); toast('规则已重新加载', 'ok'); }
    catch (e) { toast(e.message, 'err', 4000); }
    finally { btnBusy($('#rulesReload'), false, '重新加载'); }
  }
  async function rulesImport() {
    btnBusy($('#rulesImport'), true, '导入中…');
    try {
      const res = await api.rulesImport({});
      if (res.cancelled) return;
      renderRules(res);
      toast(`已导入 ${res.imported.length} 条规则` + (res.errors && res.errors.length ? `，${res.errors.length} 条无效` : ''), res.errors && res.errors.length ? '' : 'ok');
    } catch (e) { toast('导入失败：' + e.message, 'err', 5000); }
    finally { btnBusy($('#rulesImport'), false, '导入规则文件…'); }
  }
  async function rulesUpdateRemote() {
    const url = $('#ruleSourceUrl').value.trim();
    btnBusy($('#rulesUpdateRemote'), true, '更新中…');
    try {
      await api.setConfig({ ruleSourceUrl: url });
      state.config = await api.getConfig();
      const res = await api.rulesUpdateRemote({ url });
      renderRules(res);
      const errCount = (res.errors || []).length;
      toast(`远程规则更新完成：${res.valid}/${res.total} 条有效` + (errCount ? `，${errCount} 条错误` : ''), errCount ? '' : 'ok');
    } catch (e) { toast('更新失败：' + e.message, 'err', 5000); }
    finally { btnBusy($('#rulesUpdateRemote'), false, '更新远程规则'); }
  }

/* ---------------- settings ---------------- */
  function fillSettings() {
    const c = state.config;
    $('#setProxy').value = c.proxy || '';
    $('#setBrowser').value = c.browserPath || '';
    $('#detectedBrowser').textContent = c.detectedBrowser ? `当前可用浏览器：${c.detectedBrowser}` : '未检测到 Chrome / Edge，请手动填写浏览器可执行文件路径';
    $('#setDownloadDir').value = c.downloadDir || '';
    $('#setExportDir').value = c.exportDir || '';
    $('#ruleSourceUrl').value = c.ruleSourceUrl || '';
  }
  async function saveSettings() {
    btnBusy($('#saveSettings'), true, '保存中…');
    try {
      await api.setConfig({
        proxy: $('#setProxy').value.trim(),
        browserPath: $('#setBrowser').value.trim(),
        downloadDir: $('#setDownloadDir').value.trim(),
        exportDir: $('#setExportDir').value.trim(),
      });
      state.config = await api.getConfig();
      fillSettings();
      setSideBrowser('未连接');
      const tr = $('#testResult'); tr.className = 'test-result'; tr.textContent = '设置已保存，请点击“测试连接”验证。';
      toast('设置已保存', 'ok');
    } catch (e) { toast(e.message, 'err', 4000); }
    finally { btnBusy($('#saveSettings'), false, '保存设置'); }
  }
  function btnBusy(btn, busy, busyText) {
    btn.disabled = busy;
    if (busy) { btn.dataset.old = btn.textContent; btn.textContent = busyText; }
    else if (btn.dataset.old) btn.textContent = btn.dataset.old;
  }
  async function testConnection() {
    const tr = $('#testResult');
    tr.className = 'test-result'; tr.textContent = '正在保存设置并启动浏览器通过安全验证（首次可能需要十几秒）…';
    btnBusy($('#testConn'), true, '测试中…');
    try {
      // 自动保存当前表单内容，避免测试了旧配置
      await api.setConfig({
        proxy: $('#setProxy').value.trim(),
        browserPath: $('#setBrowser').value.trim(),
        downloadDir: $('#setDownloadDir').value.trim(),
        exportDir: $('#setExportDir').value.trim(),
      });
      state.config = await api.getConfig();
      fillSettings();
      const r = await api.testBrowser();
      tr.className = 'test-result ok';
      tr.textContent = `连接成功：读取排行榜 ${r.count} 部作品，用时 ${(r.ms / 1000).toFixed(1)} 秒（${r.browser.split(/[\\/]/).pop()}${r.proxy ? '，代理 ' + r.proxy : '，直连'}）`;
      setSideBrowser('已连接');
    } catch (e) {
      tr.className = 'test-result err';
      tr.textContent = '连接失败：' + e.message;
      setSideBrowser('未连接');
      toast(e.message, 'err', 5000);
    } finally { btnBusy($('#testConn'), false, '测试连接'); }
  }

  /* ---------------- events ---------------- */
  function bindEvents() {
    $$('.nav-btn').forEach((b) => b.addEventListener('click', () => {
      const nav = b.dataset.nav;
      switchView(nav);
      if (nav === 'manager') refreshManager(true);
      if (nav === 'sniff') sniffRefreshState();
    }));
    $('#rankRefresh').addEventListener('click', () => loadRank());
    $('#rankPeriod').addEventListener('change', () => loadRank());
    $('#rankBody').addEventListener('click', (e) => {
      const a = e.target.closest('[data-comic]');
      if (a) openComic(a.dataset.comic, { sourceId: state.rankSourceId || undefined });
    });
    $('#searchBtn').addEventListener('click', () => doSearch(1));
    $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(1); });
    $('#pagePrev').addEventListener('click', () => { if (state.search.page > 1) doSearch(state.search.page - 1); });
    $('#pageNext').addEventListener('click', () => { if (state.search.page < state.search.maxPage) doSearch(state.search.page + 1); });
    $('#searchGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.comic-card[data-comic]');
      if (card) openComic(card.dataset.comic, { sourceId: state.search.sourceId || undefined });
    });
    $('#resolveBtn').addEventListener('click', resolveInput);
    $('#urlInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') resolveInput(); });
    $('#pinBtn').addEventListener('click', togglePin);
    $('#pinList').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-pin-del]');
      if (del) {
        state.pins = state.pins.filter((p) => p.key !== del.dataset.pinDel);
        savePins();
        updatePinUI();
        return;
      }
      const open = e.target.closest('[data-pin-open]');
      if (open) await openPinned(open.dataset.pinOpen);
    });
    $('#backBtn').addEventListener('click', () => switchView('rank'));
    $('#descToggle').addEventListener('click', () => {
      const el = $('#comicDesc');
      const collapsed = el.classList.toggle('collapsed');
      $('#descToggle').textContent = collapsed ? '展开简介 ▾' : '收起简介 ▴';
    });

    // chapter list events
    const list = $('#chapterList');
    list.addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-check]');
      if (cb) toggleChapter(cb.dataset.check, cb.checked);
    });
    list.addEventListener('click', (e) => {
      const move = e.target.closest('button[data-move]');
      if (move) {
        e.stopPropagation();
        const row = move.closest('.chapter-row');
        const id = row.dataset.ch;
        const i = state.manualOrder.indexOf(id);
        const j = i + Number(move.dataset.move);
        if (i >= 0 && j >= 0 && j < state.manualOrder.length) {
          [state.manualOrder[i], state.manualOrder[j]] = [state.manualOrder[j], state.manualOrder[i]];
          renderChapters();
          updatePreview();
          const again = $(`.chapter-row[data-ch="${id}"]`);
          if (again) again.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (e.target.closest('input[data-check]')) return;
      const row = e.target.closest('.chapter-row');
      if (row) toggleChapter(row.dataset.ch);
    });
    // drag & drop (manual mode)
    let dragId = null;
    list.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.chapter-row[draggable="true"]');
      if (!row) return;
      dragId = row.dataset.ch;
      row.classList.add('dragging');
      try { e.dataTransfer.setData('text/plain', String(dragId)); e.dataTransfer.effectAllowed = 'move'; } catch (er) {}
    });
    list.addEventListener('dragend', () => {
      dragId = null;
      $$('.chapter-row', list).forEach((r) => r.classList.remove('dragging', 'drag-over'));
    });
    list.addEventListener('dragover', (e) => {
      if (dragId == null) return;
      const row = e.target.closest('.chapter-row[draggable="true"]');
      if (!row) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (er) {}
      $$('.chapter-row', list).forEach((r) => { if (r !== row) r.classList.remove('drag-over'); });
      row.classList.add('drag-over');
    });
    list.addEventListener('drop', (e) => {
      if (dragId == null) return;
      const row = e.target.closest('.chapter-row[draggable="true"]');
      if (!row) return;
      e.preventDefault();
      const targetId = row.dataset.ch;
      if (targetId === dragId) return;
      const from = state.manualOrder.indexOf(dragId);
      const to = state.manualOrder.indexOf(targetId);
      if (from < 0 || to < 0) return;
      state.manualOrder.splice(from, 1);
      const insertAt = from < to ? to : to;
      state.manualOrder.splice(insertAt, 0, dragId);
      dragId = null;
      renderChapters();
      updatePreview();
    });

    // toolbar
    $('#orderMode').addEventListener('change', (e) => {
      const mode = e.target.value;
      if (mode === 'manual') {
        // seed manual order from current display order
        state.manualOrder = displayFlat().map((c) => c.id);
      }
      state.orderMode = mode;
      renderChapters();
      updatePreview();
    });
    $('#selAll').addEventListener('click', () => {
      state.checked = new Set([...state.chapterMap.values()].filter((c) => c.available).map((c) => c.id));
      renderChapters(); updateSelCount(); updatePreview();
    });
    $('#selNone').addEventListener('click', () => {
      state.checked = new Set();
      renderChapters(); updateSelCount(); updatePreview();
    });

    // panel inputs
    ['#chapterDirTpl', '#imageNameTpl', '#dlDir'].forEach((sel) => $(sel).addEventListener('input', updatePreview));
    $('#dlDir').addEventListener('change', () => { updatePreview(); refreshBookStatus(); });
    $('#dlDirBtn').addEventListener('click', async () => {
      const d = await api.chooseDir({ title: '选择下载目录', defaultPath: $('#dlDir').value || undefined });
      if (d) { $('#dlDir').value = d; if (!$('#expDir').value.trim()) $('#expDir').value = d; updatePreview(); await refreshBookStatus(); }
    });
    $('#expDirBtn').addEventListener('click', async () => {
      const d = await api.chooseDir({ title: '选择导出目录', defaultPath: $('#expDir').value || $('#dlDir').value || undefined });
      if (d) $('#expDir').value = d;
    });
    $('#downloadBtn').addEventListener('click', startDownload);
    $('#cancelBtn').addEventListener('click', () => requestCancel($('#cancelBtn')));

    // download manager events
    $('#managerRefresh').addEventListener('click', () => refreshManager(true));
    $('#libraryFilter').addEventListener('input', renderLibrary);
    $('#libraryList').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-lib-act]');
      if (!btn) return;
      const item = btn.closest('.library-item');
      const bookDir = item && item.dataset.book;
      const book = (state.manager.library || []).find((b) => b.bookDir === bookDir);
      if (!book) return;
      const act = btn.dataset.libAct;
      if (act === 'open') {
        try { const errMsg = await api.openPath(bookDir); if (errMsg) toast('打开失败：' + errMsg, 'err'); }
        catch (err) { toast(err.message, 'err'); }
      } else if (act === 'detail') {
        if (book.comic && book.comic.id) openComic(book.comic.id, { sourceId: book.comic.sourceId });
      } else if (act === 'export') {
        openManagerExport(book);
      } else if (act === 'repair') {
        const oldText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '补缺页中…';
        try {
          const r = await api.repairBook({ bookDir });
          if (r.repaired > 0) {
            toast(`补回 ${r.repaired} 页` + (r.stillMissing ? `，仍有 ${r.stillMissing} 页被图床禁用（403）` : '，缺页已全部补齐'), 'ok', 4500);
          } else {
            toast(`没有可补回的页面，仍有 ${r.stillMissing} 页被图床禁用（HTTP 403 UserDisable）`, 'err', 5000);
            btn.disabled = false; btn.textContent = oldText;
          }
          await refreshManager(true);
        } catch (err) {
          toast('补缺页失败：' + err.message, 'err', 5000);
          btn.disabled = false; btn.textContent = oldText;
        }
      }
    });
    $('#taskList').addEventListener('click', async (e) => {
      const openBtn = e.target.closest('button[data-task-open]');
      if (openBtn) {
        try { const errMsg = await api.openPath(openBtn.dataset.taskOpen); if (errMsg) toast('打开失败：' + errMsg, 'err'); }
        catch (err) { toast(err.message, 'err'); }
        return;
      }
      const delBtn = e.target.closest('button[data-task-del]');
      if (delBtn) {
        try { await api.tasksRemove(delBtn.dataset.taskDel); await refreshManager(false); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
    $('#clearTasks').addEventListener('click', async () => {
      if (!(state.manager.history || []).length) return;
      if (!window.confirm('确定清空全部下载记录吗？\n只清除记录，不会删除磁盘上的作品文件。')) return;
      try { await api.tasksClear(); await refreshManager(false); toast('下载记录已清空', 'ok'); }
      catch (err) { toast(err.message, 'err'); }
    });
    // manager export modal
    $('#mExpClose').addEventListener('click', closeManagerExport);
    $('#exportModal').addEventListener('click', (e) => { if (e.target === $('#exportModal')) closeManagerExport(); });
    $('#mExpDirBtn').addEventListener('click', async () => {
      const d = await api.chooseDir({ title: '选择导出目录', defaultPath: $('#mExpDir').value || undefined });
      if (d) $('#mExpDir').value = d;
    });
    $('#mExpStart').addEventListener('click', startManagerExport);
    $('#mExpResults').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-reveal]');
      if (btn) api.reveal(btn.dataset.reveal).catch(() => {});
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#exportModal').hidden) closeManagerExport();
    });
    $('#exportBtn').addEventListener('click', startExport);
    $('#expResults').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-reveal]');
      if (btn) api.reveal(btn.dataset.reveal).catch(() => {});
    });

    // rules
    $('#rulesReload').addEventListener('click', rulesReload);
    $('#rulesImport').addEventListener('click', rulesImport);
    $('#rulesUpdateRemote').addEventListener('click', rulesUpdateRemote);
    $('#rulesOpenDir').addEventListener('click', () => api.rulesOpenDir().catch((e) => toast(e.message, 'err')));
    $('#rulesList').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-rule-remove]');
      if (!btn) return;
      if (!confirm(`删除用户规则 ${btn.dataset.ruleRemove}？`)) return;
      try { renderRules(await api.rulesRemove(btn.dataset.ruleRemove)); toast('已删除规则', 'ok'); }
      catch (err) { toast(err.message, 'err', 4000); }
    });

    // sniff
    $('#sniffOpen').addEventListener('click', sniffOpen);
    $('#sniffUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') sniffOpen(); });
    $('#sniffClose').addEventListener('click', async () => { try { await api.sniffClose(); } catch (e) { /* ignore */ } });
    $('#sniffInspect').addEventListener('click', () => { sniffInspect(false).catch(() => {}); });
    $('#sniffSave').addEventListener('click', sniffSaveCurrent);
    $('#sniffStop').addEventListener('click', async () => { try { await api.sniffStop(); sniffLog('已请求停止自动捕获…', 'warn'); } catch (e) { /* ignore */ } });

    // settings
    $('#saveSettings').addEventListener('click', saveSettings);
    $('#testConn').addEventListener('click', testConnection);
    $('#setDownloadDirBtn').addEventListener('click', async () => {
      const d = await api.chooseDir({ title: '选择默认下载目录', defaultPath: $('#setDownloadDir').value || undefined });
      if (d) $('#setDownloadDir').value = d;
    });
    $('#setExportDirBtn').addEventListener('click', async () => {
      const d = await api.chooseDir({ title: '选择默认导出目录', defaultPath: $('#setExportDir').value || $('#setDownloadDir').value || undefined });
      if (d) $('#setExportDir').value = d;
    });
  }

  async function init() {
    state.config = await api.getConfig();
    loadPins();
    api.onAppLog(appendAppLog);
    api.onDownloadEvent(onDownloadEvent);
    api.onExportEvent(onExportEvent);
    api.onSniffEvent(onSniffEvent);
    bindEvents();
    renderSniff();
    fillSettings();
    loadRules();
    setSideBrowser('未连接');
    updatePinUI();
    loadRank();
  }
  init().catch((e) => { console.error(e); toast('初始化失败：' + (e && e.message ? e.message : e), 'err', 6000); });
})();
