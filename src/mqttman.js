// จัดการการเชื่อมต่อ MQTT ทุก Broker: Subscribe เฉพาะ Topic ที่การ์ดใช้ · เก็บค่าล่าสุด · ส่งคำสั่ง
const mqtt = require('mqtt');
const { EventEmitter } = require('events');

class MqttManager extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.clients = new Map();   // brokerId -> { client, cfgKey, topics:Set, status }
    this.last = new Map();      // `${broker}\n${topic}` -> { b, t, p, ts }
    for (const r of store.lastMsgs()) this.last.set(r.broker + '\n' + r.topic, { b: r.broker, t: r.topic, p: r.payload, ts: r.ts });
    this.saveQ = new Map();
    this.msgBuckets = new Array(60).fill(0);
    this.msgSec = Math.floor(Date.now() / 1000);
    this.totalMsgs = 0;
    setInterval(() => this.flush(), 2000).unref();
  }
  _advanceMsgClock(sec) {
    const diff = sec - this.msgSec;
    if (diff <= 0) return;
    if (diff >= 60) this.msgBuckets.fill(0);
    else for (let i = 1; i <= diff; i++) this.msgBuckets[(this.msgSec + i) % 60] = 0;
    this.msgSec = sec;
  }
  _recordMsg() {
    const sec = Math.floor(Date.now() / 1000);
    this._advanceMsgClock(sec);
    this.msgBuckets[sec % 60]++;
    this.totalMsgs++;
  }
  stats() {
    this._advanceMsgClock(Math.floor(Date.now() / 1000));
    let msgPerMin = 0;
    for (let i = 0; i < 60; i++) msgPerMin += this.msgBuckets[i];
    return { msgPerMin, totalMsgs: this.totalMsgs };
  }
  flush() {
    if (!this.saveQ.size) return;
    const q = [...this.saveQ.values()]; this.saveQ.clear();
    try { this.store.db.exec('BEGIN'); for (const m of q) this.store.putLast(m.b, m.t, m.p, m.ts); this.store.db.exec('COMMIT'); } catch (e) { try { this.store.db.exec('ROLLBACK'); } catch {} console.error('[mqtt] save', e.message); }
  }
  // Topic ที่ต้อง Subscribe ของแต่ละ Broker (คำนวณจากการ์ดทุกใบในโรงที่ใช้ Broker นั้น)
  neededTopics() {
    const sites = new Map(this.store.sites().map((s) => [s.id, s]));
    const groups = new Map(this.store.groups().map((g) => [g.id, g]));
    const need = new Map();
    for (const w of this.store.widgets()) {
      const g = groups.get(w.group), s = g && sites.get(g.site); if (!s) continue;
      for (const x of subsOfWidget(this.store, w, s)) { const set = need.get(x.b) || new Set(); need.set(x.b, set); set.add(x.t); }   // แต่ละรายการเลือก Broker เองได้
    }
    return need;
  }
  // เรียกทุกครั้งที่การตั้งค่าเปลี่ยน: เชื่อมต่อ/ตัด Broker และปรับรายการ Subscribe
  sync() {
    const brokers = this.store.brokers(), need = this.neededTopics();
    for (const [bid, c] of this.clients) if (!brokers.find((b) => b.id === bid)) { c.client.end(true); this.clients.delete(bid); }
    for (const b of brokers) {
      const key = [b.host, b.port, b.protocol, b.username, b.password, b.client_id].join('|');
      let c = this.clients.get(b.id);
      if (c && c.cfgKey !== key) { c.client.end(true); this.clients.delete(b.id); c = null; }
      if (!c) c = this.connect(b, key);
      const want = need.get(b.id) || new Set();
      const add = [...want].filter((t) => !c.topics.has(t)), del = [...c.topics].filter((t) => !want.has(t));
      c.topics = want;
      if (c.client.connected) { if (add.length) c.client.subscribe(add, { qos: 0 }); if (del.length) c.client.unsubscribe(del); }
    }
    this.emit('status', this.status());
  }
  connect(b, key) {
    const url = `${b.protocol || 'mqtt'}://${b.host}:${b.port}`;
    const client = mqtt.connect(url, {
      username: b.username || undefined, password: b.password || undefined,
      clientId: b.client_id || 'thaiplc-v2-' + Math.random().toString(16).slice(2, 8),
      reconnectPeriod: 5000, connectTimeout: 10000, keepalive: 60
    });
    const c = { client, cfgKey: key, topics: new Set(), status: { connected: false, error: '', since: Date.now() } };
    this.clients.set(b.id, c);
    client.on('connect', () => {
      c.status = { connected: true, error: '', since: Date.now() };
      if (c.topics.size) client.subscribe([...c.topics], { qos: 0 });
      console.log(`[mqtt] เชื่อมต่อ ${b.name} (${url}) แล้ว · Subscribe ${c.topics.size} Topic`);
      this.emit('status', this.status());
    });
    const down = (err) => {
      const was = c.status.connected;
      c.status = { connected: false, error: err ? err.message : (c.status.error || 'ไม่ได้เชื่อมต่อ'), since: was ? Date.now() : c.status.since };
      if (was) console.log(`[mqtt] หลุดจาก ${b.name}${err ? ': ' + err.message : ''}`);
      this.emit('status', this.status());
    };
    client.on('error', down); client.on('close', () => down()); client.on('offline', () => down());
    client.on('message', (t, buf) => {
      this._recordMsg();
      const m = { b: b.id, t, p: buf.toString('utf8').slice(0, 20000), ts: Date.now() };
      this.last.set(b.id + '\n' + t, m); this.saveQ.set(b.id + '\n' + t, m);
      this.emit('msg', m);
    });
    return c;
  }
  status() {
    const out = {};
    for (const b of this.store.brokers()) {
      const c = this.clients.get(b.id);
      out[b.id] = c ? { ...c.status, topics: c.topics.size } : { connected: false, error: 'ยังไม่ได้เชื่อมต่อ', topics: 0 };
    }
    return out;
  }
  publish(brokerId, topic, payload, opts = {}) {
    const c = this.clients.get(brokerId);
    if (!c || !c.client.connected) throw new Error('ยังไม่ได้เชื่อมต่อ MQTT Broker ของโรงนี้');
    const qos = Number(opts.qos) === 1 ? 1 : 0;
    const retain = !!opts.retain;
    return new Promise((res, rej) => c.client.publish(topic, String(payload), { qos, retain }, (e) => (e ? rej(e) : res())));
  }
  // ทดสอบการเชื่อมต่อ (ใช้ในหน้า MQTT ก่อนบันทึก)
  static test(b) {
    return new Promise((resolve) => {
      const cl = mqtt.connect(`${b.protocol || 'mqtt'}://${b.host}:${b.port}`, { username: b.username || undefined, password: b.password || undefined, connectTimeout: 7000, reconnectPeriod: 0, clientId: 'thaiplc-v2-test-' + Math.random().toString(16).slice(2, 8) });
      const done = (ok, msg) => { try { cl.end(true); } catch {} resolve({ ok, msg }); };
      cl.on('connect', () => done(true, 'เชื่อมต่อสำเร็จ'));
      cl.on('error', (e) => done(false, e.message));
      setTimeout(() => done(false, 'หมดเวลา (ติดต่อ Broker ไม่ได้)'), 8000);
    });
  }
}
// Broker ของแต่ละรายการ: รายการเลือกเอง → การ์ด → โรง
const { allItems } = require('./vals');
function itemBroker(store, w, it, site) {
  if (it && (it.broker === '__virtual__' || String(it.topic || it.stateTopic || '').trim().startsWith('virtual/'))) return '__virtual__';
  if (it && it.broker && store.broker(it.broker)) return it.broker;
  if (w.broker && store.broker(w.broker)) return w.broker;
  return (site || {}).broker;
}
// Topic ที่ต้อง Subscribe ของการ์ด แยกตาม Broker ของแต่ละรายการ → [{ b, t }]
function subsOfWidget(store, w, site) {
  if (w.type !== 'card') return [];
  const out = [];
  for (const it of allItems(w)) {
    if (it.t === 'led' && Array.isArray(it.leds)) {
      for (const l of it.leds) {
        const tt = String((l && l.topic) || it.topic || '').trim();
        const b = itemBroker(store, w, l && l.broker ? l : { ...it, topic: tt }, site);
        if (tt && b) out.push({ b, t: tt });
      }
      continue;
    }
    if (it.t === 'floorplan' && Array.isArray(it.pins)) {
      for (const p of it.pins) {
        const tt = String((p && p.topic) || '').trim();
        const b = itemBroker(store, w, p && p.broker ? p : { ...it, topic: tt }, site);
        if (tt && b) out.push({ b, t: tt });
      }
      continue;
    }
    const t = (it.t === 'val' || it.t === 'map' || it.t === 'gauge' || it.t === 'tank') ? it.topic : (it.t === 'sw' || it.t === 'inp' || it.t === 'btn') ? it.stateTopic : '';
    const tt = String(t || '').trim(), b = itemBroker(store, w, it, site);
    if (tt && b) out.push({ b, t: tt });
  }
  return out;
}
module.exports = { MqttManager, subsOfWidget, itemBroker };
