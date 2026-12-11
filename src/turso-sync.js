// Turso (libSQL) Cloud Sync Adapter — ใช้ Hrana HTTP Pipeline v2 อย่างเป็นทางการ (ไม่ต้องลง npm เพิ่ม)
// โหมดการทำงาน:
//   - ถ้าไม่ได้ตั้ง TURSO_DATABASE_URL -> ปิดอัตโนมัติ (รัน Local SQLite 100% เหมือนเดิม)
//   - ถ้าตั้ง TURSO_DATABASE_URL + TURSO_AUTH_TOKEN ->
//       1) ตอนสตาร์ท: ซิงก์ Schema + ดึงข้อมูลจาก Turso ลง Local SQLite (หรืออัปโหลดข้อมูลเริ่มต้นขึ้น Turso ถ้า DB บน Cloud ยังว่าง)
//       2) ระหว่างทำงาน: อ่านจาก Local SQLite ทันที 0 ms (ประหยัดโควตา Row Read ของ Turso >99%) และส่งคำสั่งเขียน (INSERT/UPDATE/DELETE) ขึ้น Turso แบบ Batch ทุก 2 วิ
//       3) ตอนปิดโปรแกรม (SIGINT/SIGTERM): บังคับ Flush คิวที่ค้างอยู่ขึ้น Turso ให้ครบ

const WRITE_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/i;

// ลำดับตารางสำหรับ Pull/Seed (เรียงตาม Foreign Key)
const SYNC_TABLES = [
  { name: 'settings', limit: 0 },
  { name: 'users', limit: 0 },
  { name: 'brokers', limit: 0 },
  { name: 'sites', limit: 0 },
  { name: 'groups_', limit: 0 },
  { name: 'widgets', limit: 0 },
  { name: 'last_msgs', limit: 0 },
  { name: 'alarm_rules', limit: 0 },
  { name: 'alarm_events', limit: 5000, orderBy: 'id DESC' },
  { name: 'alarm_mutes', limit: 0 },
  { name: 'scenes', limit: 0 },
  { name: 'scene_log', limit: 2000, orderBy: 'id DESC' },
  { name: 'report_schedules', limit: 0 },
  { name: 'virtual_tags', limit: 0 },
  { name: 'runtime_state', limit: 0 },
  { name: 'totalizer_state', limit: 0 },
  { name: 'i18n_cache', limit: 5000, orderBy: 'updated DESC' },
  { name: 'uploaded_files', limit: 0 },
  { name: 'audit_log', limit: 5000, orderBy: 'id DESC' },
  { name: 'logs', limit: 20000, orderBy: 'ts DESC' }
];

function normalizeTursoUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (s.startsWith('libsql://')) return 'https://' + s.slice('libsql://'.length);
  if (s.startsWith('wss://')) return 'https://' + s.slice('wss://'.length);
  if (s.startsWith('ws://')) return 'http://' + s.slice('ws://'.length);
  return s;
}

function encodeArg(v) {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { type: 'null' };
    return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  }
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  return { type: 'text', value: String(v) };
}

function decodeVal(cell) {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return cell.value ?? null;
}

class TursoSync {
  constructor(db, opts = {}) {
    this.db = db;
    this.rawUrl = String(opts.url || process.env.TURSO_DATABASE_URL || '').trim();
    this.httpUrl = normalizeTursoUrl(this.rawUrl);
    this.token = String(opts.authToken || process.env.TURSO_AUTH_TOKEN || '').trim();
    this.enabled = !!(this.httpUrl && this.token);
    this.queue = [];
    this.flushing = false;
    this.attached = false;
    this.paused = false;
    this.lastSyncAt = 0;
    this.lastErr = '';
    this.totalSynced = 0;
    this.timer = null;
  }

