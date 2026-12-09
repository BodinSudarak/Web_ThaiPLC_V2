// MQTT Topic Explorer / Live Sniffer (เฉพาะ Admin · จำกัดเวลาและจำนวน Topic ป้องกัน RAM เต็ม)
const crypto = require('crypto');
const mqtt = require('mqtt');

const MAX_SESSIONS = 3;
const DEFAULT_TTL_SEC = 300;
const MAX_TTL_SEC = 600;
const DEFAULT_MAX_TOPICS = 500;
const MAX_TOPICS_CAP = 1000;
const MAX_PAYLOAD_LEN = 4096;

function flattenJson(payload, maxKeys = 80, maxDepth = 5) {
  const txt = String(payload ?? '').trim();
  if (!txt || (txt[0] !== '{' && txt[0] !== '[')) return { isJson: false, keys: [] };
  let obj;
  try { obj = JSON.parse(txt); } catch { return { isJson: false, keys: [] }; }
  if (obj === null || typeof obj !== 'object') return { isJson: false, keys: [] };
  const keys = [];
  const walk = (node, prefix, depth) => {
    if (keys.length >= maxKeys) return;
    if (node === null || typeof node !== 'object') {
      if (prefix) keys.push({ key: prefix, val: node, type: node === null ? 'null' : typeof node });
      return;
    }
    if (depth >= maxDepth) {
      if (prefix) keys.push({ key: prefix, val: JSON.stringify(node).slice(0, 120), type: Array.isArray(node) ? 'array' : 'object' });
      return;
    }
    if (Array.isArray(node)) {
      const lim = Math.min(node.length, 24);
      for (let i = 0; i < lim && keys.length < maxKeys; i++) {
        walk(node[i], prefix ? `${prefix}.${i}` : String(i), depth + 1);
      }
    } else {
      for (const [k, v] of Object.entries(node)) {
        if (keys.length >= maxKeys) break;
        walk(v, prefix ? `${prefix}.${k}` : k, depth + 1);
      }
    }
  };
  walk(obj, '', 0);
  return { isJson: true, keys };
}

class MqttExplorer {
  constructor(store) {
    this.store = store;
    this.sessions = new Map();
  }

