// Auto Backup SQLite อย่างปลอดภัยด้วย VACUUM INTO (รองรับ WAL mode)
const fs = require('fs');
const path = require('path');

const FILE_RE = /^thaiplc-v2_\d{4}-\d{2}-\d{2}_\d{6}\.db$/;
const BKK_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function bkkStamp(ts = Date.now()) {
  const p = {};
  for (const x of BKK_PARTS.formatToParts(new Date(ts))) p[x.type] = x.value;
  const h = String(+p.hour % 24).padStart(2, '0');
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, hour: +h, stamp: `${date}_${h}${p.minute}${p.second}` };
}

class BackupManager {
  constructor(store, dbFile) {
    this.store = store;
    this.dbFile = path.resolve(dbFile);
    this.dir = path.join(path.dirname(this.dbFile), 'backups');
    this.running = false;
    setInterval(() => { try { this.tick(); } catch (e) { console.error('[backup]', e.message); } }, 60 * 1000).unref();
  }

  cfg() {
    return {
      enabled: true,
      hour: 3,
      keepDays: 14,
      lastRun: 0,
      lastDate: '',
      lastFile: '',
      lastErr: '',
      ...this.store.getSetting('backup', {})
    };
  }

  saveCfg(patch) {
    const cur = this.cfg();
    const next = {
      ...cur,
      ...(patch.enabled !== undefined ? { enabled: !!patch.enabled } : {}),
      ...(patch.hour !== undefined ? { hour: Math.max(0, Math.min(23, Math.round(+patch.hour || 0))) } : {}),
      ...(patch.keepDays !== undefined ? { keepDays: Math.max(0, Math.min(365, Math.round(+patch.keepDays || 0))) } : {}),
      ...(patch.lastRun !== undefined ? { lastRun: patch.lastRun } : {}),
      ...(patch.lastDate !== undefined ? { lastDate: patch.lastDate } : {}),
      ...(patch.lastFile !== undefined ? { lastFile: patch.lastFile } : {}),
      ...(patch.lastErr !== undefined ? { lastErr: patch.lastErr } : {})
    };
    this.store.setSetting('backup', next);
    return next;
  }

  list() {
    try {
      if (!fs.existsSync(this.dir)) return [];
      return fs.readdirSync(this.dir)
        .filter((f) => FILE_RE.test(f))
        .map((name) => {
          const st = fs.statSync(path.join(this.dir, name));
          return { name, size: st.size, mtime: st.mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
    } catch {
      return [];
    }
  }

  resolveFile(name) {
    const clean = String(name || '');
    if (!FILE_RE.test(clean)) return null;
    const full = path.join(this.dir, clean);
    return fs.existsSync(full) ? full : null;
  }

  run(reason = 'manual') {
    if (this.running) throw new Error('กำลังสำรองฐานข้อมูลอยู่ กรุณารอสักครู่');
    this.running = true;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const now = Date.now(), b = bkkStamp(now);
      let name = `thaiplc-v2_${b.stamp}.db`;
      let target = path.join(this.dir, name);
      if (fs.existsSync(target)) {
        const b2 = bkkStamp(now + 1000);
        name = `thaiplc-v2_${b2.stamp}.db`;
        target = path.join(this.dir, name);
      }
      const escaped = target.replace(/'/g, "''");
      this.store.db.exec(`VACUUM INTO '${escaped}'`);
      const st = fs.statSync(target);
      this.saveCfg({ lastRun: now, lastDate: b.date, lastFile: name, lastErr: '' });
      const deleted = this.purge();
      console.log(`[backup] (${reason}) สำรองฐานข้อมูลแล้ว: ${name} (${(st.size / 1024).toFixed(1)} KB)${deleted ? ` · ลบไฟล์เก่า ${deleted} ไฟล์` : ''}`);
      return { name, size: st.size, mtime: st.mtimeMs, deleted };
    } catch (e) {
      this.saveCfg({ lastErr: e.message });
      throw e;
    } finally {
      this.running = false;
    }
  }

  purge() {
    const keepDays = +this.cfg().keepDays || 0;
    if (keepDays <= 0) return 0;
    const cutoff = Date.now() - keepDays * 86400000;
    let n = 0;
    for (const f of this.list()) {
      if (f.mtime < cutoff) {
        try { fs.unlinkSync(path.join(this.dir, f.name)); n++; } catch {}
      }
    }
    return n;
  }

  remove(name) {
    const full = this.resolveFile(name);
    if (!full) return false;
    fs.unlinkSync(full);
    return true;
  }

  tick() {
    const c = this.cfg();
    if (!c.enabled) return;
    const b = bkkStamp(Date.now());
    if (c.lastDate === b.date) return;
    if (b.hour < c.hour) return;
    this.run('auto');
  }
}

module.exports = { BackupManager, FILE_RE };