  status() {
    return {
      enabled: this.enabled,
      mode: this.enabled ? 'turso' : 'local',
      host: this.httpUrl ? this.httpUrl.replace(/^https?:\/\//, '') : '',
      pending: this.queue.length,
      lastSyncAt: this.lastSyncAt,
      lastErr: this.lastErr,
      totalSynced: this.totalSynced
    };
  }

  async pipeline(stmts) {
    if (!this.enabled || !stmts.length) return [];
    const requests = stmts.map((s) => ({
      type: 'execute',
      stmt: {
        sql: s.sql,
        ...(s.args && s.args.length ? { args: s.args.map(encodeArg) } : {})
      }
    }));
    requests.push({ type: 'close' });

    const res = await fetch(`${this.httpUrl}/v2/pipeline`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      },
      body: JSON.stringify({ requests }),
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Turso HTTP ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = await res.json();
    const results = Array.isArray(json.results) ? json.results : [];
    const out = [];
    for (let i = 0; i < stmts.length; i++) {
      const r = results[i];
      if (!r) continue;
      if (r.type === 'error') {
        throw new Error(`Turso SQL error: ${r.error?.message || JSON.stringify(r.error)}`);
      }
      const resObj = r.response?.result || {};
      const cols = (resObj.cols || []).map((c) => c.name);
      const rows = (resObj.rows || []).map((row) => row.map(decodeVal));
      out.push({ cols, rows, affected: resObj.affected_row_count || 0 });
    }
    return out;
  }

  async init() {
    if (!this.enabled) return { enabled: false };
    console.log(`[turso] กำลังเชื่อมต่อ Turso Cloud (${this.httpUrl.replace(/^https?:\/\//, '')}) ...`);
    try {
      // 1) ดึง Schema ทั้งหมดจาก Local SQLite แล้วสร้างบน Turso (IF NOT EXISTS)
      const schemas = this.db
        .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END")
        .all();
      const ddlStmts = schemas.map((r) => ({
        sql: r.sql.replace(/^CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE TABLE IF NOT EXISTS ')
          .replace(/^CREATE\s+INDEX\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE INDEX IF NOT EXISTS ')
      }));
      if (ddlStmts.length) await this.pipeline(ddlStmts);

      // 2) ตรวจว่า Turso มีข้อมูลอยู่แล้วหรือไม่
      const [cntRes] = await this.pipeline([{ sql: 'SELECT COUNT(*) AS n FROM users' }]);
      const remoteUsers = Number(cntRes?.rows?.[0]?.[0] || 0);

      if (remoteUsers > 0) {
        await this._pullAllFromTurso();
        console.log(`[turso] ซิงก์ข้อมูลจาก Turso Cloud ลงเครื่องสำเร็จ (พบผู้ใช้ ${remoteUsers} คน)`);
      } else {
        await this._pushAllToTurso();
        console.log('[turso] Turso Cloud ยังว่างอยู่ — อัปโหลดข้อมูลเริ่มต้นขึ้น Turso เรียบร้อยแล้ว');
      }

      this.lastSyncAt = Date.now();
      this.lastErr = '';
      this.paused = false;
      this.attach();
      return { enabled: true, pulled: remoteUsers > 0 };
    } catch (e) {
      this.lastErr = e.message;
      this.paused = false;
      console.error('[turso] เชื่อมต่อ/ซิงก์เริ่มต้นไม่สำเร็จ (จะทำงานด้วย Local SQLite ไปก่อน):', e.message);
      this.attach();
      return { enabled: true, error: e.message };
    }
  }

  async _pullAllFromTurso() {
    this.paused = true;
    try {
      // ตรวจว่าแต่ละตารางมีอยู่จริงใน Local SQLite
      const localTables = new Set(
        this.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
      );
      const targets = SYNC_TABLES.filter((t) => localTables.has(t.name));
      const selectStmts = targets.map((t) => ({
        sql: `SELECT * FROM ${t.name}${t.orderBy ? ' ORDER BY ' + t.orderBy : ''}${t.limit ? ' LIMIT ' + t.limit : ''}`
      }));
      const results = await this.pipeline(selectStmts);

      this.db.exec('PRAGMA foreign_keys = OFF; BEGIN;');
      try {
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          const res = results[i];
          if (!res || !res.cols.length) continue;
          this.db.exec(`DELETE FROM ${t.name}`);
          if (!res.rows.length) continue;
          const colsSql = res.cols.map((c) => `"${c}"`).join(',');
          const ph = res.cols.map(() => '?').join(',');
          const ins = this.db.prepare(`INSERT OR REPLACE INTO ${t.name} (${colsSql}) VALUES (${ph})`);
          const rows = t.orderBy && /DESC$/i.test(t.orderBy) ? [...res.rows].reverse() : res.rows;
          for (const row of rows) ins.run(...row);
        }
        this.db.exec('COMMIT; PRAGMA foreign_keys = ON;');
      } catch (e) {
        try { this.db.exec('ROLLBACK; PRAGMA foreign_keys = ON;'); } catch {}
        throw e;
      }
    } finally {
      this.paused = false;
    }
  }

  async _pushAllToTurso() {
    const localTables = new Set(
      this.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    );
    const batch = [];
    let batchBytes = 0;
    for (const t of SYNC_TABLES) {
      if (!localTables.has(t.name)) continue;
      const rows = this.db.prepare(`SELECT * FROM ${t.name}${t.orderBy ? ' ORDER BY ' + t.orderBy : ''}${t.limit ? ' LIMIT ' + t.limit : ''}`).all();
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]);
      const colsSql = cols.map((c) => `"${c}"`).join(',');
      const ph = cols.map(() => '?').join(',');
      const sql = `INSERT OR REPLACE INTO ${t.name} (${colsSql}) VALUES (${ph})`;
      for (const r of rows) {
        const item = { sql, args: cols.map((c) => r[c]) };
        const itemBytes = this._stmtBytes(item);
        if (batch.length && (batch.length >= 80 || batchBytes + itemBytes > 4 * 1024 * 1024)) {
          await this.pipeline(batch.splice(0, batch.length));
          batchBytes = 0;
        }
        batch.push(item);
        batchBytes += itemBytes;
      }
    }
    if (batch.length) await this.pipeline(batch);
  }

