'use strict';
/**
 * 轻量流式 ZIP 写入器（仅 STORE，不压缩、不把全部内容缓存在内存中）。
 * 每个文件写入后即可释放缓冲区，适合数万页面、数 GB 的 EPUB 导出；
 * 当条目数/中央目录偏移超过 32 位上限时自动输出 ZIP64 记录。
 */
const fs = require('fs');
const { once } = require('events');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(d = new Date()) {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, date };
}

class ZipWriter {
  constructor(outPath, opts = {}) {
    this.outPath = outPath;
    this.out = fs.createWriteStream(outPath);
    this.offset = 0;
    this.entries = [];
    this.usedZip64 = false;
    // 测试时可注入更小的阈值以覆盖 ZIP64 分支
    this.offsetLimit = Number.isFinite(opts.offsetLimit) ? opts.offsetLimit : 0xFFFFFFFF;
    this.entryLimit = Number.isFinite(opts.entryLimit) ? opts.entryLimit : 0xFFFF;
    const dt = dosDateTime();
    this.dosTime = dt.time;
    this.dosDate = dt.date;
    this.closed = false;
  }

  async _write(buf) {
    this.offset += buf.length;
    if (!this.out.write(buf)) await once(this.out, 'drain');
  }

  /** 追加一个文件（STORE，不压缩）。 */
  async addFile(name, data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data == null ? '' : data), 'utf8');
    if (buf.length >= 0xFFFFFFFF) throw new Error('單個檔案超過 4GB，無法寫入：' + name);
    const nameBuf = Buffer.from(String(name), 'utf8');
    const crc = crc32(buf);
    const offset = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); // 本地文件头签名
    header.writeUInt16LE(20, 4); // 解压所需版本
    header.writeUInt16LE(0x0800, 6); // 文件名 UTF-8
    header.writeUInt16LE(0, 8); // 压缩方法：STORE
    header.writeUInt16LE(this.dosTime, 10);
    header.writeUInt16LE(this.dosDate, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(buf.length, 18);
    header.writeUInt32LE(buf.length, 22);
    header.writeUInt16LE(nameBuf.length, 26);
    header.writeUInt16LE(0, 28); // extra 长度
    await this._write(header);
    await this._write(nameBuf);
    await this._write(buf);
    this.entries.push({ nameBuf, crc, size: buf.length, offset });
  }

  async finalize() {
    const parts = [];
    let cdSize = 0;
    for (const e of this.entries) {
      const needOffset64 = e.offset >= this.offsetLimit;
      if (needOffset64) this.usedZip64 = true;
      const extra = needOffset64 ? Buffer.alloc(12) : Buffer.alloc(0);
      if (needOffset64) {
        extra.writeUInt16LE(0x0001, 0); // ZIP64 扩展字段
        extra.writeUInt16LE(8, 2);
        extra.writeBigUInt64LE(BigInt(e.offset), 4);
      }
      const h = Buffer.alloc(46 + e.nameBuf.length + extra.length);
      let p = 0;
      h.writeUInt32LE(0x02014b50, p); p += 4; // 中央目录签名
      h.writeUInt16LE(needOffset64 ? 45 : 20, p); p += 2; // version made by
      h.writeUInt16LE(needOffset64 ? 45 : 20, p); p += 2; // version needed
      h.writeUInt16LE(0x0800, p); p += 2;
      h.writeUInt16LE(0, p); p += 2; // STORE
      h.writeUInt16LE(this.dosTime, p); p += 2;
      h.writeUInt16LE(this.dosDate, p); p += 2;
      h.writeUInt32LE(e.crc, p); p += 4;
      h.writeUInt32LE(e.size, p); p += 4;
      h.writeUInt32LE(e.size, p); p += 4;
      h.writeUInt16LE(e.nameBuf.length, p); p += 2;
      h.writeUInt16LE(extra.length, p); p += 2;
      h.writeUInt16LE(0, p); p += 2; // comment len
      h.writeUInt16LE(0, p); p += 2; // disk start
      h.writeUInt16LE(0, p); p += 2; // internal attrs
      h.writeUInt32LE(0, p); p += 4; // external attrs
      h.writeUInt32LE(needOffset64 ? 0xFFFFFFFF : e.offset, p); p += 4;
      e.nameBuf.copy(h, p); p += e.nameBuf.length;
      if (extra.length) { extra.copy(h, p); p += extra.length; }
      parts.push(h);
      cdSize += h.length;
    }
    const cdOffset = this.offset;
    for (const part of parts) await this._write(part);
    this.offset = cdOffset + cdSize;

    const count = this.entries.length;
    const bigEntries = count > this.entryLimit;
    const bigCdSize = cdSize >= 0xFFFFFFFF;
    const bigCdOffset = cdOffset >= 0xFFFFFFFF;
    const needZip64 = bigEntries || bigCdSize || bigCdOffset || this.usedZip64;

    if (needZip64) {
      const z64Offset = this.offset;
      const z64 = Buffer.alloc(56);
      z64.writeUInt32LE(0x06064b50, 0);
      z64.writeBigUInt64LE(44n, 4); // 此字段之后的记录长度
      z64.writeUInt16LE(45, 12);
      z64.writeUInt16LE(45, 14);
      z64.writeUInt32LE(0, 16);
      z64.writeUInt32LE(0, 20);
      z64.writeBigUInt64LE(BigInt(count), 24);
      z64.writeBigUInt64LE(BigInt(count), 32);
      z64.writeBigUInt64LE(BigInt(cdSize), 40);
      z64.writeBigUInt64LE(BigInt(cdOffset), 48);
      await this._write(z64);
      const loc = Buffer.alloc(20);
      loc.writeUInt32LE(0x07064b50, 0);
      loc.writeUInt32LE(0, 4);
      loc.writeBigUInt64LE(BigInt(z64Offset), 8);
      loc.writeUInt32LE(1, 16);
      await this._write(loc);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(bigEntries ? 0xFFFF : count, 8);
    eocd.writeUInt16LE(bigEntries ? 0xFFFF : count, 10);
    eocd.writeUInt32LE(bigCdSize ? 0xFFFFFFFF : cdSize, 12);
    eocd.writeUInt32LE(bigCdOffset ? 0xFFFFFFFF : cdOffset, 16);
    eocd.writeUInt16LE(0, 20);
    await this._write(eocd);

    await new Promise((resolve, reject) => {
      this.out.on('error', reject);
      this.out.end(() => { this.closed = true; resolve(); });
    });
  }

  async abort() {
    if (this.closed) return;
    try { this.out.destroy(); } catch (e) { /* ignore */ }
    try { await fs.promises.unlink(this.outPath); } catch (e) { /* ignore */ }
  }
}

module.exports = { ZipWriter, crc32 };
