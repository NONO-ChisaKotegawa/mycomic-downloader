'use strict';
/**
 * 由 build/icon.svg 生成 build/icon.png（512）与多尺寸 build/icon.ico（供 electron-builder / 安装程序使用）。
 * 用法：node scripts/make-icon.js
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const buildDir = path.resolve(__dirname, '..', 'build');
const svg = fs.readFileSync(path.join(buildDir, 'icon.svg'));

function packIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = [];
  let offset = 6 + 16 * entries.length;
  for (const e of entries) {
    const b = Buffer.alloc(16);
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 0);
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 1);
    b.writeUInt8(0, 2);
    b.writeUInt8(0, 3);
    b.writeUInt16LE(1, 4);
    b.writeUInt16LE(32, 6);
    b.writeUInt32LE(e.buf.length, 8);
    b.writeUInt32LE(offset, 12);
    dir.push(b);
    offset += e.buf.length;
  }
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.buf)]);
}

(async () => {
  fs.mkdirSync(buildDir, { recursive: true });
  const png512 = await sharp(svg, { density: 96 }).resize(512, 512).png().toBuffer();
  fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const entries = [];
  for (const size of sizes) {
    const buf = await sharp(svg, { density: 96 }).resize(size, size).png().toBuffer();
    entries.push({ size, buf });
  }
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), packIco(entries));
  console.log('icon.png', png512.length, 'icon.ico', fs.statSync(path.join(buildDir, 'icon.ico')).size, 'sizes', sizes.join(','));
})().catch((e) => { console.error(e); process.exit(1); });
