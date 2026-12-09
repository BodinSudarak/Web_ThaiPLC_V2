// ฐานข้อมูล SQLite (ไฟล์เดียว) : ผู้ใช้ · Broker · โรง · กลุ่ม · การ์ด · ค่าล่าสุดของแต่ละ Topic
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const K = (v) => (v == null ? '' : String(v));   // node:sqlite ไม่รับ undefined
const id = (p) => p + crypto.randomBytes(5).toString('hex');
const J = (s, d) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };

function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`;
}
function checkHash(hash, pw) {
  const [salt, h] = String(hash || '').split(':');
  if (!salt || !h) return false;
  try { return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(String(pw), salt, 32)); } catch { return false; }
}

function open(file, cfg) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, username TEXT UNIQUE COLLATE NOCASE, pw TEXT, role TEXT, sites TEXT DEFAULT '[]', created INTEGER);
    CREATE TABLE IF NOT EXISTS brokers (id TEXT PRIMARY KEY, name TEXT, host TEXT, port INTEGER, protocol TEXT DEFAULT 'mqtt', username TEXT, password TEXT, client_id TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS sites (id TEXT PRIMARY KEY, name TEXT, note TEXT, broker TEXT, sort INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS groups_ (id TEXT PRIMARY KEY, site TEXT REFERENCES sites(id) ON DELETE CASCADE, name TEXT, color TEXT, sort INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS widgets (id TEXT PRIMARY KEY, grp TEXT REFERENCES groups_(id) ON DELETE CASCADE, type TEXT, data TEXT, x INTEGER, y INTEGER, w INTEGER, h INTEGER, pin INTEGER DEFAULT 0, updated INTEGER);
    CREATE TABLE IF NOT EXISTS last_msgs (broker TEXT, topic TEXT, payload TEXT, ts INTEGER, PRIMARY KEY (broker, topic));
    CREATE TABLE IF NOT EXISTS logs (wid TEXT, iid TEXT, ts INTEGER, v REAL, s TEXT);
    CREATE INDEX IF NOT EXISTS logs_k ON logs (wid, iid, ts);
    CREATE INDEX IF NOT EXISTS logs_ts ON logs (ts);`);

  // ---------- ค่าเริ่มต้นครั้งแรก ----------
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) {
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?)').run('u-admin', 'ผู้ดูแลระบบ', cfg.admin.username, hashPw(cfg.admin.password), 'admin', '[]', Date.now());
  }
  if (!db.prepare('SELECT COUNT(*) n FROM brokers').get().n) {
    const b = cfg.defaultBroker || {};
    db.prepare('INSERT INTO brokers VALUES (?,?,?,?,?,?,?,?,?)').run('b-main', b.name || 'Mosquitto หลัก', b.host || '127.0.0.1', +b.port || 1883, 'mqtt', b.username || '', b.password || '', '', Date.now());
  }
  if (!db.prepare('SELECT COUNT(*) n FROM sites').get().n) {
    db.prepare('INSERT INTO sites VALUES (?,?,?,?,?)').run('s-1', 'โรงงาน 1', '', 'b-main', 1);
    db.prepare('INSERT INTO groups_ VALUES (?,?,?,?,?)').run('g-1', 's-1', 'พื้นที่ 1', '#1E88E5', 1);
  }

  const S = {
    db, id, hashPw, checkHash,
    getSetting: (k, d) => J((db.prepare('SELECT value FROM settings WHERE key=?').get(k) || {}).value, d),
    setSetting: (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v)),

    // ผู้ใช้
    users: () => db.prepare('SELECT * FROM users ORDER BY created').all().map((u) => ({ ...u, sites: J(u.sites, []) })),
    user: (uid) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(K(uid)); return u && { ...u, sites: J(u.sites, []) }; },
    userByName: (n) => { const u = db.prepare('SELECT * FROM users WHERE username=?').get(K(n).trim()); return u && { ...u, sites: J(u.sites, []) }; },
    saveUser(u) {
      const old = u.id && S.user(u.id);
      if (old) db.prepare('UPDATE users SET name=?, username=?, role=?, sites=?, pw=COALESCE(?, pw) WHERE id=?').run(u.name, u.username, u.role, JSON.stringify(u.sites || []), u.password ? hashPw(u.password) : null, u.id);
      else db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?)').run(u.id || id('u-'), u.name, u.username, hashPw(u.password), u.role, JSON.stringify(u.sites || []), Date.now());
    },
    deleteUser: (uid) => db.prepare('DELETE FROM users WHERE id=?').run(uid),

    // Broker
    brokers: () => db.prepare('SELECT * FROM brokers ORDER BY created').all(),
    broker: (bid) => db.prepare('SELECT * FROM brokers WHERE id=?').get(K(bid)),
    saveBroker(b) {
      if (b.id && S.broker(b.id)) db.prepare('UPDATE brokers SET name=?, host=?, port=?, protocol=?, username=?, password=COALESCE(?, password), client_id=? WHERE id=?')
        .run(b.name, b.host, +b.port || 1883, b.protocol || 'mqtt', b.username || '', b.password ? b.password : null, b.client_id || '', b.id);
      else db.prepare('INSERT INTO brokers VALUES (?,?,?,?,?,?,?,?,?)').run(b.id || id('b-'), b.name, b.host, +b.port || 1883, b.protocol || 'mqtt', b.username || '', b.password || '', b.client_id || '', Date.now());
    },
    deleteBroker: (bid) => db.prepare('DELETE FROM brokers WHERE id=?').run(bid),

    // โรง / กลุ่ม / การ์ด
    sites: () => db.prepare('SELECT * FROM sites ORDER BY sort, rowid').all(),
    site: (sid) => db.prepare('SELECT * FROM sites WHERE id=?').get(K(sid)),
    saveSite(s) {
      if (s.id && S.site(s.id)) db.prepare('UPDATE sites SET name=?, note=?, broker=? WHERE id=?').run(s.name, s.note || '', s.broker, s.id);
      else { const n = db.prepare('SELECT COALESCE(MAX(sort),0)+1 n FROM sites').get().n; db.prepare('INSERT INTO sites VALUES (?,?,?,?,?)').run(s.id = id('s-'), s.name, s.note || '', s.broker, n); }
      return s.id;
    },
    deleteSite: (sid) => db.prepare('DELETE FROM sites WHERE id=?').run(sid),
    groups: () => db.prepare('SELECT * FROM groups_ ORDER BY sort, rowid').all(),
    group: (gid) => db.prepare('SELECT * FROM groups_ WHERE id=?').get(K(gid)),
    saveGroup(g) {
      if (g.id && S.group(g.id)) db.prepare('UPDATE groups_ SET name=?, color=? WHERE id=?').run(g.name, g.color, g.id);
      else { const n = db.prepare('SELECT COALESCE(MAX(sort),0)+1 n FROM groups_ WHERE site=?').get(g.site).n; db.prepare('INSERT INTO groups_ VALUES (?,?,?,?,?)').run(g.id = id('g-'), g.site, g.name, g.color, n); }
      return g.id;
    },
    deleteGroup: (gid) => db.prepare('DELETE FROM groups_ WHERE id=?').run(gid),
    widgets: () => db.prepare('SELECT * FROM widgets').all().map(S.wOut),
    widget: (wid) => { const r = db.prepare('SELECT * FROM widgets WHERE id=?').get(K(wid)); return r && S.wOut(r); },
    wOut: (r) => ({ ...J(r.data, {}), id: r.id, group: r.grp, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, pin: !!r.pin }),
    saveWidget(w) {
      const { id: wid, group, type, x, y, w: ww, h, pin, ...data } = w;
      db.prepare(`INSERT INTO widgets VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET grp=excluded.grp, type=excluded.type, data=excluded.data,
        x=excluded.x, y=excluded.y, w=excluded.w, h=excluded.h, pin=excluded.pin, updated=excluded.updated`)
        .run(wid, group, type, JSON.stringify(data), x | 0, y | 0, ww | 0, h | 0, pin ? 1 : 0, Date.now());
    },
    saveLayout: (list) => { const st = db.prepare('UPDATE widgets SET grp=?, x=?, y=?, w=?, h=? WHERE id=?'); for (const l of list) st.run(l.group, l.x | 0, l.y | 0, l.w | 0, l.h | 0, l.id); },
    deleteWidget: (wid) => db.prepare('DELETE FROM widgets WHERE id=?').run(wid),

    // ค่าล่าสุดของแต่ละ Topic (ไว้แสดงทันทีหลังเปิดหน้าเว็บ/รีสตาร์ท)
    lastMsgs: () => db.prepare('SELECT * FROM last_msgs').all(),
    // ---------- Data Log ----------
    addLogs(rows) {
      const st = db.prepare('INSERT INTO logs VALUES (?,?,?,?,?)');
      try { db.exec('BEGIN'); for (const r of rows) st.run(r[0], r[1], r[2], r[3], r[4]); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch {} console.error('[datalog]', e.message); }
    },
    // ดึงข้อมูลช่วงเวลา · bucket > 0 = เฉลี่ยเป็นช่วง (ใช้กับกราฟช่วงยาว)
    logSeries(wid, iid, from, to, bucket) {
      if (bucket > 0) return db.prepare('SELECT (logs.ts / CAST(? AS INTEGER)) * CAST(? AS INTEGER) AS t, AVG(v) AS v, MIN(v) AS mn, MAX(v) AS mx FROM logs WHERE wid=? AND iid=? AND logs.ts BETWEEN ? AND ? AND v IS NOT NULL GROUP BY logs.ts / CAST(? AS INTEGER) ORDER BY t').all(bucket, bucket, wid, iid, from, to, bucket);
      return db.prepare('SELECT ts, v, s FROM logs WHERE wid=? AND iid=? AND ts BETWEEN ? AND ? ORDER BY ts').all(wid, iid, from, to);
    },
    logCount: (wid, iid, from, to) => db.prepare('SELECT COUNT(*) n FROM logs WHERE wid=? AND iid=? AND ts BETWEEN ? AND ?').get(wid, iid, from, to).n,
    logStats: () => db.prepare('SELECT COUNT(*) n, MIN(ts) a, MAX(ts) b FROM logs').get(),
    purgeLogs: (before) => Number(db.prepare('DELETE FROM logs WHERE ts < ?').run(before).changes || 0),
    deleteLogsOf: (wid) => db.prepare('DELETE FROM logs WHERE wid=?').run(wid),
    putLast: (b, t, p, ts) => db.prepare('INSERT INTO last_msgs VALUES (?,?,?,?) ON CONFLICT(broker,topic) DO UPDATE SET payload=excluded.payload, ts=excluded.ts').run(b, t, p, ts)
  };
  return S;
}
module.exports = { open, hashPw, checkHash };
