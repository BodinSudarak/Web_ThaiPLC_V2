// Virtual / Calculated Tags, Runtime / Operating Hours & Daily Totalizer (Safe Formula Parser — ห้ามใช้ eval)
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');

const VIRTUAL_BROKER = '__virtual__';
const BKK_DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
const bkkDayKey = (ts = Date.now()) => BKK_DAY_FMT.format(new Date(ts)); // YYYY-MM-DD

// ==================== Safe Formula Parser (Tokenizer + Recursive Descent — NO eval / NO Function) ====================
const ALLOWED_FUNCS = {
  min: (...args) => { if (!args.length) throw new Error('min() ต้องมีอย่างน้อย 1 ค่า'); return Math.min(...args); },
  max: (...args) => { if (!args.length) throw new Error('max() ต้องมีอย่างน้อย 1 ค่า'); return Math.max(...args); },
  abs: (x) => Math.abs(x),
  round: (x, d = 0) => {
    const p = Math.pow(10, Math.max(0, Math.min(8, Math.round(d || 0))));
    return Math.round(x * p) / p;
  }
};

function tokenize(expr) {
  const s = String(expr || '').trim();
  if (!s) throw new Error('สูตรว่างเปล่า');
  if (s.length > 300) throw new Error('สูตรยาวเกินไป (สูงสุด 300 ตัวอักษร)');
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i, dot = 0;
      while (j < s.length && /[0-9.]/.test(s[j])) {
        if (s[j] === '.') dot++;
        j++;
      }
      const raw = s.slice(i, j);
      if (dot > 1 || raw === '.') throw new Error(`ตัวเลขไม่ถูกต้อง: "${raw}"`);
      tokens.push({ t: 'num', v: Number(raw) });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
      tokens.push({ t: 'id', v: s.slice(i, j) });
      i = j;
      continue;
    }
    if ('+-*/(),'.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    throw new Error(`ไม่อนุญาตตัวอักษร "${ch}" ในสูตร`);
  }
  if (tokens.length > 150) throw new Error('สูตรซับซ้อนเกินไป');
  return tokens;
}

function parseFormula(expr) {
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;

  function parseExpr() {
    let left = parseTerm();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = next().v;
      const right = parseTerm();
      left = { type: 'bin', op, left, right };
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) {
      const op = next().v;
      const right = parseUnary();
      left = { type: 'bin', op, left, right };
    }
    return left;
  }

  function parseUnary() {
    if (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = next().v;
      return { type: 'unary', op, arg: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('สูตรไม่สมบูรณ์');
    if (tok.t === 'num') {
      next();
      return { type: 'num', v: tok.v };
    }
    if (tok.t === 'id') {
      next();
      if (peek() && peek().t === 'op' && peek().v === '(') {
        const fnName = tok.v.toLowerCase();
        if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCS, fnName)) {
          throw new Error(`ไม่อนุญาตฟังก์ชัน "${tok.v}" (ใช้ได้เฉพาะ min, max, abs, round)`);
        }
        next(); // '('
        const args = [];
        if (!(peek() && peek().t === 'op' && peek().v === ')')) {
          args.push(parseExpr());
          while (peek() && peek().t === 'op' && peek().v === ',') {
            next();
            args.push(parseExpr());
          }
        }
        if (!peek() || peek().t !== 'op' || peek().v !== ')') throw new Error(`วงเล็บปิดของ ${tok.v}() หายไป`);
        next(); // ')'
        if (args.length > 10) throw new Error(`ฟังก์ชัน ${tok.v}() รับพารามิเตอร์ได้สูงสุด 10 ตัว`);
        return { type: 'call', fn: fnName, args };
      }
      return { type: 'var', name: tok.v };
    }
    if (tok.t === 'op' && tok.v === '(') {
      next();
      const inner = parseExpr();
      if (!peek() || peek().t !== 'op' || peek().v !== ')') throw new Error('วงเล็บปิด ")" หายไป');
      next();
      return inner;
    }
    throw new Error(`รูปแบบสูตรไม่ถูกต้องใกล้ "${tok.v}"`);
  }

  const ast = parseExpr();
  if (pos < tokens.length) throw new Error(`พบส่วนเกินในสูตรใกล้ "${tokens[pos].v}"`);
  return ast;
}