  _stmtBytes(s) {
    let n = String(s.sql || '').length + 64;
    if (s.args) for (const a of s.args) n += typeof a === 'string' ? a.length : 16;
    return n;
  }

  attach() {
    if (!this.enabled || this.attached) return;
    this.attached = true;
    const self = this;
    const origPrepare = this.db.prepare.bind(this.db);
    const origExec = this.db.exec.bind(this.db);

    this.db.prepare = function patchedPrepare(sql) {
      const stmt = origPrepare(sql);
      if (WRITE_SQL_RE.test(String(sql || ''))) {
        const origRun = stmt.run.bind(stmt);
        stmt.run = function patchedRun(...args) {
          const r = origRun(...args);
          if (!self.paused) self.enqueue(String(sql), args);
          return r;
        };
      }
      return stmt;
    };

    this.db.exec = function patchedExec(sql) {
      const r = origExec(sql);
      const s = String(sql || '').trim();
      if (!self.paused && WRITE_SQL_RE.test(s) && !/^VACUUM\b/i.test(s)) {
        self.enqueue(s, []);
      }
      return r;
    };

    this.timer = setInterval(() => {
      this.flush().catch(() => {});
    }, 2000);
    if (this.timer.unref) this.timer.unref();
  }

  enqueue(sql, args = []) {
    if (!this.enabled) return;
    if (this.queue.length >= 5000) this.queue.shift(); // ป้องกัน RAM เต็มหากเน็ตหลุดนาน
    this.queue.push({ sql, args: [...args] });
  }

  async flush() {
    if (!this.enabled || this.flushing || !this.queue.length) return;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const chunk = [];
        let bytes = 0;
        for (let i = 0; i < this.queue.length && chunk.length < 80; i++) {
          const b = this._stmtBytes(this.queue[i]);
          if (chunk.length > 0 && bytes + b > 4 * 1024 * 1024) break;
          chunk.push(this.queue[i]);
          bytes += b;
        }
        await this.pipeline(chunk);
        this.queue.splice(0, chunk.length);
        this.totalSynced += chunk.length;
        this.lastSyncAt = Date.now();
        this.lastErr = '';
      }
    } catch (e) {
      this.lastErr = e.message;
      console.error('[turso] sync error:', e.message);
    } finally {
      this.flushing = false;
    }
  }
}

module.exports = { TursoSync, normalizeTursoUrl };
