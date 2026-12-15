'use strict';

function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function pad(n, w = 3) { return String(n).padStart(w, '0'); }
function mediaType(ext) { return String(ext).toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'; }

module.exports = { escXml, pad, mediaType };
