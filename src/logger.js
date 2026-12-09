// Data Log: บันทึกค่าของรายการที่ติ๊ก "บันทึก Data Log" ตามช่วงเวลาที่ตั้ง (เวลาตรงรอบ เช่น ทุก 1 นาทีที่วินาที 00)
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');

class DataLogger {
  constructor(store, mq) {
    this.store = store; this.mq = mq;
    this.lastOut = new Map();   // ค่าที่สั่งล่าสุด (รายการที่ไม่มี Topic สถานะ) `${wid}:${iid}` -> ค่า
    this.slot = new Map();      // รอบล่าสุดที่บันทึกแล้ว
    this.list = []; this.chg = new Map(); this.lastLog = new Map(); this.ver = -1;
    mq.on('msg', (m) => this.onMsg(m));
    setInterval(() => this.tick(), 1000).unref();
    setInterval(() => this.purge(), 3600 * 1000).unref();
    setTimeout(() => this.purge(), 10 * 1000).unref();
  }
  refresh() {   // รายการที่ต้องบันทึก (คำนวณใหม่เมื่อการตั้งค่าเปลี่ยน)
    const sites = new Map(this.store.sites().map((s) => [s.id, s])), groups = new Map(this.store.groups().map((g) => [g.id, g]));
    this.list = []; this.chg = new Map();
    for (const w of this.store.widgets()) {
      if (w.type !== 'card') continue;
      const g = groups.get(w.group), s = g && sites.get(g.site); if (!s) continue;
      for (const it of allItems(w)) {
        const b = itemBroker(this.store, w, it, s);
        if (+it.logInt > 0) this.list.push({ w, it, b, int: Math.max(1, +it.logInt || 60) });
        else if (it.logInt === 'chg') { const src = itemSrc(it); if (src) { const k = b + '\n' + src.topic; (this.chg.get(k) || this.chg.set(k, []).get(k)).push({ w, it }); } }
      }
    }
  }
  valueOf(x) {
    const src = itemSrc(x.it);
    if (src) { const m = this.mq.last.get(x.b + '\n' + src.topic); if (!m) return null; try { return logValue(x.it, m.p); } catch { return null; } }
    const k = x.w.id + ':' + x.it.id; return this.lastOut.has(k) ? this.lastOut.get(k) : null;
  }
  tick() {
    const now = Date.now(), rows = [];
    for (const x of this.list) {
      const slot = Math.floor(now / 1000 / x.int), k = x.w.id + ':' + x.it.id;
      if (this.slot.get(k) === slot) continue;
      this.slot.set(k, slot);
      const v = this.valueOf(x); if (v === null || v === undefined || v === '') continue;
      const n = typeof v === 'number' ? v : (isFinite(+v) && String(v).trim() !== '' ? +v : null);
      rows.push([x.w.id, x.it.id, slot * x.int * 1000, n, n === null ? String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 200) : null]);
    }
    if (rows.length) this.store.addLogs(rows);
  }
  // แบบ "ทุกครั้งที่ค่าเปลี่ยน": มีข้อความเข้ามาแล้วค่าต่างจากค่าที่บันทึกล่าสุด → บันทึกทันที (เวลาจริงของข้อความ)
  onMsg(m) {
    const xs = this.chg.get(m.b + '\n' + m.t); if (!xs) return;
    const rows = [];
    for (const x of xs) {
      let v; try { v = logValue(x.it, m.p); } catch { continue; }
      if (v === null || v === undefined || v === '') continue;
      const k = x.w.id + ':' + x.it.id, key = typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (this.lastLog.get(k) === key) continue;
      this.lastLog.set(k, key); rows.push(this.row(x.w.id, x.it.id, m.ts || Date.now(), v));
    }
    if (rows.length) this.store.addLogs(rows);
  }
  // การกดสั่งงาน (รายการที่ไม่มี Topic สถานะ) แบบ "ทุกครั้งที่กด" → บันทึกทุกครั้ง
  onOut(w, it, v) {
    this.lastOut.set(w.id + ':' + it.id, v);
    if (it.logInt === 'chg' && !itemSrc(it)) this.store.addLogs([this.row(w.id, it.id, Date.now(), v)]);
  }
  row(wid, iid, ts, v) {
    const n = typeof v === 'number' ? v : (isFinite(+v) && String(v).trim() !== '' ? +v : null);
    return [wid, iid, ts, n, n === null ? String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 200) : null];
  }
  purge() {
    const days = +this.store.getSetting('logDays', 90) || 0;
    if (days > 0) { const r = this.store.purgeLogs(Date.now() - days * 86400000); if (r) console.log(`[datalog] ลบข้อมูลเก่ากว่า ${days} วัน ${r} แถว`); }
  }
}
module.exports = { DataLogger };
