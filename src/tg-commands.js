// Telegram Bot 2 ทาง: รับคำสั่ง /help, /status [โรง/การ์ด], /alarms, /sites เฉพาะ chat_id ที่ลงทะเบียนเป็นผู้รับแล้วเท่านั้น
const { itemSrc, logValue, allItems } = require('./vals');
const { itemBroker } = require('./mqttman');
const { fmtTime, fmtDur } = require('./alarms');

const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const itemLabel = (it) => (it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม', gauge: 'เกจ์', tank: 'ระดับถัง', led: 'ไฟสถานะ' })[it.t] || it.t;

function fmtVal(it, v) {
  if (v === null || v === undefined || v === '') return '–';
  if (it.t === 'sw' || it.t === 'btn') {
    if (v === 1 || v === '1' || v === 'on') return it.onText || 'ON';
    if (v === 0 || v === '0' || v === 'off') return it.offText || 'OFF';
  }
  if (it.t === 'map' && Array.isArray(it.rules)) {
    const sv = String(v).trim();
    const r = it.rules.find((x) => String(x.v).trim() === sv || (isFinite(+sv) && sv !== '' && String(x.v).trim() !== '' && +x.v === +sv));
    if (r && r.text) return r.text;
  }
  if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && isFinite(+v))) {
    const dec = Math.max(0, Math.min(6, +it.decimals || 0));
    const n = Number(v);
    return n.toLocaleString('th-TH', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (it.unit ? ' ' + it.unit : '');
  }
  return String(typeof v === 'object' ? JSON.stringify(v) : v);
}

function truncateTg(text, limit = 3900) {
  if (text.length <= limit) return text;
  return text.slice(0, limit) + '\n… <i>(ข้อมูลยาวเกินกำหนด ตัดบางส่วนออก)</i>';
}

