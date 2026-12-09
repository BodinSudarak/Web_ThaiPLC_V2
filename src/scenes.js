// Scene: สั่งงานอัตโนมัติตามเงื่อนไข (ค่าจากการ์ด · ถึงเวลา · ช่วงเวลา · ไม่มีข้อมูล) → สั่งรายการในการ์ด / ส่ง MQTT / แจ้ง Telegram / รอ
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');

const isNum = (x) => x !== '' && x !== null && x !== undefined && isFinite(+x);
const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
const dayOk = (days, d) => !Array.isArray(days) || !days.length || days.map(Number).includes(d);
const itemLabel = (it) => (it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม' })[it.t] || it.t;
const WARMUP = 15000;   // หลังเปิดโปรแกรม: ช่วงแรกจำสถานะไว้เฉยๆ ไม่สั่งงาน (กันสั่งซ้ำตอนรีสตาร์ท)
const BKK_FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function bkkTime(ts) {
  const p = {};
  for (const x of BKK_FMT.formatToParts(new Date(ts))) p[x.type] = x.value;
  return { mins: (+p.hour % 24) * 60 + (+p.minute || 0), dow: DOW[p.weekday] ?? 0 };
}

class SceneEngine {
  constructor(store, mq, logger, tg, exec, emit) {
    this.store = store; this.mq = mq; this.logger = logger; this.tg = tg; this.exec = exec; this.emit = emit || (() => {});
    this.state = new Map(); this.started = Date.now(); this.busy = new Set();
    this.list = []; this.itemsMap = new Map(); this.sitesMap = new Map(); this.brokersSet = new Set();
    store.db.exec(`CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, site TEXT, data TEXT);
      CREATE TABLE IF NOT EXISTS scene_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, scene TEXT, site TEXT, name TEXT, phase TEXT, detail TEXT, ok INTEGER, err TEXT);
      CREATE INDEX IF NOT EXISTS sl_ts ON scene_log (ts);`);
    this.refresh();
    setInterval(() => { try { this.tick(); } catch (e) { console.error('[scene]', e.message); } }, 1000).unref();
    setInterval(() => this.purge(), 3600 * 1000).unref();
  }
  refresh() {
    const sites = new Map(this.store.sites().map((s) => [s.id, s]));
    const groups = new Map(this.store.groups().map((g) => [g.id, g]));
    const itemsMap = new Map();
    for (const w of this.store.widgets()) {
      if (w.type !== 'card') continue;
      const g = groups.get(w.group), site = g && sites.get(g.site);
      if (!site) continue;
      for (const it of allItems(w)) itemsMap.set(`${w.id}:${it.id}`, { w, it, site, broker: itemBroker(this.store, w, it, site) });
    }
    this.sitesMap = sites;
    this.itemsMap = itemsMap;
    this.brokersSet = new Set(this.store.brokers().map((b) => b.id));
    this.list = this.all();
  }
  all() { return this.store.db.prepare('SELECT * FROM scenes').all().map((r) => ({ ...JSON.parse(r.data), id: r.id, site: r.site })); }
  get(id) { const r = this.store.db.prepare('SELECT * FROM scenes WHERE id=?').get(String(id)); return r && { ...JSON.parse(r.data), id: r.id, site: r.site }; }
  save(s) { this.store.db.prepare('INSERT INTO scenes VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET site=excluded.site, data=excluded.data').run(s.id, s.site, JSON.stringify(s)); this.state.delete(s.id); this.refresh(); }
  remove(id) { this.store.db.prepare('DELETE FROM scenes WHERE id=?').run(String(id)); this.state.delete(id); this.refresh(); }
  st(id) { let s = this.state.get(id); if (!s) { s = { on: false, since: 0, osince: 0, last: 0, cs: [], ocs: [], armed: true }; this.state.set(id, s); } return s; }
  status(id) { const s = this.state.get(id); return s ? { on: s.on, last: s.last } : { on: false, last: 0 }; }

  // ---------- หารายการจากคีย์ wid:iid (อ่านจาก Cache) ----------
  find(key) {
    return this.itemsMap.get(String(key || '')) || null;
  }
  cur(key) {   // ค่าปัจจุบัน { v, ts } ของรายการ
    const x = this.find(key); if (!x) return null;
    const src = itemSrc(x.it);
    if (src) { const m = this.mq.last.get(x.broker + '\n' + src.topic); if (!m) return null; try { return { v: logValue(x.it, m.p), ts: m.ts }; } catch { return { v: null, ts: m.ts }; } }
    const k = x.w.id + ':' + x.it.id; return this.logger.lastOut.has(k) ? { v: this.logger.lastOut.get(k), ts: Date.now() } : null;
  }
  // ---------- เงื่อนไข (ใช้เวลา Asia/Bangkok) ----------
  cond(c, prev, now, bt) {
    const { mins, dow } = bt;
    if (c.type === 'time') { const t = hm(c.at); return t !== null && mins === t && dayOk(c.days, dow); }
    if (c.type === 'range') {
      const a = hm(c.from), b = hm(c.to); if (a === null || b === null) return false;
      if (a <= b) return mins >= a && mins < b && dayOk(c.days, dow);
      return (mins >= a && dayOk(c.days, dow)) || (mins < b && dayOk(c.days, (dow + 6) % 7));   // ข้ามเที่ยงคืน
    }
    if (c.type === 'offline') { const x = this.cur(c.key); const ts = x ? x.ts : this.started; return now - ts > Math.max(0.1, +c.min || 5) * 60000; }
    // ค่าจากการ์ด
    const x = this.cur(c.key); if (!x || x.v === null || x.v === undefined || x.v === '') return false;
    const v = x.v, h = Math.max(0, +c.hyst || 0);
    if (c.op === '=' || c.op === '!=') { const eq = String(v).trim() === String(c.v ?? '').trim() || (isNum(v) && isNum(c.v) && +v === +c.v); return c.op === '=' ? eq : !eq; }
    if (!isNum(v) || !isNum(c.v)) return false;
    const n = +v, a = +c.v, b = isNum(c.v2) ? +c.v2 : a;
    switch (c.op) {
      case '>': return prev ? n > a - h : n > a;
      case '>=': return prev ? n >= a - h : n >= a;
      case '<': return prev ? n < a + h : n < a;
      case '<=': return prev ? n <= a + h : n <= a;
      case 'between': { const lo = Math.min(a, b), hi = Math.max(a, b); return prev ? n >= lo - h && n <= hi + h : n >= lo && n <= hi; }
      case 'outside': { const lo = Math.min(a, b), hi = Math.max(a, b); return prev ? n < lo + h || n > hi - h : n < lo || n > hi; }
    }
    return false;
  }
  active(s, bt) {   // ช่วงเวลาที่อนุญาตให้ Scene ทำงาน (Asia/Bangkok)
    if (!dayOk(s.days, bt.dow)) return false;
    const a = hm(s.from), b = hm(s.to); if (a === null || b === null) return true;
    const m = bt.mins; return a <= b ? m >= a && m < b : m >= a || m < b;
  }
  tick() {
    const now = Date.now(), bt = bkkTime(now), warm = now - this.started < WARMUP;
    for (const s of this.list) {
      const st = this.st(s.id);
      if (!s.enabled || s.manualOnly) { st.on = false; st.since = 0; st.osince = 0; st.armed = true; continue; }
      const conds = (s.conds || []).filter((c) => c && c.type);
      if (!conds.length) continue;
      const rs = conds.map((c, i) => (st.cs[i] = this.cond(c, st.cs[i], now, bt)));
      const ok = this.active(s, bt) && (s.logic === 'or' ? rs.some(Boolean) : rs.every(Boolean));
      const own = s.offMode === 'cond' && (s.offConds || []).some((c) => c && c.type);
      let offOk = !ok;
      if (own) { st.ocs = st.ocs || []; const os = s.offConds.filter((c) => c && c.type).map((c, i) => (st.ocs[i] = this.cond(c, st.ocs[i], now, bt))); offOk = s.offLogic === 'or' ? os.some(Boolean) : os.every(Boolean); }
      if (!ok) { st.since = 0; st.armed = true; }
      if (!st.on) {
        if (!ok) continue;
        if (!st.since) st.since = now;
        if (warm) { st.on = true; st.armed = false; continue; }   // ตอนเพิ่งเปิดโปรแกรม: เงื่อนไขเป็นจริงอยู่แล้ว ไม่สั่งซ้ำ
        if (own && st.armed === false) continue;   // สั่งกลับไปแล้ว: รอให้เงื่อนไข ① ไม่เป็นจริงก่อน ถึงจะสั่งใหม่ได้
        if (now - st.since < (+s.delaySec || 0) * 1000) continue;
        if (st.last && now - st.last < Math.max(2, +s.cooldownSec || 0) * 1000) continue;
        st.on = true; st.armed = false; st.osince = 0; st.last = now; this.run(s, 'on');
      } else {
        if (!offOk) { st.osince = 0; continue; }
        if (!st.osince) st.osince = now;
        if (now - st.osince < (+s.offDelaySec || 0) * 1000) continue;
        st.on = false; st.osince = 0;
        if (!warm && (s.offActions || []).length) this.run(s, 'off');
      }
    }
  }
  // ---------- สั่งงาน ----------
  async run(s, phase, by) {
    const key = s.id + ':' + phase; if (this.busy.has(key)) return { ok: false, err: 'กำลังทำงานอยู่' };
    this.busy.add(key);
    const list = (phase === 'off' ? s.offActions : s.actions) || [], out = [];
    const site = this.store.site(s.site) || {};
    try {
      for (const a of list) {
        let detail = '', ok = 1, err = '';
        try { detail = await this.act(a, s, site, phase); } catch (e) { ok = 0; err = e.message; detail = detail || this.desc(a); }
        if (a.type !== 'wait') this.log(s, phase, detail, ok, err, by);
        out.push({ detail, ok, err });
      }
      if (!list.length) this.log(s, phase, '(ไม่มีคำสั่ง)', 1, '', by);
    } finally { this.busy.delete(key); }
    this.emit({ id: s.id, phase });
    return { ok: out.every((x) => x.ok), out };
  }
  desc(a) {
    if (a.type === 'item') { const x = this.find(a.key); return `${x ? `${x.w.name || 'การ์ด'} · ${itemLabel(x.it)}` : 'รายการที่ถูกลบ'} → ${a.cmd === 'set' ? `ตั้งค่า ${a.value}` : String(a.cmd || '').toUpperCase()}`; }
    if (a.type === 'mqtt') {
      const opt = [Number(a.qos) === 1 ? 'QoS1' : '', a.retain ? 'Retain' : ''].filter(Boolean).join(',');
      return `MQTT ${a.topic} = ${a.payload}${opt ? ` [${opt}]` : ''}`;
    }
    if (a.type === 'tg') return 'แจ้ง Telegram';
    if (a.type === 'wait') return `รอ ${a.sec} วินาที`;
    return a.type;
  }
  async act(a, s, site, phase) {
    if (a.type === 'wait') { await new Promise((r) => setTimeout(r, Math.max(0, Math.min(3600, +a.sec || 0)) * 1000)); return this.desc(a); }
    if (a.type === 'item') {
      const x = this.find(a.key); if (!x) throw new Error('ไม่พบรายการ (อาจถูกลบไปแล้ว)');
      const r = await this.exec(x.w, x.it, a.cmd, a.value, 'Scene: ' + (s.name || ''));
      return `${this.desc(a)} (${r.topic} = ${r.payload})`;
    }
    if (a.type === 'mqtt') {
      const topic = String(a.topic || '').trim(); if (!topic) throw new Error('ยังไม่ได้ใส่ Topic');
      const bid = a.broker && (this.brokersSet.has(a.broker) || this.store.broker(a.broker)) ? a.broker : site.broker;
      await this.mq.publish(bid, topic, String(a.payload ?? ''), { qos: Number(a.qos) === 1 ? 1 : 0, retain: !!a.retain });
      return this.desc(a);
    }
    if (a.type === 'tg') {
      const t = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
      const map = { scene: s.name || '', site: site.name || '', time: t, state: phase === 'off' ? 'เงื่อนไขหายไป' : phase === 'test' ? 'ทดสอบ' : 'เงื่อนไขเป็นจริง' };
      const text = String(a.text || '🤖 Scene <b>{scene}</b> ทำงาน\n🏭 {site}\n🕒 {time}').replace(/\{(\w+)\}/g, (m, k) => (k in map ? esc(map[k]) : m));
      const n = await this.tg.broadcast(text, { site: s.site });
      if (!n.length) throw new Error('ยังไม่มีผู้รับ Telegram ของโรงนี้ (หรือยังไม่ได้ตั้ง Token) · ตั้งได้ที่หน้า Telegram');
      return `แจ้ง Telegram (${n.length} ห้อง)`;
    }
    throw new Error('คำสั่งไม่ถูกต้อง');
  }
  log(s, phase, detail, ok, err, by) {
    this.store.db.prepare('INSERT INTO scene_log (ts, scene, site, name, phase, detail, ok, err) VALUES (?,?,?,?,?,?,?,?)')
      .run(Date.now(), s.id, s.site, String(s.name || ''), phase + (by ? ':' + by : ''), String(detail || '').slice(0, 400), ok ? 1 : 0, String(err || '').slice(0, 300));
    console.log(`[scene] ${s.name} (${phase}) ${ok ? '✓' : '✗'} ${detail}${err ? ' · ' + err : ''}`);
  }
  history(sites, scene, off, lim) {
    const ph = sites.map(() => '?').join(',') || "''";
    const w = `site IN (${ph})` + (scene ? ' AND scene=?' : ''), args = [...sites, ...(scene ? [scene] : [])];
    const total = this.store.db.prepare(`SELECT COUNT(*) n FROM scene_log WHERE ${w}`).get(...args).n;
    const rows = this.store.db.prepare(`SELECT * FROM scene_log WHERE ${w} ORDER BY ts DESC, id DESC LIMIT ? OFFSET ?`).all(...args, lim, off);
    return { total, rows };
  }
  purge() { const days = +this.store.getSetting('logDays', 90) || 0; if (days > 0) this.store.db.prepare('DELETE FROM scene_log WHERE ts < ?').run(Date.now() - days * 86400000); }
}
module.exports = { SceneEngine, bkkTime };
