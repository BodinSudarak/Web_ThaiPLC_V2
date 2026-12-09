// Scheduled Summary Report ส่งเข้า Telegram (รายวัน / รายสัปดาห์ ตามเวลา Asia/Bangkok)
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');
const { fmtTime } = require('./alarms');

const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const itemLabel = (it) => (it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม', gauge: 'เกจ์', tank: 'ระดับถัง' })[it.t] || it.t;

const BKK_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function bkkParts(ts = Date.now()) {
  const p = {};
  for (const x of BKK_FMT.formatToParts(new Date(ts))) p[x.type] = x.value;
  const hh = String(+p.hour % 24).padStart(2, '0');
  const mm = String(+p.minute || 0).padStart(2, '0');
  return {
    dateKey: `${p.year}-${p.month}-${p.day}`,
    hm: `${hh}:${mm}`,
    dow: DOW[p.weekday] ?? 0
  };
}

function fmtNum(v, dec = 2) {
  if (v === null || v === undefined || !isFinite(+v)) return '–';
  const d = Math.max(0, Math.min(4, +dec || 0));
  return Number(v).toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d });
}

class ReportManager {
  constructor(store, mq, alarms, tg) {
    this.store = store;
    this.mq = mq;
    this.alarms = alarms;
    this.tg = tg;
    store.db.exec(`CREATE TABLE IF NOT EXISTS report_schedules (
      id TEXT PRIMARY KEY,
      site TEXT NOT NULL,
      data TEXT NOT NULL
    );`);
    setInterval(() => {
      this.tick().catch((e) => console.error('[report]', e.message));
    }, 30000).unref();
  }

  all() {
    return this.store.db.prepare('SELECT * FROM report_schedules').all().map((r) => ({ ...JSON.parse(r.data), id: r.id, site: r.site }));
  }

  get(id) {
    const r = this.store.db.prepare('SELECT * FROM report_schedules WHERE id=?').get(String(id || ''));
    return r ? { ...JSON.parse(r.data), id: r.id, site: r.site } : null;
  }

  save(sched) {
    this.store.db.prepare('INSERT INTO report_schedules (id, site, data) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET site=excluded.site, data=excluded.data')
      .run(sched.id, sched.site, JSON.stringify(sched));
    return sched;
  }

  remove(id) {
    return Number(this.store.db.prepare('DELETE FROM report_schedules WHERE id=?').run(String(id || '')).changes || 0) > 0;
  }

