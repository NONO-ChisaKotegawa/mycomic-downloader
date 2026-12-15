(function () {
  'use strict';
  const api = window.api;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad = (n, w) => String(n).padStart(w, '0');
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
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'settings') { $('#appLog').scrollTop = $('#appLog').scrollHeight; }
  }
  function showDetailView() {
    $$('.nav-btn').forEach((b) => b.classList.remove('active'));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-detail'));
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
    if (url) switchView('rank');
    const body = $('#rankBody');
    body.innerHTML = '<tr><td colspan="6" class="empty">正在加载排行榜…</td></tr>';
    try {
      const data = await api.rank(url ? { url } : { period: $('#rankPeriod').value });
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
      state.search = { q, page, maxPage: data.maxPage || 1, url, items };
      $('#searchTitle').textContent = url ? '链接列表结果' : (q ? `搜索「${q}」` : '漫画列表');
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
      if (t.type === 'comic') {
        await openComic(t.id);
      } else if (t.type === 'chapter') {
        const c = await api.chapterInfo(t.id);
        await openComic(c.comicId, { focusChapterId: c.chapterId, chapterTitle: c.chapterTitle });
        toast(`已定位章节：${c.comicTitle} · ${c.chapterTitle}`, 'ok');
      } else if (t.type === 'rank') {
        await loadRank(t.url);
      } else if (t.type === 'list') {
        if (t.q) { $('#searchInput').value = t.q; await doSearch(1); }
        else { switchView('search'); await doSearch(1, t.url); }
      }
      setSideBrowser('已连接');
    } catch (e) {
      toast(e.message, 'err', 5000);
    } finally {
      btn.disabled = false; btn.textContent = '解析';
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
  function comicPayload(d) {
    return {
      id: d.id, title: d.title, author: d.author, authors: d.authors, tags: d.tags, region: d.region,
      status: d.status, year: d.year, description: d.description, cover: d.cover, url: d.url,
      updatedAt: d.updatedAt, rating: d.rating,
    };
  }

  async function openComic(id, opts = {}) {
    showDetailView();
    $('#detailLoading').style.display = 'inline';
    $('#detailLoading').textContent = '正在解析作品信息，请稍候…';
    $('#detailBody').style.display = 'none';
    try {
      const detail = await api.comicDetail(id);
      setSideBrowser('已连接');
      state.detail = detail;
      state.chapterMap = new Map();
      state.groups = (detail.chapterGroups && detail.chapterGroups.length ? detail.chapterGroups : [{ name: '章节', chapters: detail.chapters || [] }])
        .map((g) => ({ name: g.name, chapters: g.chapters.map((c) => ({ ...c, group: c.group || g.name })) }));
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
      const oldExpLog = document.querySelector('#expLogBox');
      if (oldExpLog) oldExpLog.remove();
      $('#dlLog').innerHTML = '';
      $('#dlProgressBox').style.display = 'none';
      renderDetail();
      $('#detailLoading').style.display = 'none';
      $('#detailBody').style.display = 'block';
      $('#chapterList').scrollTop = 0;
      await refreshBookStatus();
      if (opts.focusChapterId) focusChapter(opts.focusChapterId);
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
        const st = state.chapterStatus.get(ch.id);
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
    state.chapterStatus.set(id, { cls, text });
    const cell = $(`[data-status="${id}"]`);
    if (cell) { cell.className = 'ch-status ' + cls; cell.textContent = text; }
  }
  function updateSelCount() {
    const avail = [...state.chapterMap.values()].filter((c) => c.available).length;
    $('#selCount').textContent = `已选 ${state.checked.size} / 可下载 ${avail} 章`;
  }
  function toggleChapter(id, force) {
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
    const ch = state.chapterMap.get(id);
    if (!ch) return;
    if (!ch.available) { toast('该章节在站点标记为暂缺，无法下载', 'err'); return; }
    state.checked = new Set([id]);
    state.orderMode = 'desc';
    $('#orderMode').value = 'desc';
    renderChapters();
    updateSelCount();
    updatePreview();
    const row = $(`.chapter-row[data-ch="${id}"]`);
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('highlight'); }
  }

  /* ---------------- template preview ---------------- */
  function tplRender(tpl, vars) {
    return String(tpl || '').replace(/\{(\w+)(?::(\d+))?\}/g, (m, n, p) => {
      if (!Object.prototype.hasOwnProperty.call(vars, n)) return m;
      let v = String(vars[n] == null ? '' : vars[n]);
      if (p && /^\d+$/.test(v)) v = v.padStart(Number(p), '0');
      return v;
    });
  }
  function sanitizeSeg(s) {
    let x = String(s == null ? '' : s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(x)) x = '_' + x;
    return x || '_';
  }
  function updatePreview() {
    const el = $('#pathPreview');
    if (!el || !state.detail) return;
    const d = state.detail;
    const selected = orderedSelected();
    const ch = selected[0] || displayFlat().find((c) => c.available) || { id: 0, title: '第001话', group: '' };
    const vars = {
      comic: d.title || '作品名', author: d.author || (d.authors || [])[0] || '作者', year: d.year || '',
      chapter: ch.title || '章节', chapterId: ch.id || 0, chapterIndex: 1, chapterTotal: selected.length || 0,
      group: ch.group || '', pageIndex: 1, page: 1, ext: 'jpg',
    };
    const dirTpl = $('#chapterDirTpl').value.trim() || '{comic}/{chapterIndex:3} - {chapter}';
    const nameTpl = $('#imageNameTpl').value.trim() || '{pageIndex:3}';
    const base = ($('#dlDir').value.trim() || 'D:\\下载').replace(/[\\/]+/g, '\\');
    let dir;
    try {
      dir = tplRender(dirTpl, vars).split(/[\\/]+/).map((s) => s.trim()).filter((s) => s && s !== '.' && s !== '..').map(sanitizeSeg).filter((s) => s && s !== '.' && s !== '..').join('\\');
    } catch (e) { dir = '(模板无效)'; }
    let name = tplRender(nameTpl, vars);
    if (!/\{ext(?::\d+)?\}/.test(nameTpl) && !name.toLowerCase().endsWith('.jpg')) name += '.jpg';
    el.textContent = `${base}\\${dir}\\${sanitizeSeg(name)}`;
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
    $('#dlProgressBox').style.display = on ? 'flex' : 'flex';
    updateExportBtn();
  }
  function updateExportBtn() {
    $('#exportBtn').disabled = !(state.book && state.book.exists) || state.downloading || state.exporting;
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
    renderChapters();
    $('#dlLog').innerHTML = '';
    dlLog(`开始下载 ${ordered.length} 章（顺序即列表当前顺序）`);
    dlProgress(0, '0%');
    setDownloadUI(true);
    state.dlCtx = { total: ordered.length, index: 0, pages: 0 };
    const comic = comicPayload(state.detail);
    try {
      const res = await api.downloadStart({
        comic,
        chapters: ordered.map((c) => ({ id: c.id, title: c.title, group: c.group || '' })),
        options: { downloadDir, chapterDirTpl, imageNameTpl, concurrency },
      });
      setDownloadUI(false);
      dlProgress(100, '100%');
      dlLog(`完成：成功 ${res.done} 章，失败 ${res.failed} 章，共下载 ${res.pages} 页`
        + (res.skippedFiles ? `（跳过已存在 ${res.skippedFiles} 页）` : '') + (res.cancelled ? '，任务已取消' : ''),
        res.failed ? 'warn' : 'ok');
      for (const er of res.errors || []) dlLog(`失败：${er.title} — ${er.message}`, 'err');
      await refreshBookStatus();
      toast(res.failed ? `下载完成，${res.failed} 章失败` : '下载完成', res.failed ? 'err' : 'ok');
    } catch (e) {
      setDownloadUI(false);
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
        el.innerHTML = `已下载 <b>${b.chapters.length}</b> 章 · <b>${b.totalPages}</b> 页`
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
    const el = $('#expLogBox') || ensureExpLog();
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }
  function ensureExpLog() {
    let el = $('#expLogBox');
    if (!el) {
      el = document.createElement('pre');
      el.id = 'expLogBox'; el.className = 'log';
      $('#expResults').before(el);
    }
    return el;
  }
  function expProgress(pct, text) {
    $('#expBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('#expText').textContent = text || '';
  }

  async function startExport() {
    if (state.exporting) return;
    if (!state.book || !state.book.exists) { toast('请先下载章节', 'err'); return; }
    const formats = [];
    if ($('#fmtEpub').checked) formats.push('epub');
    if ($('#fmtCbz').checked) formats.push('cbz');
    if ($('#fmtPdf').checked) formats.push('pdf');
    if (!formats.length) { toast('请至少选择一种导出格式', 'err'); return; }
    const exportDir = $('#expDir').value.trim();
    state.exporting = true; updateExportBtn();
    $('#exportBtn').textContent = '导出中…';
    $('#expResults').innerHTML = '';
    const old = $('#expLogBox'); if (old) old.remove();
    ensureExpLog().innerHTML = '';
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
    const box = $('#expResults');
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
    box.innerHTML = parts.join('');
  }
  function onExportEvent(evt) {
    if (!evt) return;
    const fmt = (evt.format || '').toUpperCase();
    if (evt.type === 'format-start') { expLog(`开始导出 ${fmt}…`); expProgress(2, `${fmt} 准备中`); }
    else if (evt.type === 'progress') expProgress(evt.percent || 0, `${fmt} · ${evt.text || ''}`);
    else if (evt.type === 'format-done') expProgress(100, `${fmt} 完成`);
    else if (evt.type === 'format-error') expLog(`${fmt} 失败：${evt.message}`, 'err');
  }

  /* ---------------- settings ---------------- */
  function fillSettings() {
    const c = state.config;
    $('#setProxy').value = c.proxy || '';
    $('#setBrowser').value = c.browserPath || '';
    $('#detectedBrowser').textContent = c.detectedBrowser ? `当前可用浏览器：${c.detectedBrowser}` : '未检测到 Chrome / Edge，请手动填写浏览器可执行文件路径';
    $('#setDownloadDir').value = c.downloadDir || '';
    $('#setExportDir').value = c.exportDir || '';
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
    $$('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.nav)));
    $('#rankRefresh').addEventListener('click', () => loadRank());
    $('#rankPeriod').addEventListener('change', () => loadRank());
    $('#rankBody').addEventListener('click', (e) => {
      const a = e.target.closest('[data-comic]');
      if (a) openComic(Number(a.dataset.comic));
    });
    $('#searchBtn').addEventListener('click', () => doSearch(1));
    $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(1); });
    $('#pagePrev').addEventListener('click', () => { if (state.search.page > 1) doSearch(state.search.page - 1); });
    $('#pageNext').addEventListener('click', () => { if (state.search.page < state.search.maxPage) doSearch(state.search.page + 1); });
    $('#searchGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.comic-card[data-comic]');
      if (card) openComic(Number(card.dataset.comic));
    });
    $('#resolveBtn').addEventListener('click', resolveInput);
    $('#urlInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') resolveInput(); });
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
      if (cb) toggleChapter(Number(cb.dataset.check), cb.checked);
    });
    list.addEventListener('click', (e) => {
      const move = e.target.closest('button[data-move]');
      if (move) {
        e.stopPropagation();
        const row = move.closest('.chapter-row');
        const id = Number(row.dataset.ch);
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
      if (row) toggleChapter(Number(row.dataset.ch));
    });
    // drag & drop (manual mode)
    let dragId = null;
    list.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.chapter-row[draggable="true"]');
      if (!row) return;
      dragId = Number(row.dataset.ch);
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
      const targetId = Number(row.dataset.ch);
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
    $('#cancelBtn').addEventListener('click', async () => {
      $('#cancelBtn').disabled = true;
      try { await api.downloadCancel(); dlLog('已请求取消，等待当前页面完成…', 'warn'); } catch (e) {}
      setTimeout(() => { $('#cancelBtn').disabled = false; }, 1500);
    });
    $('#exportBtn').addEventListener('click', startExport);
    $('#expResults').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-reveal]');
      if (btn) api.reveal(btn.dataset.reveal).catch(() => {});
    });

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
    api.onAppLog(appendAppLog);
    api.onDownloadEvent(onDownloadEvent);
    api.onExportEvent(onExportEvent);
    bindEvents();
    fillSettings();
    setSideBrowser('未连接');
    loadRank();
  }
  init().catch((e) => { console.error(e); toast('初始化失败：' + (e && e.message ? e.message : e), 'err', 6000); });
})();
