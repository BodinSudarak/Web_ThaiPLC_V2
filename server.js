// ThaiPLC IoT V2 — Dashboard หลายโรง · Topic/Payload กำหนดเอง · ปุ่มสั่ง ON/OFF · ป้อนค่า · ผู้ใช้แยกตามโรง
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { open } = require('./src/db');
const { MqttManager, subsOfWidget, itemBroker } = require('./src/mqttman');
const { DataLogger } = require('./src/logger');
const { itemSrc, logValue, allItems } = require('./src/vals');
const { SceneEngine } = require('./src/scenes');
const { AlarmEngine, fmtTime, renderTpl, TPL_OPEN, TPL_RECOVER } = require('./src/alarms');
const { Telegram } = require('./src/telegram');
const { BackupManager } = require('./src/backup');
const { AuditLog } = require('./src/audit');
const { MqttExplorer } = require('./src/explorer');
const { createTelegramCommands } = require('./src/tg-commands');
const { ReportManager } = require('./src/reports');
const { VirtualTagEngine, parseFormula, evalFormula } = require('./src/calc');
const { UploadManager } = require('./src/uploads');
const { Translator } = require('./src/translate');
const { TursoSync } = require('./src/turso-sync');

const DIR = __dirname;
const CONFIG = JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8'));
const DB_FILE = path.resolve(DIR, process.env.DB_FILE || CONFIG.dbFile || 'data/thaiplc-v2.db');
const store = open(DB_FILE, CONFIG);
const turso = new TursoSync(store.db, CONFIG.turso || {});
if (turso.enabled) { turso.paused = true; turso.attach(); }
const mq = new MqttManager(store);
const logger = new DataLogger(store, mq);
const tg = new Telegram(store);
const backup = new BackupManager(store, DB_FILE);
const audit = new AuditLog(store);
const explorer = new MqttExplorer(store);
const uploads = new UploadManager(path.join(path.dirname(DB_FILE), 'uploads'), store);
const translator = new Translator(store);
const calc = new VirtualTagEngine(store, mq, logger);
let scenes = null;
// แจ้งหน้าเว็บทุกเครื่องเมื่อมีแจ้งเตือนเปลี่ยน (ให้แต่ละเครื่องโหลดรายการใหม่ตามสิทธิ์ของตัวเอง)
const alarms = new AlarmEngine(store, mq, logger, tg, (e) => broadcast('alarm', e));
const reports = new ReportManager(store, mq, alarms, tg);
createTelegramCommands({ store, mq, logger, alarms, tg, getCalc: () => calc });

