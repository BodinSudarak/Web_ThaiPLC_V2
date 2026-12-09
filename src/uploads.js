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
  constructor(baseDir) {
    this.dir = path.resolve(baseDir);
    fs.mkdirSync(this.dir, { recursive: true });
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
    fs.writeFileSync(full, det.buf);
    return { name, url: `/uploads/${name}`, mime: det.mime, size: det.buf.length };
  }

  resolve(filename) {
    const base = path.basename(String(filename || ''));
    if (!SAFE_NAME_RE.test(base)) return null;
    const full = path.resolve(this.dir, base);
    if (!full.startsWith(this.dir + path.sep)) return null;
    if (!fs.existsSync(full)) return null;
    const ext = path.extname(base).toLowerCase();
    return { full, mime: MIME_MAP[ext] || 'application/octet-stream', isSvg: ext === '.svg' };
  }

  removeByUrl(url) {
    const m = String(url || '').match(/^\/uploads\/([a-z0-9_.-]+)$/);
    if (!m) return false;
    const info = this.resolve(m[1]);
    if (!info) return false;
    try { fs.unlinkSync(info.full); return true; } catch { return false; }
  }
}

module.exports = { UploadManager, detectImage, sanitizeSvg };
