// MQTT Topic Explorer / Live Sniffer UI (เฉพาะ Admin) — แยกโมดูลจาก app.js
(() => {
  const V2 = window.V2;
  if (!V2 || typeof V2.registerView !== 'function') return;

  let session = null;     // { id, brokerId, brokerName, prefix, expiresAt, status, error, totalMsgs, topicCount, truncated }
  let topics = new Map(); // topic -> { topic, payload, ts, count, ratePerMin, json }
  let es = null;
  let tickTimer = null;
  let filterText = '';
  let selectedTopic = '';

  function cleanupStream() {
    if (es) { try { es.close(); } catch {} es = null; }
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  }

  async function stopSession(silent) {
    cleanupStream();
    if (!session) return;
    const id = session.id;
    session = null;
    try { await V2.api('POST', '/api/explorer/stop', { id }); } catch {}
    if (!silent) {
      V2.toast('หยุด MQTT Explorer และยกเลิก Subscribe แล้ว');
      render();
    }
  }

  function stopOnLeave() {
    if (!session) return;
    const id = session.id;
    cleanupStream();
    session = null;
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/explorer/stop', new Blob([JSON.stringify({ id })], { type: 'application/json' }));
      } else {
        fetch('/api/explorer/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }), keepalive: true }).catch(() => {});
      }
    } catch {}
  }

  window.addEventListener('beforeunload', stopOnLeave);
  window.addEventListener('v2:view-change', (e) => {
    if (e.detail && e.detail.to !== 'explorer' && session) stopSession(true);
  });

  function copyText(txt, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => V2.toast(`คัดลอก ${label} แล้ว`)).catch(() => V2.toast(txt));
    } else {
      V2.toast(`${label}: ${txt}`);
    }
  }

  function openUseInCardModal({ brokerId, topic, format, key, sample }) {
    let m = document.getElementById('v2-exp-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-exp-mask';
      m.className = 'mask';
      m.style.zIndex = '1160';
      m.innerHTML = '<div class="modal" id="v2-exp-modal" style="max-width:520px"></div>';
      document.body.appendChild(m);
    }
    const box = document.getElementById('v2-exp-modal');
    const cards = (V2.cfg.widgets || []).filter((w) => w.type === 'card');
    const groups = V2.cfg.groups || [];
    const sites = V2.cfg.sites || [];
    const siteName = (sid) => (sites.find((s) => s.id === sid) || {}).name || '';
    const grpName = (gid) => (groups.find((g) => g.id === gid) || {}).name || '';

    const itemTypeOpts = [
      ['val', 'แสดงค่า (Value)'],
      ['map', 'ข้อความตามค่า (Map)'],
      ['gauge', 'เกจ์วัดค่า (Gauge)'],
      ['tank', 'ระดับถัง (Tank / Level)'],
      ['sw', 'ปุ่ม ON / OFF คู่'],
      ['btn', 'ปุ่มกด (Button)'],
      ['inp', 'ป้อนค่า (Setpoint)']
    ];

    box.innerHTML = `<h3>📌 นำ Topic ไปใช้ในการ์ด</h3>
      <div class="box2" style="padding:10px 12px;margin-bottom:10px;font-size:13px">
        <div><b>Topic:</b> <code style="word-break:break-all">${V2.esc(topic)}</code></div>
        <div><b>รูปแบบ:</b> ${format === 'json' ? `JSON · คีย์ <code>${V2.esc(key || '(ทั้งก้อน)')}</code>` : 'ค่าล้วน (Raw)'}</div>
      </div>
      <div class="frow">
        <label class="f">ชนิดรายการที่จะสร้าง
          <select id="exu-type">${itemTypeOpts.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        </label>
        <label class="f">ชื่อหัวข้อรายการ
          <input id="exu-label" value="${V2.esc(key ? key.split('.').pop() : topic.split('/').pop() || 'ค่า')}">
        </label>
      </div>
      <label class="f">ปลายทาง
        <select id="exu-target">
          <option value="__new__">＋ สร้างการ์ดใหม่ …</option>
          ${cards.map((w) => {
            const g = groups.find((x) => x.id === w.group);
            return `<option value="${V2.esc(w.id)}">📟 ${V2.esc(w.name || 'การ์ด')} (${V2.esc(g ? siteName(g.site) + ' · ' + g.name : '')})</option>`;
          }).join('')}
        </select>
      </label>
      <label class="f" id="exu-grp-row">กลุ่มสำหรับการ์ดใหม่
        <select id="exu-group">
          ${groups.map((g) => `<option value="${V2.esc(g.id)}">🏭 ${V2.esc(siteName(g.site))} · ${V2.esc(g.name)}</option>`).join('')}
        </select>
      </label>
      <div class="foot">
        <button type="button" class="btn s" id="exu-copy">📋 คัดลอก Topic${key ? ' + Key' : ''}</button>
        <span class="inline" style="gap:8px">
          <button type="button" class="btn" id="exu-cancel">ยกเลิก</button>
          <button type="button" class="btn primary" id="exu-go">เปิดฟอร์มการ์ด →</button>
        </span>
      </div>`;

    m.classList.add('show');
    const tgtEl = document.getElementById('exu-target');
    const grpRow = document.getElementById('exu-grp-row');
    const syncGrp = () => { if (grpRow) grpRow.style.display = tgtEl.value === '__new__' ? '' : 'none'; };
    tgtEl.onchange = syncGrp;
    syncGrp();

    document.getElementById('exu-copy').onclick = () => {
      copyText(key ? `${topic}  [json: ${key}]` : topic, 'Topic');
    };
    document.getElementById('exu-cancel').onclick = () => m.classList.remove('show');
    document.getElementById('exu-go').onclick = () => {
      const t = document.getElementById('exu-type').value;
      const lab = document.getElementById('exu-label').value.trim() || 'ค่า';
      const target = tgtEl.value;
      const gid = (document.getElementById('exu-group') || {}).value || (groups[0] && groups[0].id);
      const isCtrl = ['sw', 'btn', 'inp'].includes(t);
      const prefill = {
        t,
        broker: brokerId || '',
        lab: { t: lab, size: 14, color: '#FFFFFF', bold: false },
        ...(isCtrl
          ? { stateTopic: topic, stateFormat: format, stateKey: key || '', cmdTopic: topic }
          : { topic, format, key: key || '' }),
        _sample: sample || ''
      };
      m.classList.remove('show');
      if (typeof V2.openCardWithItem === 'function') {
        const w = target === '__new__' ? null : cards.find((x) => x.id === target);
        V2.openCardWithItem(w, w ? w.group : gid, prefill);
      } else {
        copyText(topic, 'Topic');
      }
    };
  }

  function connectStream(id) {
    cleanupStream();
    es = new EventSource('/api/explorer/stream/' + encodeURIComponent(id));
    es.addEventListener('snapshot', (e) => {
      const snap = JSON.parse(e.data);
      session = snap;
      topics = new Map((snap.topics || []).map((t) => [t.topic, t]));
      renderBody();
    });
    es.addEventListener('state', (e) => {
      const meta = JSON.parse(e.data);
      if (session && session.id === meta.id) { Object.assign(session, meta); renderHeader(); }
    });
    es.addEventListener('msg', (e) => {
      const d = JSON.parse(e.data);
      topics.set(d.topic, { topic: d.topic, payload: d.payload, ts: d.ts, count: d.count, ratePerMin: d.ratePerMin, json: d.json });
      if (session) { session.totalMsgs = d.totalMsgs; session.topicCount = d.topicCount; session.truncated = d.truncated; }
      renderBody();
    });
    es.addEventListener('end', (e) => {
      const d = JSON.parse(e.data || '{}');
      cleanupStream();
      session = null;
      V2.toast('MQTT Explorer หยุดแล้ว' + (d.reason ? ': ' + d.reason : ''));
      render();
    });
    tickTimer = setInterval(() => {
      if (!session) return;
      const rem = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
      const el = document.getElementById('exp-rem');
      if (el) el.textContent = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
      if (rem <= 0) { cleanupStream(); session = null; render(); }
    }, 1000);
  }

  function renderHeader() {
    const stEl = document.getElementById('exp-status');
    if (!stEl) return;
    if (!session) {
      stEl.innerHTML = '<span class="pill off">ยังไม่เริ่มดักฟัง</span>';
      return;
    }
    const rem = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
    const pill = session.status === 'connected'
      ? '<span class="pill ok">● กำลังดักฟังสด</span>'
      : session.status === 'connecting'
        ? '<span class="pill" style="background:#FEF3C7;color:#B45309">กำลังเชื่อมต่อ …</span>'
        : `<span class="pill bad">✕ ${V2.esc(session.error || session.status)}</span>`;
    stEl.innerHTML = `${pill}
      <span class="small muted">Broker: <b>${V2.esc(session.brokerName)}</b> · Filter: <code>${V2.esc(session.prefix)}</code></span>
      <span class="small muted">· Topics: <b>${topics.size}</b>${session.truncated ? ' (เต็มขีดจำกัด)' : ''} · ข้อความ: <b>${session.totalMsgs || 0}</b></span>
      <span class="pill" style="background:#E3F2FD;color:#1565C0">⏱ เหลือ <b id="exp-rem">${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}</b></span>`;
  }

  function renderBody() {
    renderHeader();
    const listEl = document.getElementById('exp-list');
    const detailEl = document.getElementById('exp-detail');
    if (!listEl || !detailEl) return;

    const q = filterText.trim().toLowerCase();
    const rows = [...topics.values()]
      .filter((r) => !q || r.topic.toLowerCase().includes(q) || String(r.payload).toLowerCase().includes(q))
      .sort((a, b) => b.ts - a.ts);

    listEl.innerHTML = `<table class="t">
      <tr><th>Topic</th><th>Payload ล่าสุด</th><th style="width:90px">ความถี่</th><th style="width:70px">นับ</th><th style="width:110px">ล่าสุด</th><th style="width:120px"></th></tr>
      ${rows.length ? rows.map((r) => {
        const active = selectedTopic === r.topic;
        const preview = String(r.payload || '').slice(0, 90) + (String(r.payload || '').length > 90 ? '…' : '');
        return `<tr data-expt="${V2.esc(r.topic)}" style="cursor:pointer;${active ? 'background:rgba(30,136,229,.12)' : ''}">
          <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12.5px;word-break:break-all"><b>${V2.esc(r.topic)}</b>${r.json && r.json.isJson ? ' <span class="pill" style="background:#EDE7F6;color:#5E35B1;font-size:10.5px">JSON</span>' : ''}</td>
          <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${V2.esc(r.payload)}">${V2.esc(preview)}</td>
          <td><span class="small">${r.ratePerMin || 0}/นาที</span></td>
          <td>${r.count}</td>
          <td style="white-space:nowrap"><span class="small muted">${V2.esc(V2.ago(r.ts))}</span></td>
          <td style="white-space:nowrap;text-align:right"><button type="button" class="btn s primary" data-expuse="${V2.esc(r.topic)}">นำไปใช้</button></td>
        </tr>`;
      }).join('') : `<tr><td colspan="6" class="empty">${session ? 'รอรับข้อความจาก Broker … (ลองส่งข้อมูลหรือเปลี่ยน Filter)' : 'เลือก Broker และกด "▶ เริ่มดักฟัง" เพื่อดู Topic สด'}</td></tr>`}
    </table>`;

    const sel = selectedTopic && topics.get(selectedTopic);
    if (!sel) {
      detailEl.innerHTML = '<div class="empty" style="padding:24px">คลิกเลือก Topic ด้านซ้ายเพื่อดู Payload เต็ม และแตกคีย์ JSON อัตโนมัติ</div>';
      return;
    }

    const keys = (sel.json && sel.json.isJson && sel.json.keys) || [];
    let pretty = sel.payload;
    if (sel.json && sel.json.isJson) {
      try { pretty = JSON.stringify(JSON.parse(sel.payload), null, 2); } catch {}
    }

    detailEl.innerHTML = `<div class="stack" style="gap:10px;padding:12px">
      <div class="inline" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
        <b style="font-family:'JetBrains Mono',Consolas,monospace;word-break:break-all">${V2.esc(sel.topic)}</b>
        <div class="inline" style="gap:6px">
          <button type="button" class="btn s" id="exp-cp-t">📋 คัดลอก Topic</button>
          <button type="button" class="btn s primary" data-expuse="${V2.esc(sel.topic)}">📌 นำไปใช้ในการ์ด (Raw)</button>
        </div>
      </div>
      <div class="small muted">รับล่าสุด: ${V2.fdt(sel.ts, true)} · นับทั้งหมด ${sel.count} ครั้ง · อัตรา ${sel.ratePerMin || 0} ข้อความ/นาที</div>
      ${keys.length ? `<div>
        <div style="font-weight:600;margin-bottom:6px">🔑 JSON Keys ที่แตกได้ (${keys.length} คีย์)</div>
        <div class="table-wrap" style="max-height:240px;overflow:auto"><table class="t">
          <tr><th>Key (dot-path)</th><th>ค่าล่าสุด</th><th>ชนิด</th><th></th></tr>
          ${keys.map((k) => `<tr>
            <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12.5px"><b>${V2.esc(k.key)}</b></td>
            <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12.5px">${V2.esc(k.val === null ? 'null' : String(k.val))}</td>
            <td><span class="pill off">${V2.esc(k.type)}</span></td>
            <td style="white-space:nowrap;text-align:right">
              <button type="button" class="btn s primary" data-expkey="${V2.esc(k.key)}">นำไปใช้ในการ์ด</button>
            </td>
          </tr>`).join('')}
        </table></div>
      </div>` : ''}
      <div>
        <div style="font-weight:600;margin-bottom:4px">📦 Payload ดิบ</div>
        <pre style="margin:0;padding:10px 12px;border-radius:10px;background:#1C2030;color:#E2E8F0;font-family:'JetBrains Mono',Consolas,monospace;font-size:12px;max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-all">${V2.esc(pretty)}</pre>
      </div>
    </div>`;

    const cpBtn = document.getElementById('exp-cp-t');
    if (cpBtn) cpBtn.onclick = () => copyText(sel.topic, 'Topic');
    detailEl.querySelectorAll('[data-expkey]').forEach((b) => {
      b.onclick = () => openUseInCardModal({
        brokerId: session ? session.brokerId : ((V2.cfg.brokers[0] || {}).id || ''),
        topic: sel.topic,
        format: 'json',
        key: b.dataset.expkey,
        sample: sel.payload
      });
    });
  }

  function render() {
    const pg = document.getElementById('pg');
    if (!pg) return;
    const brokers = V2.cfg.brokers || [];
    const curB = (session && session.brokerId) || (brokers[0] && brokers[0].id) || '';
    const curPref = (session && session.prefix) || '#';

    pg.innerHTML = `<div class="stack" style="gap:14px">
      <div class="card" style="padding:14px 16px">
        <div class="inline" style="gap:10px;flex-wrap:wrap;align-items:end">
          <label class="label" style="min-width:180px">MQTT Broker
            <select id="exp-broker" class="input" ${session ? 'disabled' : ''}>
              ${brokers.map((b) => `<option value="${V2.esc(b.id)}" ${b.id === curB ? 'selected' : ''}>${V2.esc(b.name)} (${V2.esc(b.host)}:${V2.esc(b.port)})</option>`).join('')}
            </select>
          </label>
          <label class="label" style="min-width:180px">Topic Filter (Prefix)
            <input id="exp-prefix" class="input" value="${V2.esc(curPref)}" placeholder="เช่น # หรือ factory/#" ${session ? 'disabled' : ''}>
          </label>
          <label class="label" style="width:130px">จำกัดเวลา (นาที)
            <select id="exp-ttl" class="input" ${session ? 'disabled' : ''}>
              <option value="180">3 นาที</option>
              <option value="300" selected>5 นาที</option>
              <option value="600">10 นาที</option>
            </select>
          </label>
          ${session
            ? '<button type="button" class="btn danger" id="exp-stop" style="height:44px">■ หยุดดักฟัง</button>'
            : '<button type="button" class="btn primary" id="exp-start" style="height:44px">▶ เริ่มดักฟังสด</button>'}
          <button type="button" class="btn" id="exp-clear" style="height:44px">ล้างรายการ</button>
        </div>
        <div id="exp-status" class="inline" style="gap:10px;flex-wrap:wrap;margin-top:10px;align-items:center"></div>
        <div class="small muted" style="margin-top:6px">⚠ ระบบจะปิดการ Subscribe <code>#</code> อัตโนมัติเมื่อครบเวลาหรือเมื่อออกจากหน้านี้ เพื่อความปลอดภัยและประหยัด RAM (จำกัดสูงสุด 500 Topics)</div>
      </div>

      <div class="card" style="padding:12px 16px">
        <div class="inline" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <b>รายการ Topic ที่พบ</b>
          <input id="exp-filter" class="input" style="max-width:340px;margin-left:auto;padding:6px 10px" placeholder="🔍 ค้นหา Topic หรือ Payload …" value="${V2.esc(filterText)}">
        </div>
        <div class="grid" style="--min:360px;gap:14px;align-items:start">
          <div class="table-wrap" id="exp-list" style="max-height:520px;overflow:auto"></div>
          <div class="bkbox" id="exp-detail" style="min-height:220px"></div>
        </div>
      </div>
    </div>`;

    bindEvents();
    renderBody();
  }

  function bindEvents() {
    const startBtn = document.getElementById('exp-start');
    if (startBtn) startBtn.onclick = async () => {
      const brokerId = (document.getElementById('exp-broker') || {}).value;
      const prefix = ((document.getElementById('exp-prefix') || {}).value || '#').trim();
      const ttlSec = +((document.getElementById('exp-ttl') || {}).value || 300);
      if (!brokerId) return V2.toast('กรุณาเลือก MQTT Broker', true);
      startBtn.disabled = true; startBtn.textContent = 'กำลังเชื่อมต่อ …';
      try {
        topics.clear();
        selectedTopic = '';
        session = await V2.api('POST', '/api/explorer/start', { brokerId, prefix, ttlSec });
        render();
        connectStream(session.id);
        V2.toast(`เริ่มดักฟัง "${prefix}" แล้ว`);
      } catch (e) {
        startBtn.disabled = false; startBtn.textContent = '▶ เริ่มดักฟังสด';
        V2.toast(e.message, true);
      }
    };
    const stopBtn = document.getElementById('exp-stop');
    if (stopBtn) stopBtn.onclick = () => stopSession(false);
    const clrBtn = document.getElementById('exp-clear');
    if (clrBtn) clrBtn.onclick = () => { topics.clear(); selectedTopic = ''; renderBody(); };
    const flt = document.getElementById('exp-filter');
    if (flt) flt.oninput = () => { filterText = flt.value; renderBody(); };
  }

  document.addEventListener('click', (e) => {
    const useBtn = e.target.closest('[data-expuse]');
    if (useBtn) {
      e.stopPropagation();
      const t = useBtn.dataset.expuse;
      const rec = topics.get(t);
      openUseInCardModal({
        brokerId: session ? session.brokerId : ((V2.cfg.brokers[0] || {}).id || ''),
        topic: t,
        format: rec && rec.json && rec.json.isJson && rec.json.keys.length === 1 ? 'json' : 'raw',
        key: rec && rec.json && rec.json.isJson && rec.json.keys.length === 1 ? rec.json.keys[0].key : '',
        sample: rec ? rec.payload : ''
      });
      return;
    }
    const tr = e.target.closest('tr[data-expt]');
    if (tr) {
      selectedTopic = tr.dataset.expt;
      renderBody();
    }
  });

  V2.registerView('explorer', {
    title: 'MQTT Topic Explorer (Live Sniffer)',
    roles: ['admin'],
    render
  });
})();