function evalAst(node, vars) {
  if (node.type === 'num') return node.v;
  if (node.type === 'var') {
    if (!vars || !Object.prototype.hasOwnProperty.call(vars, node.name)) return null;
    const n = Number(vars[node.name]);
    return isFinite(n) ? n : null;
  }
  if (node.type === 'unary') {
    const v = evalAst(node.arg, vars);
    if (v === null) return null;
    return node.op === '-' ? -v : v;
  }
  if (node.type === 'bin') {
    const l = evalAst(node.left, vars);
    const r = evalAst(node.right, vars);
    if (l === null || r === null) return null;
    if (node.op === '+') return l + r;
    if (node.op === '-') return l - r;
    if (node.op === '*') return l * r;
    if (node.op === '/') return r === 0 ? null : l / r;
    return null;
  }
  if (node.type === 'call') {
    const vals = [];
    for (const a of node.args) {
      const v = evalAst(a, vars);
      if (v === null) return null;
      vals.push(v);
    }
    const out = ALLOWED_FUNCS[node.fn](...vals);
    return isFinite(out) ? out : null;
  }
  return null;
}

function evalFormula(expr, vars = {}) {
  const ast = typeof expr === 'string' ? parseFormula(expr) : expr;
  const v = evalAst(ast, vars);
  if (v === null || !isFinite(v)) return null;
  return Math.round(v * 1e9) / 1e9;
}