  start({ brokerId, prefix = '#', ttlSec = DEFAULT_TTL_SEC, maxTopics = DEFAULT_MAX_TOPICS, actorName = '' } = {}) {
    const b = this.store.broker(brokerId);
    if (!b) throw new Error('ไม่พบ MQTT Broker ที่เลือก');
    const pref = String(prefix || '#').trim() || '#';
    const ttl = Math.max(30, Math.min(MAX_TTL_SEC, Math.round(+ttlSec || DEFAULT_TTL_SEC)));
    const cap = Math.max(50, Math.min(MAX_TOPICS_CAP, Math.round(+maxTopics || DEFAULT_MAX_TOPICS)));

    // ป้องกันเปิด session ซ้อนเกินจำกัด
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].sort((a, b2) => a.startedAt - b2.startedAt)[0];
      if (oldest) this.stop(oldest.id, 'เปิด Session ใหม่เกินจำนวนสูงสุด');
    }

    const id = 'exp-' + crypto.randomBytes(5).toString('hex');
    const url = `${b.protocol || 'mqtt'}://${b.host}:${b.port}`;
    const startedAt = Date.now();
    const expiresAt = startedAt + ttl * 1000;

    const sess = {
      id,
      brokerId: b.id,
      brokerName: b.name,
      prefix: pref,
      ttlSec: ttl,
      maxTopics: cap,
      actorName: String(actorName || ''),
      startedAt,
      expiresAt,
      status: 'connecting',
      error: '',
      totalMsgs: 0,
      truncated: false,
      topics: new Map(), // topic -> { topic, payload, ts, count, times:number[], json }
      listeners: new Set(),
      client: null,
      timer: null
    };

    const client = mqtt.connect(url, {
      username: b.username || undefined,
      password: b.password || undefined,
      clientId: 'thaiplc-exp-' + crypto.randomBytes(4).toString('hex'),
      reconnectPeriod: 0,
      connectTimeout: 8000,
      keepalive: 30
    });
    sess.client = client;

    const notify = (event, data) => {
      const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      for (const res of sess.listeners) {
        try { res.write(line); } catch { sess.listeners.delete(res); }
      }
    };
    sess.notify = notify;

    client.on('connect', () => {
      if (!this.sessions.has(id)) return;
      sess.status = 'connected';
      sess.error = '';
      client.subscribe(pref, { qos: 0 }, (err) => {
        if (err) {
          sess.status = 'error';
          sess.error = err.message || 'Subscribe ไม่สำเร็จ';
        }
        notify('state', this._meta(sess));
      });
    });

    client.on('error', (err) => {
      if (!this.sessions.has(id)) return;
      sess.status = 'error';
      sess.error = err ? err.message : 'เชื่อมต่อไม่ได้';
      notify('state', this._meta(sess));
    });

    client.on('close', () => {
      if (!this.sessions.has(id)) return;
      if (sess.status !== 'stopped') {
        sess.status = 'closed';
        notify('state', this._meta(sess));
      }
    });

    client.on('message', (topic, buf) => {
      if (!this.sessions.has(id)) return;
      this._record(sess, topic, buf.toString('utf8'));
    });

    sess.timer = setTimeout(() => this.stop(id, 'ครบกำหนดเวลาอัตโนมัติ'), ttl * 1000);
    if (sess.timer.unref) sess.timer.unref();

    this.sessions.set(id, sess);
    return this.snapshot(id);
  }

  _record(sess, topic, rawPayload) {
    const now = Date.now();
    const payload = String(rawPayload ?? '').slice(0, MAX_PAYLOAD_LEN);
    sess.totalMsgs++;
    let rec = sess.topics.get(topic);
    if (!rec) {
      if (sess.topics.size >= sess.maxTopics) {
        sess.truncated = true;
        return;
      }
      rec = { topic, payload, ts: now, count: 0, times: [], json: { isJson: false, keys: [] } };
      sess.topics.set(topic, rec);
    }
    rec.payload = payload;
    rec.ts = now;
    rec.count++;
    rec.times.push(now);
    const cutoff = now - 60000;
    while (rec.times.length && rec.times[0] < cutoff) rec.times.shift();
    if (rec.times.length > 300) rec.times.splice(0, rec.times.length - 300);
    rec.json = flattenJson(payload);

    if (sess.listeners.size) {
      sess.notify('msg', {
        topic: rec.topic,
        payload: rec.payload,
        ts: rec.ts,
        count: rec.count,
        ratePerMin: rec.times.length,
        json: rec.json,
        totalMsgs: sess.totalMsgs,
        topicCount: sess.topics.size,
        truncated: sess.truncated
      });
    }
  }

  _meta(sess) {
    return {
      id: sess.id,
      brokerId: sess.brokerId,
      brokerName: sess.brokerName,
      prefix: sess.prefix,
      ttlSec: sess.ttlSec,
      maxTopics: sess.maxTopics,
      actorName: sess.actorName,
      startedAt: sess.startedAt,
      expiresAt: sess.expiresAt,
      remainingSec: Math.max(0, Math.ceil((sess.expiresAt - Date.now()) / 1000)),
      status: sess.status,
      error: sess.error,
      totalMsgs: sess.totalMsgs,
      topicCount: sess.topics.size,
      truncated: sess.truncated
    };
  }

  list() {
    return [...this.sessions.values()].map((s) => this._meta(s));
  }

  snapshot(id) {
    const sess = this.sessions.get(String(id || ''));
    if (!sess) return null;
    const cutoff = Date.now() - 60000;
    const topics = [...sess.topics.values()].map((r) => {
      while (r.times.length && r.times[0] < cutoff) r.times.shift();
      return { topic: r.topic, payload: r.payload, ts: r.ts, count: r.count, ratePerMin: r.times.length, json: r.json };
    }).sort((a, b) => b.ts - a.ts);
    return { ...this._meta(sess), topics };
  }

  attachStream(id, req, res) {
    const sess = this.sessions.get(String(id || ''));
    if (!sess) return false;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(`event: snapshot\ndata: ${JSON.stringify(this.snapshot(id))}\n\n`);
    sess.listeners.add(res);
    const ping = setInterval(() => {
      try { res.write(`event: ping\ndata: ${JSON.stringify({ remainingSec: Math.max(0, Math.ceil((sess.expiresAt - Date.now()) / 1000)) })}\n\n`); } catch {}
    }, 10000);
    req.on('close', () => {
      clearInterval(ping);
      sess.listeners.delete(res);
    });
    return true;
  }

  stop(id, reason = 'หยุดโดยผู้ใช้') {
    const sess = this.sessions.get(String(id || ''));
    if (!sess) return false;
    sess.status = 'stopped';
    if (sess.timer) { clearTimeout(sess.timer); sess.timer = null; }
    try {
      if (sess.client) {
        try { sess.client.unsubscribe(sess.prefix); } catch {}
        sess.client.end(true);
      }
    } catch {}
    try { sess.notify('end', { id: sess.id, reason }); } catch {}
    for (const res of sess.listeners) { try { res.end(); } catch {} }
    sess.listeners.clear();
    this.sessions.delete(sess.id);
    return true;
  }

  stopAll() {
    for (const id of [...this.sessions.keys()]) this.stop(id, 'ปิดเซิร์ฟเวอร์');
  }
}

module.exports = { MqttExplorer, flattenJson };
