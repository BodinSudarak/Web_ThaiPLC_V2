// จัดการอัปโหลดรูปภาพอย่างปลอดภัย (โลโก้บริษัทลูกค้า + รูปแปลน/Floor Plan) — ตรวจชนิดไฟล์จริง, ขนาดไฟล์, ล้าง XSS ใน SVG และป้องกัน Path Traversal
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

const SAFE_NAME_RE = /^[a-z0-9_-]{3,40}\.(png|jpg|webp|svg)$/;

function sanitizeSvg(buf) {
  let s = buf.toString('utf8');
  if (!/<svg[\s>]/i.test(s)) throw new Error('ไฟล์ SVG ไม่ถูกต้อง');
  // ตัด script, foreignObject, iframe, event handlers (on*="..."), javascript: URLs
  s = s.replace(/<\s*(script|foreignObject|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(script|foreignObject|iframe|object|embed)[^>]*\/?\s*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/(href|xlink:href)\s*=\s*["']\s*(javascript|vbscript|data\s*:\s*text\/html)[^"']*["']/gi, '');
  return Buffer.from(s, 'utf8');
}

function detectImage(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 8) throw new Error('ข้อมูลไฟล์รูปภาพไม่ถูกต้อง');
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png', buf };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
    return { ext: '.jpg', mime: 'image/jpeg', buf };
  }
  // WebP: RIFF....WEBP
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp', buf };
  }
  // SVG
  const head = buf.slice(0, 512).toString('utf8').trim();
  if (declaredMime.includes('svg') || /^<\?xml/i.test(head) || /<svg[\s>]/i.test(head)) {
    return { ext: '.svg', mime: 'image/svg+xml', buf: sanitizeSvg(buf) };
  }
  throw new Error('รองรับเฉพาะไฟล์รูปภาพ PNG, JPG, WebP หรือ SVG เท่านั้น');
}

function decodeDataUri(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!m) throw new Error('รูปแบบข้อมูลรูปภาพไม่ถูกต้อง (ต้องเป็น Data URL base64)');
  const mime = m[1].toLowerCase();
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  return { mime, buf };
}

class UploadManager {
  constructor(baseDir, store = null) {
    this.dir = path.resolve(baseDir);
    this.db = store ? (store.db || store) : null;
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch {}
    if (this.db) {
      this.db.exec(`CREATE TABLE IF NOT EXISTS uploaded_files (
        name TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        data TEXT NOT NULL,
        size INTEGER DEFAULT 0,
        created INTEGER NOT NULL
      )`);
    }
  }

  saveDataUrl(dataUrl, { prefix = 'img', maxBytes = 2 * 1024 * 1024 } = {}) {
    const { mime, buf } = decodeDataUri(dataUrl);
    if (buf.length > maxBytes) {
      const mb = (maxBytes / 1048576).toFixed(1).replace(/\.0$/, '');
      throw new Error(`ไฟล์รูปใหญ่เกินไป (จำกัดไม่เกิน ${mb} MB)`);
    }
    const det = detectImage(buf, mime);
    if (det.buf.length > maxBytes) throw new Error('ไฟล์รูปใหญ่เกินขีดจำกัด');
    const safePrefix = String(prefix || 'img').replace(/[^a-z0-9_-]/gi, '').slice(0, 12) || 'img';
    const name = `${safePrefix}_${crypto.randomBytes(6).toString('hex')}${det.ext}`;
    const full = path.join(this.dir, name);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(full, det.buf);
    } catch {}
    if (this.db) {
      this.db.prepare(
        'INSERT OR REPLACE INTO uploaded_files (name, mime, data, size, created) VALUES (?,?,?,?,?)'
      ).run(name, det.mime, det.buf.toString('base64'), det.buf.length, Date.now());
    }
    return { name, url: `/uploads/${name}`, mime: det.mime, size: det.buf.length };
  }

  resolve(filename) {
    const base = path.basename(String(filename || ''));
    if (!SAFE_NAME_RE.test(base)) return null;
    const ext = path.extname(base).toLowerCase();
    const isSvg = ext === '.svg';
    const full = path.resolve(this.dir, base);
    if (!full.startsWith(this.dir + path.sep)) return null;
    if (fs.existsSync(full)) {
      return { full, mime: MIME_MAP[ext] || 'application/octet-stream', isSvg };
    }
    if (this.db) {
      const row = this.db.prepare('SELECT mime, data FROM uploaded_files WHERE name=?').get(base);
      if (row && row.data) {
        const buf = Buffer.from(row.data, 'base64');
        try {
          fs.mkdirSync(this.dir, { recursive: true });
          fs.writeFileSync(full, buf);
        } catch {}
        return { full, buf, mime: row.mime || MIME_MAP[ext] || 'application/octet-stream', isSvg };
      }
    }
    return null;
  }

  removeByUrl(url) {
    const m = String(url || '').match(/^\/uploads\/([a-z0-9_.-]+)$/);
    if (!m) return false;
    const base = path.basename(m[1]);
    if (!SAFE_NAME_RE.test(base)) return false;
    let removed = false;
    if (this.db) {
      try {
        const r = this.db.prepare('DELETE FROM uploaded_files WHERE name=?').run(base);
        if (r && r.changes > 0) removed = true;
      } catch {}
    }
    const full = path.resolve(this.dir, base);
    if (full.startsWith(this.dir + path.sep) && fs.existsSync(full)) {
      try { fs.unlinkSync(full); removed = true; } catch {}
    }
    return removed;
  }
}

module.exports = { UploadManager, detectImage, sanitizeSvg };