  buildReport(sched, now = Date.now()) {
    const site = this.store.site(sched.site);
    const siteName = site ? site.name : sched.site;
    const hours = Math.max(1, Math.min(720, +sched.windowHours || (sched.freq === 'weekly' ? 168 : 24)));
    const from = now - hours * 3600000;
    const groups = new Map(this.store.groups().map((g) => [g.id, g]));
    const siteWidgets = this.store.widgets().filter((w) => {
      const g = groups.get(w.group);
      return w.type === 'card' && g && g.site === sched.site;
    });

    // รายการที่เลือก (ถ้าว่าง = ทุกรายการที่เก็บ Log หรืออ่านค่าได้ในโรงนี้)
    const wantedKeys = Array.isArray(sched.items) && sched.items.length ? new Set(sched.items) : null;
    const targets = [];
    for (const w of siteWidgets) {
      for (const it of allItems(w)) {
        if (it._chart || !['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'].includes(it.t)) continue;
        const k = `${w.id}:${it.id}`;
        if (wantedKeys && !wantedKeys.has(k)) continue;
        if (!wantedKeys && !(+it.logInt > 0 || it.logInt === 'chg')) continue;
        targets.push({ k, w, it });
      }
    }
    // ถ้าไม่เจอก็ fallback เป็นรายการที่อ่านค่าได้ทั้งหมด (กรณีไม่ได้ติ๊ก log)
    if (!targets.length && !wantedKeys) {
      for (const w of siteWidgets) {
        for (const it of allItems(w)) {
          if (!it._chart && ['val', 'gauge', 'tank', 'inp'].includes(it.t)) targets.push({ k: `${w.id}:${it.id}`, w, it });
        }
      }
    }

    const db = this.store.db;
    const stats = [];
    for (const { k, w, it } of targets.slice(0, 30)) {
      const agg = db.prepare('SELECT COUNT(v) n, MIN(v) mn, MAX(v) mx, AVG(v) av FROM logs WHERE wid=? AND iid=? AND ts BETWEEN ? AND ? AND v IS NOT NULL')
        .get(w.id, it.id, from, now);
      const firstRow = db.prepare('SELECT v, ts FROM logs WHERE wid=? AND iid=? AND ts BETWEEN ? AND ? AND v IS NOT NULL ORDER BY ts ASC LIMIT 1')
        .get(w.id, it.id, from, now);
      const lastRow = db.prepare('SELECT v, ts FROM logs WHERE wid=? AND iid=? AND ts BETWEEN ? AND ? AND v IS NOT NULL ORDER BY ts DESC LIMIT 1')
        .get(w.id, it.id, from, now);

      let latest = lastRow ? lastRow.v : null;
      if (latest === null && site) {
        const src = itemSrc(it);
        if (src) {
          const bid = itemBroker(this.store, w, it, site);
          const m = this.mq.last.get(bid + '\n' + src.topic);
          if (m) {
            try {
              const lv = logValue(it, m.p);
              if (lv !== null && lv !== undefined && isFinite(+lv)) latest = +lv;
            } catch {}
          }
        }
      }
      const delta = firstRow && lastRow && agg.n >= 2 ? (lastRow.v - firstRow.v) : null;
      stats.push({
        key: k,
        label: `${w.name || 'การ์ด'} · ${itemLabel(it)}`,
        unit: it.unit || '',
        decimals: it.decimals !== undefined && it.decimals !== '' ? +it.decimals : 2,
        count: Number(agg.n || 0),
        min: agg.n ? agg.mn : null,
        max: agg.n ? agg.mx : null,
        avg: agg.n ? agg.av : null,
        latest,
        delta
      });
    }

    let alarmSummary = null;
    if (sched.includeAlarms !== false) {
      const evs = this.alarms.history(from, now, new Set([sched.site]), 5000);
      const active = this.alarms.active().filter((e) => e.site === sched.site);
      const crit = evs.filter((e) => e.priority === 'critical').length;
      const byName = new Map();
      for (const e of evs) byName.set(e.name, (byName.get(e.name) || 0) + 1);
      const top = [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      alarmSummary = { total: evs.length, critical: crit, activeNow: active.length, top };
    }

    const periodTxt = hours >= 24 && hours % 24 === 0 ? `${hours / 24} วันล่าสุด` : `${hours} ชั่วโมงล่าสุด`;
    const lines = [
      `📊 <b>รายงานสรุป: ${esc(sched.name || 'สรุปรายงาน')}</b>`,
      '━━━━━━━━━━━━━━',
      `🏭 โรง: <b>${esc(siteName)}</b>`,
      `🗓 ช่วงข้อมูล: ${esc(periodTxt)} (${esc(fmtTime(from))} – ${esc(fmtTime(now))})`
    ];

    if (stats.length) {
      lines.push('\n📈 <b>สรุปค่าเซนเซอร์ / อุปกรณ์</b>');
      for (const s of stats) {
        const u = s.unit ? ' ' + esc(s.unit) : '';
        if (s.count > 0) {
          const dTxt = s.delta !== null ? ` · Δ ${s.delta >= 0 ? '+' : ''}${fmtNum(s.delta, s.decimals)}` : '';
          lines.push(
            `• <b>${esc(s.label)}</b>\n`
            + `  ล่าสุด <b>${fmtNum(s.latest, s.decimals)}${u}</b> | เฉลี่ย ${fmtNum(s.avg, s.decimals)} | ต่ำ ${fmtNum(s.min, s.decimals)} | สูง ${fmtNum(s.max, s.decimals)}${dTxt}`
          );
        } else {
          lines.push(`• <b>${esc(s.label)}</b>: ล่าสุด <b>${fmtNum(s.latest, s.decimals)}${u}</b> <i>(ไม่มี Data Log ในช่วงนี้)</i>`);
        }
      }
    } else {
      lines.push('\n<i>ยังไม่มีรายการที่เลือกหรือบันทึก Data Log ในโรงนี้</i>');
    }

    if (alarmSummary) {
      lines.push('\n🔔 <b>สรุปการแจ้งเตือน (Alarms)</b>');
      lines.push(`• เกิดขึ้นทั้งหมด: <b>${alarmSummary.total}</b> ครั้ง (วิกฤต ${alarmSummary.critical} ครั้ง) · ค้างอยู่ตอนนี้: <b>${alarmSummary.activeNow}</b>`);
      if (alarmSummary.top.length) {
        lines.push('• ที่เกิดบ่อย: ' + alarmSummary.top.map(([n, c]) => `${esc(n)} (${c})`).join(', '));
      }
    }

    lines.push(`\n🕒 ส่งเมื่อ ${esc(fmtTime(now))}`);
    let text = lines.join('\n');
    if (text.length > 3950) text = text.slice(0, 3920) + '\n… <i>(ตัดทอนบางส่วน)</i>';

    return { text, stats, alarmSummary, from, to: now };
  }

  async sendReport(sched, isTest = false) {
    const built = this.buildReport(sched);
    const prefix = isTest ? '🧪 <i>(ทดสอบส่งรายงานทันที)</i>\n' : '';
    const res = await this.tg.broadcast(prefix + built.text, { site: sched.site });
    const okAny = res.some((r) => r && r.ok);
    const err = !res.length
      ? 'ยังไม่มีผู้รับ Telegram ของโรงนี้ หรือยังไม่ได้ตั้ง Bot Token'
      : (!okAny ? (res.find((r) => r && r.error)?.error || 'ส่งไม่สำเร็จ') : '');
    if (!isTest) {
      const updated = { ...sched, lastSentAt: Date.now(), lastErr: err };
      this.save(updated);
    }
    return { ok: okAny, sent: res.filter((r) => r && r.ok).length, total: res.length, error: err, preview: built.text, stats: built.stats, alarmSummary: built.alarmSummary };
  }

  async tick(now = Date.now()) {
    const bp = bkkParts(now);
    const sentKey = `${bp.dateKey} ${bp.hm}`;
    for (const s of this.all()) {
      if (!s.enabled) continue;
      if (String(s.time || '').trim() !== bp.hm) continue;
      if (s.lastSentKey === sentKey) continue;
      const days = Array.isArray(s.days) && s.days.length ? s.days.map(Number) : [0, 1, 2, 3, 4, 5, 6];
      if (!days.includes(bp.dow)) continue;
      // ทำเครื่องหมายส่งแล้วก่อน เพื่อกันส่งซ้ำหากรอบถัดไปเริ่มก่อนส่งเสร็จ
      const next = { ...s, lastSentKey: sentKey };
      this.save(next);
      try {
        const r = await this.sendReport(next, false);
        console.log(`[report] ${s.name} -> ${r.ok ? `ส่งแล้ว ${r.sent} ห้อง` : r.error}`);
      } catch (e) {
        this.save({ ...next, lastErr: e.message });
        console.error('[report]', s.name, e.message);
      }
    }
  }
}

module.exports = { ReportManager, bkkParts };