// ==================== VirtualTagEngine ====================
class VirtualTagEngine {
  constructor(store, mq, logger) {
    this.store = store;
    this.mq = mq;
    this.logger = logger;
    this.tags = [];
    this.itemsMap = new Map();       // wid:iid -> { w, it, site, broker }
    this.topicToTags = new Map();    // broker\ntopic -> Set<tagId>
    this.runtimeMem = new Map();     // tagId -> { total_sec, is_on, last_ts, reset_at, reset_by, reset_note, dirty }
    this.totalizerMem = new Map();   // tagId -> { day_key, base_val, last_val, delta, updated, dirty }
    this.values = new Map();         // tagId -> { v, ts, err }
    this.astCache = new Map();       // tagId -> parsed AST

    const db = store.db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS virtual_tags (
        id TEXT PRIMARY KEY,
        site TEXT NOT NULL,
        kind TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runtime_state (
        tag_id TEXT PRIMARY KEY,
        total_sec REAL DEFAULT 0,
        is_on INTEGER DEFAULT 0,
        last_ts INTEGER DEFAULT 0,
        reset_at INTEGER DEFAULT 0,
        reset_by TEXT DEFAULT '',
        reset_note TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS totalizer_state (
        tag_id TEXT PRIMARY KEY,
        day_key TEXT DEFAULT '',
        base_val REAL,
        last_val REAL,
        delta REAL DEFAULT 0,
        updated INTEGER DEFAULT 0
      );
    `);

    this._loadStates();
    this.refresh();

    mq.on('msg', (m) => {
      if (!m) return;
      const key = m.b + '\n' + m.t;
      const set = this.topicToTags.get(key);
      if (!set || !set.size) return;
      const now = Date.now();
      for (const tid of set) {
        const tag = this.tags.find((x) => x.id === tid);
        if (tag) this._evalTag(tag, now, false);
      }
    });

    setInterval(() => { try { this.tick(); } catch (e) { console.error('[calc]', e.message); } }, 5000).unref();
    setInterval(() => { try { this.flush(); } catch (e) { console.error('[calc] flush', e.message); } }, 15000).unref();
  }

  _loadStates() {
    const now = Date.now();
    for (const r of this.store.db.prepare('SELECT * FROM runtime_state').all()) {
      // หลังรีสตาร์ท: รักษา total_sec เดิม 100% แต่รีเซ็ต last_ts = now เพื่อไม่ให้นับช่วงที่เซิร์ฟเวอร์ดับ
      this.runtimeMem.set(r.tag_id, {
        total_sec: Number(r.total_sec) || 0,
        is_on: Number(r.is_on) ? 1 : 0,
        last_ts: now,
        reset_at: Number(r.reset_at) || 0,
        reset_by: r.reset_by || '',
        reset_note: r.reset_note || '',
        dirty: false
      });
    }
    for (const r of this.store.db.prepare('SELECT * FROM totalizer_state').all()) {
      this.totalizerMem.set(r.tag_id, {
        day_key: r.day_key || '',
        base_val: r.base_val === null || r.base_val === undefined ? null : Number(r.base_val),
        last_val: r.last_val === null || r.last_val === undefined ? null : Number(r.last_val),
        delta: Number(r.delta) || 0,
        updated: Number(r.updated) || 0,
        dirty: false
      });
    }
  }

  all() {
    return this.store.db.prepare('SELECT * FROM virtual_tags ORDER BY rowid').all().map((r) => ({ ...JSON.parse(r.data), id: r.id, site: r.site, kind: r.kind }));
  }

  get(id) {
    const r = this.store.db.prepare('SELECT * FROM virtual_tags WHERE id=?').get(String(id || ''));
    return r ? { ...JSON.parse(r.data), id: r.id, site: r.site, kind: r.kind } : null;
  }

  save(tag) {
    if (tag.kind === 'formula') parseFormula(tag.formula); // ตรวจสูตรก่อนบันทึก
    this.store.db.prepare('INSERT INTO virtual_tags (id, site, kind, data) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET site=excluded.site, kind=excluded.kind, data=excluded.data')
      .run(tag.id, tag.site, tag.kind, JSON.stringify(tag));
    if (tag.kind === 'runtime' && !this.runtimeMem.has(tag.id)) {
      this.runtimeMem.set(tag.id, { total_sec: Number(tag.initialHours || 0) * 3600, is_on: 0, last_ts: Date.now(), reset_at: 0, reset_by: '', reset_note: '', dirty: true });
      this.flush();
    }
    this.refresh();
    this.tick();
    return tag;
  }

  remove(id) {
    const tid = String(id || '');
    this.store.db.prepare('DELETE FROM virtual_tags WHERE id=?').run(tid);
    this.store.db.prepare('DELETE FROM runtime_state WHERE tag_id=?').run(tid);
    this.store.db.prepare('DELETE FROM totalizer_state WHERE tag_id=?').run(tid);
    this.runtimeMem.delete(tid);
    this.totalizerMem.delete(tid);
    this.values.delete(tid);
    this.astCache.delete(tid);
    this.mq.last.delete(VIRTUAL_BROKER + '\nvirtual/' + tid);
    this.refresh();
  }

  resetRuntime(id, by = '', note = '') {
    const tag = this.get(id);
    if (!tag || tag.kind !== 'runtime') throw new Error('ไม่พบตัวนับชั่วโมงการทำงานนี้');
    const now = Date.now();
    const cur = this.runtimeMem.get(tag.id) || { total_sec: 0, is_on: 0, last_ts: now };
    const prevHours = Math.round((cur.total_sec / 3600) * 100) / 100;
    const next = {
      total_sec: 0,
      is_on: cur.is_on,
      last_ts: now,
      reset_at: now,
      reset_by: String(by || '').slice(0, 100),
      reset_note: String(note || '').slice(0, 200),
      dirty: true
    };
    this.runtimeMem.set(tag.id, next);
    this.flush();
    this._emitVirtual(tag, 0, now, true);
    return { prevHours, state: next };
  }

  refresh() {
    const sites = new Map(this.store.sites().map((s) => [s.id, s]));
    const groups = new Map(this.store.groups().map((g) => [g.id, g]));
    const itemsMap = new Map();
    for (const w of this.store.widgets()) {
      if (w.type !== 'card') continue;
      const g = groups.get(w.group), site = g && sites.get(g.site);
      if (!site) continue;
      for (const it of allItems(w)) {
        itemsMap.set(`${w.id}:${it.id}`, { w, it, site, broker: itemBroker(this.store, w, it, site) });
      }
    }
    this.itemsMap = itemsMap;
    this.tags = this.all();
    this.topicToTags = new Map();
    this.astCache = new Map();

    const addWatch = (sourceKey, tagId) => {
      if (!sourceKey) return;
      if (String(sourceKey).startsWith('virtual:')) {
        const k = VIRTUAL_BROKER + '\nvirtual/' + String(sourceKey).slice(8);
        (this.topicToTags.get(k) || this.topicToTags.set(k, new Set()).get(k)).add(tagId);
        return;
      }
      const x = itemsMap.get(String(sourceKey));
      if (!x) return;
      const src = itemSrc(x.it);
      if (src) {
        const k = x.broker + '\n' + src.topic;
        (this.topicToTags.get(k) || this.topicToTags.set(k, new Set()).get(k)).add(tagId);
      }
    };

    for (const t of this.tags) {
      if (t.kind === 'runtime' || t.kind === 'totalizer') {
        addWatch(t.sourceKey, t.id);
      } else if (t.kind === 'formula') {
        try { this.astCache.set(t.id, parseFormula(t.formula)); } catch { this.astCache.delete(t.id); }
        for (const sk of Object.values(t.vars || {})) addWatch(sk, t.id);
      }
    }
    // โหลดค่าเริ่มต้นเข้า mq.last เพื่อให้การ์ดแสดงทันที
    const now = Date.now();
    for (const t of this.tags) this._evalTag(t, now, true);
  }

  _readSource(sourceKey) {
    if (!sourceKey) return null;
    const sk = String(sourceKey);
    if (sk.startsWith('virtual:')) {
      const vtId = sk.slice(8);
      const cur = this.values.get(vtId);
      return cur && cur.v !== null && cur.v !== undefined ? { v: cur.v, ts: cur.ts } : null;
    }
    const x = this.itemsMap.get(sk);
    if (!x) return null;
    const src = itemSrc(x.it);
    if (src) {
      const m = this.mq.last.get(x.broker + '\n' + src.topic);
      if (!m) return null;
      try { return { v: logValue(x.it, m.p), ts: m.ts }; } catch { return null; }
    }
    const k = x.w.id + ':' + x.it.id;
    if (this.logger && this.logger.lastOut && this.logger.lastOut.has(k)) {
      return { v: this.logger.lastOut.get(k), ts: Date.now() };
    }
    return null;
  }

  _isSourceOn(tag, cur) {
    if (!cur || cur.v === null || cur.v === undefined || cur.v === '') return false;
    const mode = tag.onMode || 'eq';
    if (mode === 'gt') {
      const th = isFinite(+tag.onValue) ? +tag.onValue : 0;
      return isFinite(+cur.v) && +cur.v > th;
    }
    const target = String(tag.onValue ?? '1').trim();
    const sv = String(cur.v).trim();
    if (sv.toLowerCase() === target.toLowerCase()) return true;
    if (isFinite(+sv) && isFinite(+target) && +sv === +target) return true;
    if ((target === '1' || target.toLowerCase() === 'on' || target.toLowerCase() === 'true') && (sv === '1' || sv.toLowerCase() === 'on' || sv.toLowerCase() === 'true')) return true;
    return false;
  }

  _evalTag(tag, now, initial = false) {
    if (tag.kind === 'runtime') {
      let st = this.runtimeMem.get(tag.id);
      if (!st) {
        st = { total_sec: 0, is_on: 0, last_ts: now, reset_at: 0, reset_by: '', reset_note: '', dirty: true };
        this.runtimeMem.set(tag.id, st);
      }
      const cur = this._readSource(tag.sourceKey);
      const onNow = this._isSourceOn(tag, cur) ? 1 : 0;
      if (!initial && st.is_on && st.last_ts > 0 && now > st.last_ts) {
        const dt = Math.min(3600, (now - st.last_ts) / 1000);
        if (dt > 0) { st.total_sec += dt; st.dirty = true; }
      }
      if (st.is_on !== onNow) { st.is_on = onNow; st.dirty = true; }
      st.last_ts = now;
      const dec = Math.max(0, Math.min(4, tag.decimals !== undefined && tag.decimals !== '' ? +tag.decimals : 2));
      const p = Math.pow(10, dec);
      const hrs = Math.round((st.total_sec / 3600) * p) / p;
      this._emitVirtual(tag, hrs, now, initial);
      return;
    }

    if (tag.kind === 'totalizer') {
      const cur = this._readSource(tag.sourceKey);
      let st = this.totalizerMem.get(tag.id);
      const today = bkkDayKey(now);
      if (!st) {
        st = { day_key: today, base_val: null, last_val: null, delta: 0, updated: now, dirty: true };
        this.totalizerMem.set(tag.id, st);
      }
      const val = cur && cur.v !== null && cur.v !== undefined && isFinite(+cur.v) ? +cur.v : null;
      if (val !== null) {
        if (st.day_key !== today || st.base_val === null) {
          st.day_key = today;
          st.base_val = val;
          st.last_val = val;
          st.delta = 0;
          st.updated = now;
          st.dirty = true;
        } else {
          let d = val - st.base_val;
          if (d < 0 && tag.allowNegative !== true) {
            // มิเตอร์รีเซ็ตกลับ 0 ระหว่างวัน
            st.base_val = val;
            d = 0;
          }
          st.last_val = val;
          st.delta = Math.round(d * 1e6) / 1e6;
          st.updated = now;
          st.dirty = true;
        }
      } else if (st.day_key !== today) {
        st.day_key = today;
        st.base_val = null;
        st.delta = 0;
        st.dirty = true;
      }
      const dec = Math.max(0, Math.min(6, tag.decimals !== undefined && tag.decimals !== '' ? +tag.decimals : 2));
      const p = Math.pow(10, dec);
      const out = Math.round((st.delta || 0) * p) / p;
      this._emitVirtual(tag, out, now, initial);
      return;
    }

    if (tag.kind === 'formula') {
      const ast = this.astCache.get(tag.id);
      if (!ast) return;
      const vars = {};
      for (const [vName, sk] of Object.entries(tag.vars || {})) {
        const cur = this._readSource(sk);
        if (cur && cur.v !== null && cur.v !== undefined && isFinite(+cur.v)) vars[vName] = +cur.v;
      }
      try {
        let out = evalFormula(ast, vars);
        if (out !== null && tag.decimals !== undefined && tag.decimals !== '') {
          const p = Math.pow(10, Math.max(0, Math.min(6, +tag.decimals || 0)));
          out = Math.round(out * p) / p;
        }
        if (out !== null) this._emitVirtual(tag, out, now, initial);
        else this.values.set(tag.id, { v: null, ts: now, err: '' });
      } catch (e) {
        this.values.set(tag.id, { v: null, ts: now, err: e.message });
      }
    }
  }

  _emitVirtual(tag, val, ts, quiet = false) {
    const prev = this.values.get(tag.id);
    this.values.set(tag.id, { v: val, ts, err: '' });
    const topic = 'virtual/' + tag.id;
    const payload = String(val);
    const m = { b: VIRTUAL_BROKER, t: topic, p: payload, ts };
    const changed = !prev || String(prev.v) !== payload;
    this.mq.last.set(VIRTUAL_BROKER + '\n' + topic, m);
    if (!quiet && changed) {
      this.mq.emit('msg', m);
    }
  }

  tick() {
    const now = Date.now();
    // คำนวณ runtime + totalizer ก่อน เพื่อให้ formula อ้างอิง virtual tag อื่นได้ทันรอบเดียวกัน
    for (const t of this.tags) if (t.kind !== 'formula') this._evalTag(t, now, false);
    for (const t of this.tags) if (t.kind === 'formula') this._evalTag(t, now, false);
  }

  flush() {
    const db = this.store.db;
    const rtDirty = [...this.runtimeMem.entries()].filter(([, s]) => s.dirty);
    const totDirty = [...this.totalizerMem.entries()].filter(([, s]) => s.dirty);
    if (!rtDirty.length && !totDirty.length) return;
    try {
      db.exec('BEGIN');
      if (rtDirty.length) {
        const st = db.prepare('INSERT INTO runtime_state (tag_id,total_sec,is_on,last_ts,reset_at,reset_by,reset_note) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tag_id) DO UPDATE SET total_sec=excluded.total_sec, is_on=excluded.is_on, last_ts=excluded.last_ts, reset_at=excluded.reset_at, reset_by=excluded.reset_by, reset_note=excluded.reset_note');
        for (const [id, s] of rtDirty) {
          st.run(id, s.total_sec, s.is_on, s.last_ts, s.reset_at || 0, s.reset_by || '', s.reset_note || '');
          s.dirty = false;
        }
      }
      if (totDirty.length) {
        const st = db.prepare('INSERT INTO totalizer_state (tag_id,day_key,base_val,last_val,delta,updated) VALUES (?,?,?,?,?,?) ON CONFLICT(tag_id) DO UPDATE SET day_key=excluded.day_key, base_val=excluded.base_val, last_val=excluded.last_val, delta=excluded.delta, updated=excluded.updated');
        for (const [id, s] of totDirty) {
          st.run(id, s.day_key || '', s.base_val, s.last_val, s.delta || 0, s.updated || 0);
          s.dirty = false;
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      console.error('[calc] flush', e.message);
    }
  }

  list(allowedSites = null) {
    const set = Array.isArray(allowedSites) ? new Set(allowedSites) : null;
    return this.tags
      .filter((t) => !set || set.has(t.site))
      .map((t) => {
        const cur = this.values.get(t.id);
        const rt = t.kind === 'runtime' ? this.runtimeMem.get(t.id) : null;
        const tot = t.kind === 'totalizer' ? this.totalizerMem.get(t.id) : null;
        return {
          ...t,
          topic: 'virtual/' + t.id,
          broker: VIRTUAL_BROKER,
          value: cur ? cur.v : null,
          ts: cur ? cur.ts : 0,
          err: cur ? cur.err : '',
          runtime: rt ? { totalSec: Math.round(rt.total_sec), hours: Math.round((rt.total_sec / 3600) * 100) / 100, isOn: !!rt.is_on, resetAt: rt.reset_at, resetBy: rt.reset_by, resetNote: rt.reset_note } : undefined,
          totalizer: tot ? { dayKey: tot.day_key, baseVal: tot.base_val, lastVal: tot.last_val, delta: tot.delta } : undefined
        };
      });
  }
}

module.exports = { VirtualTagEngine, VIRTUAL_BROKER, parseFormula, evalFormula, bkkDayKey };