function createTelegramCommands({ store, mq, logger, alarms, tg, getCalc }) {
  function findRecipient(chatId) {
    const cid = String(chatId ?? '').trim();
    if (!cid) return null;
    const list = store.getSetting('tgRecipients', []);
    return list.find((r) => String(r.chat_id || '').trim() === cid && r.enabled !== false) || null;
  }

  function allowedSiteIds(recipient) {
    const all = store.sites().map((s) => s.id);
    if (!Array.isArray(recipient.sites) || !recipient.sites.length) return all;
    const set = new Set(recipient.sites.map(String));
    return all.filter((id) => set.has(id));
  }

  function readItemVal(w, it, site) {
    const bid = itemBroker(store, w, it, site);
    const src = itemSrc(it);
    if (src) {
      const m = mq.last.get(bid + '\n' + src.topic);
      if (m) {
        try { return { v: logValue(it, m.p), ts: m.ts }; } catch {}
      }
    }
    const k = w.id + ':' + it.id;
    if (logger && logger.lastOut && logger.lastOut.has(k)) {
      return { v: logger.lastOut.get(k), ts: Date.now() };
    }
    return null;
  }

  function cmdHelp() {
    const gen = { siteName: 'ThaiPLC IoT', ...store.getSetting('general', {}) };
    return `🤖 <b>${esc(gen.siteName)} — คำสั่งบอท</b>\n━━━━━━━━━━━━━━\n`
      + `• <code>/help</code> — แสดงรายการคำสั่งทั้งหมด\n`
      + `• <code>/sites</code> — รายชื่อโรงและสถานะ MQTT Broker\n`
      + `• <code>/alarms</code> — แสดงแจ้งเตือนที่ค้างอยู่ทั้งหมด\n`
      + `• <code>/status</code> — สรุปค่าปัจจุบันทุกโรงที่มีสิทธิ์\n`
      + `• <code>/status ชื่อโรงหรือการ์ด</code> — ดูค่าเฉพาะโรงหรือการ์ดที่ระบุ\n\n`
      + `<i>ตัวอย่าง:</i> <code>/status ปั๊มน้ำ</code>`;
  }

  function cmdSites(siteIds) {
    const st = mq.status();
    const brokers = new Map(store.brokers().map((b) => [b.id, b]));
    const sites = store.sites().filter((s) => siteIds.includes(s.id));
    const groups = store.groups();
    const widgets = store.widgets().filter((w) => w.type === 'card');
    const actAlarms = alarms.active();

    if (!sites.length) return '🏭 ยังไม่มีโรงที่คุณมีสิทธิ์ดู';
    const lines = [`🏭 <b>รายชื่อโรงและสถานะการเชื่อมต่อ (${sites.length} โรง)</b>`, '━━━━━━━━━━━━━━'];
    for (const s of sites) {
      const b = brokers.get(s.broker);
      const bs = b ? st[b.id] : null;
      const gs = groups.filter((g) => g.site === s.id);
      const gids = new Set(gs.map((g) => g.id));
      const ws = widgets.filter((w) => gids.has(w.group));
      const alCnt = actAlarms.filter((a) => a.site === s.id).length;
      const mute = alarms.isMuted(s.id, '');
      lines.push(
        `\n<b>${esc(s.name)}</b>${s.note ? ` <i>(${esc(s.note)})</i>` : ''}\n`
        + `  • Broker: ${b ? esc(b.name) : '-'} ${bs && bs.connected ? '🟢 เชื่อมต่อแล้ว' : '🔴 ขาดการเชื่อมต่อ'}\n`
        + `  • การ์ด: ${ws.length} ใบ (${gs.length} กลุ่ม)`
        + (alCnt ? ` · 🚨 แจ้งเตือนค้าง ${alCnt}` : ' · ✅ ปกติ')
        + (mute ? ' · 🛠 พักเตือนอยู่' : '')
      );
    }
    lines.push(`\n🕒 ${esc(fmtTime(Date.now()))}`);
    return truncateTg(lines.join('\n'));
  }

  function cmdAlarms(siteIds) {
    const sset = new Set(siteIds);
    const siteMap = new Map(store.sites().map((s) => [s.id, s.name]));
    const active = alarms.active().filter((e) => sset.has(e.site));
    if (!active.length) {
      return `✅ <b>ไม่มีแจ้งเตือนค้างอยู่</b>\nทุกโรงที่คุณดูแลอยู่ในสถานะปกติ\n🕒 ${esc(fmtTime(Date.now()))}`;
    }
    const now = Date.now();
    const lines = [`🚨 <b>แจ้งเตือนที่ค้างอยู่ (${active.length} รายการ)</b>`, '━━━━━━━━━━━━━━'];
    for (const e of active.slice(0, 25)) {
      const ico = e.priority === 'critical' ? '🔴' : '🟠';
      const mute = alarms.isMuted(e.site, e.rule);
      const ack = e.acked_at ? `👍 รับทราบโดย ${esc(e.acked_by)}` : '⏳ ยังไม่รับทราบ';
      lines.push(
        `\n${ico} <b>${esc(e.name)}</b>\n`
        + `  🏭 ${esc(siteMap.get(e.site) || e.site)} · ${esc(e.sv)}\n`
        + (e.kind !== 'offline' && e.pv !== '' ? `  📈 ค่าปัจจุบัน: <b>${esc(e.pv)}</b>\n` : '')
        + `  ⏱ ค้างมา ${esc(fmtDur(now - e.started))} · ${ack}`
        + (mute ? ' · 🛠 โหมดซ่อมบำรุง' : '')
      );
    }
    if (active.length > 25) lines.push(`\n… และอีก ${active.length - 25} รายการ`);
    lines.push(`\n🕒 ${esc(fmtTime(now))}`);
    return truncateTg(lines.join('\n'));
  }

  function cmdStatus(siteIds, query) {
    const q = String(query || '').trim().toLowerCase();
    const sset = new Set(siteIds);
    const sites = store.sites().filter((s) => sset.has(s.id));
    const groups = store.groups().filter((g) => sset.has(g.site));
    const gMap = new Map(groups.map((g) => [g.id, g]));
    const sMap = new Map(sites.map((s) => [s.id, s]));
    const allCards = store.widgets().filter((w) => w.type === 'card' && gMap.has(w.group));

    // จับคู่ชื่อโรงหรือชื่อการ์ด
    let matchedCards = allCards;
    let title = 'สรุปค่าปัจจุบัน';
    if (q) {
      const matchedSites = new Set(sites.filter((s) => String(s.name || '').toLowerCase().includes(q)).map((s) => s.id));
      matchedCards = allCards.filter((w) => {
        const g = gMap.get(w.group);
        return (g && matchedSites.has(g.site)) || String(w.name || '').toLowerCase().includes(q) || (g && String(g.name || '').toLowerCase().includes(q));
      });
      title = `สถานะ: "${query.trim()}"`;
      if (!matchedCards.length) {
        return `🔍 ไม่พบโรงหรือการ์ดที่ตรงกับ <b>${esc(query.trim())}</b>\nใช้คำสั่ง <code>/sites</code> เพื่อดูรายชื่อโรงทั้งหมด`;
      }
    }

    const lines = [`📊 <b>${esc(title)}</b>`, '━━━━━━━━━━━━━━'];
    const bySite = new Map();
    for (const w of matchedCards) {
      const g = gMap.get(w.group);
      const s = g && sMap.get(g.site);
      if (!s) continue;
      const arr = bySite.get(s.id) || [];
      arr.push({ w, g, s });
      bySite.set(s.id, arr);
    }

    if (!bySite.size) return '📊 ยังไม่มีการ์ดในโรงที่คุณมีสิทธิ์ดู';

    for (const [sid, list] of bySite) {
      const s = sMap.get(sid);
      lines.push(`\n🏭 <b>${esc(s.name)}</b>`);
      for (const { w, g } of list) {
        const readable = allItems(w).filter((it) => ['val', 'map', 'sw', 'inp', 'btn', 'gauge', 'tank'].includes(it.t) && !it._chart);
        if (!readable.length) continue;
        lines.push(`📟 <b>${esc(w.name || 'การ์ด')}</b> <i>(${esc(g.name)})</i>`);
        for (const it of readable) {
          const cur = readItemVal(w, it, s);
          const disp = cur ? fmtVal(it, cur.v) : '–';
          lines.push(`  • ${esc(itemLabel(it))}: <b>${esc(disp)}</b>`);
        }
      }
    }

    // แสดง Virtual Tags ที่ตรงคำค้น (ถ้ามี)
    const calc = typeof getCalc === 'function' ? getCalc() : null;
    if (calc && typeof calc.list === 'function') {
      const vtags = calc.list(siteIds).filter((t) => !q || String(t.name || '').toLowerCase().includes(q) || String((sMap.get(t.site) || {}).name || '').toLowerCase().includes(q));
      if (vtags.length) {
        lines.push('\n🧮 <b>Virtual Tags / ชั่วโมงการทำงาน</b>');
        for (const vt of vtags.slice(0, 15)) {
          const val = vt.value === null || vt.value === undefined ? '–' : `${vt.value}${vt.unit ? ' ' + vt.unit : ''}`;
          lines.push(`  • ${esc(vt.name)}: <b>${esc(val)}</b>`);
        }
      }
    }

    lines.push(`\n🕒 ${esc(fmtTime(Date.now()))}`);
    return truncateTg(lines.join('\n'));
  }

  function handleCommand(rawText, chatId) {
    const text = String(rawText || '').trim();
    if (!text.startsWith('/')) return null;
    const recipient = findRecipient(chatId);
    if (!recipient) return null; // ไม่อนุญาตแชทที่ไม่ได้ลงทะเบียนเป็นผู้รับ
    const siteIds = allowedSiteIds(recipient);
    const m = text.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/);
    if (!m) return null;
    const cmd = m[1].toLowerCase();
    const arg = (m[2] || '').trim();
    if (cmd === 'help' || cmd === 'start') return cmdHelp();
    if (cmd === 'sites') return cmdSites(siteIds);
    if (cmd === 'alarms' || cmd === 'alarm') return cmdAlarms(siteIds);
    if (cmd === 'status') return cmdStatus(siteIds, arg);
    return `❓ ไม่รู้จักคำสั่ง <code>/${esc(cmd)}</code>\nพิมพ์ <code>/help</code> เพื่อดูคำสั่งที่ใช้ได้`;
  }

  // เชื่อมเข้ากับ Telegram long-polling
  if (tg) {
    tg.onMessage = async (msg) => {
      if (!msg || !msg.text || !msg.chat) return;
      const reply = handleCommand(msg.text, msg.chat.id);
      if (reply) await tg.send(String(msg.chat.id), reply);
    };
  }

  return { handleCommand };
}

module.exports = { createTelegramCommands };
