// Audit Log ถาวร: บันทึกการเข้าสู่ระบบ, การสั่งงาน PLC, การแก้การตั้งค่า, Alarm, Scene พร้อม Export CSV (UTF-8 BOM)
const fmtTime = (ts) => new Date(ts).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
const cut = (v, n) => String(v ?? '').slice(0, n);

const CAT_LABELS = {
  auth: 'เข้าสู่ระบบ / บัญชี',
  control: 'สั่งงานอุปกรณ์',
  dashboard: 'Dashboard',
  alarm: 'แจ้งเตือน',
  scene: 'Scene อัตโนมัติ',
  admin: 'ตั้งค่าระบบ'
};

class AuditLog {
  constructor(store) {
    this.store = store;
    const db = store.db;
    db.exec(`CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        actor_id TEXT DEFAULT '',
        actor_name TEXT DEFAULT '',
        ip TEXT DEFAULT '',
        site TEXT DEFAULT '',
        category TEXT DEFAULT '',
        action TEXT DEFAULT '',
        target TEXT DEFAULT '',
        detail TEXT DEFAULT '',
        ok INTEGER DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS audit_ts ON audit_log (ts);
      CREATE INDEX IF NOT EXISTS audit_site_ts ON audit_log (site, ts);`);
    this._ins = db.prepare('INSERT INTO audit_log (ts,actor_id,actor_name,ip,site,category,action,target,detail,ok) VALUES (?,?,?,?,?,?,?,?,?,?)');
    setInterval(() => { try { this.purge(); } catch (e) { console.error('[audit]', e.message); } }, 12 * 3600000).unref();
  }

  record(e = {}) {
    try {
      const ts = Number(e.ts) || Date.now();
      this._ins.run(
        ts,
        cut(e.actorId ?? e.actor_id ?? '', 60),
        cut(e.actorName ?? e.actor_name ?? '', 120),
        cut(e.ip ?? '', 64),
        cut(e.site ?? '', 60),
        cut(e.category ?? '', 32),
        cut(e.action ?? '', 64),
        cut(e.target ?? '', 200),
        cut(e.detail ?? '', 1000),
        e.ok === false || e.ok === 0 ? 0 : 1
      );
    } catch (err) {
      console.error('[audit]', err.message);
    }
  }

  _buildWhere(opts = {}) {
    const conds = [], args = [];
    if (opts.from) { conds.push('ts >= ?'); args.push(+opts.from); }
    if (opts.to) { conds.push('ts <= ?'); args.push(+opts.to); }
    if (opts.category) { conds.push('category = ?'); args.push(String(opts.category)); }
    if (opts.ok === 0 || opts.ok === '0') { conds.push('ok = 0'); }
    else if (opts.ok === 1 || opts.ok === '1') { conds.push('ok = 1'); }
    if (opts.site) { conds.push('site = ?'); args.push(String(opts.site)); }
    if (Array.isArray(opts.allowedSites)) {
      const sids = opts.allowedSites.filter(Boolean);
      const parts = [];
      if (sids.length) {
        parts.push(`site IN (${sids.map(() => '?').join(',')})`);
        args.push(...sids);
      }
      if (opts.actorId) {
        parts.push(`(site = '' AND actor_id = ?)`);
        args.push(String(opts.actorId));
      }
      conds.push(parts.length ? `(${parts.join(' OR ')})` : '1=0');
    }
    const q = String(opts.q || '').trim();
    if (q) {
      const like = `%${q}%`;
      conds.push('(actor_name LIKE ? OR action LIKE ? OR target LIKE ? OR detail LIKE ? OR ip LIKE ?)');
      args.push(like, like, like, like, like);
    }
    return { where: conds.length ? 'WHERE ' + conds.join(' AND ') : '', args };
  }

  query(opts = {}) {
    const { where, args } = this._buildWhere(opts);
    const db = this.store.db;
    const total = Number(db.prepare(`SELECT COUNT(*) n FROM audit_log ${where}`).get(...args).n || 0);
    const lim = Math.max(1, Math.min(5000, +opts.limit || 100));
    const off = Math.max(0, +opts.offset || 0);
    const rows = db.prepare(`SELECT * FROM audit_log ${where} ORDER BY ts DESC, id DESC LIMIT ? OFFSET ?`).all(...args, lim, off);
    return { total, rows };
  }

  exportCsv(opts = {}, siteNameMap = new Map()) {
    const { rows } = this.query({ ...opts, offset: 0, limit: Math.min(20000, +opts.limit || 10000) });
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    let csv = '\ufeff' + ['วันที่เวลา', 'ผู้ใช้งาน', 'IP', 'โรง', 'หมวดหมู่', 'การกระทำ', 'เป้าหมาย', 'รายละเอียด', 'สถานะ'].map(q).join(',') + '\r\n';
    for (const r of rows) {
      csv += [
        fmtTime(r.ts),
        r.actor_name || r.actor_id || '-',
        r.ip || '',
        r.site ? (siteNameMap.get(r.site) || r.site) : '',
        CAT_LABELS[r.category] || r.category || '',
        r.action || '',
        r.target || '',
        r.detail || '',
        r.ok ? 'สำเร็จ' : 'ล้มเหลว'
      ].map(q).join(',') + '\r\n';
    }
    return csv;
  }

  purge() {
    const days = Number(this.store.getSetting('logDays', 90));
    if (!(days > 0)) return 0;
    const before = Date.now() - days * 86400000;
    return Number(this.store.db.prepare('DELETE FROM audit_log WHERE ts < ?').run(before).changes || 0);
  }
}

module.exports = { AuditLog, CAT_LABELS };
