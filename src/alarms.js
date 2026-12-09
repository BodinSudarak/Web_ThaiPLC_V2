// ระบบแจ้งเตือน: ตรวจค่าตามกฎ (สูง/ต่ำ · เท่ากับ · ไม่มีข้อมูล) + หน่วงเวลา + Deadband + แจ้งซ้ำ + Telegram
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');

const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtTime = (ts) => new Date(ts).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false });
function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return `${s} วินาที`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h >= 24 ? `${Math.floor(h / 24)} วัน ${h % 24} ชม.` : h ? `${h} ชม. ${m} นาที` : `${m} นาที`;
}
// แม่แบบข้อความ Telegram (แก้ได้ในหน้า Telegram) · {ตัวแปร} · บรรทัดที่ตัวแปรว่างทั้งหมดจะถูกตัดออก
const TPL_OPEN = '{head}\n━━━━━━━━━━━━━━\n🏭 {site} · {group}\n📟 {name}\n📈 ค่า: <b>{pv} {unit}</b>\n⚠️ เงื่อนไข: {sv}\n💬 {msg}\n⏱ เกิดมาแล้ว: {duration}\n🕒 {time}';
const TPL_RECOVER = '✅ <b>กลับมาปกติ</b>\n━━━━━━━━━━━━━━\n🏭 {site} · {group}\n📟 {name}\n📈 ค่าล่าสุด: <b>{pv} {unit}</b>\n⏱ ระยะเวลา: {duration}\n🕒 {time}';
function renderTpl(tpl, map) {
  return String(tpl || '').split('\n').filter((line) => {
    const vars = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => k in map);
    return !vars.length || vars.some((k) => String(map[k] ?? '').trim() !== '');
  }).join('\n').replace(/\{(\w+)\}/g, (m, k) => (k in map ? (k === 'head' ? map[k] : esc(map[k])) : m)).replace(/ +<\/b>/g, '</b>').replace(/ +\n/g, '\n').trim();
}
const isNum = (x) => x !== '' && x !== null && x !== undefined && isFinite(+x);
const itemLabel = (it) => (it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม' })[it.t] || it.t;

class AlarmEngine {
  constructor(store, mq, logger, tg, emit) {
    this.store = store; this.mq = mq; this.logger = logger; this.tg = tg; this.emit = emit;
    this.pending = new Map(); this.started = Date.now(); this.idx = new Map(); this.rules = [];
    const db = store.db;
    db.exec(`CREATE TABLE IF NOT EXISTS alarm_rules (id TEXT PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS alarm_events (id INTEGER PRIMARY KEY AUTOINCREMENT, rule TEXT, wid TEXT, iid TEXT, site TEXT, name TEXT, kind TEXT, pv TEXT, sv TEXT, priority TEXT,
        started INTEGER, ended INTEGER, acked_at INTEGER, acked_by TEXT, last_sent INTEGER, send_count INTEGER DEFAULT 0, escalated INTEGER);
      CREATE TABLE IF NOT EXISTS alarm_mutes (id TEXT PRIMARY KEY, scope TEXT NOT NULL, target TEXT NOT NULL, until INTEGER NOT NULL, reason TEXT DEFAULT '', by_user TEXT DEFAULT '', created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ae_open ON alarm_events (ended); CREATE INDEX IF NOT EXISTS ae_start ON alarm_events (started);
      CREATE INDEX IF NOT EXISTS am_until ON alarm_mutes (until);`);
    tg.onAck = (id, who) => this.ack(id, who);
    mq.on('msg', (m) => { const xs = this.idx.get(m.b + '\n' + m.t); if (xs) for (const r of xs) this.check(r); });
    setInterval(() => { try { this.tick(); } catch (e) { console.error('[alarm]', e.message); } }, 2000).unref();
  }
  settings() { return { repeatMin: 0, notifyRecover: true, quietStart: '', quietEnd: '', ...this.store.getSetting('alarm', {}) }; }
  // ---------- โหมดซ่อมบำรุง / พักแจ้งเตือนชั่วคราว (Maintenance / Snooze) ----------
  activeMutes() {
    return this.store.db.prepare('SELECT * FROM alarm_mutes WHERE until > ? ORDER BY until ASC').all(Date.now());
  }
  getMute(id) {
    return this.store.db.prepare('SELECT * FROM alarm_mutes WHERE id=?').get(String(id || '')) || null;
  }
  isMuted(siteId, ruleId) {
    const now = Date.now();
    return this.store.db.prepare("SELECT * FROM alarm_mutes WHERE until > ? AND ((scope='rule' AND target=?) OR (scope='site' AND target=?)) ORDER BY until DESC LIMIT 1")
      .get(now, String(ruleId || ''), String(siteId || '')) || null;
  }
  addMute({ scope, target, minutes, reason = '', by = '' }) {
    const sc = scope === 'rule' ? 'rule' : 'site';
    const tg = String(target || '').trim();
    const min = Math.max(1, Math.min(10080, Math.round(+minutes || 0)));
    const now = Date.now(), until = now + min * 60000;
    this.store.db.prepare('DELETE FROM alarm_mutes WHERE scope=? AND target=?').run(sc, tg);
    const id = this.store.id('m-');
    const rsn = String(reason || '').trim().slice(0, 200);
    const byu = String(by || '').trim().slice(0, 100);
    this.store.db.prepare('INSERT INTO alarm_mutes (id,scope,target,until,reason,by_user,created) VALUES (?,?,?,?,?,?,?)').run(id, sc, tg, until, rsn, byu, now);
    this.emit({ type: 'mute', id });
    return { id, scope: sc, target: tg, until, reason: rsn, by_user: byu, created: now };
  }
  removeMute(id) {
    const n = Number(this.store.db.prepare('DELETE FROM alarm_mutes WHERE id=?').run(String(id || '')).changes || 0);
    if (n > 0) this.emit({ type: 'mute', id });
    return n > 0;
  }
  cleanupMutes() {
    const n = Number(this.store.db.prepare('DELETE FROM alarm_mutes WHERE until <= ?').run(Date.now()).changes || 0);
    if (n > 0) this.emit({ type: 'mute' });
    return n;
  }
  // ---------- กฎ ----------
  allRules() { return this.store.db.prepare('SELECT * FROM alarm_rules').all().map((r) => ({ ...JSON.parse(r.data), id: r.id })); }
  saveRule(r) { this.store.db.prepare('INSERT INTO alarm_rules VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(r.id, JSON.stringify(r)); this.refresh(); }
  deleteRule(id) { const a = this.active().filter((e) => e.rule === id); a.forEach((e) => this.end(e, true)); this.store.db.prepare('DELETE FROM alarm_rules WHERE id=?').run(id); this.refresh(); }
  // ผูกกฎกับการ์ด/รายการ (เรียกใหม่เมื่อการตั้งค่าเปลี่ยน)
  refresh() {
    const sites = new Map(this.store.sites().map((s) => [s.id, s])), groups = new Map(this.store.groups().map((g) => [g.id, g])), ws = new Map(this.store.widgets().map((w) => [w.id, w]));
    this.idx = new Map(); this.rules = [];
    for (const r of this.allRules()) {
      const w = ws.get(r.wid), it = w && allItems(w).find((x) => x.id === r.iid), g = w && groups.get(w.group), s = g && sites.get(g.site);
      if (!it || !s) { this.active().filter((e) => e.rule === r.id).forEach((e) => this.end(e, true)); continue; }
      const src = itemSrc(it), b = itemBroker(this.store, w, it, s);
      const x = { r, w, it, site: s, group: g, src, b, name: `${w.name || 'การ์ด'} · ${itemLabel(it)}` };
      this.rules.push(x);
      if (src) { const k = b + '\n' + src.topic; (this.idx.get(k) || this.idx.set(k, []).get(k)).push(x); }
    }
  }
  // ค่าปัจจุบันของรายการ { v, ts }
  cur(x) {
    if (x.src) { const m = this.mq.last.get(x.b + '\n' + x.src.topic); if (!m) return null; try { return { v: logValue(x.it, m.p), ts: m.ts }; } catch { return { v: null, ts: m.ts }; } }
    const k = x.w.id + ':' + x.it.id; return this.logger.lastOut.has(k) ? { v: this.logger.lastOut.get(k), ts: Date.now() } : null;
  }
  svText(x) {
    const r = x.r, u = x.it.unit ? ' ' + x.it.unit : '';
    if (r.mode === 'offline') return `ไม่มีข้อมูลเกิน ${r.offMin || 10} นาที`;
    if (r.mode === 'eq') return `= ${r.eqv}${r.eqText ? ` (${r.eqText})` : ''}`;
    return [isNum(r.low) ? `ต่ำกว่า ${r.low}${u}` : '', isNum(r.high) ? `สูงกว่า ${r.high}${u}` : ''].filter(Boolean).join(' หรือ ') || '-';
  }
  bad(x, c) {
    const r = x.r;
    if (r.mode === 'offline') { const last = c ? c.ts : this.started; return Date.now() - last > (+r.offMin || 10) * 60000; }
    if (!c || c.v === null || c.v === undefined) return false;
    if (r.mode === 'eq') return String(c.v).trim() === String(r.eqv).trim() || (isNum(c.v) && isNum(r.eqv) && +c.v === +r.eqv);
    if (!isNum(c.v)) return false;
    return (isNum(r.low) && +c.v < +r.low) || (isNum(r.high) && +c.v > +r.high);
  }
  clear(x, c) {   // กลับปกติ (มี Deadband สำหรับสูง/ต่ำ)
    const r = x.r;
    if (r.mode !== 'hilo') return !this.bad(x, c);
    if (!c || !isNum(c.v)) return false;
    const h = +r.hyst || 0;
    return !((isNum(r.low) && +c.v < +r.low + h) || (isNum(r.high) && +c.v > +r.high - h));
  }
  // ---------- เหตุการณ์ ----------
  active() { return this.store.db.prepare('SELECT * FROM alarm_events WHERE ended IS NULL ORDER BY id DESC').all(); }
  check(x) {
    const r = x.r, act = this.store.db.prepare('SELECT * FROM alarm_events WHERE ended IS NULL AND rule=? LIMIT 1').get(r.id);
    if (r.enabled === false) { if (act) this.end(act, true); this.pending.delete(r.id); return; }
    const c = this.cur(x), pv = c && c.v !== null && c.v !== undefined ? String(typeof c.v === 'object' ? JSON.stringify(c.v) : c.v) : '';
    if (act) {
      if (this.clear(x, c)) { this.end(act, false, pv); this.pending.delete(r.id); }
      else if (pv !== act.pv) { this.store.db.prepare('UPDATE alarm_events SET pv=? WHERE id=?').run(pv, act.id); this.emit({ type: 'update', id: act.id }); }
      return;
    }
    if (this.bad(x, c)) {
      if (!this.pending.has(r.id)) this.pending.set(r.id, Date.now());
      if (Date.now() - this.pending.get(r.id) >= (+r.delaySec || 0) * 1000) { this.pending.delete(r.id); this.open(x, pv); }
    } else this.pending.delete(r.id);
  }
  open(x, pv) {
    const r = x.r, now = Date.now(), muted = !!this.isMuted(x.site.id, r.id), tgOn = r.telegram !== false && !muted;
    const res = this.store.db.prepare('INSERT INTO alarm_events (rule,wid,iid,site,name,kind,pv,sv,priority,started,last_sent,send_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(r.id, x.w.id, x.it.id, x.site.id, r.name || x.name, r.mode, pv, this.svText(x), r.priority || 'normal', now, tgOn ? now : null, tgOn ? 1 : 0);
    const ev = this.store.db.prepare('SELECT * FROM alarm_events WHERE id=?').get(Number(res.lastInsertRowid));
    console.log(`[แจ้งเตือน${muted ? '·พักอยู่' : ''}] ${ev.name} ${ev.sv} (ค่า ${pv})`);
    this.emit({ type: 'open', id: ev.id });
    if (tgOn) this.notify(ev, x, 'open');
  }
  end(ev, silent, pv) {
    this.store.db.prepare('UPDATE alarm_events SET ended=?, pv=COALESCE(?, pv) WHERE id=?').run(Date.now(), pv ?? null, ev.id);
    this.emit({ type: 'close', id: ev.id });
    if (silent) return;
    const x = this.rules.find((y) => y.r.id === ev.rule);
    if (this.settings().notifyRecover && x && x.r.telegram !== false) this.notify({ ...ev, pv: pv ?? ev.pv, ended: Date.now() }, x, 'recover');
  }
  ack(id, who) {
    const ev = this.store.db.prepare('SELECT * FROM alarm_events WHERE id=?').get(id);
    if (!ev) return 'ไม่พบการแจ้งเตือนนี้';
    if (ev.acked_at) return `รับทราบไปแล้วโดย ${ev.acked_by}`;
    this.store.db.prepare('UPDATE alarm_events SET acked_at=?, acked_by=? WHERE id=?').run(Date.now(), who, id);
    this.emit({ type: 'ack', id });
    return `รับทราบแล้ว (${who})`;
  }
  inQuiet() {
    const { quietStart: a, quietEnd: b } = this.settings(); if (!a || !b) return false;
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' })), m = d.getHours() * 60 + d.getMinutes();
    const [sh, sm] = a.split(':').map(Number), [eh, em] = b.split(':').map(Number), s = sh * 60 + sm, e = eh * 60 + em;
    return s <= e ? m >= s && m < e : m >= s || m < e;
  }
  notify(ev, x, phase) {
    if (this.isMuted(x.site.id, x.r.id)) return;
    if (this.inQuiet() && ev.priority !== 'critical') return;
    const c = this.tg.cfg(), crit = ev.priority === 'critical';
    const head = phase === 'long' ? '⏰ <b>แจ้งเตือนค้างนานเกินกำหนด!</b>' : phase === 'repeat' ? `🔁 <b>ยังไม่มีผู้รับทราบ</b>${crit ? ' · 🔴 วิกฤต' : ''}` : `${crit ? '🔴' : '🚨'} <b>แจ้งเตือน${crit ? 'วิกฤต' : ''}</b>`;
    const map = { head, level: crit ? 'วิกฤต' : 'ปกติ', site: x.site.name, group: x.group.name, card: x.w.name || '', item: itemLabel(x.it), name: ev.name,
      pv: ev.kind === 'offline' ? '' : (ev.pv || '-'), unit: ev.kind === 'offline' ? '' : (x.it.unit || ''), sv: ev.sv, msg: x.r.msg || '', start: fmtTime(ev.started), time: fmtTime(Date.now()),
      duration: phase === 'open' ? '' : fmtDur(Date.now() - ev.started), count: String((ev.send_count || 0) + (phase === 'open' ? 0 : 1)) };
    // กฎที่ตั้งข้อความเอง ใช้ของกฎนั้น · ไม่งั้นใช้แม่แบบกลางในหน้า Telegram
    const own = x.r.tplOn && String(phase === 'recover' ? x.r.tplRecover || '' : x.r.tplOpen || '').trim();
    const text = renderTpl(own || (phase === 'recover' ? (c.tplRecover || TPL_RECOVER) : (c.tplOpen || TPL_OPEN)), map);
    const buttons = [];
    if (phase !== 'recover' && c.ackButton !== false) buttons.push({ text: '✅ รับทราบ', callback_data: `ack:${ev.id}` });
    if (/^https?:\/\//.test(c.publicUrl || '')) buttons.push({ text: '📊 เปิด Dashboard', url: c.publicUrl });
    this.tg.broadcast(text, { priority: ev.priority, site: x.site.id, buttons }).catch(() => {});
  }
  tick() {
    const now = Date.now(), st = this.settings();
    this.cleanupMutes();
    for (const x of this.rules) {
      const r = x.r;
      if (r.mode === 'offline' || this.pending.has(r.id) || !x.src) this.check(x);   // หน่วงเวลา / ไม่มีข้อมูล / รายการที่ไม่มี Topic
    }
    for (const ev of this.active()) {
      const x = this.rules.find((y) => y.r.id === ev.rule); if (!x) continue;
      if (x.r.enabled === false) { this.end(ev, true); continue; }
      const tgOn = x.r.telegram !== false && !this.isMuted(x.site.id, x.r.id);
      // ค้างนานเกินกำหนด → แจ้งอีกครั้ง (ล้างสถานะรับทราบ)
      if (+x.r.longMin > 0 && !ev.escalated && now - ev.started >= x.r.longMin * 60000) {
        this.store.db.prepare('UPDATE alarm_events SET escalated=?, acked_at=NULL, acked_by=NULL, last_sent=?, send_count=send_count+? WHERE id=?').run(now, tgOn ? now : ev.last_sent, tgOn ? 1 : 0, ev.id);
        this.emit({ type: 'open', id: ev.id });
        if (tgOn) this.notify({ ...ev, escalated: now }, x, 'long');
        continue;
      }
      // ส่งซ้ำถ้ายังไม่มีคนรับทราบ
      if (tgOn && st.repeatMin > 0 && !ev.acked_at && ev.last_sent && now - ev.last_sent >= st.repeatMin * 60000) {
        this.store.db.prepare('UPDATE alarm_events SET last_sent=?, send_count=send_count+1 WHERE id=?').run(now, ev.id);
        this.notify(ev, x, 'repeat');
      }
    }
  }
  history(from, to, sites, limit = 5000) {
    return this.store.db.prepare('SELECT * FROM alarm_events WHERE started BETWEEN ? AND ? ORDER BY started DESC LIMIT ?').all(from, to, limit).filter((e) => !sites || sites.has(e.site));
  }
}
module.exports = { AlarmEngine, fmtTime, fmtDur, renderTpl, TPL_OPEN, TPL_RECOVER };