// ---------------- Session (คุกกี้ลงลายเซ็น) ----------------
let secret = store.getSetting('secret');
if (!secret) { secret = crypto.randomBytes(32).toString('hex'); store.setSetting('secret', secret); }
const SESSION_DAYS = 30;
const sign = (d) => crypto.createHmac('sha256', secret).update(d).digest('base64url');
const pwTag = (u) => String(u.pw || '').slice(-12);   // เปลี่ยนรหัสผ่านแล้ว Session เก่าใช้ไม่ได้
function sessionUser(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([\w-]+)\.([\w-]+)/);
  if (!m || sign(m[1]) !== m[2]) return null;
  let s; try { s = JSON.parse(Buffer.from(m[1], 'base64url').toString()); } catch { return null; }
  if (!s || s.exp < Date.now()) return null;
  if (s.u === '__guest') return gen().allowGuest ? guestUser() : null;   // เข้าดูแบบไม่ใช้รหัส
  const u = store.user(s.u);
  return u && pwTag(u) === s.h ? u : null;
}
const gen = () => ({ siteName: 'ThaiPLC IoT', allowGuest: false, logoUrl: '', ...store.getSetting('general', {}) });
const guestUser = () => ({ id: '__guest', name: 'ผู้เยี่ยมชม', username: 'guest', role: 'viewer', sites: store.sites().map((x) => x.id), pw: '', guest: true });
const cookieFor = (u) => { const d = Buffer.from(JSON.stringify({ u: u.id, h: pwTag(u), exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url'); return `sid=${d}.${sign(d)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`; };

// ---------------- สิทธิ์ ----------------
const ROLES = ['admin', 'site_admin', 'operator', 'viewer'];
const isAdmin = (u) => u.role === 'admin';
const siteIds = (u) => (isAdmin(u) ? store.sites().map((s) => s.id) : u.sites);
const canSee = (u, sid) => isAdmin(u) || u.sites.includes(sid);
const canEdit = (u, sid) => isAdmin(u) || (u.role === 'site_admin' && u.sites.includes(sid));
const canCtl = (u, sid) => isAdmin(u) || (['site_admin', 'operator'].includes(u.role) && u.sites.includes(sid));
const siteOfGroup = (gid) => (store.group(gid) || {}).site;
const siteOfWidget = (w) => siteOfGroup(w.group);
const pubUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, sites: u.sites, guest: !!u.guest });
class HttpError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const deny = (msg = 'ไม่มีสิทธิ์ทำรายการนี้', extra) => { throw new HttpError(403, msg, extra); };
const need = (cond, msg, extra) => { if (!cond) deny(msg, extra); };
const bad = (msg) => { throw new HttpError(400, msg); };

// ผู้ดูแลโรงจัดการผู้ใช้ได้เฉพาะคนที่อยู่ในโรงของตัวเองเท่านั้น
function canManageUser(actor, target) {
  if (isAdmin(actor)) return true;
  if (actor.role !== 'site_admin' || !target) return false;
  return target.role !== 'admin' && target.sites.length > 0 && target.sites.every((s) => actor.sites.includes(s));
}

// Topic ที่ผู้ใช้แต่ละคนเห็นได้ (จากการ์ดในโรงที่มีสิทธิ์) — ใช้กรองค่าสดก่อนส่งให้เบราว์เซอร์
let cfgVer = 1;
const visCache = new Map();
let userCache = null;
function getCachedUser(uid) {
  if (!userCache) userCache = new Map(store.users().map((u) => [u.id, u]));
  return userCache.get(uid) || null;
}
const clearUserCache = () => { userCache = null; };
function visibleKeys(u) {
  const c = visCache.get(u.id);
  if (c && c.ver === cfgVer && c.role === u.role && c.sites === u.sites.join()) return c.keys;
  const sids = new Set(siteIds(u)), sites = new Map(store.sites().map((s) => [s.id, s])), keys = new Set();
  const groups = new Map(store.groups().map((g) => [g.id, g]));
  for (const w of store.widgets()) {
    const g = groups.get(w.group); if (!g || !sids.has(g.site)) continue;
    for (const x of subsOfWidget(store, w, sites.get(g.site))) keys.add(x.b + '\n' + x.t);
  }
  visCache.set(u.id, { ver: cfgVer, role: u.role, sites: u.sites.join(), keys });
  return keys;
}
const changed = () => { cfgVer++; mq.sync(); logger.refresh(); alarms.refresh(); if (scenes) scenes.refresh(); calc.refresh(); broadcast('config', { ver: cfgVer }); };

// ---------------- Express ----------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
const jsonDefault = express.json({ limit: '1mb' });
const bigJson = express.json({ limit: '8mb' });
const BIG_JSON_PATHS = new Set(['/api/settings/logo', '/api/uploads/floorplan']);
app.use((req, res, next) => (BIG_JSON_PATHS.has(req.path) ? bigJson : jsonDefault)(req, res, next));
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); next(); });
const wrap = (fn) => (req, res) => { try { const r = fn(req, res); if (r && r.then) r.then((v) => v !== undefined && !res.headersSent && res.json(v)).catch((e) => fail(res, e)); else if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { fail(res, e); } };
const fail = (res, e) => { if (!(e instanceof HttpError)) console.error(e); const st = Number.isInteger(e.code) ? e.code : (Number.isInteger(e.status) ? e.status : 500); res.status(st).json({ error: e.message || 'เกิดข้อผิดพลาด', ...(e.extra || {}) }); };
const ipOf = (req) => req.headers['cf-connecting-ip'] || req.ip;
const auditReq = (req, info) => audit.record({ actorId: req.u ? req.u.id : '', actorName: req.u ? (req.u.name || req.u.username) : '', ip: ipOf(req), ...info });

// ---------- Control PIN (เก็บแบบ scrypt hash · ไม่เก็บ plaintext) ----------
const PIN_RE = /^\d{4,6}$/;
const getUserPins = () => store.getSetting('controlPins', {});
const getSitePins = () => store.getSetting('sitePins', {});
const pinTries = new Map();
function verifyControlPin(u, sid, pin) {
  const k = `${u.id}:${sid || ''}`, t = pinTries.get(k) || { n: 0, at: 0 };
  if (t.n >= 5 && Date.now() - t.at < 60000) throw new HttpError(429, 'ใส่รหัส PIN ผิดหลายครั้ง กรุณารอ 1 นาที', { needPin: true });
  const up = getUserPins()[u.id], sp = getSitePins(), hash = up || (sid && sp[sid]) || sp._global || '';
  if (!hash) deny('ยังไม่ได้ตั้งรหัส PIN สั่งงาน (ตั้งได้ที่ บัญชีของฉัน หรือ หน้าตั้งค่า)', { needPin: true, noPinConfigured: true });
  const p = String(pin ?? '').trim();
  if (!p) deny('กรุณาใส่รหัส PIN 4–6 หลักก่อนสั่งงาน', { needPin: true });
  if (!store.checkHash(hash, p)) {
    pinTries.set(k, { n: (Date.now() - t.at < 60000 ? t.n : 0) + 1, at: Date.now() });
    return false;
  }
  pinTries.delete(k);
  return true;
}

// ---------- Login ----------
const tries = new Map();
app.post('/api/login', wrap((req, res) => {
  const ip = ipOf(req), t = tries.get(ip) || { n: 0, at: 0 };
  if (t.n >= 5 && Date.now() - t.at < 60000) throw new HttpError(429, 'ใส่รหัสผิดหลายครั้ง กรุณารอ 1 นาที');
  const { username, password } = req.body || {};
  const u = store.userByName(String(username || '').trim());
  if (!u || !store.checkHash(u.pw, String(password || ''))) {
    tries.set(ip, { n: (Date.now() - t.at < 60000 ? t.n : 0) + 1, at: Date.now() });
    console.log(`[login] ไม่สำเร็จ ${new Date().toLocaleString('th-TH')} ผู้ใช้="${String(username || '').slice(0, 40)}" IP=${ip}`);
    audit.record({ actorName: String(username || '').slice(0, 40), ip, category: 'auth', action: 'login_fail', target: 'login', detail: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', ok: 0 });
    throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  tries.delete(ip);
  res.setHeader('Set-Cookie', cookieFor(u));
  audit.record({ actorId: u.id, actorName: u.name || u.username, ip, category: 'auth', action: 'login_ok', target: u.username, detail: `สิทธิ์ ${u.role}` });
  return { ok: true, user: pubUser(u) };
}));
// ข้อมูลที่หน้า Login ต้องใช้ (ไม่ต้อง Login)
app.get('/api/public', (req, res) => { const g = gen(); res.json({ siteName: g.siteName, allowGuest: !!g.allowGuest, logoUrl: g.logoUrl || '', theme: store.getSetting('theme', null) }); });
// PWA Manifest แบบไดนามิก (ใช้ชื่อระบบและสีธีมที่ตั้งไว้ในหน้าตั้งค่า)
app.get('/manifest.json', (req, res) => {
  const g = gen(), th = store.getSetting('theme', null) || {};
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.json({
    name: g.siteName || 'ThaiPLC IoT',
    short_name: (g.siteName || 'ThaiPLC IoT').slice(0, 20),
    description: 'Multi-site Industrial MQTT SCADA Monitoring & Control',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#EEF3FB',
    theme_color: th.a || '#1E88E5',
    icons: [
      { src: '/assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  });
});
// เสิร์ฟรูปที่อัปโหลดอย่างปลอดภัย (โลโก้บริษัท + รูปแปลน) · ป้องกัน path traversal & SVG script
app.get('/uploads/:file', (req, res) => {
  const info = uploads.resolve(req.params.file);
  if (!info) return res.status(404).end();
  res.setHeader('Content-Type', info.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  if (info.isSvg) res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  if (info.buf) return res.send(info.buf);
  res.sendFile(info.full);
});
app.post('/api/login/guest', wrap((req, res) => {
  if (!gen().allowGuest) deny('ระบบนี้ไม่เปิดให้เข้าดูแบบไม่ใช้รหัส');
  res.setHeader('Set-Cookie', cookieFor(guestUser()));
  audit.record({ actorId: '__guest', actorName: 'ผู้เยี่ยมชม', ip: ipOf(req), category: 'auth', action: 'login_guest', target: 'guest' });
  return { ok: true };
}));
app.post('/api/logout', (req, res) => {
  const u = sessionUser(req);
  if (u) audit.record({ actorId: u.id, actorName: u.name || u.username, ip: ipOf(req), category: 'auth', action: 'logout', target: u.username });
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.json({ ok: true });
});

// ---------- Healthcheck (ไม่ต้อง Login · สำหรับ Uptime Monitor) ----------
app.get('/healthz', (req, res) => {
  const st = mq.status(), vals = Object.values(st);
  res.json({ ok: true, uptimeSec: Math.floor(process.uptime()), brokersConnected: vals.filter((x) => x.connected).length, brokersTotal: vals.length, now: Date.now() });
});

// ---------- หน้าเว็บ ----------
const PUB = path.join(DIR, 'public');
app.get(['/', '/index.html'], (req, res) => (sessionUser(req) ? res.sendFile(path.join(PUB, 'index.html')) : res.redirect('/login.html')));
app.use(express.static(PUB, { index: false, maxAge: 0 }));

// ---------- ต้อง Login ----------
app.use('/api', (req, res, next) => {
  const u = sessionUser(req); if (!u) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' }); req.u = u;
  if (u.guest && (req.method !== 'GET' || /^\/(alarms|users|brokers|telegram|settings|backup|scenes|system|audit|pin|explorer|reports|calc|uploads)/.test(req.path))) return res.status(403).json({ error: 'ผู้เยี่ยมชมดูได้อย่างเดียว' });
  next();
});

app.get('/api/me', wrap((req) => pubUser(req.u)));
app.post('/api/me/password', wrap((req, res) => {
  const { current, password, username } = req.body || {};
  need(store.checkHash(req.u.pw, String(current || '')), 'รหัสผ่านเดิมไม่ถูกต้อง');
  const nu = String(username || '').trim();
  if (!password && !nu) bad('ใส่ชื่อผู้ใช้ใหม่ หรือ รหัสผ่านใหม่');
  if (password && String(password).length < 6) bad('รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร');
  if (nu) { if (!/^[\w.@-]{3,40}$/.test(nu)) bad('ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 . _ - @ (3–40 ตัว)'); const o = store.userByName(nu); if (o && o.id !== req.u.id) bad('ชื่อผู้ใช้นี้มีคนใช้แล้ว'); }
  store.saveUser({ ...req.u, username: nu || req.u.username, ...(password ? { password } : {}) });
  clearUserCache();
  res.setHeader('Set-Cookie', cookieFor(store.user(req.u.id)));
  auditReq(req, { category: 'auth', action: 'password_change', target: nu || req.u.username, detail: password ? 'เปลี่ยนรหัสผ่าน' : 'เปลี่ยนชื่อผู้ใช้' });
  return { ok: true };
}));

// ---------- Control PIN (ตั้ง PIN ส่วนตัว / PIN กลาง / PIN รายโรง) ----------
app.get('/api/pin/status', wrap((req) => {
  const up = getUserPins(), sp = getSitePins(), sids = siteIds(req.u);
  const sitePins = {}; for (const sid of sids) sitePins[sid] = !!sp[sid];
  return { hasUserPin: !!up[req.u.id], hasGlobalPin: !!sp._global, sitePins };
}));
app.post('/api/me/pin', wrap((req) => {
  const { current, pin, clear } = req.body || {};
  need(store.checkHash(req.u.pw, String(current || '')), 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  const map = { ...getUserPins() };
  if (clear || !String(pin || '').trim()) {
    delete map[req.u.id];
    store.setSetting('controlPins', map);
    auditReq(req, { category: 'auth', action: 'pin_change', target: req.u.username, detail: 'ลบ PIN สั่งงานส่วนตัว' });
    return { ok: true, hasUserPin: false };
  }
  const p = String(pin).trim();
  if (!PIN_RE.test(p)) bad('รหัส PIN ต้องเป็นตัวเลข 4–6 หลัก');
  map[req.u.id] = store.hashPw(p);
  store.setSetting('controlPins', map);
  auditReq(req, { category: 'auth', action: 'pin_change', target: req.u.username, detail: 'ตั้ง/เปลี่ยน PIN สั่งงานส่วนตัว' });
  return { ok: true, hasUserPin: true };
}));
app.post('/api/settings/pin', wrap((req) => {
  const { scope = 'global', pin, clear } = req.body || {};
  const isGlobal = scope === 'global' || scope === '_global';
  if (isGlobal) need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบที่ตั้ง PIN กลางได้');
  else need(store.site(scope) && canEdit(req.u, scope), 'ไม่มีสิทธิ์ตั้ง PIN ของโรงนี้');
  const key = isGlobal ? '_global' : String(scope);
  const map = { ...getSitePins() };
  const sName = isGlobal ? 'ค่ากลางทุกระบบ' : (store.site(scope).name || scope);
  if (clear || !String(pin || '').trim()) {
    delete map[key];
    store.setSetting('sitePins', map);
    auditReq(req, { site: isGlobal ? '' : key, category: 'admin', action: 'settings_pin', target: sName, detail: 'ลบ PIN สั่งงาน' });
    return { ok: true, configured: false };
  }
  const p = String(pin).trim();
  if (!PIN_RE.test(p)) bad('รหัส PIN ต้องเป็นตัวเลข 4–6 หลัก');
  map[key] = store.hashPw(p);
  store.setSetting('sitePins', map);
  auditReq(req, { site: isGlobal ? '' : key, category: 'admin', action: 'settings_pin', target: sName, detail: 'ตั้ง/เปลี่ยน PIN สั่งงาน' });
  return { ok: true, configured: true };
}));

// ข้อมูลทั้งหมดที่ผู้ใช้คนนี้เห็นได้
app.get('/api/state', wrap((req) => {
  const u = req.u, sids = new Set(siteIds(u));
  const sites = store.sites().filter((s) => sids.has(s.id));
  const groups = store.groups().filter((g) => sids.has(g.site));
  const gids = new Set(groups.map((g) => g.id));
  const widgets = store.widgets().filter((w) => gids.has(w.group));
  const keys = visibleKeys(u), st = mq.status();
  const last = [...mq.last.values()].filter((m) => keys.has(m.b + '\n' + m.t));
  const brokers = store.brokers().map((b) => isAdmin(u) ? { id: b.id, name: b.name, host: b.host, port: b.port, protocol: b.protocol, username: b.username, client_id: b.client_id, hasPassword: !!b.password, status: st[b.id] } : { id: b.id, name: b.name, status: { connected: (st[b.id] || {}).connected } });
  const g = gen();
  return { me: pubUser(u), sites, groups, widgets, brokers, last, ver: cfgVer, now: Date.now(), designW: store.getSetting('designW', 0), theme: store.getSetting('theme', null), siteName: g.siteName, logoUrl: g.logoUrl || '' };
}));
// ความกว้างอ้างอิงของ Dashboard (px ที่ซูม 100%) ใช้ย่อ/ขยายการ์ดทั้งหน้าให้พอดีจอ ไม่เพี้ยนเวลาซูม
app.post('/api/designw', wrap((req) => {
  const u = req.u, cur = store.getSetting('designW', 0), v = Math.round(+req.body.w || 0);
  need(isAdmin(u) || (!cur && u.role === 'site_admin'));
  if (!(v >= 600 && v <= 5000)) bad('ค่าความกว้างไม่ถูกต้อง');
  store.setSetting('designW', v); return { ok: true, designW: v };
}));

// แปลงค่าจริงที่ผู้ใช้ป้อน → ค่า Raw ที่ส่งไป PLC (กลับด้านของ Scale ที่ตั้งในรายการป้อนค่า)
const nz = (x, d) => (x === '' || x === null || x === undefined || !isFinite(+x)) ? d : +x;
function rawOf(it, v) {
  let r = v;
  if (it.sc === 'range') { const a = nz(it.rmin, 0), b = nz(it.rmax, 1), c = nz(it.emin, 0), d = nz(it.emax, 1); if (d === c) bad('ตั้งค่า Scale ไม่ถูกต้อง'); r = a + (v - c) * (b - a) / (d - c); }
  else if (it.sc === 'lin') { const m = nz(it.mul, 1); if (m === 0) bad('ตั้งค่า Scale ไม่ถูกต้อง'); r = (v - nz(it.add, 0)) / m; }
  else return String(v);
  const dec = Math.max(0, Math.min(6, nz(it.rdec, 0) | 0));
  return String(Number(r.toFixed(dec)));
}
// ---------- โรง ----------
app.post('/api/sites', wrap((req) => {
  const u = req.u, s = req.body || {};
  need(isAdmin(u), 'เฉพาะผู้ดูแลระบบที่เพิ่ม/แก้ไขโรงได้');
  if (!String(s.name || '').trim()) bad('กรุณาใส่ชื่อโรง');
  if (!store.broker(s.broker)) s.broker = (store.brokers()[0] || {}).id;
  const sid = store.saveSite({ id: s.id, name: String(s.name).trim(), note: String(s.note || '').trim(), broker: s.broker });
  auditReq(req, { site: sid, category: 'dashboard', action: 'site_save', target: String(s.name).trim(), detail: s.id ? 'แก้ไขโรง' : 'เพิ่มโรงใหม่' });
  changed(); return { ok: true, id: sid };
}));
app.delete('/api/sites/:id', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบที่ลบโรงได้');
  if (store.sites().length <= 1) bad('ต้องมีอย่างน้อย 1 โรง');
  const old = store.site(req.params.id);
  store.deleteSite(req.params.id);
  for (const x of store.users()) if (x.sites.includes(req.params.id)) store.saveUser({ ...x, sites: x.sites.filter((s) => s !== req.params.id) });
  clearUserCache();
  auditReq(req, { site: req.params.id, category: 'dashboard', action: 'site_delete', target: old ? old.name : req.params.id });
  changed(); return { ok: true };
}));

// ---------- กลุ่ม ----------
app.post('/api/groups', wrap((req) => {
  const g = req.body || {}, old = g.id && store.group(g.id), site = old ? old.site : g.site;
  need(store.site(site) && canEdit(req.u, site));
  if (!String(g.name || '').trim()) bad('กรุณาใส่ชื่อกลุ่ม');
  const gid = store.saveGroup({ id: old ? g.id : null, site, name: String(g.name).trim(), color: /^#[0-9a-f]{6}$/i.test(g.color) ? g.color : '#1E88E5' });
  auditReq(req, { site, category: 'dashboard', action: 'group_save', target: String(g.name).trim(), detail: old ? 'แก้ไขกลุ่ม' : 'เพิ่มกลุ่มใหม่' });
  changed(); return { ok: true, id: gid };
}));
app.delete('/api/groups/:id', wrap((req) => {
  const g = store.group(req.params.id); need(g && canEdit(req.u, g.site));
  store.deleteGroup(g.id);
  auditReq(req, { site: g.site, category: 'dashboard', action: 'group_delete', target: g.name });
  changed(); return { ok: true };
}));

// ---------- การ์ด ----------
const cleanWidget = (w) => {
  const out = { id: String(w.id || store.id('w-')), group: w.group, type: w.type === 'text' ? 'text' : 'card', x: w.x | 0, y: w.y | 0, w: Math.max(1, Math.min(12, w.w | 0 || 3)), h: Math.max(3, Math.min(300, w.h | 0 || 20)), pin: !!w.pin, grad: String(w.grad || 'g1').slice(0, 10) };
  const hx = (c) => /^#[0-9a-f]{6}$/i.test(String(c || '')); if (w.gc && hx(w.gc.a) && hx(w.gc.b)) out.gc = { a: w.gc.a, b: w.gc.b };
  // ตำแหน่ง/ขนาดตัวอักษรของชิ้นส่วนในการ์ด
  if (w.broker && store.broker(String(w.broker))) out.broker = String(w.broker);
  if (w.hideFoot) out.hideFoot = true;
  for (const f of ['bw0', 'bh0']) if (+w[f] > 0) out[f] = Math.min(20000, Math.round(+w[f]));
  if (w.st && typeof w.st === 'object') { out.st = {}; for (const [k, x] of Object.entries(w.st).slice(0, 200)) if (x && typeof x === 'object') { const o = {}; for (const f of ['size', 'dx', 'dy', 'bw', 'bh']) if (isFinite(+x[f]) && x[f] !== null && x[f] !== '') o[f] = Math.max(-2000, Math.min(2000, +x[f])); if (Object.keys(o).length) out.st[String(k).slice(0, 60)] = o; } }
  if (out.type === 'text') out.text = w.text || {};
  else { out.name = String(w.name || '').slice(0, 100); out.items = Array.isArray(w.items) ? w.items.slice(0, 30) : []; }
  if (JSON.stringify(out).length > 120000) bad('ข้อมูลการ์ดใหญ่เกินไป');
  return out;
};
app.post('/api/widgets', wrap((req) => {
  const w = cleanWidget(req.body || {}), old = store.widget(w.id);
  need(store.group(w.group) && canEdit(req.u, siteOfGroup(w.group)));
  if (old) need(canEdit(req.u, siteOfWidget(old)));
  store.saveWidget(w);
  auditReq(req, { site: siteOfGroup(w.group), category: 'dashboard', action: 'widget_save', target: w.name || (w.type === 'text' ? 'กล่องข้อความ' : w.id), detail: old ? 'แก้ไขการ์ด' : 'เพิ่มการ์ดใหม่' });
  changed(); return { ok: true, id: w.id };
}));
app.post('/api/widgets/layout', wrap((req) => {
  const list = (req.body && req.body.list) || [];
  let sid = '';
  for (const l of list) { const old = store.widget(l.id); need(old && canEdit(req.u, siteOfWidget(old)) && store.group(l.group) && canEdit(req.u, siteOfGroup(l.group))); sid = sid || siteOfGroup(l.group); }
  store.saveLayout(list);
  if (list.length) auditReq(req, { site: sid, category: 'dashboard', action: 'widget_layout', target: `${list.length} การ์ด`, detail: 'จัดตำแหน่ง/ขนาดการ์ด' });
  changed(); return { ok: true };
}));
app.delete('/api/widgets/:id', wrap((req) => {
  const w = store.widget(req.params.id); need(w && canEdit(req.u, siteOfWidget(w)));
  const sid = siteOfWidget(w);
  store.deleteWidget(w.id); store.deleteLogsOf(w.id);
  auditReq(req, { site: sid, category: 'dashboard', action: 'widget_delete', target: w.name || w.id });
  changed(); return { ok: true };
}));

// ---------- สั่งงาน: ปุ่ม ON/OFF และป้อนค่า (Server ตรวจสิทธิ์และสร้าง Payload เอง) ----------
const ctlLabel = (w, it) => `${w.name || 'การ์ด'} · ${(it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || it.t}`;
function readPrevVal(w, it, bid) {
  const src = itemSrc(it);
  if (src) {
    const m = mq.last.get(bid + '\n' + src.topic);
    if (m) { try { const v = logValue(it, m.p); if (v !== null && v !== undefined) return String(v); } catch {} }
  }
  const k = w.id + ':' + it.id;
  if (logger.lastOut.has(k)) return String(logger.lastOut.get(k));
  return null;
}
// สั่งงานรายการในการ์ด (ใช้ทั้งจากหน้าเว็บ และจาก Scene)
async function execItem(w, it, action, value, by, meta = {}) {
  let topic, payload;
  if (it.t === 'sw' && (action === 'on' || action === 'off')) { topic = it.cmdTopic; payload = action === 'on' ? it.onPayload : it.offPayload; }
  else if (it.t === 'btn') {
    const m = it.mode || 'push';
    if (m === 'push' && action === 'press') payload = it.pressPayload;
    else if (m === 'momentary' && (action === 'press' || action === 'release')) payload = action === 'press' ? it.pressPayload : it.releasePayload;
    else if (m === 'toggle' && (action === 'on' || action === 'off')) payload = action === 'on' ? it.onPayload : it.offPayload;
    else bad('คำสั่งไม่ตรงกับรูปแบบปุ่ม');
    topic = it.cmdTopic; payload = String(payload ?? '');
  }
  else if (it.t === 'inp' && action === 'set') {
    const v = Number(value);
    if (!isFinite(v)) bad('กรุณาใส่ตัวเลข');
    if (v < +it.min || v > +it.max) bad(`ค่าต้องอยู่ระหว่าง ${it.min} – ${it.max}`);
    topic = it.cmdTopic; payload = String(it.tpl || '{value}').split('{value}').join(rawOf(it, v));
  } else bad('คำสั่งไม่ถูกต้อง');
  if (!String(topic || '').trim()) bad('ยังไม่ได้ตั้ง Topic ที่จะส่ง');
  const sid = siteOfWidget(w), site = store.site(sid);
  const bid = itemBroker(store, w, it, site);
  const prev = readPrevVal(w, it, bid);
  const qos = Number(it.qos) === 1 ? 1 : 0, retain = !!it.retain;
  await mq.publish(bid, String(topic).trim(), payload, { qos, retain });
  console.log(`[สั่งงาน] ${by} → ${topic} = ${payload}${qos || retain ? ` [QoS${qos}${retain ? ',Retain' : ''}]` : ''}`);
  // จำค่าที่สั่งล่าสุด (ใช้กับ Data Log ของรายการที่ไม่มี Topic สถานะ)
  logger.onOut(w, it, it.t === 'inp' ? Number(value) : (action === 'on' || action === 'press') ? 1 : 0);
  const newDisp = it.t === 'inp' ? `${value} (ส่ง: ${payload})` : `${action.toUpperCase()} (ส่ง: ${payload})`;
  audit.record({
    actorId: meta.actorId || (String(by || '').startsWith('Scene:') ? 'scene' : ''),
    actorName: by,
    ip: meta.ip || '',
    site: sid || '',
    category: 'control',
    action: 'publish',
    target: ctlLabel(w, it),
    detail: `${prev !== null ? `ค่าเดิม ${prev} → ` : ''}${newDisp} · Topic: ${topic}`
  });
  broadcast('out', { b: bid, t: topic, p: payload, ts: Date.now(), by }, (u) => isAdmin(u));
  return { topic, payload };
}
app.post('/api/publish', wrap(async (req) => {
  const { widget, item, action, value, pin } = req.body || {};
  const w = store.widget(widget), sid = w && siteOfWidget(w);
  need(w && canCtl(req.u, sid), 'ไม่มีสิทธิ์สั่งงานอุปกรณ์นี้');
  const it = (w.items || []).find((x) => x.id === item); if (!it) bad('ไม่พบรายการนี้ในการ์ด');
  const act = it.t === 'inp' ? 'set' : action;
  // ตรวจ PIN ฝั่ง Server เมื่อรายการตั้ง confirmMode = 'pin' (ยกเว้นจังหวะปล่อยปุ่ม momentary เพื่อความปลอดภัยไม่ให้ค้าง)
  const skipPin = it.t === 'btn' && it.mode === 'momentary' && act === 'release';
  if (it.confirmMode === 'pin' && !skipPin) {
    if (!verifyControlPin(req.u, sid, pin)) {
      auditReq(req, { site: sid, category: 'control', action: 'pin_fail', target: ctlLabel(w, it), detail: `ใส่รหัส PIN ไม่ถูกต้อง (${act})`, ok: 0 });
      deny('รหัส PIN ไม่ถูกต้อง', { needPin: true });
    }
  }
  // ปุ่ม Manual Scene / Macro บนหน้า Dashboard (รองรับ Confirm / PIN และบันทึก Audit Log)
  if (it.t === 'scene') {
    const sc = scenes.get(it.sceneId);
    if (!sc || sc.site !== sid) bad('ไม่พบ Scene ที่ผูกกับปุ่มนี้ในโรงนี้');
    const phase = (action === 'off' || it.scenePhase === 'off') ? 'off' : 'on';
    const res = await scenes.run(sc, phase, req.u.name || req.u.username);
    auditReq(req, { site: sid, category: 'scene', action: 'scene_manual', target: sc.name, detail: `สั่งรันจากปุ่ม "${it.text || 'Scene'}" (${phase}) · ${(res.out || []).length} คำสั่ง`, ok: res.ok ? 1 : 0 });
    return { ok: res.ok, sceneName: sc.name, out: res.out };
  }
  const r = await execItem(w, it, act, value, req.u.name || req.u.username, { actorId: req.u.id, ip: ipOf(req) });
  return { ok: true, ...r };
}));

// ---------- Scene (สั่งงานอัตโนมัติ) ----------
scenes = new SceneEngine(store, mq, logger, tg, execItem, (e) => broadcast('scene', e, (u) => isAdmin(u) || u.role === 'site_admin'));
const sceneSites = (u) => store.sites().map((s) => s.id).filter((sid) => canEdit(u, sid));
const S2 = (x, n = 200) => String(x ?? '').slice(0, n);
function cleanScene(b, u) {
  const sid = String(b.site || ''); need(store.site(sid) && canEdit(u, sid), 'ไม่มีสิทธิ์จัดการ Scene ของโรงนี้');
  const days = (d) => (Array.isArray(d) ? [...new Set(d.map(Number).filter((x) => x >= 0 && x <= 6))] : []);
  const cond = (c) => ({ type: ['val', 'time', 'range', 'offline'].includes(c.type) ? c.type : 'val', key: S2(c.key, 80), op: ['>', '>=', '<', '<=', '=', '!=', 'between', 'outside'].includes(c.op) ? c.op : '>', v: S2(c.v, 60), v2: S2(c.v2, 60), hyst: S2(c.hyst, 20), at: S2(c.at, 5), from: S2(c.from, 5), to: S2(c.to, 5), min: S2(c.min, 10), days: days(c.days) });
  const act = (a) => ({ type: ['item', 'mqtt', 'tg', 'wait'].includes(a.type) ? a.type : 'item', key: S2(a.key, 80), cmd: ['on', 'off', 'press', 'release', 'set'].includes(a.cmd) ? a.cmd : 'on', value: S2(a.value, 40), broker: S2(a.broker, 40), topic: S2(a.topic, 300), payload: S2(a.payload, 2000), qos: Number(a.qos) === 1 ? 1 : 0, retain: !!a.retain, text: S2(a.text, 2000), sec: Math.max(0, Math.min(3600, +a.sec || 0)) });
  const s = { id: String(b.id || store.id('sc-')), site: sid, name: S2(b.name, 100).trim() || 'Scene', enabled: !!b.enabled, manualOnly: !!b.manualOnly, logic: b.logic === 'or' ? 'or' : 'and',
    conds: (Array.isArray(b.conds) ? b.conds : []).slice(0, 20).map(cond), actions: (Array.isArray(b.actions) ? b.actions : []).slice(0, 20).map(act), offActions: (Array.isArray(b.offActions) ? b.offActions : []).slice(0, 20).map(act),
    offMode: b.offMode === 'cond' ? 'cond' : 'auto', offLogic: b.offLogic === 'or' ? 'or' : 'and', offConds: (Array.isArray(b.offConds) ? b.offConds : []).slice(0, 20).map(cond), offDelaySec: Math.max(0, Math.min(86400, +b.offDelaySec || 0)),
    delaySec: Math.max(0, Math.min(86400, +b.delaySec || 0)), cooldownSec: Math.max(0, Math.min(86400, +b.cooldownSec || 0)), days: days(b.days), from: S2(b.from, 5), to: S2(b.to, 5), note: S2(b.note, 500) };
  if (!s.manualOnly && !s.conds.length) bad('ต้องมีเงื่อนไขอย่างน้อย 1 ข้อ');
  if (!s.actions.length && !s.offActions.length) bad('ต้องมีคำสั่งอย่างน้อย 1 ข้อ');
  if (!s.manualOnly && s.offMode === 'cond' && !s.offConds.length) bad('ข้อ ③ เลือก “ตั้งเงื่อนไขเอง” แต่ยังไม่มีเงื่อนไข');
  return s;
}
app.get('/api/scenes/options', wrap((req) => {
  return { scenes: scenes.all().filter((s) => canCtl(req.u, s.site)).map((s) => ({ id: s.id, site: s.site, name: s.name, enabled: !!s.enabled, manualOnly: !!s.manualOnly })) };
}));
app.get('/api/scenes', wrap((req) => {
  const sids = new Set(sceneSites(req.u)); need(sids.size, 'ไม่มีสิทธิ์');
  return { scenes: scenes.all().filter((s) => sids.has(s.site)).map((s) => ({ ...s, status: scenes.status(s.id) })) };
}));
app.post('/api/scenes', wrap((req) => {
  const s = cleanScene(req.body || {}, req.u), old = scenes.get(s.id);
  if (old) need(canEdit(req.u, old.site), 'ไม่มีสิทธิ์แก้ Scene นี้');
  scenes.save(s);
  auditReq(req, { site: s.site, category: 'scene', action: 'scene_save', target: s.name, detail: old ? 'แก้ไข Scene' : 'สร้าง Scene ใหม่' });
  return { ok: true, id: s.id };
}));
app.post('/api/scenes/:id/enable', wrap((req) => {
  const s = scenes.get(req.params.id); need(s && canEdit(req.u, s.site), 'ไม่มีสิทธิ์');
  s.enabled = !!(req.body || {}).enabled; scenes.save(s);
  auditReq(req, { site: s.site, category: 'scene', action: 'scene_enable', target: s.name, detail: s.enabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน' });
  return { ok: true };
}));
app.post('/api/scenes/:id/test', wrap(async (req) => {
  const s = scenes.get(req.params.id); need(s && canEdit(req.u, s.site), 'ไม่มีสิทธิ์');
  const phase = (req.body || {}).phase === 'off' ? 'off' : 'on';
  auditReq(req, { site: s.site, category: 'scene', action: 'scene_test', target: s.name, detail: `ทดสอบ (${phase})` });
  return scenes.run(s, phase, 'ทดสอบโดย ' + (req.u.name || req.u.username));
}));
app.delete('/api/scenes/:id', wrap((req) => {
  const s = scenes.get(req.params.id); need(s && canEdit(req.u, s.site), 'ไม่มีสิทธิ์');
  scenes.remove(s.id);
  auditReq(req, { site: s.site, category: 'scene', action: 'scene_delete', target: s.name });
  return { ok: true };
}));
app.get('/api/scenes/log', wrap((req) => {
  let sids = sceneSites(req.u); need(sids.length, 'ไม่มีสิทธิ์');
  if (req.query.site) sids = sids.filter((x) => x === req.query.site);
  return scenes.history(sids, String(req.query.scene || ''), Math.max(0, +req.query.offset || 0), Math.min(500, +req.query.limit || 100));
}));

// ---------- ผู้ใช้ ----------
app.get('/api/users', wrap((req) => {
  need(isAdmin(req.u) || req.u.role === 'site_admin');
  return store.users().filter((x) => x.id === req.u.id || canManageUser(req.u, x)).map(pubUser);
}));
app.post('/api/users', wrap((req) => {
  const b = req.body || {}, actor = req.u, old = b.id && store.user(b.id);
  const t = { id: old ? old.id : null, name: String(b.name || '').trim(), username: String(b.username || '').trim(), role: ROLES.includes(b.role) ? b.role : 'viewer',
    sites: [...new Set((b.sites || []).filter((s) => store.site(s)))], password: b.password ? String(b.password) : '' };
  if (!t.name || !t.username) bad('กรุณาใส่ชื่อและ Username');
  if (!/^[\w.@-]{3,40}$/.test(t.username)) bad('Username ใช้ได้เฉพาะ a-z 0-9 . _ - @ ยาว 3–40 ตัว');
  if (!old && t.password.length < 6) bad('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
  if (old && t.password && t.password.length < 6) bad('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
  const dup = store.userByName(t.username); if (dup && dup.id !== t.id) bad('Username นี้มีคนใช้แล้ว');
  if (t.role === 'admin') t.sites = [];
  else if (!t.sites.length) bad('กรุณาเลือกโรงที่ผู้ใช้นี้เข้าได้อย่างน้อย 1 โรง');
  if (old) need(canManageUser(actor, old), 'ไม่มีสิทธิ์แก้ไขผู้ใช้นี้');
  need(canManageUser(actor, t), actor.role === 'site_admin' ? 'ผู้ดูแลโรงสร้างได้เฉพาะผู้ใช้ในโรงของตัวเอง (ไม่ใช่ผู้ดูแลระบบ)' : undefined);
  if (old && old.role === 'admin' && t.role !== 'admin' && store.users().filter((x) => x.role === 'admin').length <= 1) bad('ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');
  store.saveUser(t); clearUserCache(); cfgVer++;
  auditReq(req, { site: t.sites.length === 1 ? t.sites[0] : '', category: 'admin', action: 'user_save', target: `${t.name} (${t.username})`, detail: `${old ? 'แก้ไข' : 'เพิ่ม'}ผู้ใช้ · สิทธิ์ ${t.role}` });
  return { ok: true };
}));
app.delete('/api/users/:id', wrap((req) => {
  const t = store.user(req.params.id); need(t && canManageUser(req.u, t), 'ไม่มีสิทธิ์ลบผู้ใช้นี้');
  if (t.id === req.u.id) bad('ลบบัญชีของตัวเองไม่ได้');
  if (t.role === 'admin' && store.users().filter((x) => x.role === 'admin').length <= 1) bad('ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');
  store.deleteUser(t.id); clearUserCache();
  auditReq(req, { site: t.sites.length === 1 ? t.sites[0] : '', category: 'admin', action: 'user_delete', target: `${t.name} (${t.username})` });
  return { ok: true };
}));

// ---------- MQTT Broker (ผู้ดูแลระบบ) ----------
app.post('/api/brokers', wrap((req) => {
  need(isAdmin(req.u)); const b = req.body || {};
  if (!String(b.name || '').trim() || !String(b.host || '').trim()) bad('กรุณาใส่ชื่อและ Host');
  store.saveBroker({ id: b.id, name: String(b.name).trim(), host: String(b.host).trim(), port: +b.port || 1883, protocol: ['mqtt', 'mqtts', 'ws', 'wss'].includes(b.protocol) ? b.protocol : 'mqtt',
    username: String(b.username || ''), password: b.password ? String(b.password) : (b.clearPassword ? '' : null), client_id: String(b.client_id || '') });
  if (b.clearPassword && b.id) store.db.prepare("UPDATE brokers SET password='' WHERE id=?").run(b.id);
  auditReq(req, { category: 'admin', action: 'broker_save', target: String(b.name).trim(), detail: `${b.protocol || 'mqtt'}://${String(b.host).trim()}:${+b.port || 1883}` });
  changed(); return { ok: true };
}));
app.delete('/api/brokers/:id', wrap((req) => {
  need(isAdmin(req.u));
  if (store.brokers().length <= 1) bad('ต้องมีอย่างน้อย 1 Broker');
  const sitesM = new Map(store.sites().map((s) => [s.id, s])), groupsM = new Map(store.groups().map((g) => [g.id, g]));
  const using = store.widgets().filter((w) => { const g = groupsM.get(w.group), s = g && sitesM.get(g.site); return w.type === 'card' && allItems(w).some((it) => it.t !== 'txt' && it.t !== 'chart' && itemBroker(store, w, it, s) === req.params.id); });
  if (using.length) bad(`มีการ์ดที่ใช้ Broker นี้อยู่ ${using.length} ใบ (เช่น ${using[0].name || 'ไม่มีชื่อ'}) · เปลี่ยน Broker ในการ์ดก่อน`);
  // โรงที่เคยผูกกับ Broker นี้ (ค่าเริ่มต้นภายใน) ย้ายไปใช้ Broker อื่น
  const oldB = store.broker(req.params.id);
  const other = store.brokers().find((b) => b.id !== req.params.id);
  for (const s of store.sites()) if (s.broker === req.params.id) store.saveSite({ ...s, broker: other.id });
  store.deleteBroker(req.params.id);
  auditReq(req, { category: 'admin', action: 'broker_delete', target: oldB ? oldB.name : req.params.id });
  changed(); return { ok: true };
}));
app.post('/api/brokers/test', wrap(async (req) => {
  need(isAdmin(req.u)); const b = { ...(req.body || {}) };
  if (!b.password && b.id) b.password = (store.broker(b.id) || {}).password;
  return MqttManager.test(b);
}));

// ---------- ค่าสด: Server-Sent Events + ดึงเอง (สำรองกรณีผ่าน Cloudflare) ----------
const streams = new Set();
function broadcast(event, data, filter) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const s of streams) { if (filter && !filter(s.u)) continue; try { s.res.write(line); } catch {} }
}
app.get('/api/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(`event: hello\ndata: {"ver":${cfgVer}}\n\n`);
  const s = { res, u: req.u }; streams.add(s);
  const ping = setInterval(() => res.write(`event: ping\ndata: ${Date.now()}\n\n`), 20000);
  req.on('close', () => { clearInterval(ping); streams.delete(s); });
});
mq.on('msg', (m) => {
  for (const s of streams) {
    const u = s.u.guest ? (gen().allowGuest ? guestUser() : null) : getCachedUser(s.u.id);
    if (!u) continue; s.u = u;
    if (isAdmin(u) || visibleKeys(u).has(m.b + '\n' + m.t)) { try { s.res.write(`event: msg\ndata: ${JSON.stringify(m)}\n\n`); } catch {} }
  }
});
mq.on('status', (st) => broadcast('status', st));
app.get('/api/last', wrap((req) => {
  const since = +req.query.since || 0, keys = visibleKeys(req.u);
  return { now: Date.now(), ver: cfgVer, status: mq.status(), msgs: [...mq.last.values()].filter((m) => m.ts > since && keys.has(m.b + '\n' + m.t)) };
}));

// ---------- Data Log ----------
const logLabel = (w, it) => `${w.name || 'การ์ด'} · ${(it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม' })[it.t] || it.t}`;
function logKeys(req) {   // ตรวจสิทธิ์ + แปลง keys=wid:iid,... เป็นรายการ
  const sids = new Set(siteIds(req.u)), out = [];
  for (const k of String(req.query.keys || '').split(',').filter(Boolean).slice(0, 12)) {
    const [wid, iid] = k.split(':'), w = store.widget(wid); if (!w || !sids.has(siteOfWidget(w))) continue;
    const it = allItems(w).find((x) => x.id === iid); if (!it) continue;
    out.push({ k, wid, iid, w, it, label: logLabel(w, it), unit: it.unit || '' });
  }
  if (!out.length) bad('ยังไม่ได้เลือกรายการ');
  const to = +req.query.to || Date.now(), from = +req.query.from || to - 86400000;
  if (!(to > from)) bad('ช่วงเวลาไม่ถูกต้อง');
  return { list: out, from, to };
}
// กราฟ: ถ้าจุดเยอะเกินจะเฉลี่ยเป็นช่วงให้อัตโนมัติ
app.get('/api/logs', wrap((req) => {
  const { list, from, to } = logKeys(req), pts = Math.max(50, Math.min(3000, +req.query.points || 800));
  const series = {};
  for (const x of list) {
    const n = store.logCount(x.wid, x.iid, from, to), bucket = n > pts * 1.3 ? Math.ceil((to - from) / pts / 1000) * 1000 : 0;
    const rows = store.logSeries(x.wid, x.iid, from, to, bucket);
    series[x.k] = { label: x.label, unit: x.unit, bucket, count: n, data: rows.map((r) => [r.t ?? r.ts, r.v === null || r.v === undefined ? null : Math.round(r.v * 1e6) / 1e6, r.s ?? undefined]) };
  }
  return { from, to, series };
}));
// ตาราง: รวมทุกรายการตามเวลา (ใหม่สุดก่อน) แบ่งหน้า
function mergedRows(list, from, to) {
  const m = new Map();
  list.forEach((x, i) => { for (const r of store.logSeries(x.wid, x.iid, from, to, 0)) { let row = m.get(r.ts); if (!row) { row = new Array(list.length).fill(null); m.set(r.ts, row); } row[i] = r.v ?? r.s; } });
  return [...m.entries()].sort((a, b) => b[0] - a[0]);
}
app.get('/api/logs/table', wrap((req) => {
  const { list, from, to } = logKeys(req), rows = mergedRows(list, from, to), off = Math.max(0, +req.query.offset || 0), lim = Math.min(1000, +req.query.limit || 200);
  return { cols: list.map((x) => ({ k: x.k, label: x.label, unit: x.unit })), total: rows.length, rows: rows.slice(off, off + lim) };
}));
// Export CSV (เปิดด้วย Excel ได้ · มี BOM ให้ภาษาไทยไม่เพี้ยน)
app.get('/api/logs/export', (req, res) => {
  try {
    const { list, from, to } = logKeys(req), rows = mergedRows(list, from, to).reverse();
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`, pad = (n) => String(n).padStart(2, '0');
    const dt = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
    let csv = '\ufeff' + ['วันที่เวลา', ...list.map((x) => x.label + (x.unit ? ` (${x.unit})` : ''))].map(q).join(',') + '\r\n';
    for (const [ts, vals] of rows) csv += [q(dt(ts)), ...vals.map((v) => (v === null ? '' : typeof v === 'number' ? v : q(v)))].join(',') + '\r\n';
    const name = `datalog_${dt(from).slice(0, 10)}_${dt(to).slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(csv);
  } catch (e) { fail(res, e); }
});
// ตั้งค่าระบบ: เก็บ Data Log กี่วัน
app.get('/api/settings', wrap((req) => { need(isAdmin(req.u)); const st = store.logStats(), g = gen(); return { logDays: store.getSetting('logDays', 90), logRows: st.n, logFrom: st.a, logTo: st.b, theme: store.getSetting('theme', null), siteName: g.siteName, allowGuest: !!g.allowGuest, logoUrl: g.logoUrl || '', publicUrl: tg.cfg().publicUrl || '' }; }));
app.post('/api/settings/theme', wrap((req) => {
  need(isAdmin(req.u)); const b = req.body || {}, hx = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : d);
  const t = { a: hx(b.a, '#1E88E5'), b: hx(b.b, '#3949AB'), angle: Math.max(0, Math.min(360, Math.round(+b.angle || 0))), bg: ['clear', 'light', 'dark', 'solid'].includes(b.bg) ? b.bg : 'clear', bgColor: hx(b.bgColor, '#FFFFFF') };
  store.setSetting('theme', t);
  auditReq(req, { category: 'admin', action: 'settings_theme', target: 'ธีมระบบ', detail: `bg=${t.bg}` });
  broadcast('config', { ver: ++cfgVer }); return { ok: true };
}));
app.post('/api/settings/general', wrap((req) => {
  need(isAdmin(req.u)); const b = req.body || {}, d = Math.round(+b.logDays);
  if (!(d >= 0 && d <= 3650)) bad('จำนวนวันต้องอยู่ระหว่าง 0 – 3650 (0 = ไม่ลบ)');
  const siteName = String(b.siteName || '').trim().slice(0, 40) || 'ThaiPLC IoT';
  store.setSetting('general', { ...gen(), siteName, allowGuest: !!b.allowGuest });
  store.setSetting('logDays', d); logger.purge(); audit.purge();
  store.setSetting('telegram', { ...tg.cfg(), publicUrl: String(b.publicUrl || '').trim() });
  auditReq(req, { category: 'admin', action: 'settings_general', target: siteName, detail: `logDays=${d}, allowGuest=${!!b.allowGuest}` });
  broadcast('config', { ver: ++cfgVer }); return { ok: true };
}));
// ---------- สำรอง / ย้ายการตั้งค่า ----------
app.get('/api/backup/export', (req, res) => {
  try {
    need(isAdmin(req.u)); const sec = req.query.secrets === '1';
    const t = { ...tg.cfg() }; if (!sec) delete t.token;
    const data = { app: 'thaiplc-iot-v2', exported: new Date().toISOString(), secrets: sec,
      settings: { theme: store.getSetting('theme', null), general: store.getSetting('general', null), alarm: store.getSetting('alarm', null), logDays: store.getSetting('logDays', 90), designW: store.getSetting('designW', 0), telegram: t },
      tg_recipients: store.getSetting('tgRecipients', []),
      brokers: store.brokers().map((b) => (sec ? b : { ...b, password: undefined })),
      sites: store.sites(), groups: store.groups(), widgets: store.widgets(), alarm_rules: alarms.allRules(), scenes: scenes.all() };
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="thaiplc-v2-settings_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json"`);
    res.send(JSON.stringify(data, null, 2));
  } catch (e) { fail(res, e); }
});
app.post('/api/backup/import', wrap((req) => {
  need(isAdmin(req.u)); const { data: d, parts = {} } = req.body || {};
  if (!d || d.app !== 'thaiplc-iot-v2') bad('ไฟล์นี้ไม่ใช่ไฟล์ตั้งค่าของ ThaiPLC IoT V2');
  const db = store.db;
  if (parts.settings && d.settings) {
    for (const k of ['theme', 'general', 'alarm', 'logDays', 'designW']) if (d.settings[k] !== null && d.settings[k] !== undefined) store.setSetting(k, d.settings[k]);
  }
  if (parts.brokers) for (const b of d.brokers || []) if (b.id && b.host) store.saveBroker({ ...b, password: b.password || undefined });
  if (parts.dashboard) {
    const okB = new Set(store.brokers().map((b) => b.id)), defB = (store.brokers()[0] || {}).id;
    for (const s of d.sites || []) db.prepare('INSERT INTO sites VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, note=excluded.note, broker=excluded.broker, sort=excluded.sort').run(s.id, s.name, s.note || '', okB.has(s.broker) ? s.broker : defB, s.sort | 0);
    for (const g of d.groups || []) db.prepare('INSERT INTO groups_ VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET site=excluded.site, name=excluded.name, color=excluded.color, sort=excluded.sort').run(g.id, g.site, g.name, g.color || '#1E88E5', g.sort | 0);
    for (const w of d.widgets || []) if (w.id && w.group) store.saveWidget(w);
    for (const sc of d.scenes || []) if (sc.id && sc.site && store.site(sc.site)) scenes.save(sc);
  }
  if (parts.alarms) { db.prepare('DELETE FROM alarm_rules').run(); for (const r of d.alarm_rules || []) if (r.id) db.prepare('INSERT INTO alarm_rules VALUES (?,?)').run(r.id, JSON.stringify(r)); }
  if (parts.telegram) {
    const cur = tg.cfg(), t = (d.settings || {}).telegram || {};
    store.setSetting('telegram', { ...cur, ...t, token: t.token || cur.token });
    store.setSetting('tgRecipients', d.tg_recipients || []); tg.restart();
  }
  auditReq(req, { category: 'admin', action: 'backup_import', target: 'นำเข้าการตั้งค่า', detail: Object.keys(parts).filter((k) => parts[k]).join(', ') });
  changed(); return { ok: true };
}));
app.post('/api/settings', wrap((req) => {
  need(isAdmin(req.u));
  const d = Math.round(+req.body.logDays);
  if (!(d >= 0 && d <= 3650)) bad('จำนวนวันต้องอยู่ระหว่าง 0 – 3650 (0 = ไม่ลบ)');
  store.setSetting('logDays', d); logger.purge(); audit.purge();
  auditReq(req, { category: 'admin', action: 'settings_general', target: 'logDays', detail: `logDays=${d}` });
  return { ok: true };
}));

// ---------- สถานะระบบ & สำรองฐานข้อมูลอัตโนมัติ (ผู้ดูแลระบบ) ----------
const fsize = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
app.get('/api/system/health', wrap((req) => {
  need(isAdmin(req.u));
  const mem = process.memoryUsage();
  const st = mq.status(), bVals = Object.values(st), ms = mq.stats();
  const fileSize = fsize(DB_FILE), walSize = fsize(DB_FILE + '-wal'), shmSize = fsize(DB_FILE + '-shm');
  const logStats = store.logStats();
  return {
    now: Date.now(),
    uptimeSec: Math.floor(process.uptime()),
    nodeVersion: process.version,
    platform: `${process.platform} ${process.arch}`,
    memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
    sseClients: streams.size,
    mqtt: { brokersTotal: bVals.length, brokersConnected: bVals.filter((x) => x.connected).length, msgPerMin: ms.msgPerMin, totalMsgs: ms.totalMsgs },
    db: {
      fileSize, walSize, shmSize, totalSize: fileSize + walSize + shmSize,
      logRows: logStats.n, users: store.users().length, sites: store.sites().length,
      groups: store.groups().length, widgets: store.widgets().length,
      scenes: scenes.list.length, alarmRules: alarms.rules.length, activeAlarms: alarms.active().length
    },
    turso: turso.status(),
    backup: { config: backup.cfg(), files: backup.list() }
  };
}));
app.get('/api/system/backups', wrap((req) => { need(isAdmin(req.u)); return { config: backup.cfg(), files: backup.list() }; }));
app.post('/api/system/backups/config', wrap((req) => {
  need(isAdmin(req.u)); const b = req.body || {};
  const hour = Math.round(+b.hour), keepDays = Math.round(+b.keepDays);
  if (!(hour >= 0 && hour <= 23)) bad('ชั่วโมงต้องอยู่ระหว่าง 0 – 23');
  if (!(keepDays >= 0 && keepDays <= 365)) bad('จำนวนวันเก็บต้องอยู่ระหว่าง 0 – 365 (0 = ไม่ลบ)');
  const config = backup.saveCfg({ enabled: !!b.enabled, hour, keepDays });
  backup.purge();
  auditReq(req, { category: 'admin', action: 'backup_config', target: 'Auto Backup', detail: `enabled=${!!b.enabled}, hour=${hour}, keepDays=${keepDays}` });
  return { ok: true, config, files: backup.list() };
}));
app.post('/api/system/backups/run', wrap((req) => {
  need(isAdmin(req.u));
  const file = backup.run('manual');
  auditReq(req, { category: 'admin', action: 'backup_run', target: file.name, detail: `${file.size} bytes` });
  return { ok: true, file, config: backup.cfg(), files: backup.list() };
}));
app.get('/api/system/backups/:file', (req, res) => {
  try {
    need(isAdmin(req.u));
    const full = backup.resolveFile(req.params.file);
    if (!full) throw new HttpError(404, 'ไม่พบไฟล์สำรองนี้');
    res.download(full, path.basename(full));
  } catch (e) { fail(res, e); }
});
app.delete('/api/system/backups/:file', wrap((req) => {
  need(isAdmin(req.u));
  if (!backup.remove(req.params.file)) throw new HttpError(404, 'ไม่พบไฟล์สำรองนี้');
  auditReq(req, { category: 'admin', action: 'backup_delete', target: req.params.file });
  return { ok: true, files: backup.list() };
}));

// ---------- Audit Log (ประวัติการใช้งาน · admin ดูทั้งหมด / site_admin ดูเฉพาะโรงตัวเอง) ----------
function auditFilter(req) {
  need(isAdmin(req.u) || req.u.role === 'site_admin', 'เฉพาะผู้ดูแลระบบหรือผู้ดูแลโรงเท่านั้น');
  const q = req.query || {};
  const allowed = isAdmin(req.u) ? null : siteIds(req.u);
  const reqSite = String(q.site || '').trim();
  if (reqSite && allowed && !allowed.includes(reqSite)) deny('ไม่มีสิทธิ์ดูประวัติของโรงนี้');
  return {
    from: +q.from || 0,
    to: +q.to || 0,
    site: reqSite,
    allowedSites: allowed,
    actorId: allowed ? req.u.id : '',
    category: String(q.category || '').trim(),
    ok: q.ok === '0' || q.ok === '1' ? q.ok : undefined,
    q: String(q.q || '').trim(),
    offset: Math.max(0, +q.offset || 0),
    limit: Math.max(1, Math.min(500, +q.limit || 50))
  };
}
app.get('/api/audit', wrap((req) => audit.query(auditFilter(req))));
app.get('/api/audit/export', (req, res) => {
  try {
    const f = auditFilter(req);
    const sn = new Map(store.sites().map((s) => [s.id, s.name]));
    const csv = audit.exportCsv({ ...f, limit: 10000 }, sn);
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const name = `audit_log_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(csv);
  } catch (e) { fail(res, e); }
});
app.post('/api/audit/feedback-timeout', wrap((req) => {
  const { widget, item, action, value, timeoutSec } = req.body || {};
  const w = store.widget(widget), sid = w && siteOfWidget(w);
  need(w && canCtl(req.u, sid), 'ไม่มีสิทธิ์ทำรายการนี้');
  const it = (w.items || []).find((x) => x.id === item); if (!it) bad('ไม่พบรายการนี้ในการ์ด');
  const sec = Math.max(1, Math.min(600, Math.round(+timeoutSec || 0)));
  auditReq(req, {
    site: sid,
    category: 'control',
    action: 'feedback_timeout',
    target: ctlLabel(w, it),
    detail: `PLC ไม่ตอบกลับ Topic สถานะ (${it.stateTopic || '-'}) ภายใน ${sec} วินาที · คำสั่ง: ${action || '-'}${value !== undefined && value !== '' ? '=' + value : ''}`,
    ok: 0
  });
  return { ok: true };
}));

// ---------- แจ้งเตือน ----------
const ruleOut = (r) => { const w = store.widget(r.wid); return { ...r, site: w ? siteOfWidget(w) : null }; };
function visibleMutes(u) {
  const sids = new Set(siteIds(u)), ruleSite = new Map(alarms.allRules().map((r) => { const w = store.widget(r.wid); return [r.id, w ? siteOfWidget(w) : null]; }));
  return alarms.activeMutes().filter((m) => (m.scope === 'site' ? sids.has(m.target) : sids.has(ruleSite.get(m.target)))).map((m) => ({ ...m, site: m.scope === 'site' ? m.target : (ruleSite.get(m.target) || '') }));
}
function activeWithMute(u) {
  const sids = new Set(siteIds(u));
  return alarms.active().filter((e) => sids.has(e.site)).map((e) => ({ ...e, muted: alarms.isMuted(e.site, e.rule) }));
}
app.get('/api/alarms', wrap((req) => {
  const sids = new Set(siteIds(req.u));
  const rules = alarms.allRules().map(ruleOut).filter((r) => r.site && sids.has(r.site));
  const act = activeWithMute(req.u);
  const mutes = visibleMutes(req.u);
  const live = {}; for (const x of alarms.rules) if (sids.has(x.site.id)) { const c = alarms.cur(x); live[x.r.id] = c ? { v: c.v, ts: c.ts } : null; }
  const c = tg.cfg();
  return { rules, active: act, mutes, live, settings: alarms.settings(), tplOpen: c.tplOpen || TPL_OPEN, tplRecover: c.tplRecover || TPL_RECOVER };
}));
app.get('/api/alarms/active', wrap((req) => activeWithMute(req.u)));
app.get('/api/alarms/mutes', wrap((req) => visibleMutes(req.u)));
app.post('/api/alarms/mutes', wrap((req) => {
  const b = req.body || {}, scope = b.scope === 'rule' ? 'rule' : 'site', target = String(b.target || '').trim();
  const minutes = Math.round(+b.minutes || 0);
  if (!(minutes >= 1 && minutes <= 10080)) bad('ระยะเวลาพักต้องอยู่ระหว่าง 1 นาที – 7 วัน (10080 นาที)');
  let sid = '', label = '';
  if (scope === 'site') {
    const s = store.site(target); if (!s) bad('ไม่พบโรงที่เลือก');
    sid = s.id; label = `ทั้งโรง: ${s.name}`;
  } else {
    const r = alarms.allRules().find((x) => x.id === target); if (!r) bad('ไม่พบกฎแจ้งเตือนนี้');
    const w = store.widget(r.wid); sid = w ? siteOfWidget(w) : '';
    label = `กฎ: ${r.name || (w ? w.name : r.id)}`;
  }
  need(sid && canCtl(req.u, sid), 'ไม่มีสิทธิ์พักแจ้งเตือนของโรงนี้');
  const m = alarms.addMute({ scope, target, minutes, reason: b.reason, by: req.u.name || req.u.username });
  auditReq(req, { site: sid, category: 'alarm', action: 'mute_add', target: label, detail: `พัก ${minutes} นาที${m.reason ? ' · เหตุผล: ' + m.reason : ''}` });
  return { ok: true, mute: m };
}));
app.delete('/api/alarms/mutes/:id', wrap((req) => {
  const m = alarms.getMute(req.params.id); if (!m) throw new HttpError(404, 'ไม่พบรายการพักแจ้งเตือนนี้');
  let sid = '', label = m.target;
  if (m.scope === 'site') { sid = m.target; const s = store.site(sid); if (s) label = `ทั้งโรง: ${s.name}`; }
  else { const r = alarms.allRules().find((x) => x.id === m.target); const w = r && store.widget(r.wid); sid = w ? siteOfWidget(w) : ''; if (r) label = `กฎ: ${r.name || r.id}`; }
  need(isAdmin(req.u) || (sid && canCtl(req.u, sid)), 'ไม่มีสิทธิ์ยกเลิกการพักแจ้งเตือนนี้');
  alarms.removeMute(m.id);
  auditReq(req, { site: sid, category: 'alarm', action: 'mute_delete', target: label, detail: 'ยกเลิกโหมดซ่อมบำรุงก่อนครบเวลา' });
  return { ok: true };
}));
app.post('/api/alarms/rules', wrap((req) => {
  const b = req.body || {}, w = store.widget(b.wid), it = w && allItems(w).find((x) => x.id === b.iid);
  if (!it) bad('กรุณาเลือกรายการที่จะแจ้งเตือน');
  need(canEdit(req.u, siteOfWidget(w)), 'ไม่มีสิทธิ์ตั้งแจ้งเตือนของโรงนี้');
  const old = b.id && alarms.allRules().find((r) => r.id === b.id);
  if (old) { const ow = store.widget(old.wid); need(!ow || canEdit(req.u, siteOfWidget(ow))); }
  const mode = ['hilo', 'eq', 'offline'].includes(b.mode) ? b.mode : 'hilo';
  const n = (x) => (x === '' || x === null || x === undefined || !isFinite(+x) ? '' : +x);
  const r = { id: old ? old.id : store.id('r-'), wid: w.id, iid: it.id, mode, name: String(b.name || '').slice(0, 100), msg: String(b.msg || '').slice(0, 300),
    low: n(b.low), high: n(b.high), hyst: Math.max(0, +n(b.hyst) || 0), eqv: String(b.eqv ?? '').slice(0, 100), eqText: String(b.eqText || '').slice(0, 100), offMin: Math.max(1, +b.offMin || 10),
    delaySec: Math.max(0, +b.delaySec || 0), longMin: Math.max(0, +b.longMin || 0), priority: b.priority === 'critical' ? 'critical' : 'normal', telegram: b.telegram !== false, enabled: b.enabled !== false,
    tplOn: !!b.tplOn, tplOpen: String(b.tplOpen || '').slice(0, 3000), tplRecover: String(b.tplRecover || '').slice(0, 3000) };
  if (mode === 'hilo' && r.low === '' && r.high === '') bad('ใส่ค่าต่ำสุด หรือ ค่าสูงสุด อย่างน้อย 1 ช่อง');
  if (mode === 'hilo' && r.low !== '' && r.high !== '' && r.low >= r.high) bad('ค่าต่ำสุดต้องน้อยกว่าค่าสูงสุด');
  if (mode === 'eq' && r.eqv === '') bad('ใส่ค่าที่จะแจ้งเตือน');
  alarms.saveRule(r);
  auditReq(req, { site: siteOfWidget(w), category: 'alarm', action: 'rule_save', target: r.name || ctlLabel(w, it), detail: `${old ? 'แก้ไข' : 'เพิ่ม'}กฎ (${r.mode})` });
  return { ok: true, id: r.id };
}));
app.delete('/api/alarms/rules/:id', wrap((req) => {
  const r = alarms.allRules().find((x) => x.id === req.params.id); if (!r) bad('ไม่พบกฎนี้');
  const w = store.widget(r.wid); need(!w || canEdit(req.u, siteOfWidget(w)));
  alarms.deleteRule(r.id);
  auditReq(req, { site: w ? siteOfWidget(w) : '', category: 'alarm', action: 'rule_delete', target: r.name || r.id });
  return { ok: true };
}));
app.post('/api/alarms/ack', wrap((req) => {
  const ids = [].concat(req.body.id || []).map(Number), sids = new Set(siteIds(req.u));
  const list = ids.length ? alarms.active().filter((e) => ids.includes(e.id)) : alarms.active().filter((e) => !e.acked_at && sids.has(e.site));
  let n = 0; for (const e of list) { if (!canCtl(req.u, e.site)) continue; alarms.ack(e.id, req.u.name || req.u.username); n++; }
  if (!n && list.length) deny('ไม่มีสิทธิ์รับทราบ (ผู้ดูอย่างเดียว)');
  if (n) auditReq(req, { site: list.length === 1 ? list[0].site : '', category: 'alarm', action: 'alarm_ack', target: list.length === 1 ? list[0].name : `${n} รายการ`, detail: 'รับทราบแจ้งเตือน' });
  return { ok: true, n };
}));
function alarmHist(req) {
  const to = +req.query.to || Date.now(), from = +req.query.from || to - 7 * 86400000;
  return alarms.history(from, to, new Set(siteIds(req.u)));
}
app.get('/api/alarms/history', wrap((req) => alarmHist(req)));
app.get('/api/alarms/export', (req, res) => {
  try {
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`, sn = new Map(store.sites().map((s) => [s.id, s.name]));
    let csv = '\ufeff' + ['เริ่ม', 'กลับปกติ', 'ระยะเวลา (นาที)', 'โรง', 'รายการ', 'เงื่อนไข', 'ค่าล่าสุด', 'ระดับ', 'รับทราบโดย', 'เวลารับทราบ'].map(q).join(',') + '\r\n';
    for (const e of alarmHist(req)) csv += [fmtTime(e.started), e.ended ? fmtTime(e.ended) : 'ยังไม่กลับปกติ', e.ended ? ((e.ended - e.started) / 60000).toFixed(1) : '', sn.get(e.site) || '', e.name, e.sv, e.pv, e.priority === 'critical' ? 'วิกฤต' : 'ปกติ', e.acked_by || '', e.acked_at ? fmtTime(e.acked_at) : ''].map(q).join(',') + '\r\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="alarm_history.csv"'); res.send(csv);
  } catch (e) { fail(res, e); }
});
app.post('/api/alarms/settings', wrap((req) => {
  need(isAdmin(req.u)); const b = req.body || {}, t = (x) => (/^\d{1,2}:\d{2}$/.test(String(x || '')) ? String(x) : '');
  store.setSetting('alarm', { repeatMin: Math.max(0, Math.min(1440, +b.repeatMin || 0)), notifyRecover: b.notifyRecover !== false, quietStart: t(b.quietStart), quietEnd: t(b.quietEnd) });
  auditReq(req, { category: 'alarm', action: 'alarm_settings', target: 'ตั้งค่าการแจ้งเตือน' });
  return { ok: true };
}));
// ---------- Telegram (ผู้ดูแลระบบ) ----------
app.get('/api/telegram', wrap((req) => {
  need(isAdmin(req.u)); const c = tg.cfg();
  return { enabled: c.enabled !== false, ackButton: c.ackButton !== false, publicUrl: c.publicUrl || '', tplOpen: c.tplOpen || TPL_OPEN, tplRecover: c.tplRecover || TPL_RECOVER, defOpen: TPL_OPEN, defRecover: TPL_RECOVER, hasToken: !!c.token, tokenHint: c.token ? c.token.slice(0, 6) + '…' + c.token.slice(-4) : '',
    recipients: store.getSetting('tgRecipients', []), seen: [...tg.seen.entries()].map(([id, x]) => ({ chat_id: id, ...x })).sort((a, b) => b.ts - a.ts) };
}));
app.post('/api/telegram', wrap(async (req) => {
  need(isAdmin(req.u)); const b = req.body || {}, c = tg.cfg();
  let token = c.token;
  if (b.token !== undefined && String(b.token).trim()) { token = String(b.token).trim(); const me = await tg.api('getMe', {}, token).catch((e) => bad('Bot Token ใช้ไม่ได้: ' + e.message)); console.log('[telegram] บอท @' + me.username); }
  if (b.clearToken) token = '';
  const tp = (x, d) => (x !== undefined && String(x).trim() ? String(x).slice(0, 3000) : d);
  store.setSetting('telegram', { token, enabled: b.enabled !== false, ackButton: b.ackButton !== false, publicUrl: String(b.publicUrl || '').trim(), tplOpen: tp(b.tplOpen, c.tplOpen || ''), tplRecover: tp(b.tplRecover, c.tplRecover || '') });
  if (Array.isArray(b.recipients)) store.setSetting('tgRecipients', b.recipients.slice(0, 50).map((r) => ({ chat_id: String(r.chat_id || '').trim(), name: String(r.name || '').slice(0, 60), level: r.level === 'critical' ? 'critical' : 'all', sites: Array.isArray(r.sites) ? r.sites.map(String) : [], enabled: r.enabled !== false })).filter((r) => r.chat_id));
  tg.restart();
  auditReq(req, { category: 'admin', action: 'telegram_save', target: 'Telegram Bot', detail: `enabled=${b.enabled !== false}, recipients=${Array.isArray(b.recipients) ? b.recipients.length : '-'}` });
  return { ok: true };
}));
app.post('/api/telegram/test', wrap(async (req) => {
  need(isAdmin(req.u)); const id = String(req.body.chat_id || '').trim(); if (!id) bad('ใส่ Chat ID');
  let text = `✅ <b>ทดสอบจาก ThaiPLC IoT</b>\nบอทส่งข้อความถึงแชทนี้ได้แล้ว\n🕒 ${fmtTime(Date.now())}`;
  if (req.body.sample) {   // ส่งตัวอย่างแม่แบบข้อความ (ค่าสมมติ)
    const now = Date.now(), m = { head: '🚨 <b>แจ้งเตือน</b>', level: 'ปกติ', site: 'โรงงาน 1', group: 'ปั๊มน้ำ โซน1', card: 'ปั๊มน้ำ', item: 'อุณหภูมิ', name: 'ปั๊มน้ำ · อุณหภูมิ', pv: '85.2', unit: '°C', sv: 'สูงกว่า 80 °C', msg: 'ให้ช่างไปตรวจปั๊มหน้างาน', start: fmtTime(now - 900000), time: fmtTime(now), duration: req.body.sample === 'recover' ? '15 นาที' : '', count: '1' };
    text = '🧪 <i>ตัวอย่างแม่แบบ (ค่าสมมติ)</i>\n\n' + renderTpl(req.body.sample === 'recover' ? (req.body.tpl || TPL_RECOVER) : (req.body.tpl || TPL_OPEN), m);
  }
  const r = await tg.send(id, text);
  if (!r.ok) bad('ส่งไม่สำเร็จ: ' + r.error); return { ok: true };
}));

// ---------- Phase 3.1: MQTT Topic Explorer / Live Sniffer (Admin เท่านั้น) ----------
app.get('/api/explorer/sessions', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบเท่านั้น');
  return { sessions: explorer.list() };
}));
app.post('/api/explorer/start', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบเท่านั้น');
  const b = req.body || {};
  const snap = explorer.start({ brokerId: b.brokerId, prefix: b.prefix, ttlSec: b.ttlSec, maxTopics: b.maxTopics, actorName: req.u.name || req.u.username });
  auditReq(req, { category: 'admin', action: 'explorer_start', target: snap.brokerName, detail: `Filter: ${snap.prefix} · TTL ${snap.ttlSec}s` });
  return snap;
}));
app.post('/api/explorer/stop', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบเท่านั้น');
  const id = String((req.body && req.body.id) || '').trim();
  const ok = explorer.stop(id, 'หยุดโดย ' + (req.u.name || req.u.username));
  if (ok) auditReq(req, { category: 'admin', action: 'explorer_stop', target: id });
  return { ok };
}));
app.get('/api/explorer/sessions/:id', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบเท่านั้น');
  const snap = explorer.snapshot(req.params.id);
  if (!snap) throw new HttpError(404, 'ไม่พบ Session นี้หรือหมดเวลาแล้ว');
  return snap;
}));
app.get('/api/explorer/stream/:id', (req, res) => {
  if (!isAdmin(req.u)) return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
  if (!explorer.attachStream(req.params.id, req, res)) return res.status(404).json({ error: 'ไม่พบ Session นี้' });
});

// ---------- Phase 3.3: Scheduled Summary Reports ส่งเข้า Telegram ----------
app.get('/api/reports', wrap((req) => {
  const sids = new Set(sceneSites(req.u)); need(sids.size, 'ไม่มีสิทธิ์จัดการรายงาน');
  return { reports: reports.all().filter((r) => sids.has(r.site)) };
}));
app.post('/api/reports', wrap((req) => {
  const b = req.body || {}, sid = String(b.site || '');
  need(store.site(sid) && canEdit(req.u, sid), 'ไม่มีสิทธิ์จัดการรายงานของโรงนี้');
  const old = b.id && reports.get(b.id);
  if (old) need(canEdit(req.u, old.site), 'ไม่มีสิทธิ์แก้ไขรายงานนี้');
  const name = S2(b.name, 100).trim(); if (!name) bad('กรุณาใส่ชื่อรายงาน');
  const time = /^\d{2}:\d{2}$/.test(String(b.time || '').trim()) ? String(b.time).trim() : '08:00';
  const freq = b.freq === 'weekly' ? 'weekly' : 'daily';
  const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter((x) => x >= 0 && x <= 6))] : [0, 1, 2, 3, 4, 5, 6];
  const windowHours = Math.max(1, Math.min(720, Math.round(+b.windowHours || (freq === 'weekly' ? 168 : 24))));
  const items = Array.isArray(b.items) ? b.items.map((x) => S2(x, 80)).filter(Boolean).slice(0, 30) : [];
  const rec = {
    id: old ? old.id : store.id('rp-'),
    site: sid,
    name,
    enabled: b.enabled !== false,
    freq,
    time,
    days,
    windowHours,
    items,
    includeAlarms: b.includeAlarms !== false,
    lastSentKey: old ? old.lastSentKey : '',
    lastSentAt: old ? old.lastSentAt : 0,
    lastErr: old ? old.lastErr : ''
  };
  reports.save(rec);
  auditReq(req, { site: sid, category: 'admin', action: 'report_save', target: name, detail: `${freq} ${time} · ${windowHours} ชม.` });
  return { ok: true, id: rec.id };
}));
app.delete('/api/reports/:id', wrap((req) => {
  const r = reports.get(req.params.id); if (!r) throw new HttpError(404, 'ไม่พบตารางรายงานนี้');
  need(canEdit(req.u, r.site), 'ไม่มีสิทธิ์ลบรายงานนี้');
  reports.remove(r.id);
  auditReq(req, { site: r.site, category: 'admin', action: 'report_delete', target: r.name });
  return { ok: true };
}));
app.post('/api/reports/:id/preview', wrap((req) => {
  const r = reports.get(req.params.id); if (!r) throw new HttpError(404, 'ไม่พบตารางรายงานนี้');
  need(canEdit(req.u, r.site), 'ไม่มีสิทธิ์ดูรายงานนี้');
  return reports.buildReport(r);
}));
app.post('/api/reports/:id/send', wrap(async (req) => {
  const r = reports.get(req.params.id); if (!r) throw new HttpError(404, 'ไม่พบตารางรายงานนี้');
  need(canEdit(req.u, r.site), 'ไม่มีสิทธิ์ส่งรายงานนี้');
  const res = await reports.sendReport(r, true);
  auditReq(req, { site: r.site, category: 'admin', action: 'report_send', target: r.name, detail: res.ok ? `ส่งทดสอบสำเร็จ (${res.sent} ห้อง)` : res.error, ok: res.ok ? 1 : 0 });
  return res;
}));

// ---------- Phase 4.1: Virtual / Calculated Tags, Runtime Hours & Daily Totalizer ----------
app.get('/api/calc/tags', wrap((req) => {
  return { tags: calc.list(siteIds(req.u)) };
}));
app.post('/api/calc/tags', wrap((req) => {
  const b = req.body || {}, sid = String(b.site || '');
  need(store.site(sid) && canEdit(req.u, sid), 'ไม่มีสิทธิ์จัดการ Virtual Tag ของโรงนี้');
  const old = b.id && calc.get(b.id);
  if (old) need(canEdit(req.u, old.site), 'ไม่มีสิทธิ์แก้ไข Virtual Tag นี้');
  const kind = ['runtime', 'formula', 'totalizer'].includes(b.kind) ? b.kind : 'runtime';
  const name = S2(b.name, 100).trim(); if (!name) bad('กรุณาใส่ชื่อ Virtual Tag');
  const tag = {
    id: old ? old.id : store.id('vt-'),
    site: sid,
    kind,
    name,
    unit: S2(b.unit, 24).trim(),
    decimals: Math.max(0, Math.min(4, Math.round(+b.decimals || 0)))
  };
  if (kind === 'runtime') {
    tag.sourceKey = S2(b.sourceKey, 100).trim();
    if (!tag.sourceKey) bad('กรุณาเลือกรายการต้นทางสำหรับนับชั่วโมง');
    tag.onMode = b.onMode === 'gt' ? 'gt' : 'eq';
    tag.onValue = S2(b.onValue ?? '1', 40).trim();
    tag.pmHours = b.pmHours === '' || b.pmHours === null || b.pmHours === undefined ? '' : Math.max(0, +b.pmHours || 0);
  } else if (kind === 'totalizer') {
    tag.sourceKey = S2(b.sourceKey, 100).trim();
    if (!tag.sourceKey) bad('กรุณาเลือกรายการต้นทางสำหรับยอดสะสมรายวัน');
    tag.allowNegative = !!b.allowNegative;
  } else {
    tag.formula = S2(b.formula, 300).trim();
    try { parseFormula(tag.formula); } catch (e) { bad(e.message); }
    const vars = {};
    if (b.vars && typeof b.vars === 'object') {
      for (const [k, v] of Object.entries(b.vars).slice(0, 12)) {
        const vk = String(k).trim();
        if (/^[a-zA-Z_][a-zA-Z0-9_]{0,20}$/.test(vk) && v) vars[vk] = S2(v, 100).trim();
      }
    }
    tag.vars = vars;
  }
  calc.save(tag);
  auditReq(req, { site: sid, category: 'dashboard', action: 'calc_save', target: name, detail: `${old ? 'แก้ไข' : 'สร้าง'} Virtual Tag (${kind})` });
  changed();
  return { ok: true, id: tag.id, topic: 'virtual/' + tag.id };
}));
app.delete('/api/calc/tags/:id', wrap((req) => {
  const t = calc.get(req.params.id); if (!t) throw new HttpError(404, 'ไม่พบ Virtual Tag นี้');
  need(canEdit(req.u, t.site), 'ไม่มีสิทธิ์ลบ Virtual Tag นี้');
  calc.remove(t.id);
  auditReq(req, { site: t.site, category: 'dashboard', action: 'calc_delete', target: t.name });
  changed();
  return { ok: true };
}));
app.post('/api/calc/tags/:id/reset', wrap((req) => {
  const t = calc.get(req.params.id); if (!t || t.kind !== 'runtime') throw new HttpError(404, 'ไม่พบตัวนับชั่วโมงนี้');
  need(canCtl(req.u, t.site), 'ไม่มีสิทธิ์รีเซ็ตชั่วโมงการทำงาน');
  const note = S2((req.body || {}).note, 200).trim();
  const r = calc.resetRuntime(t.id, req.u.name || req.u.username, note);
  auditReq(req, { site: t.site, category: 'control', action: 'runtime_reset', target: t.name, detail: `รีเซ็ตจาก ${r.prevHours} ชม. → 0 ชม.${note ? ' · ' + note : ''}` });
  return { ok: true, prevHours: r.prevHours };
}));
app.post('/api/calc/test', wrap((req) => {
  need(isAdmin(req.u) || req.u.role === 'site_admin', 'ไม่มีสิทธิ์ทดสอบสูตร');
  const b = req.body || {};
  let res;
  try { res = evalFormula(String(b.formula || ''), b.sample || {}); } catch (e) { bad(e.message); }
  return { ok: true, result: res };
}));

// ---------- Phase 4.2 & 4.3: อัปโหลดโลโก้บริษัท (White-label) & รูปแปลน Floor Plan ----------
app.post('/api/settings/logo', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบที่เปลี่ยนโลโก้ได้');
  let saved;
  try { saved = uploads.saveDataUrl((req.body || {}).dataUrl, { prefix: 'logo', maxBytes: 2 * 1024 * 1024 }); } catch (e) { bad(e.message); }
  const cur = gen();
  if (cur.logoUrl) uploads.removeByUrl(cur.logoUrl);
  store.setSetting('general', { ...cur, logoUrl: saved.url });
  auditReq(req, { category: 'admin', action: 'logo_upload', target: saved.name, detail: `${saved.mime} · ${saved.size} bytes` });
  if (turso.enabled) turso.flush().catch(() => {});
  broadcast('config', { ver: ++cfgVer });
  return { ok: true, logoUrl: saved.url };
}));
app.delete('/api/settings/logo', wrap((req) => {
  need(isAdmin(req.u), 'เฉพาะผู้ดูแลระบบที่ลบโลโก้ได้');
  const cur = gen();
  if (cur.logoUrl) uploads.removeByUrl(cur.logoUrl);
  store.setSetting('general', { ...cur, logoUrl: '' });
  auditReq(req, { category: 'admin', action: 'logo_delete', target: 'โลโก้บริษัท' });
  if (turso.enabled) turso.flush().catch(() => {});
  broadcast('config', { ver: ++cfgVer });
  return { ok: true };
}));
app.post('/api/uploads/floorplan', wrap((req) => {
  need(isAdmin(req.u) || req.u.role === 'site_admin', 'เฉพาะผู้ดูแลระบบหรือผู้ดูแลโรงที่อัปโหลดรูปแปลนได้');
  let saved;
  try { saved = uploads.saveDataUrl((req.body || {}).dataUrl, { prefix: 'fp', maxBytes: 5 * 1024 * 1024 }); } catch (e) { bad(e.message); }
  auditReq(req, { category: 'dashboard', action: 'floorplan_upload', target: saved.name, detail: `${saved.mime} · ${saved.size} bytes` });
  if (turso.enabled) turso.flush().catch(() => {});
  return { ok: true, url: saved.url, name: saved.name, size: saved.size };
}));

// ---------- Auto-Translation (TH -> EN พร้อม SQLite Cache · รองรับ Gemini API / Google Translate) ----------
const trRate = new Map();
app.post('/api/i18n/translate', wrap(async (req) => {
  const ip = ipOf(req), now = Date.now(), r = trRate.get(ip) || { n: 0, at: now };
  if (now - r.at > 60000) { r.n = 0; r.at = now; }
  if (++r.n > 60) throw new HttpError(429, 'ส่งคำขอแปลภาษาถี่เกินไป กรุณารอสักครู่');
  trRate.set(ip, r);
  const texts = (req.body && req.body.texts) || [];
  const map = await translator.translateBatch(texts);
  return { ok: true, map };
}));
app.get('/api/settings/i18n', wrap((req) => {
  need(isAdmin(req.u));
  const c = translator.cfg();
  return { hasGeminiKey: !!c.geminiKey, keyHint: c.geminiKey ? c.geminiKey.slice(0, 6) + '…' + c.geminiKey.slice(-4) : '', model: c.model || 'gemini-2.5-flash', cacheCount: translator.stats().count };
}));
app.post('/api/settings/i18n', wrap((req) => {
  need(isAdmin(req.u));
  const b = req.body || {}, cur = translator.cfg();
  let geminiKey = cur.geminiKey || '';
  if (b.clearKey) geminiKey = '';
  else if (b.geminiKey !== undefined && String(b.geminiKey).trim()) geminiKey = String(b.geminiKey).trim().slice(0, 200);
  const model = S2(b.model || cur.model || 'gemini-2.5-flash', 60).trim() || 'gemini-2.5-flash';
  store.setSetting('i18n', { geminiKey, model });
  if (b.clearCache) translator.clearCache();
  auditReq(req, { category: 'admin', action: 'settings_general', target: 'AI Translation', detail: `gemini=${!!geminiKey}${b.clearCache ? ', clearCache' : ''}` });
  return { ok: true, hasGeminiKey: !!geminiKey, cacheCount: translator.stats().count };
}));

app.use((err, req, res, next) => fail(res, err));

// ---------------- เริ่มทำงาน ----------------
const PORT = +process.env.PORT || CONFIG.port || 8090;
async function boot() {
  if (turso.enabled) {
    const res = await turso.init();
    if (res && res.pulled) {
      // โหลดค่าสำคัญที่อาจเปลี่ยนหลังดึงข้อมูลจาก Turso Cloud
      const remoteSecret = store.getSetting('secret');
      if (remoteSecret) secret = remoteSecret;
      clearUserCache();
      mq.last.clear();
      for (const r of store.lastMsgs()) mq.last.set(r.broker + '\n' + r.topic, { b: r.broker, t: r.topic, p: r.payload, ts: r.ts });
      calc._loadStates();
    }
  }
  mq.sync(); logger.refresh(); alarms.refresh(); scenes.refresh(); calc.refresh();
  app.listen(PORT, () => {
    console.log('==============================================');
    console.log(` ThaiPLC IoT V2 พร้อมใช้งานที่ http://localhost:${PORT}`);
    console.log(` ฐานข้อมูล: ${turso.enabled ? '☁️ Turso Cloud Sync (' + turso.status().host + ')' : '💾 Local SQLite (' + DB_FILE + ')'}`);
    console.log(` ผู้ใช้ทั้งหมด ${store.users().length} คน · โรง ${store.sites().length} · Broker ${store.brokers().length}`);
    console.log('==============================================');
  }).on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`[ERROR] พอร์ต ${PORT} ถูกใช้อยู่ (เปิดโปรแกรมซ้อนอยู่หรือเปล่า?) แก้พอร์ตได้ที่ config.json`);
    else console.error(e);
    process.exit(1);
  });
}
boot().catch((e) => { console.error('[boot]', e); process.exit(1); });

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try { mq.flush(); calc.flush(); explorer.stopAll(); await turso.flush(); } catch {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
