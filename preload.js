'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function invoke(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && res.ok === false) throw new Error(res.error || '操作失敗');
  return res ? res.data : undefined;
}

contextBridge.exposeInMainWorld('api', {
  getConfig: () => invoke('config:get'),
  setConfig: (patch) => invoke('config:set', patch),
  testBrowser: () => invoke('browser:test'),
  rank: (opts) => invoke('discover:rank', opts),
  list: (opts) => invoke('discover:list', opts),
  resolveTarget: (input) => invoke('resolve:target', input),
  comicDetail: (id, sourceId) => invoke('comic:detail', id, sourceId),
  chapterInfo: (id, sourceId) => invoke('chapter:info', id, sourceId),
  previewPaths: (payload) => invoke('template:preview', payload),
  chooseDir: (opts) => invoke('dialog:chooseDir', opts),
  bookStatus: (opts) => invoke('book:status', opts),
  downloadStart: (payload) => invoke('download:start', payload),
  downloadCancel: () => invoke('download:cancel'),
  exportStart: (payload) => invoke('export:start', payload),
  tasksList: () => invoke('tasks:list'),
  tasksClear: () => invoke('tasks:clear'),
  tasksRemove: (id) => invoke('tasks:remove', id),
  scanLibrary: (opts) => invoke('library:scan', opts),
  repairBook: (opts) => invoke('book:repair', opts),
  reveal: (p) => invoke('shell:reveal', p),
  fetchImage: (url) => invoke('image:fetch', url),
  openPath: (p) => invoke('shell:openPath', p),
  sniffOpen: (url) => invoke('sniff:open', url),
  sniffState: () => invoke('sniff:state'),
  sniffClose: () => invoke('sniff:close'),
  sniffInspect: (opts) => invoke('sniff:inspect', opts),
  sniffSave: (payload) => invoke('sniff:save', payload),
  sniffAuto: (payload) => invoke('sniff:auto', payload),
  sniffStop: () => invoke('sniff:stop'),
  rulesList: () => invoke('rules:list'),
  rulesReload: () => invoke('rules:reload'),
  rulesImport: (payload) => invoke('rules:import', payload),
  rulesRemove: (id) => invoke('rules:remove', id),
  rulesUpdateRemote: (payload) => invoke('rules:updateRemote', payload),
  rulesOpenDir: () => invoke('rules:openDir'),
  onSniffEvent: (cb) => { ipcRenderer.on('sniff:event', (_e, evt) => cb(evt)); },
  onDownloadEvent: (cb) => { ipcRenderer.on('download:event', (_e, evt) => cb(evt)); },
  onExportEvent: (cb) => { ipcRenderer.on('export:event', (_e, evt) => cb(evt)); },
  onAppLog: (cb) => { ipcRenderer.on('app:log', (_e, msg) => cb(msg)); },
});
