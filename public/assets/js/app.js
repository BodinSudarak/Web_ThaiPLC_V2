(() => {
  // =============== ข้อมูลจาก Server ===============
  let seq = 0;
  const nid = () => 'i' + Date.now().toString(36) + (++seq) + Math.random().toString(36).slice(2, 5);
  const L = (t, size = 14, color = '#FFFFFF', bold = false) => ({ t, size, color, bold });
  const STALE = 10 * 60000;   // ไม่มีข้อมูลเข้ามาเกิน 10 นาที = ไม่อัปเดต
  let cfg = { sites: [], groups: [], widgets: [], brokers: [], users: [] }, ME_ = null, site = null, cfgVer = 0;
  try { site = localStorage.getItem('v2-site'); } catch {}
  let view = 'site';
  try { view = localStorage.getItem('v2-view') || 'site'; } catch {}
  if (view === 'overview') view = 'site';   // หน้าภาพรวมถูกเอาออกแล้ว
  const ROLES = { admin: 'ผู้ดูแลระบบ', site_admin: 'ผู้ดูแลโรง', operator: 'ผู้ใช้ (สั่งงานได้)', viewer: 'ผู้ชม (ดูอย่างเดียว)' };
  const ME = () => ME_ || { role: 'viewer', sites: [] };
  const isAdmin = () => ME().role === 'admin';
  const mySites = () => cfg.sites;   // Server ส่งมาเฉพาะโรงที่มีสิทธิ์อยู่แล้ว
  const siteOfW = (w) => (cfg.groups.find((g) => g.id === w.group) || {}).site;
  const siteBroker = (w) => (cfg.sites.find((x) => x.id === siteOfW(w)) || {}).broker;
  const brokerOfW = (w) => (w.broker && cfg.brokers.find((b) => b.id === w.broker)) ? w.broker : siteBroker(w);
  const brokerOfI = (w, it) => {
    if (it && (it.broker === '__virtual__' || String(it.topic || it.stateTopic || '').trim().startsWith('virtual/'))) return '__virtual__';
    return (it && it.broker && cfg.brokers.find((b) => b.id === it.broker)) ? it.broker : brokerOfW(w);
  };   // แต่ละรายการเลือก Broker เอง (รองรับ __virtual__)
  const canEdit = (sid) => { const u = ME(); return u.role === 'admin' || (u.role === 'site_admin' && u.sites.includes(sid)); };
  const canCtl = (w) => { const u = ME(), sid = siteOfW(w); return u.role === 'admin' || (['site_admin', 'operator'].includes(u.role) && u.sites.includes(sid)); };
  const remember = () => { try { localStorage.setItem('v2-site', site || ''); localStorage.setItem('v2-view', view); } catch {} };
  // เรียก API
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) { location.href = '/login.html'; throw new Error('กรุณาเข้าสู่ระบบ'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error(j.error || 'เกิดข้อผิดพลาด'); err.status = r.status; err.data = j; throw err; }
    return j;
  }
  function toast(msg, err) {
    const t = document.createElement('div'); t.className = 'toast2' + (err ? ' err' : ''); t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), err ? 6000 : 2500);
  }
  async function loadState() {
    const st = await api('GET', '/api/state');
    ME_ = st.me; cfgVer = st.ver;
    cfg.sites = st.sites; cfg.groups = st.groups; cfg.brokers = st.brokers;
    if (editing) { const gids = new Set(st.groups.map((g) => g.id)); cfg.widgets = cfg.widgets.filter((w) => gids.has(w.group)); }   // โหมดแก้ไข: เก็บที่แก้ไว้ในเครื่อง
    else cfg.widgets = st.widgets; if (+st.designW) { cfg.designW = st.designW; DW = +st.designW; } cfg.theme = st.theme; cfg.logoUrl = st.logoUrl || ''; if (!(view === 'settings' && TH)) applyTheme(st.theme); setBrand(st.siteName, st.logoUrl);
    for (const b of st.brokers) bstat[b.id] = b.status || {};
    for (const m of st.last) deliver(m, true);
    lastSince = Math.max(lastSince, st.now - 1000);
    window.dispatchEvent(new CustomEvent('v2:state-loaded', { detail: st }));
  }
  async function reload() { try { await loadState(); render(); } catch (e) { toast(e.message, true); } }
  setTimeout(() => loadAlarms(), 1200);
  // ชุดสีไล่ระดับสำเร็จรูป (กดเลือกแล้วยังปรับสีเริ่มต้น/ปลายทางเองได้)
  const GSW = [['#1E88E5', '#3949AB'], ['#6A3FC4', '#3E2A93'], ['#1E6FD0', '#1F4FA3'], ['#D9600F', '#B23A0B'], ['#11998E', '#1B6E4A'], ['#00A3C4', '#1565C0'],
    ['#D6336C', '#7B3FC4'], ['#0F9D7A', '#1E7FA8'], ['#E53935', '#8E1C1C'], ['#F9A825', '#E65100'], ['#455A64', '#1C262B'], ['#5E35B1', '#D81B60']];
  const GPAIR = { g1: GSW[0], g2: GSW[1], g3: GSW[2], g4: GSW[3], g5: GSW[4], g6: GSW[5] };
  const gcOf = (w) => (w.gc && w.gc.a && w.gc.b) ? [w.gc.a, w.gc.b] : (GPAIR[w.grad] || GSW[0]);
  const gbg = (w) => `background:linear-gradient(135deg,${esc(gcOf(w)[0])},${esc(gcOf(w)[1])});`;
  const GRAD = { g1: 'var(--grad)', g2: 'linear-gradient(135deg,#6A3FC4,#3E2A93)', g3: 'linear-gradient(135deg,#1E6FD0,#1F4FA3)',
    g4: 'linear-gradient(135deg,#D9600F,#B23A0B)', g5: 'linear-gradient(135deg,#11998E,#1B6E4A)', g6: 'linear-gradient(135deg,#00A3C4,#1565C0)' };
  const ITYPES = { val: 'แสดงค่า', map: 'ข้อความตามค่า', btn: 'ปุ่มกด', sw: 'ปุ่ม ON / OFF คู่', inp: 'ป้อนค่า', chart: 'กราฟ', txt: 'ข้อความ' };
  const extItemTypes = {};
  function registerItemType(type, def) {
    extItemTypes[type] = def;
    if (def.label) ITYPES[type] = def.label;
    if (def.defaultItem) NEWITEM[type] = def.defaultItem;
    if (def.icon) ICO[type] = def.icon;
  }
  const BMODES = { push: 'กดครั้งเดียว (Push)', momentary: 'กดค้าง (Momentary)', toggle: 'สลับ (Toggle)' };
  const live = {};
  let editing = false;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 8);
  const W = (id) => cfg.widgets.find((w) => w.id === id);
  const bstat = {};
  const IT = (w, iid) => (w.items || []).find((x) => x.id === iid);

  // =============== อ่านค่าจาก Payload ===============
  // ----- Scale ค่า: Raw → ค่าจริง (ช่วงค่า หรือ คูณ/บวก) -----
  const num = (x, d) => (x === '' || x === null || x === undefined || !isFinite(+x)) ? d : +x;
  function scl(it, v) {
    if (!it.sc || v === '' || v === null || typeof v === 'boolean' || typeof v === 'object' || !isFinite(+v)) return v;
    const x = +v; let y = x;
    if (it.sc === 'range') { const a = num(it.rmin, 0), b = num(it.rmax, 1), c = num(it.emin, 0), d = num(it.emax, 1); y = b === a ? x : c + (x - a) * (d - c) / (b - a); }
    else if (it.sc === 'lin') y = x * num(it.mul, 1) + num(it.add, 0);
    return Math.round(y * 1e9) / 1e9;
  }
  function pick(payload, format, key) {
    const txt = String(payload).trim();
    if (format !== 'json') return txt;
    let o; try { o = JSON.parse(txt); } catch { throw new Error('Payload ไม่ใช่ JSON'); }
    if (!key) return o;
    for (const part of key.split('.')) { if (o == null) break; o = Array.isArray(o) && /^\d+$/.test(part) ? o[+part] : o[part]; }
    if (o === undefined) throw new Error(`ไม่พบคีย์ "${key}"`);
    return o;
  }
  const fmt = (dec, v) => { const n = Number(v); return v !== '' && typeof v !== 'boolean' && isFinite(n) ? n.toLocaleString('th-TH', { minimumFractionDigits: +dec || 0, maximumFractionDigits: +dec || 0 }) : esc(typeof v === 'object' ? JSON.stringify(v) : v); };

  // แต่ละรายการในการ์ดที่ต้องรับค่า (Subscribe)
  // Broker ที่มีรายการใช้งานอยู่จริง
  const usedBrokers = () => [...new Set(cfg.widgets.filter((w) => w.type === 'card').flatMap((w) => (w.items || []).filter((it) => it.t !== 'txt' && it.t !== 'scene').map((it) => brokerOfI(w, it))))].filter((b) => b && b !== '__virtual__');
  function subsOf(w) {
    if (w.type !== 'card') return [];
    const T = (x) => String(x || '').trim();
    return allItems(w).flatMap((it) => {
      if (extItemTypes[it.t] && typeof extItemTypes[it.t].subs === 'function') return extItemTypes[it.t].subs(w, it);
      return (it.t === 'val' || it.t === 'map') && T(it.topic) ? [{ it, b: brokerOfI(w, it), topic: T(it.topic), format: it.format, key: it.key }]
        : (it.t === 'sw' || it.t === 'inp' || it.t === 'btn') && T(it.stateTopic) ? [{ it, b: brokerOfI(w, it), topic: T(it.stateTopic), format: it.stateFormat, key: it.stateKey }] : [];
    });
  }

  // =============== จำลอง MQTT ===============
  function logMsg(dir, m) {
    const el = $('#log'); if (!el || !isAdmin()) return;
    const d = document.createElement('div'), bn = (cfg.brokers.find((b) => b.id === m.b) || {}).name || '';
    d.className = dir; d.textContent = `${new Date(m.ts || Date.now()).toLocaleTimeString('th-TH')}  ${dir === 'in' ? '▼' : '▲'} ${m.t}  ${String(m.p).slice(0, 300)}${cfg.brokers.length > 1 ? '  [' + bn + ']' : ''}${m.by ? '  (' + m.by + ')' : ''}`;
    el.prepend(d); while (el.children.length > 80) el.lastChild.remove();
  }
  // ข้อความ MQTT เข้ามา → อัปเดตทุกรายการที่ใช้ Topic นี้ (ในโรงที่ใช้ Broker เดียวกัน)
  function deliver(m, quiet) {
    deliver.pt = deliver.pt || {}; const upd = new Set();
    if (!quiet) logMsg('in', m);
    for (const w of cfg.widgets) {
      if (w.type !== 'card') continue;
      let hit = false, full = false;
      for (const sb of subsOf(w)) {
        if (sb.topic !== m.t || sb.b !== m.b) continue;
        try {
          let v = pick(m.p, sb.format, sb.key);
          if (sb.it.t === 'val' || sb.it.t === 'map' || sb.it.t === 'inp' || sb.it.t === 'gauge' || sb.it.t === 'tank') v = scl(sb.it, v);
          if (sb.it.t === 'sw') v = String(v) === String(sb.it.stateOn) ? 'on' : String(v) === String(sb.it.stateOff) ? 'off' : 'unk';
          if (sb.it.t === 'btn') v = String(v) === String(sb.it.stateOn) ? 'on' : (String(sb.it.stateOff ?? '') === '' || String(v) === String(sb.it.stateOff)) ? 'off' : 'unk';
          const k = w.id + ':' + sb.it.id;
          if (live[k] && live[k].t > m.ts) continue;
          live[k] = { v, t: m.ts }; hit = true; upd.add(k); if (!sb.it._chart) full = true;
        } catch { /* payload ไม่ตรงรูปแบบที่ตั้งไว้ */ }
      }
      // เส้นกราฟอย่างเดียว: อัปเดตเวลาล่าสุดแบบหน่วงไว้ ไม่ให้กราฟวาดใหม่ทุกข้อความ
      if (hit && !quiet) { if (full) paint(w.id); else if (!deliver.pt[w.id]) deliver.pt[w.id] = setTimeout(() => { delete deliver.pt[w.id]; paint(w.id); }, 5000); }
    }
    if (!quiet && upd.size) for (const w of cfg.widgets) {
      if (w.type !== 'card') continue;
      if (floorplanRefs(w).some((k) => upd.has(k))) { paint(w.id); continue; }
      if (!deliver.pt[w.id] && chartRefs(w).some((k) => upd.has(k))) deliver.pt[w.id] = setTimeout(() => { delete deliver.pt[w.id]; paint(w.id); }, 5000);
    }
    if (!quiet && view === 'overview') { clearTimeout(deliver.t); deliver.t = setTimeout(renderOvLive, 300); }
  }
  // ค่าสด: SSE + ดึงเองทุก 5 วินาที (กันกรณีผ่าน Cloudflare แล้วค่าถูกกักไว้)
  let lastSince = 0;
  function setPill() {
    const ids = usedBrokers(), ok = ids.length && ids.every((b) => (bstat[b] || {}).connected);
    const p = $('#mqtt-pill'); if (!p) return;
    p.classList.toggle('off', !ok); p.lastElementChild.textContent = ok ? 'MQTT Connected' : 'MQTT ไม่ได้เชื่อมต่อ';
  }
  function startLive() {
    try {
      const es = new EventSource('/api/stream');
      es.addEventListener('msg', (e) => { const m = JSON.parse(e.data); lastSince = Math.max(lastSince, m.ts); deliver(m); });
      es.addEventListener('out', (e) => logMsg('out', JSON.parse(e.data)));
      es.addEventListener('alarm', () => { clearTimeout(loadAlarms.t); loadAlarms.t = setTimeout(loadAlarms, 300); });
      es.addEventListener('status', (e) => { const st = JSON.parse(e.data); for (const k in st) bstat[k] = st[k]; setPill(); if (view === 'mqtt') renderMqtt(); });
      es.addEventListener('config', (e) => { const v = JSON.parse(e.data).ver; if (v !== cfgVer && !draft && !drag && !rsz && !editing) reload(); });
    } catch {}
    setInterval(async () => {
      try {
        const r = await api('GET', '/api/last?since=' + lastSince);
        for (const k in r.status) bstat[k] = { ...(bstat[k] || {}), ...r.status[k] }; setPill();
        for (const m of r.msgs) if (m.ts > lastSince) deliver(m, false);
        lastSince = Math.max(lastSince, ...r.msgs.map((m) => m.ts));
        if (r.ver !== cfgVer && !draft && !drag && !rsz && !editing) reload();
      } catch {}
    }, 5000);
  }
  async function command(w, it, action, value) {
    if (window.V2 && typeof window.V2.guardCommand === 'function') return window.V2.guardCommand(w, it, action, value);
    const r = await api('POST', '/api/publish', { widget: w.id, item: it.id, action, value });
    return r;
  }

  // =============== วาดการ์ด ===============
  // เวลาที่ผ่านมา: วินาที → นาที → ชั่วโมง+นาที → วัน+ชั่วโมง
  const ago = (t) => {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000)); if (s < 60) return `${s} วิ.ที่แล้ว`;
    const m = Math.floor(s / 60); if (m < 60) return `${m} นาทีที่แล้ว`;
    const h = Math.floor(m / 60); if (h < 24) return `${h} ชม.${m % 60 ? ` ${m % 60} นาที` : ''}ที่แล้ว`;
    const d = Math.floor(h / 24); return `${d} วัน${h % 24 ? ` ${h % 24} ชม.` : ''}ที่แล้ว`;
  };
  // ขนาดการ์ด (px) จากจำนวนช่อง · ใช้คำนวณการย่อ/ขยายเนื้อหาในการ์ดตามขนาดการ์ด
  const cardPx = (w) => ({ W: ((DW || 1200) + 20) / 12 * w.w - 20, H: w.h * 10 });
  const czOf = (w) => { if (!(w.bw0 > 0 && w.bh0 > 0)) return 1; const c = cardPx(w); return Math.max(.2, Math.min(4, Math.min(c.W / w.bw0, c.H / w.bh0))); };
  const baseInit = (w) => { if (!(w.bw0 > 0 && w.bh0 > 0)) { const c = cardPx(w); w.bw0 = Math.round(c.W); w.bh0 = Math.round(c.H); } };
  const place = (w, extra = '') => { const z = czOf(w); return `style="grid-column:${w.x} / span ${w.w};grid-row:${w.y} / span ${w.h};order:${w.y * 100 + w.x};--cw:${w.w};--ch:${w.h};--ch2:${w.h + 3};${Math.abs(z - 1) > .001 ? `zoom:${z};` : ''}${extra}"`; };
  const rsH = (w) => `<div class="rs" data-rs="${w.id}" data-size="${w.w}/12 · สูง ${w.h * 10 - 20}px"></div>`;
  const siteName = (w) => (cfg.sites.find((x) => x.id === siteOfW(w)) || {}).name || '';
  const groupName = (w) => (cfg.groups.find((g) => g.id === w.group) || {}).name || '';
  const PEN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  const editB = (w) => `<button class="vc-edit wedit" data-edit="${w.id}" title="แก้ไขการ์ด">${PEN}</button>`;
  const ICO = {
    val: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>',
    sw: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/><path d="M12 2v10"/></svg>',
    map: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h10M4 18h7"/></svg>',
    chart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M6 15l4-5 4 3 5-7"/></svg>',
    btn: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></svg>',
    inp: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>'
  };
  const lv = (w, it) => live[w.id + ':' + it.id];
  // ===== ชิ้นส่วนในการ์ด: ย้ายตำแหน่ง (dx,dy) และปรับขนาดตัวอักษรได้ทุกชิ้น (เก็บใน w.st) =====
  // หาข้อความที่ตรงกับค่า (เทียบแบบข้อความก่อน แล้วค่อยเทียบแบบตัวเลข เช่น "1" = 1 = 1.0)
  const WTS = { '': 'ปกติ', '300': 'บาง', '700': 'หนา' };
  const wsel = (k, v) => `<select data-k="${k}" title="ความหนาตัวอักษร">${Object.entries(WTS).map(([a, b]) => `<option value="${a}" ${String(v || '') === a ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
  function matchRule(it, v) {
    const sv = typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
    return (it.rules || []).find((r) => String(r.v).trim() === sv) || (isFinite(+sv) && sv !== '' ? (it.rules || []).find((r) => String(r.v).trim() !== '' && +r.v === +sv) : null) || null;
  }
  const ELDEF = { map: 26, title: 18, val: 40, sws: 32, cur: 30, ctl: 15, rng: 11.5, btn: 16, chip: 12, foot: 12, send: 14, inrow: 17 };
  const stOf = (w, key) => ((w.st || {})[key] || {});
  // ชิ้นที่ความสูงต้องไปตั้งที่ตัวข้างใน (ปุ่ม / ปุ่ม ON-OFF คู่ / ช่องป้อนค่า / ปุ่มส่งค่า)
  const INNER = { btn: '.ubtn', ctl: '.swb', inrow: '.inp', send: '.send', cv: '.cvbox' };
  const partOf = (key) => key.split(':')[1] || key;
  const dimCls = (key, st) => (st.bw ? ' szw' : '') + (st.bh && INNER[partOf(key)] ? ' szh' : '');
  const dimCss = (key, st) => (st.bw ? `width:${st.bw}px;max-width:none;` : '') + (st.bh ? (INNER[partOf(key)] ? `--bh:${st.bh}px;` : `height:${st.bh}px;`) : '');
  function el(w, key, html, defSize, cls = '', extra = '', tag = 'div') {
    const st = stOf(w, key), size = st.size || defSize, mv = st.dx || st.dy ? `transform:translate(${st.dx | 0}px,${st.dy | 0}px);` : '';
    return `<${tag} class="${cls} wel${dimCls(key, st)}" data-el="${key}" data-def="${defSize || ''}" style="${size ? `font-size:${size}px;` : ''}${mv}${dimCss(key, st)}${extra}">${html}</${tag}>`;
  }
  const box = (w, it, html) => el(w, it.id + ':box', html, 0, 'vc-main');   // กรอบย่อยในการ์ด (ย่อ/ขยาย/ย้ายได้)
  function mk(w, it) {
    const l = it.lab || {}; if (!String(l.t || '').trim()) return '';
    return el(w, it.id + ':lab', `${ICO[it.t]}${esc(l.t)}`, +l.size || 14, 'vc-mk', `color:${esc(l.color || '#fff')};font-weight:${l.bold ? 600 : 400}`);
  }
  function itemHTML(w, it) {
    if (extItemTypes[it.t] && typeof extItemTypes[it.t].render === 'function') {
      return extItemTypes[it.t].render(w, it, { el, box, mk, lv, fmt, esc, canCtl, live, ELDEF });
    }
    const l = lv(w, it), c = canCtl(w), k = `${w.id}-${it.id}`;
    if (it.t === 'txt') return el(w, it.id + ':txt', esc(it.content), +it.size || 14, 'itxt', `font-weight:${it.bold ? 600 : 400};color:${esc(it.color)};text-align:${it.align}`);
    const unit = (u) => u ? el(w, it.id + ':unit', esc(u), 0, 'uel', '', 'span') : '';
    if (it.t === 'chart') return box(w, it, `${mk(w, it)}${el(w, it.id + ':cv', `<div class="cvbox" style="height:${+it.height || 180}px">${(it.lines || []).length || (it.src || []).length ? `<canvas data-chart="${w.id}:${it.id}"></canvas>` : '<div class="cvempty">ยังไม่ได้เลือกเส้นกราฟ</div>'}</div>`, 0, 'chartel')}`);
    if (it.t === 'val') return box(w, it, `${mk(w, it)}${el(w, it.id + ':val', `${l ? fmt(it.decimals, l.v) : '–'}${unit(it.unit)}`, ELDEF.val, 'vc-mv')}`);
    if (it.t === 'map') {
      const r = l ? matchRule(it, l.v) : null;
      const text = !l ? '–' : r ? r.text : String(it.defText || '{value}').split('{value}').join(typeof l.v === 'object' ? JSON.stringify(l.v) : String(l.v));
      const color = r ? r.color : (it.defColor || '#FFFFFF'), bg = r && r.bgOn ? (r.bg || '#2E9E5B') : '', fz = r ? +r.size : +it.defSize, fw = r ? r.weight : it.defWeight;
      return box(w, it, `${mk(w, it)}${el(w, it.id + ':val', `<span class="mapt ${bg ? 'pillbg' : ''}" style="color:${esc(color)};${bg ? `background:${esc(bg)};` : ''}${fz > 0 ? `font-size:${fz}px;` : ''}${fw ? `font-weight:${+fw};` : ''}">${esc(text)}</span>`, ELDEF.map, 'vc-mv mapv')}`);
    }
    if (it.t === 'btn') {
      const on = l && l.v === 'on', vars = `--bi:${esc(it.bg || '#FFFFFF')};--bit:${esc(it.fg || '#2A2440')};--ba:${esc(it.abg || '#2E9E5B')};--bat:${esc(it.afg || '#FFFFFF')}`;
      return `<div class="ibtn-wrap">${mk(w, it)}${el(w, it.id + ':btn', `<button class="ubtn ${on ? 'act' : ''}" data-ubtn="${it.id}" data-w="${w.id}" data-mode="${it.mode || 'push'}" style="${vars}" ${c ? '' : 'disabled'}>${esc(it.text || 'ปุ่ม')}</button>`, ELDEF.btn, 'btnel' + (it.full === false ? ' fit' : ''))}
        <div class="wait" id="wb-${k}">${c ? '' : '🔒 ดูอย่างเดียว'}</div></div>`;
    }
    if (it.t === 'sw') {
      const st = l ? l.v : 'unk';
      const tOn = it.onText || 'ON', tOff = it.offText || 'OFF';
      return box(w, it, `${mk(w, it)}${el(w, it.id + ':val', `<i class="lamp"></i>${st === 'on' ? esc(tOn) : st === 'off' ? esc(tOff) : '–'}`, ELDEF.sws, `vc-mv swst ${st === 'on' ? 'on' : ''}`)}
        ${el(w, it.id + ':ctl', `<div class="swb"><button data-cmd="on" data-w="${w.id}" data-i="${it.id}" class="${st === 'on' ? 'act' : ''}" ${c ? '' : 'disabled'}>${esc(tOn)}</button><button data-cmd="off" data-w="${w.id}" data-i="${it.id}" class="${st === 'off' ? 'act' : ''}" ${c ? '' : 'disabled'}>${esc(tOff)}</button></div>
        <div class="wait" id="ws-${k}">${c ? '' : '🔒 ดูอย่างเดียว'}</div>`, ELDEF.ctl, 'ctlbox')}`);
    }
    const dv = l && isFinite(+l.v) ? (+l.v).toFixed(+it.decimals || 0) : '';
    return box(w, it, `${mk(w, it)}${el(w, it.id + ':val', `${l ? fmt(it.decimals, l.v) : '–'}${unit(it.unit)}`, ELDEF.cur, 'vc-mv cur')}
      ${el(w, it.id + ':inrow', `<div class="inp"><button class="pm" data-step="-1" data-w="${w.id}" data-i="${it.id}" style="${icSty(it, 'p', 1)}">−</button><input type="number" id="in-${k}" value="${esc(dv)}" min="${esc(it.min)}" max="${esc(it.max)}" step="${esc(it.step)}" style="${icSty(it, 'n')}"><button class="pm" data-step="1" data-w="${w.id}" data-i="${it.id}" style="${icSty(it, 'p', 1)}">+</button></div>`, ELDEF.inrow, 'ctlbox')}
      ${el(w, it.id + ':send', `<button class="send" data-send="${w.id}" data-i="${it.id}" style="${icSty(it, 's')}" ${c ? '' : 'disabled title="ไม่มีสิทธิ์สั่งงาน"'}>${c ? esc(it.sendText || 'ส่งค่า') : '🔒 ดูอย่างเดียว'}</button><div class="wait" id="wi-${k}"></div>`, ELDEF.send, 'ctlbox')}
      ${el(w, it.id + ':rng', `ช่วงที่ส่งได้ ${esc(it.min)} – ${esc(it.max)} ${esc(it.unit)}`, ELDEF.rng, 'range')}`);
  }
  const chartRefs = (w) => (w.items || []).flatMap((it) => (it.t === 'chart' ? it.lines || [] : []));   // เส้นกราฟที่เลือกจาก Data Log (ค่าจากการ์ดอื่น)
  const floorplanRefs = (w) => (w.items || []).flatMap((it) => (it.t === 'floorplan' ? (it.pins || []).map((p) => p && p.refKey).filter(Boolean) : []));
  const lastT = (w) => Math.max(0, ...allItems(w).map((it) => (lv(w, it) || {}).t || 0), ...subsOf(w).map((sb) => (live[w.id + ':' + sb.it.id] || {}).t || 0), ...chartRefs(w).map((k) => (live[k] || {}).t || 0), ...floorplanRefs(w).map((k) => (live[k] || {}).t || 0));
  const isStale = (w) => w.type === 'card' && (subsOf(w).length > 0 || chartRefs(w).length > 0 || floorplanRefs(w).length > 0) && Date.now() - lastT(w) > STALE;
  // สีของรายการ "ป้อนค่า" (n = ช่องตัวเลข · s = ปุ่มส่งค่า · p = ปุ่ม − / +) · ว่าง = สีเดิม
  const hx6 = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
  const icSty = (it, g, bd) => { const c = it.icol || {}, b = c[g + 'b'], f = c[g + 'f']; return (hx6(b) ? `background:${b};${bd ? `border-color:${b};` : ''}` : '') + (hx6(f) ? `color:${f};` : ''); };
  function cardHTML(w) {
    if (w.type === 'text') {
      const t = w.text, cls = t.bg === 'white' ? 'card' : t.bg === 'grad' ? 'vcard' : '';
      return `<article class="wtext ${cls}" id="c-${w.id}" data-card="${w.id}" ${place(w, t.bg === 'grad' ? gbg(w) : '')} ${t.bg === 'grad' ? `data-grad="${w.grad || 'g1'}"` : ''}>
        <div style="font-size:${+t.size || 16}px;font-weight:${t.bold ? 600 : 400};text-align:${t.align};${t.bg === 'grad' ? '' : 'color:' + esc(t.color)};line-height:1.35;white-space:pre-wrap">${esc(t.content)}</div>${editB(w)}${rsH(w)}</article>`;
    }
    const lt = lastT(w), hasSub = subsOf(w).length > 0 || chartRefs(w).length > 0;
    const chip = !hasSub ? '' : !lt ? 'รอข้อมูล' : isStale(w) ? 'ไม่อัปเดต' : '● ออนไลน์';
    const al = alOf(w.id), alc = al.length ? (al.some((e) => !e.acked_at) ? 'alarm' : 'alarm acked') : '';
    return `<section class="vcard ${alc}" id="c-${w.id}" data-card="${w.id}" data-grad="${w.grad || 'g1'}" ${place(w, gbg(w))}>
      <div class="vc-top"><div style="min-width:0">${el(w, 'title', esc(w.name), ELDEF.title, 'vc-name')}${view === 'overview' ? `<div class="vc-sub">🏭 ${esc(siteName(w))} · ${esc(groupName(w))}</div>` : ''}</div>
        <div class="inline" style="gap:6px;flex-wrap:nowrap">${chip ? el(w, 'chip', chip, ELDEF.chip, 'chip', '', 'span') : ''}${editB(w)}</div></div>
      ${w.items.map((it) => itemHTML(w, it)).join('') || '<div class="wait">การ์ดว่าง · กด ✎ หรือ "+ เพิ่มรายการ"</div>'}
      ${!w.hideFoot ? el(w, 'foot', `<span>${lt ? ago(lt) : hasSub ? 'ยังไม่มีข้อมูล' : '&nbsp;'}</span>`, ELDEF.foot, 'vc-foot') : editing && view === 'site' ? el(w, 'foot', '<span>🙈 แถบเวลาล่าสุด (ซ่อนอยู่) · คลิกแล้วกด แสดง</span>', ELDEF.foot, 'vc-foot', 'opacity:.5;border-top-style:dashed;') : ''}${rsH(w)}
    </section>`;
  }
  function paint(id) {
    const w = W(id), el = document.getElementById('c-' + id); if (!w || !el || drag || rsz || edrag || ersz || (editing && view === 'site')) return;
    if (el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // กำลังพิมพ์ค่าอยู่ ไม่วาดทับ
    el.outerHTML = cardHTML(w);
    const nn = document.getElementById('c-' + id); czFit(nn); if (nn && nn.querySelector('canvas[data-chart]')) drawCharts(nn);
  }

  // =============== วางตำแหน่งอัตโนมัติ / กันทับกัน ===============
  // ความสูงโดยประมาณจากรายการในการ์ด (หน่วยละ 10px)
  const estH = (w) => w.type === 'text' ? 5 : 15 + (w.items || []).reduce((s, it) => s + (extItemTypes[it.t] && extItemTypes[it.t].estH ? extItemTypes[it.t].estH(it) : it.t === 'val' || it.t === 'map' ? 11 : it.t === 'chart' ? Math.ceil((+it.height || 180) / 10) + 8 : it.t === 'sw' ? 16 : it.t === 'btn' ? 7 + ((it.lab || {}).t ? 3 : 0) : it.t === 'inp' ? 22 : Math.ceil(((+it.size || 14) * 1.5 * String(it.content).split('\n').length) / 10) + 1), 0);
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  function firstFree(gid, w) {
    const others = cfg.widgets.filter((o) => o.group === gid && o !== w && o.x);
    for (let y = 1; y < 2000; y += 1) for (let x = 1; x <= 13 - w.w; x++) { const t = { x, y, w: w.w, h: w.h }; if (!others.some((o) => hit(t, o))) return { x, y }; }
    return { x: 1, y: 1 };
  }
  function resolve(gid, moved) {   // การ์ดที่ถูกทับ เลื่อนลงไปด้านล่าง
    const rest = cfg.widgets.filter((o) => o.group === gid && o !== moved).sort((a, b) => a.y - b.y || a.x - b.x);
    const placed = [moved];
    for (const o of rest) {
      let bump = true;
      while (bump) { bump = false; for (const p of placed) if (hit(o, p)) { o.y = p.y + p.h; bump = true; } }
      placed.push(o);
    }
  }
  function ensurePlaced() {
    for (const w of cfg.widgets) {
      if (!w.w) { w.w = w.type === 'text' ? 6 : 3; w.h = estH(w); }
      if (!w.x || !w.y) Object.assign(w, firstFree(w.group, w));
    }
  }


  // =============== หน้าจอ ===============
  // =============== หน้าจอ ===============
  const extViews = {};
  function registerView(name, def) { extViews[name] = def; if (view === name && ME_) render(); }
  let lastRenderedView = '';
  function render() {
    const u = ME();
    const ev = extViews[view];
    if ((['mqtt', 'settings', 'tg'].includes(view) && u.role !== 'admin') || (view === 'users' && !['admin', 'site_admin'].includes(u.role)) || (ev && ev.roles && !ev.roles.includes(u.role))) view = 'site';
    if (lastRenderedView && lastRenderedView !== view) window.dispatchEvent(new CustomEvent('v2:view-change', { detail: { from: lastRenderedView, to: view } }));
    lastRenderedView = view;
    document.querySelectorAll('.adm-users').forEach((el) => el.classList.toggle('hide', !['admin', 'site_admin'].includes(u.role)));
    document.querySelectorAll('[data-view=alarm], #b-snd').forEach((el) => el.classList.toggle('hide', !!u.guest));   // ผู้เยี่ยมชม: ดู Dashboard / Data Log อย่างเดียว
    if (view === 'log') view = 'site';   // หน้า Data Log ถูกเอาออก (ดูกราฟจากการ์ดในโหมด Monitor)
    if (u.guest && !['site'].includes(view)) view = 'site';
    if (view !== 'site' && editing) { if (origW) cfg.widgets = JSON.parse(origW); editing = false; origW = null; }
    document.querySelectorAll('.adm').forEach((el) => el.classList.toggle('hide', u.role !== 'admin'));
    if (!site || !cfg.sites.find((x) => x.id === site)) site = (cfg.sites[0] || {}).id;
    document.querySelectorAll('[data-view]').forEach((el) => el.classList.toggle('active', el.dataset.view === view));
    $('#uname').textContent = u.name; $('#urole').textContent = ROLES[u.role] || ''; $('#avatar').textContent = String(u.name || u.username || 'U').trim().slice(0, 1).toUpperCase();
    remember(); setPill();
    const be = $('#b-edit'); be.style.display = view === 'site' && canEdit(site) ? '' : 'none';
    be.classList.toggle('on', editing); be.textContent = editing ? '✓ เสร็จสิ้น (บันทึก)' : '✎ แก้ไข Dashboard'; editBar(); syncMode();
    $('#tabs').style.display = view === 'site' ? '' : 'none';
    $('#groups').style.display = view === 'site' ? '' : 'none';
    $('#ov').style.display = view === 'overview' ? '' : 'none';
    $('#pg').style.display = ['users', 'mqtt', 'scene', 'settings', 'alarm', 'tg'].includes(view) || !!extViews[view] ? '' : 'none';
    if (lgChart && view !== 'log') { lgChart.destroy(); lgChart = null; }
    $('#logp').style.display = view === 'mqtt' && u.role === 'admin' ? '' : 'none';   // ข้อความ MQTT ดิบ: แสดงเฉพาะหน้า MQTT Broker
    if (view === 'overview') { $('#title').textContent = u.role === 'admin' ? 'ภาพรวมทุกโรง' : 'ภาพรวม'; return renderOv(); }
    if (view === 'users') { $('#title').textContent = 'ผู้ใช้ & สิทธิ์'; return renderUsers(); }
    if (view === 'mqtt') { $('#title').textContent = 'MQTT Broker'; return renderMqtt(); }
    if (view === 'scene') { $('#title').textContent = 'Scene · สั่งงานอัตโนมัติ'; return renderScene(); }
    if (view === 'settings') { $('#title').textContent = 'ตั้งค่า'; return renderSettings(); }
    if (view === 'alarm') { $('#title').textContent = 'แจ้งเตือน'; return renderAlarm(); }
    if (view === 'tg') { $('#title').textContent = 'Telegram'; return renderTg(); }
    if (extViews[view]) { $('#title').textContent = extViews[view].title || ''; return extViews[view].render(); }
    renderSite();
  }
  function renderSite() {
    if (!editing) { hideTool(); hideCardTool(); }
    ensurePlaced();
    $('#main').classList.toggle('editing', editing);
    const cur = cfg.sites.find((s) => s.id === site);
    $('#title').textContent = cur ? cur.name + (cur.note ? ' · ' + cur.note : '') : 'ThaiPLC IoT Monitor';
    $('#tabs').innerHTML = mySites().map((s) => `<button class="stab ${s.id === site ? 'on' : ''}" data-site="${s.id}">🏭 ${esc(s.name)} ${s.note ? `<small>${esc(s.note)}</small>` : ''}${ME().role === 'admin' ? `<span class="te" data-sedit="${s.id}" title="แก้ไขชื่อโรง">✎</span>` : ''}</button>`).join('')
      + (ME().role === 'admin' ? '<button class="stab addt" id="b-site">+ เพิ่มโรง</button>' : '');
    const gs = cfg.groups.filter((g) => g.site === site);
    $('#groups').innerHTML = (editing && ME().role === 'admin' ? `<div class="dwbar"><span>📐 ความกว้างพื้นที่การ์ด: <b id="dw-now">${DW || '-'}</b> px (ขนาดคงที่ ซูมแล้วย่อ/ขยายตามหน้าเว็บ)</span>
      <button class="btn s" id="b-dw" title="ตั้งซูมเบราว์เซอร์ 100% แล้วกดปุ่มนี้ พื้นที่การ์ดจะกว้างพอดีจอนี้">ใช้ความกว้างจอนี้ (ตอนซูม 100%)</button></div>` : '') + gs.map((g) => {
      const ws = cfg.widgets.filter((w) => w.group === g.id);
      const maxY = ws.reduce((m, w) => Math.max(m, w.y + w.h), 1);
      return `<section class="group">
        <div class="ghead"><span class="gdot" style="background:${esc(g.color)}"></span><h2>${esc(g.name)}</h2><span class="cnt">${ws.filter((w) => w.type === 'card').length} การ์ด</span><span class="sp"></span>
          <button class="btn s gadd" data-add="${g.id}">+ เพิ่มการ์ด</button><button class="btn s gadd" data-addtext="${g.id}">+ ข้อความ</button><button class="btn s gadd" data-gedit="${g.id}">✎ แก้กลุ่ม</button></div>
        <div class="fgrid" data-grid="${g.id}" style="min-height:${editing ? (maxY + 20) * 10 : 0}px">${ws.map(cardHTML).join('')}</div>
      </section>`;
    }).join('') + (editing ? `<div style="margin-top:22px"><button class="btn s" id="b-group">+ เพิ่มกลุ่ม (พื้นที่) ในโรงนี้</button></div>` : '')
      + (!gs.length ? `<div class="empty box2">โรงนี้ยังไม่มีกลุ่ม · กด ✎ แก้ไข Dashboard แล้ว "+ เพิ่มกลุ่ม"</div>` : '');
    if (csel && editing) { const c = $('#c-' + csel.id); if (c) { c.classList.add('csel'); requestAnimationFrame(placeCardTool); } else hideCardTool(); }
    fitGrids(); drawCharts();
    if (sel && editing) { const n = selNode(); if (n) { more = more.filter((k) => nodeOf(k)); markSel(); requestAnimationFrame(placeTool); } else hideTool(); }
  }


  // =============== ย่อ/ขยายการ์ดทั้งชุดให้พอดีความกว้างจอ ===============
  // ออกแบบที่ความกว้างอ้างอิง (designW) แล้วย่อ/ขยายทั้งตาราง → ซูมเบราว์เซอร์หรือเปลี่ยนจอ สัดส่วนในการ์ดไม่เพี้ยน
  let DW = 0, dwSent = false;
  const availOf = (g) => { const p = g.parentElement, cs = getComputedStyle(p); return p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); };
  // ย่อการ์ดแล้วเนื้อหายังล้น (เช่นแถบเวลาด้านล่างโดนซ่อน) → ย่อทั้งก้อนลงอีกจนพอดีการ์ด
  function czFit(el) {
    if (!el || !el.style.zoom) return;
    for (let i = 0; i < 4; i++) {
      const ch = el.clientHeight, sh = el.scrollHeight, cw = el.clientWidth, sw = el.scrollWidth;
      const r = Math.min(sh > ch + 1 ? ch / sh : 1, sw > cw + 1 ? cw / sw : 1);
      if (r >= 1) break;
      el.style.zoom = Math.max(.15, +el.style.zoom * r);
    }
  }
  function fitGrids() {
    const grids = [...document.querySelectorAll('.fgrid')].filter((g) => g.offsetParent);
    if (!grids.length) return;
    if (window.innerWidth <= 899) { grids.forEach((g) => { g.style.zoom = ''; g.style.width = ''; g.dataset.z = 1; }); return; }
    if (!DW) DW = +cfg.designW || 0;
    if (!DW) {   // ยังไม่เคยตั้ง: ใช้ความกว้างตอนซูม 100% ของเครื่องนี้
      grids.forEach((g) => { g.style.zoom = ''; g.style.width = ''; });
      DW = Math.round(availOf(grids[0]));
      if (!dwSent && ['admin', 'site_admin'].includes(ME().role)) { dwSent = true; api('POST', '/api/designw', { w: DW }).then((r) => { cfg.designW = r.designW; }).catch(() => {}); }
    }
    // การ์ดมีขนาดคงที่ (px) ตามความกว้างมาตรฐาน → ซูมเบราว์เซอร์แล้วการ์ดย่อ/ขยายตามเหมือนส่วนอื่นของหน้า และสัดส่วนข้างในไม่เพี้ยน
    grids.forEach((g) => { g.style.width = DW + 'px'; g.style.zoom = ''; g.dataset.z = 1; });
    const pn = $('#dw-now'); if (pn) pn.textContent = DW;
    grids.forEach((g) => g.querySelectorAll(':scope > .vcard').forEach(czFit));
  }
  // ตั้งความกว้างมาตรฐาน = พื้นที่การ์ดของจอนี้ตอนนี้ (ควรกดตอนซูมเบราว์เซอร์ 100%)
  async function setDesignW() {
    const g = [...document.querySelectorAll('.fgrid')].find((x) => x.offsetParent); if (!g) return;
    const w = Math.round(availOf(g));
    try { const r = await api('POST', '/api/designw', { w }); DW = cfg.designW = r.designW; fitGrids(); toast('ตั้งความกว้างมาตรฐานเป็น ' + w + ' px แล้ว'); } catch (e) { toast(e.message, true); }
  }
  document.addEventListener('click', (e) => { if (e.target.closest('#b-dw')) setDesignW(); });
  const zOf = (g) => +(g && g.dataset.z) || 1;
  if (document.fonts) document.fonts.ready.then(() => fitGrids());
  let fitT; window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => { fitGrids(); placeTool(); placeCardTool(); }, 60); });

  // =============== หน้าภาพรวม ===============
  const cardsIn = (sids) => cfg.widgets.filter((w) => w.type === 'card' && sids.includes(siteOfW(w)));
  const swItems = (ws) => ws.flatMap((w) => w.items.filter((it) => it.t === 'sw' || (it.t === 'btn' && String(it.stateTopic || '').trim())).map((it) => ({ w, it })));
  const pointCount = (ws) => ws.reduce((n, w) => n + w.items.filter((it) => it.t !== 'txt').length, 0);
  function renderOv() {
    const sids = mySites().map((x) => x.id), pins = cardsIn(sids).filter((w) => w.pin);
    $('#ov').innerHTML = `<div class="kpis" id="ov-kpi"></div>
      <section class="sec2"><h2>สรุปรายโรง <small>กดเพื่อเข้าไปดูโรงนั้น</small></h2><div class="sites" id="ov-sites"></div></section>
      <section class="sec2"><h2>การ์ดสำคัญ (ปักหมุด) <small>ติ๊ก "📌 ปักหมุดในหน้าภาพรวม" ในฟอร์มแก้ไขการ์ด</small></h2>
        ${pins.length ? `<div class="fgrid ovpins">${pins.map(cardHTML).join('')}</div>` : '<div class="ovgrid"><div class="empty box2">ยังไม่มีการ์ดที่ปักหมุด</div></div>'}</section>
      <section class="sec2"><h2>การ์ดที่ไม่อัปเดต <small>ไม่มีข้อมูลเข้ามาเกิน ${STALE / 60000} นาที</small></h2><div id="ov-st"></div></section>`;
    renderOvLive(); fitGrids();
  }
  function renderOvLive() {
    const b = $('#ov-st'); if (!b || view !== 'overview') return;
    const sites = mySites(), ws = cardsIn(sites.map((x) => x.id)), sws = swItems(ws);
    const onN = sws.filter(({ w, it }) => (lv(w, it) || {}).v === 'on').length, st = ws.filter(isStale);
    $('#ov-kpi').innerHTML = `<div class="kpi card"><span>โรงที่ดูแล</span><b>${sites.length}</b></div><div class="kpi card"><span>จุดข้อมูล / ปุ่ม</span><b>${pointCount(ws)}</b></div>
      <div class="kpi card"><span>อุปกรณ์ที่ ON อยู่</span><b>${onN} <small style="font-size:15px;color:var(--muted)">/ ${sws.length}</small></b></div>
      <div class="kpi card"><span>การ์ดที่ไม่อัปเดต</span><b style="color:${st.length ? 'var(--bad)' : 'var(--ok)'}">${st.length}</b></div>`;
    $('#ov-sites').innerHTML = sites.map((x) => {
      const cw = cardsIn([x.id]), so = swItems(cw), sx = cw.filter(isStale), gs = cfg.groups.filter((g) => g.site === x.id);
      return `<div class="sitec card" data-goto="${x.id}" style="--sc:${sx.length ? '#D64545' : '#2E9E5B'}"><div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
        <div><h3>🏭 ${esc(x.name)}</h3><small>${esc(x.note || '')}</small></div>${sx.length ? `<span class="pill bad">ไม่อัปเดต ${sx.length}</span>` : '<span class="pill ok">ปกติ</span>'}</div>
        <div class="st"><div>กลุ่ม<b>${gs.length}</b></div><div>จุดข้อมูล<b>${pointCount(cw)}</b></div><div>ON อยู่<b>${so.filter(({ w, it }) => (lv(w, it) || {}).v === 'on').length}/${so.length}</b></div></div>
        <div class="gl">${gs.map((g) => `<span style="color:${esc(g.color)}">■</span> ${esc(g.name)}`).join(' &nbsp; ')}</div></div>`;
    }).join('');
    b.innerHTML = st.length ? `<div class="card tcard"><div class="table-wrap"><table class="t"><tr><th>โรง</th><th>กลุ่ม</th><th>การ์ด</th><th>Topic</th><th>ข้อมูลล่าสุด</th></tr>${st.map((w) => `<tr><td>${esc(siteName(w))}</td><td>${esc(groupName(w))}</td><td>${esc(w.name)}</td>
      <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12.5px">${esc([...new Set(subsOf(w).map((x) => x.topic))].join(', '))}</td><td><span class="pill bad">${lastT(w) ? ago(lastT(w)) : 'ยังไม่เคยได้รับ'}</span></td></tr>`).join('')}</table></div></div>`
      : '<div class="empty box2" style="color:var(--ok)">✓ ทุกการ์ดอัปเดตปกติ</div>';
  }
  setInterval(renderOvLive, 2000);

  // =============== หน้าผู้ใช้ & สิทธิ์ ===============
  const PERM = { admin: 'ทุกอย่าง · ทุกโรง', site_admin: 'ดู · สั่งงาน · จัดหน้า Dashboard · จัดการผู้ใช้ในโรง', operator: 'ดู · สั่งงาน', viewer: 'ดูอย่างเดียว' };
  // =============== แจ้งเตือน ===============
  let ALS = [], alTab = 'active', alData = null, alHist = { preset: 7 * 86400000 };
  let sndOn = true; try { sndOn = localStorage.getItem('v2-sound') !== '0'; } catch {}
  const alOf = (wid) => ALS.filter((e) => e.wid === wid);
  const durTxt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' วิ'; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h >= 24 ? `${Math.floor(h / 24)} วัน ${h % 24} ชม.` : h ? `${h} ชม. ${m} นาที` : `${m} นาที`; };
  async function loadAlarms() {
    try {
      const prev = new Set(ALS.map((e) => e.wid)); ALS = await api('GET', '/api/alarms/active');
      const now = new Set(ALS.map((e) => e.wid)); [...new Set([...prev, ...now])].forEach((id) => paint(id));
      alBar(); if (view === 'alarm' && alTab === 'active') renderAlarm(true);
    } catch {}
  }
  // แถบแจ้งเตือนด้านบน
  function alBar() {
    let b = $('#abar'); if (!b) { b = document.createElement('div'); b.id = 'abar'; $('#main').insertBefore(b, $('#main').firstChild); }
    const un = ALS.filter((e) => !e.acked_at), unAud = un.filter((e) => !e.muted), mutedN = ALS.filter((e) => e.muted).length, crit = unAud.some((e) => e.priority === 'critical');
    const sb = $('#b-snd'); if (sb) { sb.textContent = sndOn ? '🔊 เสียงเตือน' : '🔇 ปิดเสียง'; sb.classList.toggle('off', !sndOn); }
    if (!ALS.length) { b.className = ''; b.innerHTML = ''; return; }
    const top = unAud[0] || un[0] || ALS[0];
    b.className = `show ${unAud.length ? 'blink' : 'acked'} ${crit ? 'crit' : ''}`;
    b.innerHTML = `<span class="ab-ic">🔔</span><span class="ab-t"><span><b>แจ้งเตือน ${ALS.length} รายการ</b>${un.length ? ` · ยังไม่รับทราบ ${un.length}` : ' · รับทราบแล้วทั้งหมด'}${mutedN ? ` · 🛠 พักอยู่ ${mutedN}` : ''}</span><small>${esc(top.name)} · ${esc(top.sv)}${top.pv ? ` · ค่า ${esc(top.pv)}` : ''}</small></span>
      <span class="inline" style="gap:8px;margin-left:auto"><button class="btn s" data-algo="1">ดูทั้งหมด</button>${un.length ? '<button class="btn s ack" data-ackall="1">✅ รับทราบทั้งหมด</button>' : ''}</span>`;
  }
  // เสียงเตือน (ดังทุก 2 วินาทีจนกว่าจะรับทราบ · ปิดเสียงอัตโนมัติเมื่ออยู่ในโหมดซ่อมบำรุง)
  let actx = null;
  function beep() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const crit = ALS.some((e) => !e.acked_at && !e.muted && e.priority === 'critical');
      [0, .22].forEach((t) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = 'square'; o.frequency.value = crit ? 1180 : 880; g.gain.setValueAtTime(.0001, actx.currentTime + t); g.gain.exponentialRampToValueAtTime(.18, actx.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + t + .18); o.connect(g); g.connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + .2); });
    } catch {}
  }
  setInterval(() => { if (sndOn && ALS.some((e) => !e.acked_at && !e.muted)) beep(); }, 2000);
  setInterval(() => { if (!document.hidden) loadAlarms(); }, 30000);
  async function ackAlarm(ids) {
    try { await api('POST', '/api/alarms/ack', ids ? { id: ids } : {}); toast('รับทราบแล้ว'); loadAlarms(); } catch (e) { toast(e.message, true); }
  }
  // ---------- หน้าแจ้งเตือน ----------
  const ALMODE = { hilo: 'สูง / ต่ำ', eq: 'เท่ากับค่า', offline: 'ไม่มีข้อมูล' };
  const alItems = (editOnly) => cfg.widgets.filter((w) => w.type === 'card' && mySites().some((s) => s.id === siteOfW(w)) && (!editOnly || canEdit(siteOfW(w))))
    .flatMap((w) => (w.items || []).filter((it) => ['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'].includes(it.t)).map((it) => ({ w, it, k: w.id + ':' + it.id, label: `${siteName(w)} · ${w.name || 'การ์ด'} · ${itemName(w, it)}` })));
  const ruleTxt = (r, it) => { const u = it && it.unit ? ' ' + it.unit : ''; return r.mode === 'offline' ? `ไม่มีข้อมูลเกิน ${r.offMin} นาที` : r.mode === 'eq' ? `= ${r.eqv}${r.eqText ? ` (${r.eqText})` : ''}` : [r.low !== '' ? `< ${r.low}${u}` : '', r.high !== '' ? `> ${r.high}${u}` : ''].filter(Boolean).join(' หรือ '); };
  async function renderAlarm(quiet) {
    const adm = ME().role === 'admin', canRule = ME().role === 'admin' || ME().role === 'site_admin';
    const tabs = [['active', `กำลังแจ้งเตือน${ALS.length ? ` (${ALS.length})` : ''}`], ['rules', 'กฎแจ้งเตือน'], ['hist', 'ประวัติ']].concat(adm ? [['set', 'ตั้งค่า']] : []);
    if (!quiet || !$('#al-body')) $('#pg').innerHTML = `<div class="altabs">${tabs.map(([k, t]) => `<button class="stab ${alTab === k ? 'on' : ''}" data-altab="${k}">${t}</button>`).join('')}${canRule ? '<button class="btn primary" data-aladd="1" style="margin-left:auto">+ เพิ่มกฎแจ้งเตือน</button>' : ''}</div><div id="al-body"><div class="card">กำลังโหลด …</div></div>`;
    else document.querySelectorAll('[data-altab]').forEach((b) => { if (b.dataset.altab === 'active') b.textContent = `กำลังแจ้งเตือน${ALS.length ? ` (${ALS.length})` : ''}`; });
    const body = $('#al-body');
    try {
      if (alTab === 'active') {
        body.innerHTML = ALS.length ? `<div class="allist">${ALS.map((e) => `<div class="card alcard ${e.acked_at ? 'acked' : 'un'} ${e.priority === 'critical' ? 'crit' : ''}" data-alcard="${e.id}" data-alrule="${esc(e.rule)}" data-alsite="${esc(e.site)}">
          <div class="alc-l"><div class="small">${e.acked_at ? `✔ รับทราบแล้วโดย ${esc(e.acked_by)} · ${fdt(e.acked_at)}` : e.priority === 'critical' ? '🔴 วิกฤต · ยังไม่รับทราบ' : '🚨 ยังไม่รับทราบ'}${e.escalated ? ' · ⏰ ค้างนานเกินกำหนด' : ''}</div>
          <div class="alc-n">${esc(e.name)}</div><div class="alc-v">${e.kind === 'offline' ? '📴 ' + esc(e.sv) : `ค่า <b>${esc(e.pv || '-')}</b> · เงื่อนไข ${esc(e.sv)}`}</div>
          <div class="small muted">🏭 ${esc((cfg.sites.find((s) => s.id === e.site) || {}).name || '')} · เริ่ม ${fdt(e.started, true)} · นาน ${durTxt(Date.now() - e.started)}${e.send_count ? ` · ส่ง Telegram ${e.send_count} ครั้ง` : ''}</div></div>
          ${e.acked_at ? '' : `<button class="btn ack" data-ack="${e.id}">✅ รับทราบ</button>`}</div>`).join('')}</div>` : '<div class="card empty2"><h3>✅ ไม่มีแจ้งเตือนค้างอยู่</h3><p>ทุกอย่างปกติ</p></div>';
        window.dispatchEvent(new CustomEvent('v2:alarms-rendered', { detail: { tab: 'active', active: ALS, quiet: !!quiet } }));
        return;
      }
      if (alTab === 'rules') {
        alData = await api('GET', '/api/alarms'); if (view !== 'alarm' || alTab !== 'rules') return;
        const items = alItems(false), act = new Set(ALS.map((e) => e.rule));
        body.innerHTML = `<div class="card tcard"><div class="table-wrap"><table class="t"><tr><th>รายการ</th><th>เงื่อนไข</th><th>ค่าปัจจุบัน</th><th>หน่วง / Deadband</th><th>แจ้งซ้ำเมื่อค้าง</th><th>ระดับ</th><th>Telegram</th><th>สถานะ</th><th></th></tr>${alData.rules.map((r) => {
          const x = items.find((y) => y.k === r.wid + ':' + r.iid), lv = alData.live[r.id];
          return `<tr class="${act.has(r.id) ? 'alrow' : ''}" data-alrrow="${esc(r.id)}" data-alrsite="${esc(r.site || '')}"><td><b>${esc(r.name || (x ? x.w.name + ' · ' + itemName(x.w, x.it) : '(รายการถูกลบ)'))}</b><div class="small muted">${esc(x ? x.label : '')}</div></td>
            <td><span class="pill off">${ALMODE[r.mode]}</span> ${esc(ruleTxt(r, x && x.it))}</td><td>${lv && lv.v !== null && lv.v !== undefined ? `<b>${esc(typeof lv.v === 'number' ? fmt(x ? x.it.decimals : 2, lv.v) : lv.v)}</b> ${esc(x && x.it.unit || '')}` : '–'}</td>
            <td>${r.mode === 'offline' ? '–' : `${r.delaySec ? r.delaySec + ' วิ' : 'ทันที'}${r.mode === 'hilo' && r.hyst ? ` · ±${r.hyst}` : ''}`}</td><td>${r.longMin ? r.longMin + ' นาที' : '–'}</td>
            <td>${r.priority === 'critical' ? '<span class="pill bad">วิกฤต</span>' : 'ปกติ'}</td><td>${r.telegram ? (r.tplOn ? '✔ <span class="small muted" title="ตั้งข้อความเอง">📝</span>' : '✔') : '–'}</td>
            <td>${r.enabled === false ? '<span class="pill off">ปิดอยู่</span>' : act.has(r.id) ? '<span class="pill bad">ALARM</span>' : '<span class="pill ok">ปกติ</span>'}</td>
            <td>${canEdit(r.site) ? `<button class="btn s" data-aledit="${r.id}">แก้ไข</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">ยังไม่มีกฎแจ้งเตือน · กด "+ เพิ่มกฎแจ้งเตือน"</td></tr>'}</table></div></div>`;
        window.dispatchEvent(new CustomEvent('v2:alarms-rendered', { detail: { tab: 'rules', data: alData, active: ALS, quiet: !!quiet } }));
        return;
      }
      if (alTab === 'hist') {
        const to = Date.now(), from = to - alHist.preset, q = `from=${from}&to=${to}`;
        const h = await api('GET', '/api/alarms/history?' + q); if (view !== 'alarm' || alTab !== 'hist') return;
        body.innerHTML = `<div class="card"><div class="lghead"><span class="lgpre">${[[86400000, '24 ชม.'], [7 * 86400000, '7 วัน'], [30 * 86400000, '30 วัน'], [90 * 86400000, '90 วัน']].map(([v, t]) => `<button class="btn s ${alHist.preset === v ? 'primary' : ''}" data-alh="${v}">${t}</button>`).join('')}</span><span class="small muted">${h.length.toLocaleString()} ครั้ง</span><a class="btn s primary" style="margin-left:auto" href="/api/alarms/export?${q}">⬇ Export Excel (CSV)</a></div>
          <div class="table-wrap" style="max-height:600px;overflow:auto"><table class="t"><tr><th>เริ่ม</th><th>กลับปกติ</th><th>ระยะเวลา</th><th>รายการ</th><th>เงื่อนไข</th><th>ค่า</th><th>ระดับ</th><th>รับทราบ</th></tr>${h.map((e) => `<tr><td>${fdt(e.started, true)}</td><td>${e.ended ? fdt(e.ended, true) : '<span class="pill bad">ยังค้างอยู่</span>'}</td><td>${durTxt((e.ended || Date.now()) - e.started)}</td><td>${esc(e.name)}</td><td>${esc(e.sv)}</td><td>${esc(e.pv)}</td><td>${e.priority === 'critical' ? '<span class="pill bad">วิกฤต</span>' : 'ปกติ'}</td><td>${e.acked_by ? `${esc(e.acked_by)}<div class="small muted">${fdt(e.acked_at)}</div>` : '–'}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">ไม่มีประวัติในช่วงนี้</td></tr>'}</table></div></div>`;
        return;
      }
      if (alTab === 'set') {
        alData = await api('GET', '/api/alarms'); const s = alData.settings;
        body.innerHTML = `<div class="card setc"><h3>🔔 ตั้งค่าการแจ้งเตือน</h3>
          <label class="f">ส่ง Telegram ซ้ำทุก (นาที) ถ้ายังไม่มีคนรับทราบ<span class="hq" data-hq>?</span><input type="number" id="as-rep" min="0" max="1440" value="${esc(s.repeatMin)}"><span class="hbox">0 = ส่งครั้งเดียว · เช่น 15 = ส่งซ้ำทุก 15 นาทีจนกว่าจะกดรับทราบ (บนเว็บ หรือปุ่มใน Telegram)</span></label>
          <label class="f chkline"><input type="checkbox" id="as-rec" ${s.notifyRecover ? 'checked' : ''}> ส่ง Telegram เมื่อกลับมาปกติ</label>
          <div class="frow"><label class="f">ช่วงเวลาเงียบ เริ่ม<span class="hq" data-hq>?</span><input type="time" id="as-qs" value="${esc(s.quietStart)}"><span class="hbox">ช่วงนี้ไม่ส่ง Telegram ยกเว้นกฎระดับ "วิกฤต" · เว้นว่าง = ไม่ใช้ · เช่น 22:00 – 06:00</span></label><label class="f">ถึง<input type="time" id="as-qe" value="${esc(s.quietEnd)}"></label></div>
          <div class="hint">เสียงเตือนในเบราว์เซอร์ เปิด/ปิดได้ที่ปุ่ม 🔊 ด้านบน (ตั้งแยกแต่ละเครื่อง)</div>
          <button class="btn primary" id="as-save" style="margin-top:12px">บันทึก</button></div>`;
      }
    } catch (e) { body.innerHTML = `<div class="card">${esc(e.message)}</div>`; }
  }
  // ฟอร์มกฎแจ้งเตือน
  let ar = null;
  async function openRule(r) {
    if (!alData) { try { alData = await api('GET', '/api/alarms'); } catch {} }
    const items = alItems(true);
    if (!items.length) return toast('ยังไม่มีรายการในการ์ดที่ตั้งแจ้งเตือนได้', true);
    ar = r ? { ...r } : { tplOn: false, tplOpen: '', tplRecover: '', mode: 'hilo', wid: items[0].w.id, iid: items[0].it.id, low: '', high: '', hyst: 0, eqv: '1', offMin: 10, delaySec: 0, longMin: 0, priority: 'normal', telegram: true, enabled: true, name: '', msg: '' };
    drawRule(); $('#mask').classList.add('show');
  }
  function drawRule() {
    const items = alItems(true), x = items.find((y) => y.k === ar.wid + ':' + ar.iid) || items[0]; ar.wid = x.w.id; ar.iid = x.it.id;
    const it = x.it, u = it.unit || '', lv = lv0(x.w, it);
    // ตัวเลือกค่าสำหรับ "เท่ากับ"
    const eqOpts = it.t === 'map' ? (it.rules || []).map((r) => [r.v, r.text]) : ['sw', 'btn'].includes(it.t) ? [['1', 'ON / ทำงาน'], ['0', 'OFF / ไม่ทำงาน']] : null;
    const i2 = (k, label, ph = '', type = 'number', extra = '') => `<label class="f">${label}${hq('al_' + k)}<input data-ar="${k}" type="${type}" value="${esc(ar[k] ?? '')}" placeholder="${esc(ph)}" ${extra}>${HELP['al_' + k] ? `<span class="hbox">${HELP['al_' + k]}</span>` : ''}</label>`;
    $('#modal').innerHTML = `<h3>${ar.id ? 'แก้ไขกฎแจ้งเตือน' : 'เพิ่มกฎแจ้งเตือน'}</h3>
      <label class="f">รายการที่จะเฝ้าดู${hq('al_item')}<select data-ar="item">${items.map((y) => `<option value="${y.k}" ${y.k === x.k ? 'selected' : ''}>${esc(y.label)}</option>`).join('')}</select><span class="hbox">${HELP.al_item}</span></label>
      <div class="small muted" style="margin-top:6px">ค่าปัจจุบัน: <b style="color:var(--text)">${lv === null ? 'ยังไม่มีข้อมูล' : esc(lv)} ${esc(u)}</b></div>
      ${i2('name', 'ชื่อแจ้งเตือน (ไม่บังคับ)', `เช่น ${x.w.name} ${itemName(x.w, it)} สูงเกิน`, 'text')}
      <label class="f">เงื่อนไข${hq('al_mode')} ${seg0('mode', ar.mode, Object.entries(ALMODE))}<span class="hbox">${HELP.al_mode}</span></label>
      ${ar.mode === 'hilo' ? `<div class="frow" style="grid-template-columns:1fr 1fr 1fr">${i2('low', `แจ้งเมื่อต่ำกว่า ${u}`, 'เว้นว่าง = ไม่ใช้', 'number', 'step="any"')}${i2('high', `แจ้งเมื่อสูงกว่า ${u}`, 'เว้นว่าง = ไม่ใช้', 'number', 'step="any"')}${i2('hyst', `Deadband ${u}`, '0', 'number', 'step="any" min="0"')}</div>` : ''}
      ${ar.mode === 'eq' ? (eqOpts ? `<label class="f">แจ้งเมื่อค่าเป็น<select data-ar="eqv">${eqOpts.map(([v, t]) => `<option value="${esc(v)}" ${String(ar.eqv) === String(v) ? 'selected' : ''}>${esc(v)} = ${esc(t)}</option>`).join('')}</select></label>` : i2('eqv', 'แจ้งเมื่อค่าเท่ากับ', 'เช่น 1 หรือ FAULT', 'text')) : ''}
      ${ar.mode === 'offline' ? i2('offMin', 'แจ้งเมื่อไม่มีข้อมูลเข้ามาเกิน (นาที)', '10', 'number', 'min="1"') : ''}
      <div class="frow">${ar.mode === 'offline' ? '' : i2('delaySec', 'หน่วงเวลา (วินาที)', '0 = แจ้งทันที', 'number', 'min="0"')}${i2('longMin', 'แจ้งอีกครั้งเมื่อค้างนานเกิน (นาที)', '0 = ไม่แจ้งซ้ำ', 'number', 'min="0"')}</div>
      ${i2('msg', 'ข้อความเพิ่มเติม (ไม่บังคับ)', 'เช่น ให้ช่างไปตรวจปั๊มหน้างาน', 'text')}
      <div class="frow"><label class="f">ระดับ<select data-ar="priority"><option value="normal">ปกติ</option><option value="critical" ${ar.priority === 'critical' ? 'selected' : ''}>วิกฤต (ส่งแม้อยู่ในช่วงเวลาเงียบ · เสียงแหลมกว่า)</option></select></label>
        <div class="alchk"><label class="chkline"><input type="checkbox" data-ar="telegram" ${ar.telegram !== false ? 'checked' : ''}> ส่ง Telegram</label><label class="chkline"><input type="checkbox" data-ar="enabled" ${ar.enabled !== false ? 'checked' : ''}> เปิดใช้กฎนี้</label></div></div>
      <div class="scbox"><label class="f">📝 ข้อความ Telegram ของกฎนี้${hq('al_tpl')} ${seg0('tplOn', ar.tplOn ? '1' : '', [['', 'ใช้ข้อความมาตรฐาน'], ['1', 'ตั้งข้อความเอง']])}<span class="hbox">${HELP.al_tpl}</span></label>
        ${ar.tplOn ? `<div class="tvars mini">${TVARS.map(([k, d]) => `<button type="button" class="tvar" data-artv="${k}" title="${esc(d)}"><code>{${k}}</code><span>${esc(d.split(' (')[0])}</span></button>`).join('')}</div>
        <div class="tplgrid"><label class="f">ตอนเกิดแจ้งเตือน<textarea data-ar="tplOpen" id="ar-tpo" rows="7">${esc(ar.tplOpen)}</textarea></label><div><div class="small muted" style="margin:10px 0 6px">ตัวอย่าง</div><div class="tgprev" id="ar-pvo">${tplPreview(ar.tplOpen, false, arOver())}</div></div>
          <label class="f">ตอนกลับมาปกติ<textarea data-ar="tplRecover" id="ar-tpr" rows="6">${esc(ar.tplRecover)}</textarea></label><div><div class="small muted" style="margin:10px 0 6px">ตัวอย่าง</div><div class="tgprev" id="ar-pvr">${tplPreview(ar.tplRecover, true, arOver())}</div></div></div>` : ''}</div>
      <div class="foot"><span>${ar.id ? '<button class="btn danger" id="ar-del">ลบกฎ</button>' : ''}</span><span class="inline" style="gap:8px"><button class="btn" id="ar-cancel">ยกเลิก</button><button class="btn primary" id="ar-save">บันทึก</button></span></div>`;
  }
  // ค่าจริงของรายการที่เลือก (ใช้แสดงตัวอย่างข้อความ)
  function arOver() {
    const x = alItems(true).find((y) => y.k === ar.wid + ':' + ar.iid); if (!x) return {};
    const g = cfg.groups.find((gg) => gg.id === x.w.group) || {}, nm = ar.name || `${x.w.name || 'การ์ด'} · ${itemName(x.w, x.it)}`, u = x.it.unit || '';
    const sv = ar.mode === 'offline' ? `ไม่มีข้อมูลเกิน ${ar.offMin || 10} นาที` : ar.mode === 'eq' ? `= ${ar.eqv}` : [ar.low !== '' && ar.low != null ? `ต่ำกว่า ${ar.low} ${u}` : '', ar.high !== '' && ar.high != null ? `สูงกว่า ${ar.high} ${u}` : ''].filter(Boolean).join(' หรือ ');
    const lv = lv0(x.w, x.it);
    return { site: siteName(x.w), group: g.name || '', card: x.w.name || '', item: itemName(x.w, x.it), name: nm, unit: u, sv, msg: ar.msg || '', level: ar.priority === 'critical' ? 'วิกฤต' : 'ปกติ', head: ar.priority === 'critical' ? '🔴 <b>แจ้งเตือนวิกฤต</b>' : '🚨 <b>แจ้งเตือน</b>', ...(lv !== null ? { pv: lv } : {}) };
  }
  let arFocus = 'ar-tpo';
  const seg0 = (k, val, opts) => `<div class="fseg">${opts.map(([v, t]) => `<button type="button" data-arseg="${k}" data-v="${v}" class="${String(val) === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const lv0 = (w, it) => { const l = live[w.id + ':' + it.id]; if (!l) return null; const v = l.v; return v === 'on' ? '1 (ON)' : v === 'off' ? '0 (OFF)' : typeof v === 'object' ? JSON.stringify(v) : String(v); };
  $('#modal').addEventListener('input', (e) => {
    if (!ar || !e.target.dataset.ar) return; const k = e.target.dataset.ar; if (k === 'item' || e.target.type === 'checkbox') return; ar[k] = e.target.value;
    if ($('#ar-pvo')) { $('#ar-pvo').innerHTML = tplPreview(ar.tplOpen, false, arOver()); $('#ar-pvr').innerHTML = tplPreview(ar.tplRecover, true, arOver()); }
  });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'ar-tpo' || e.target.id === 'ar-tpr') arFocus = e.target.id; });
  $('#modal').addEventListener('change', (e) => {
    if (!ar || !e.target.dataset.ar) return; const k = e.target.dataset.ar;
    if (k === 'item') { [ar.wid, ar.iid] = e.target.value.split(':'); const x = alItems(true).find((y) => y.k === e.target.value); if (x && x.it.t === 'map' && ar.mode === 'eq') ar.eqv = ((x.it.rules || [])[0] || {}).v ?? ''; return drawRule(); }
    ar[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  });
  $('#modal').addEventListener('click', async (e) => {
    if (!ar) return;
    const s = e.target.closest('[data-arseg]');
    if (s && s.dataset.arseg === 'tplOn') { ar.tplOn = !!s.dataset.v; if (ar.tplOn && !String(ar.tplOpen || '').trim()) { ar.tplOpen = (alData && alData.tplOpen) || ''; ar.tplRecover = (alData && alData.tplRecover) || ''; } return drawRule(); }
    if (s) { ar[s.dataset.arseg] = s.dataset.v; return drawRule(); }
    const tv = e.target.closest('[data-artv]'); if (tv) { const ta = $('#' + arFocus) || $('#ar-tpo'), ins = '{' + tv.dataset.artv + '}', a = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, a) + ins + ta.value.slice(ta.selectionEnd ?? a); ta.focus(); ta.selectionStart = ta.selectionEnd = a + ins.length; ta.dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (e.target.id === 'ar-cancel') { ar = null; $('#mask').classList.remove('show'); return; }
    if (e.target.id === 'ar-del') { if (!confirm('ลบกฎแจ้งเตือนนี้?')) return; try { await api('DELETE', '/api/alarms/rules/' + ar.id); ar = null; $('#mask').classList.remove('show'); toast('ลบแล้ว'); loadAlarms(); renderAlarm(); } catch (x) { toast(x.message, true); } return; }
    if (e.target.id === 'ar-save') {
      try {
        const it = (alItems(true).find((y) => y.k === ar.wid + ':' + ar.iid) || {}).it;
        if (ar.mode === 'eq' && it && (it.t === 'map' || it.t === 'sw' || it.t === 'btn')) { const sel = $('#modal [data-ar="eqv"]'); if (sel) ar.eqv = sel.value; const r0 = it.t === 'map' && (it.rules || []).find((r) => String(r.v) === String(ar.eqv)); ar.eqText = r0 ? r0.text : it.t !== 'map' ? (String(ar.eqv) === '1' ? 'ON' : 'OFF') : ''; } else ar.eqText = '';
        await api('POST', '/api/alarms/rules', ar); ar = null; $('#mask').classList.remove('show'); toast('บันทึกกฎแล้ว'); alTab = 'rules'; renderAlarm(); setTimeout(loadAlarms, 1500);
      } catch (x) { toast(x.message, true); }
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#b-snd')) { sndOn = !sndOn; try { localStorage.setItem('v2-sound', sndOn ? '1' : '0'); } catch {} if (sndOn) beep(); alBar(); return; }
    if (e.target.closest('[data-algo]')) { alTab = 'active'; view = 'alarm'; return render(); }
    if (e.target.closest('[data-ackall]')) return ackAlarm(null);
    const a = e.target.closest('[data-ack]'); if (a) return ackAlarm([+a.dataset.ack]);
    if (view !== 'alarm') return;
    const t = e.target.closest('[data-altab]'); if (t) { alTab = t.dataset.altab; return renderAlarm(); }
    if (e.target.closest('[data-aladd]')) return openRule(null);
    const ed = e.target.closest('[data-aledit]'); if (ed && alData) return openRule(alData.rules.find((r) => r.id === ed.dataset.aledit));
    const h = e.target.closest('[data-alh]'); if (h) { alHist.preset = +h.dataset.alh; return renderAlarm(); }
    if (e.target.id === 'as-save') api('POST', '/api/alarms/settings', { repeatMin: +$('#as-rep').value, notifyRecover: $('#as-rec').checked, quietStart: $('#as-qs').value, quietEnd: $('#as-qe').value }).then(() => toast('บันทึกแล้ว')).catch((x) => toast(x.message, true));
  });

  // =============== Telegram (ผู้ดูแลระบบ) ===============
  let tgD = null, tgFocus = 'tg-tpo';
  // ตัวแปรในแม่แบบข้อความ + ตัวอย่างค่า
  const TVARS = [['head', 'หัวข้อ (เปลี่ยนเองตามสถานะ: แจ้งเตือน / วิกฤต / ค้างนาน / ส่งซ้ำ)', '🚨 <b>แจ้งเตือน</b>'], ['level', 'ระดับ', 'ปกติ'], ['site', 'ชื่อโรง', 'โรงงาน 1'], ['group', 'ชื่อกลุ่ม', 'ปั๊มน้ำ โซน1'], ['card', 'ชื่อการ์ด', 'ปั๊มน้ำ'], ['item', 'ชื่อรายการในการ์ด', 'อุณหภูมิ'],
    ['name', 'ชื่อแจ้งเตือน (ตั้งในกฎ · ว่าง = การ์ด · รายการ)', 'ปั๊มน้ำ · อุณหภูมิ'], ['pv', 'ค่าปัจจุบัน (หลัง Scale)', '85.2'], ['unit', 'หน่วย', '°C'], ['sv', 'เงื่อนไขที่ตั้ง', 'สูงกว่า 80 °C'], ['msg', 'ข้อความเพิ่มเติมในกฎ', 'ให้ช่างไปตรวจปั๊มหน้างาน'],
    ['start', 'เวลาที่เริ่มเกิด', '8/12/2569 00:45:12'], ['time', 'เวลาที่ส่งข้อความ', '8/12/2569 01:00:12'], ['duration', 'ระยะเวลาที่เกิดมาแล้ว (ตอนแจ้งครั้งแรกจะว่าง)', '15 นาที'], ['count', 'ส่งครั้งที่', '2']];
  const TPL_EX = { short: ['{head} {name} = <b>{pv} {unit}</b> ({sv}) · {time}', '✅ {name} กลับปกติ ({pv} {unit}) · นาน {duration}'],
    full: ['{head}\n━━━━━━━━━━━━━━\n🏭 โรง: {site}\n📂 กลุ่ม: {group}\n📟 การ์ด: {card}\n🔹 รายการ: {item}\n📈 ค่าปัจจุบัน: <b>{pv} {unit}</b>\n⚠️ เงื่อนไข: {sv}\n🔺 ระดับ: {level}\n💬 หมายเหตุ: {msg}\n🕐 เริ่มเมื่อ: {start}\n⏱ เกิดมาแล้ว: {duration}\n📨 ส่งครั้งที่: {count}', '✅ <b>กลับมาปกติ</b>\n━━━━━━━━━━━━━━\n🏭 {site} · {group}\n📟 {card} · {item}\n📈 ค่าล่าสุด: <b>{pv} {unit}</b>\n🕐 เริ่ม: {start}\n✅ ปกติเมื่อ: {time}\n⏱ รวม: {duration}'] };
  function tplPreview(tpl, recover, over) {
    const m = Object.fromEntries(TVARS.map(([k, , v]) => [k, v])); if (!recover) m.duration = ''; else m.pv = '72.4'; if (over) Object.assign(m, over);
    const e = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const t = String(tpl || '').split('\n').filter((line) => { const vs = [...line.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).filter((k) => k in m); return !vs.length || vs.some((k) => String(m[k]).trim() !== ''); }).join('\n')
      .replace(/\{(\w+)\}/g, (x, k) => (k in m ? (k === 'head' ? m[k] : e(m[k])) : x));
    return t.replace(/<(?!\/?(b|i|u|s|code)>)/g, '&lt;').replace(/\n/g, '<br>');
  }
  document.addEventListener('input', (e) => { if (view !== 'tg') return; if (e.target.id === 'tg-tpo') $('#tg-pvo').innerHTML = tplPreview(e.target.value); if (e.target.id === 'tg-tpr') $('#tg-pvr').innerHTML = tplPreview(e.target.value, true); });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'tg-tpo' || e.target.id === 'tg-tpr') tgFocus = e.target.id; });
  async function renderTg() {
    $('#pg').innerHTML = '<div class="card">กำลังโหลด …</div>';
    try { tgD = await api('GET', '/api/telegram'); } catch (e) { $('#pg').innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
    drawTg();
  }
  function drawTg() {
    const d = tgD, sites = cfg.sites;
    $('#pg').innerHTML = `<div class="card setc" style="max-width:none"><h3>🤖 บอท Telegram</h3>
      <div class="frow" style="grid-template-columns:1fr"><label class="f">Bot Token${hq('tg_token')}<input id="tg-token" type="password" placeholder="${d.hasToken ? 'ตั้งไว้แล้ว ' + esc(d.tokenHint) + ' · เว้นว่าง = ใช้ตัวเดิม' : 'เช่น 123456789:AAH...'}" autocomplete="off"><span class="hbox">${HELP.tg_token}</span></label>
</div>
      <div class="small muted" style="margin-top:6px">ลิงก์ "📊 เปิด Dashboard" ในข้อความ ตั้งได้ที่เมนู ตั้งค่า → ทั่วไป</div>
      <div class="inline" style="gap:18px;margin-top:10px;flex-wrap:wrap"><label class="chkline"><input type="checkbox" id="tg-en" ${d.enabled ? 'checked' : ''}> เปิดส่งแจ้งเตือนเข้า Telegram</label><label class="chkline"><input type="checkbox" id="tg-ack" ${d.ackButton ? 'checked' : ''}> มีปุ่ม "✅ รับทราบ" ในข้อความ</label>${d.hasToken ? '<label class="chkline"><input type="checkbox" id="tg-clr"> ลบ Token</label>' : ''}</div></div>
      <div class="card" style="margin-top:16px"><div class="lghead"><h3 style="margin:0">👥 ผู้รับแจ้งเตือน</h3><button class="btn s" id="tg-addr" style="margin-left:auto">+ เพิ่มผู้รับ</button></div>
      <div class="table-wrap"><table class="t"><tr><th>ชื่อ</th><th>Chat ID</th><th>รับแจ้งเตือน</th><th>โรง</th><th>เปิด</th><th></th></tr>${d.recipients.map((r, i) => `<tr>
        <td><input class="tin" data-tr="${i}.name" value="${esc(r.name)}" placeholder="เช่น กลุ่มช่าง"></td><td><input class="tin" data-tr="${i}.chat_id" value="${esc(r.chat_id)}" placeholder="-100123..."></td>
        <td><select class="tin" data-tr="${i}.level"><option value="all">ทุกระดับ</option><option value="critical" ${r.level === 'critical' ? 'selected' : ''}>เฉพาะวิกฤต</option></select></td>
        <td><div class="tsites">${sites.map((s) => `<label class="chkline"><input type="checkbox" data-trs="${i}" value="${s.id}" ${!r.sites.length || r.sites.includes(s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></td>
        <td><input type="checkbox" data-tr="${i}.enabled" ${r.enabled !== false ? 'checked' : ''}></td>
        <td style="white-space:nowrap"><button class="btn s" data-tgtest="${i}">ส่งทดสอบ</button> <button class="btn s danger" data-tgdel="${i}">ลบ</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">ยังไม่มีผู้รับ · กด "+ เพิ่มผู้รับ" หรือเลือกจากแชทที่ทักบอทด้านล่าง</td></tr>'}</table></div>
      <h4 style="margin:18px 0 6px">💬 แชทที่ทักบอทล่าสุด${hq('tg_seen')}<span class="hbox">${HELP.tg_seen}</span></h4>
      ${d.seen.length ? `<div class="tseen">${d.seen.map((c) => `<div class="tsc"><b>${esc(c.title || '(ไม่มีชื่อ)')}</b><small>${esc(c.type || '')} · ${esc(c.chat_id)}</small>${d.recipients.some((r) => r.chat_id === c.chat_id) ? '<span class="pill ok">เพิ่มแล้ว</span>' : `<button class="btn s" data-tgadd="${esc(c.chat_id)}" data-tgname="${esc(c.title)}">+ เพิ่มเป็นผู้รับ</button>`}</div>`).join('')}</div>` : `<div class="hint">${d.hasToken ? 'ยังไม่มี · ให้ทักบอท (พิมพ์อะไรก็ได้) หรือเพิ่มบอทเข้ากลุ่ม แล้วกดรีเฟรชหน้านี้' : 'ใส่ Bot Token แล้วกดบันทึกก่อน'}</div>`}
      </div>
      <div style="margin-top:16px"><button class="btn primary" id="tg-save">บันทึกการตั้งค่า Telegram</button></div>`;
  }
  const tgCollect = () => { if ($('#tg-tpo')) { tgD.tplOpen = $('#tg-tpo').value; tgD.tplRecover = $('#tg-tpr').value; } document.querySelectorAll('[data-tr]').forEach((x) => { const [i, k] = x.dataset.tr.split('.'); tgD.recipients[+i][k] = x.type === 'checkbox' ? x.checked : x.value; });
    tgD.recipients.forEach((r, i) => { const cs = [...document.querySelectorAll(`[data-trs="${i}"]`)]; const on = cs.filter((c) => c.checked).map((c) => c.value); r.sites = on.length === cs.length ? [] : on; }); };
  document.addEventListener('click', async (e) => {
    if (view !== 'tg' || !tgD) return;
    const tv = e.target.closest('[data-tv]'); if (tv) { const ta = $('#' + tgFocus) || $('#tg-tpo'), ins = '{' + tv.dataset.tv + '}', a = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, a) + ins + ta.value.slice(ta.selectionEnd ?? a); ta.focus(); ta.selectionStart = ta.selectionEnd = a + ins.length; ta.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const ex = e.target.closest('[data-tgex]'); if (ex) { const [o, r] = ex.dataset.tgex === 'def' ? [tgD.defOpen, tgD.defRecover] : TPL_EX[ex.dataset.tgex]; $('#tg-tpo').value = o; $('#tg-tpr').value = r; $('#tg-tpo').dispatchEvent(new Event('input', { bubbles: true })); $('#tg-tpr').dispatchEvent(new Event('input', { bubbles: true })); return; }
    const sp = e.target.closest('[data-tgsamp]'); if (sp) { tgCollect(); const r = tgD.recipients.find((x) => x.chat_id && x.enabled !== false); if (!r) return toast('เพิ่มผู้รับก่อน', true); const rec = sp.dataset.tgsamp === 'recover'; try { await api('POST', '/api/telegram/test', { chat_id: r.chat_id, sample: sp.dataset.tgsamp, tpl: rec ? tgD.tplRecover : tgD.tplOpen }); toast(`ส่งตัวอย่างไปที่ ${r.name || r.chat_id} แล้ว`); } catch (x) { toast(x.message, true); } return; }
    if (e.target.id === 'tg-addr') { tgCollect(); tgD.recipients.push({ chat_id: '', name: '', level: 'all', sites: [], enabled: true }); return drawTg(); }
    const ad = e.target.closest('[data-tgadd]'); if (ad) { tgCollect(); tgD.recipients.push({ chat_id: ad.dataset.tgadd, name: ad.dataset.tgname, level: 'all', sites: [], enabled: true }); return drawTg(); }
    const dl = e.target.closest('[data-tgdel]'); if (dl) { tgCollect(); tgD.recipients.splice(+dl.dataset.tgdel, 1); return drawTg(); }
    const ts = e.target.closest('[data-tgtest]'); if (ts) { tgCollect(); const r = tgD.recipients[+ts.dataset.tgtest]; try { await api('POST', '/api/telegram/test', { chat_id: r.chat_id }); toast('ส่งทดสอบแล้ว ดูใน Telegram'); } catch (x) { toast(x.message, true); } return; }
    if (e.target.id === 'tg-save') {
      tgCollect();
      try { await api('POST', '/api/telegram', { tplOpen: tgD.tplOpen, tplRecover: tgD.tplRecover, token: $('#tg-token').value, clearToken: $('#tg-clr') && $('#tg-clr').checked, enabled: $('#tg-en').checked, ackButton: $('#tg-ack').checked, publicUrl: tgD.publicUrl, recipients: tgD.recipients }); toast('บันทึกแล้ว'); renderTg(); } catch (x) { toast(x.message, true); }
    }
  });

  // =============== ตั้งค่า (แบบเดียวกับตัวเก่า) ===============
  const TDEF = { a: '#1E88E5', b: '#3949AB', angle: 120, bg: 'clear', bgColor: '#FFFFFF' };
  function applyTheme(t) {
    t = { ...TDEF, ...(t || {}) }; const r = document.documentElement.style;
    r.setProperty('--g-a', t.a); r.setProperty('--g-b', t.b); r.setProperty('--g-angle', (t.angle ?? 120) + 'deg');
    document.documentElement.dataset.bg = ['light', 'dark', 'solid'].includes(t.bg) ? t.bg : 'clear';
    r.setProperty('--bg-solid', t.bgColor || '#FFFFFF');
    try { localStorage.setItem('v2-theme', JSON.stringify(t)); } catch {}
  }
  try { const t0 = JSON.parse(localStorage.getItem('v2-theme') || 'null'); if (t0) applyTheme(t0); } catch {}
  const SOLID = ['#FFFFFF', '#F7F8FA', '#F1F5F9', '#EEF4FF', '#F3F0FA', '#F2F7F2', '#FBF7EF'];
  const BGS = [
    ['solid', 'สีพื้นเรียบ (เลือกสีเอง)', '<div class="thumb" style="background:var(--solid-prev,#fff);border:1px solid #E3E6EC;display:flex;align-items:center;justify-content:center"><div style="width:60%;height:55%;border-radius:10px;background:#fff;border:1px solid #E3E6EC;box-shadow:0 2px 8px rgba(30,40,60,.08)"></div></div>'],
    ['clear', 'กระจกใส', '<div class="thumb" style="background:linear-gradient(160deg,#F2F5F9,#DEE5EE 48%,#EDF1F6);border:1.5px solid #fff;display:flex;align-items:center;justify-content:center"><div style="width:60%;height:55%;border-radius:10px;background:rgba(255,255,255,.6);border:1px solid #fff;box-shadow:0 4px 14px rgba(60,40,120,.12)"></div></div>'],
    ['light', 'กระจกฝ้า (แบบเดิม)', '<div class="thumb" style="background:linear-gradient(160deg,#EEF3FB,#F7F0F7);display:flex;align-items:center;justify-content:center"><div style="width:60%;height:55%;border-radius:10px;background:rgba(255,255,255,.6);border:1px solid #fff;box-shadow:0 4px 14px rgba(60,40,120,.12)"></div></div>'],
    ['dark', 'การ์ดกระจก', '<div class="thumb" style="background:linear-gradient(160deg,#F2F5F9,#DEE5EE 48%,#EDF1F6);display:flex;align-items:center;justify-content:center"><div style="width:60%;height:55%;border-radius:10px;background:rgba(255,255,255,.3);border:1.5px solid #fff;box-shadow:0 4px 14px rgba(60,70,100,.16),0 0 0 1px rgba(110,125,150,.15)"></div></div>']];
  const TPRE = [['ฟ้า-น้ำเงิน', '#1E88E5', '#3949AB'], ['ชมพู-ม่วง', '#D6336C', '#7B3FC4'], ['เขียว-ฟ้าทะเล', '#0F9D7A', '#1E7FA8'], ['ส้ม-แดง', '#E8590C', '#C2255C'], ['ม่วง-คราม', '#7B3FC4', '#2B3A8C'], ['เทาเข้ม', '#3A3F4B', '#1C1F26']];
  let ST = null, TH = null, imData = null;
  const accOpen = () => { try { return JSON.parse(localStorage.getItem('v2-set-open') || '["bg"]'); } catch { return ['bg']; } };
  const acc = (k, title, sub, body) => `<details class="card acc" data-acc="${k}" ${accOpen().includes(k) ? 'open' : ''}><summary><div><h2>${title}</h2><div class="small muted acc-sub">${sub}</div></div><span class="acc-arrow" aria-hidden="true"></span></summary><div class="acc-body stack">${body}</div></details>`;
  async function renderSettings() {
    $('#pg').innerHTML = '<div class="card">กำลังโหลด …</div>';
    try { ST = await api('GET', '/api/settings'); } catch (e) { $('#pg').innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
    TH = { ...TDEF, ...(ST.theme || {}) }; imData = null;
    $('#pg').innerHTML = `<div class="setwrap"><div class="stack" style="gap:16px;min-width:0">
      ${acc('bg', 'พื้นหลัง', 'พื้นหลังของทุกหน้า', `<div class="grid" style="--min:160px;gap:12px" id="bgs"></div>
        <div class="inline hide" id="solid-row" style="gap:14px;flex-wrap:wrap"><label class="label" style="min-width:200px">สีพื้นหลัง<input type="color" id="c-bg" class="cpick"></label><div class="inline" id="solid-presets" style="gap:8px;align-self:flex-end"></div></div>
        <div class="small muted">กดปุ่ม "บันทึกธีม" ด้านขวาเพื่อใช้กับทุกหน้า</div>`)}
      ${acc('grad', 'สีไล่ระดับ (Gradient)', 'สีหลักของระบบ', `<div class="inline" style="gap:14px;flex-wrap:wrap" id="presets"></div>
        <div class="grid" style="--min:160px;gap:16px;align-items:end"><label class="label">สีเริ่มต้น<input type="color" id="c-a" class="cpick"></label><label class="label">สีปลายทาง<input type="color" id="c-b" class="cpick"></label>
        <label class="label"><span>มุมไล่สี: <b id="ang-v"></b>°</span><input type="range" min="0" max="360" id="c-ang" style="width:100%;height:44px"></label></div>
        <div style="height:20px;border-radius:10px;background:var(--grad)"></div>`)}
      ${acc('general', 'ทั่วไป', 'ชื่อระบบ ลิงก์ และการเก็บข้อมูล', `<div class="grid" style="--min:220px;gap:16px">
          <label class="label">ชื่อระบบ (มุมซ้ายบน)<input class="input" id="g-name" value="${esc(ST.siteName)}"></label>
          <label class="label">ลิงก์ Dashboard (ใช้แนบใน Telegram)<input class="input" id="g-url" value="${esc(ST.publicUrl)}" placeholder="เช่น https://iot.thaiplciot.com"></label>
          <label class="label">เก็บ Data Log ย้อนหลัง (วัน) · 0 = ไม่ลบ<input class="input" type="number" min="0" id="g-days" value="${esc(ST.logDays)}"></label></div>
        <div class="small muted">ข้อมูล Data Log ตอนนี้ ${Number(ST.logRows || 0).toLocaleString()} แถว${ST.logFrom ? ` · ตั้งแต่ ${fdt(ST.logFrom)} ถึง ${fdt(ST.logTo)}` : ''}</div>
        <label class="check" style="justify-content:flex-start;gap:10px"><input type="checkbox" id="g-guest" ${ST.allowGuest ? 'checked' : ''}>อนุญาตให้ "เข้าดูแบบไม่ใช้รหัส" ที่หน้า Login (ดู Dashboard และ Data Log ได้อย่างเดียว)</label>
        <button class="btn primary" id="b-general" style="align-self:flex-start">บันทึก</button>`)}
      ${acc('backup', 'สำรอง / ย้ายการตั้งค่า (Export / Import)', 'Export / Import ไฟล์ตั้งค่า', `<div class="small muted">เก็บการตั้งค่าทั้งหมดเป็นไฟล์ .json ไว้สำรอง หรือนำไปใส่เครื่องอื่น · ไม่รวมข้อมูล Data Log และบัญชีผู้ใช้</div>
        <div class="grid" style="--min:300px;gap:20px;align-items:start">
          <div class="stack bkbox"><b>Export (ส่งออก)</b><label class="check" style="justify-content:flex-start"><input type="checkbox" id="ex-secrets" checked>รวม Bot Token และรหัสผ่าน MQTT ในไฟล์</label><div class="small muted">ถ้าจะส่งไฟล์ให้คนอื่น แนะนำให้เอาเครื่องหมายถูกออก</div><button class="btn primary" id="b-export" style="align-self:flex-start">ดาวน์โหลดไฟล์ตั้งค่า</button></div>
          <div class="stack bkbox"><b>Import (นำเข้า)</b><input type="file" id="im-file" accept=".json,application/json" class="input" style="padding:8px"><div id="im-info" class="small muted">เลือกไฟล์ .json ที่ได้จากปุ่มดาวน์โหลดไฟล์ตั้งค่า</div><div id="im-parts" class="stack hide" style="gap:8px"></div><button class="btn primary hide" id="b-import" style="align-self:flex-start">นำเข้าการตั้งค่า</button></div>
        </div>`)}
      ${acc('account', 'บัญชีผู้ดูแล', 'เปลี่ยนชื่อผู้ใช้และรหัสผ่าน', `<div class="grid" style="--min:200px;gap:16px">
          <label class="label">รหัสผ่านปัจจุบัน<input class="input" type="password" id="pw-cur" autocomplete="current-password"></label>
          <label class="label">ชื่อผู้ใช้ใหม่ (ไม่เปลี่ยนให้เว้นว่าง)<input class="input" id="pw-user" autocomplete="username" placeholder="${esc(ME().username)}"></label>
          <label class="label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว · ไม่เปลี่ยนให้เว้นว่าง)<input class="input" type="password" id="pw-new" autocomplete="new-password"></label></div>
        <button class="btn" id="b-pw" style="align-self:flex-start">บันทึกบัญชี</button>`)}
      </div>
      <aside class="stack setside"><div class="small muted">ตัวอย่างสด</div>
        <div class="pv-box"><div class="pv-top" id="pv-name">${esc(ST.siteName)}</div>
          <div style="padding:18px" class="stack"><div class="gcard gc-1" style="box-shadow:none"><div class="sub">ตัวอย่างการ์ดไล่สี</div><div class="big">1,134 ppm</div></div>
          <div class="grid" style="--min:100px;gap:10px"><div class="card pad-s" style="background:#F6F2FA;box-shadow:none"><div class="small muted">อุณหภูมิ</div><b style="font-size:20px">25.3 °C</b></div><div class="card pad-s" style="background:#F6F2FA;box-shadow:none"><div class="small muted">ความชื้น</div><b style="font-size:20px">50 %</b></div></div>
          <span class="btn primary">ปุ่มหลัก</span></div></div>
        <button class="btn primary" id="b-theme">บันทึกธีม</button><button class="btn" id="b-reset">คืนค่าเริ่มต้น</button></aside></div>`;
    document.querySelectorAll('details.acc').forEach((d) => d.addEventListener('toggle', () => { try { localStorage.setItem('v2-set-open', JSON.stringify([...document.querySelectorAll('details.acc')].filter((x) => x.open).map((x) => x.dataset.acc))); } catch {} }));
    drawTheme();
    window.dispatchEvent(new CustomEvent('v2:settings-rendered', { detail: { stack: $('#pg .setwrap > .stack'), accOpen } }));
  }
  function drawTheme() {
    applyTheme(TH);
    $('#bgs').innerHTML = BGS.map(([k, n, th]) => `<button class="tpl ${(TH.bg || 'clear') === k ? 'on' : ''}" data-bgopt="${k}">${th}<span style="font-weight:500">${n}</span></button>`).join('');
    document.documentElement.style.setProperty('--solid-prev', TH.bgColor || '#FFFFFF');
    $('#solid-row').classList.toggle('hide', TH.bg !== 'solid'); $('#c-bg').value = TH.bgColor || '#FFFFFF';
    $('#solid-presets').innerHTML = SOLID.map((c) => `<button class="swatch ${String(TH.bgColor || '#FFFFFF').toLowerCase() === c.toLowerCase() ? 'on' : ''}" data-sc="${c}" title="${c}" style="width:36px;height:36px;border-radius:10px;background:${c};border:1px solid #D5DAE3"></button>`).join('');
    $('#presets').innerHTML = TPRE.map(([n, a, b], i) => `<button class="tpreset" data-tp="${i}"><span class="swatch ${TH.a.toLowerCase() === a.toLowerCase() && TH.b.toLowerCase() === b.toLowerCase() ? 'on' : ''}" style="background:linear-gradient(120deg,${a},${b});display:block"></span>${n}</button>`).join('');
    $('#c-a').value = TH.a; $('#c-b').value = TH.b; $('#c-ang').value = TH.angle; $('#ang-v').textContent = TH.angle;
  }
  const IMPARTS = [['settings', 'ธีม · ทั่วไป · ตั้งค่าแจ้งเตือน · เก็บ Data Log', (d) => Object.values(d.settings || {}).filter((x) => x !== null).length + ' หมวด'],
    ['brokers', 'MQTT Broker', (d) => (d.brokers || []).length + ' ตัว'], ['dashboard', 'โรง · กลุ่ม · การ์ด (เพิ่ม/อัปเดตตาม ID ไม่ลบของเดิม)', (d) => `${(d.sites || []).length} โรง · ${(d.groups || []).length} กลุ่ม · ${(d.widgets || []).length} การ์ด`],
    ['alarms', 'กฎแจ้งเตือน (แทนที่ของเดิมทั้งหมด)', (d) => (d.alarm_rules || []).length + ' กฎ'], ['telegram', 'Telegram + ผู้รับ (แทนที่ของเดิม)', (d) => (d.tg_recipients || []).length + ' ผู้รับ']];
  document.addEventListener('input', (e) => {
    if (view !== 'settings' || !TH) return;
    if (e.target.id === 'c-bg') { TH.bgColor = e.target.value; drawTheme(); }
    if (e.target.id === 'c-a') { TH.a = e.target.value; applyTheme(TH); }
    if (e.target.id === 'c-b') { TH.b = e.target.value; applyTheme(TH); }
    if (e.target.id === 'c-ang') { TH.angle = +e.target.value; $('#ang-v').textContent = TH.angle; applyTheme(TH); }
    if (e.target.id === 'g-name') $('#pv-name').textContent = e.target.value;
  });
  document.addEventListener('change', async (e) => {
    if (view !== 'settings' || e.target.id !== 'im-file') return;
    imData = null; $('#im-parts').classList.add('hide'); $('#b-import').classList.add('hide');
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); if (d.app !== 'thaiplc-iot-v2') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ตั้งค่าของ ThaiPLC IoT V2');
      imData = d; $('#im-info').textContent = `ไฟล์ส่งออกเมื่อ ${fdt(new Date(d.exported).getTime())}${d.secrets ? '' : ' · ไม่มี Token / รหัสผ่าน (จะใช้ของเดิมในเครื่องนี้)'}`;
      $('#im-parts').innerHTML = IMPARTS.map(([k, n, c]) => `<label class="check" style="justify-content:flex-start"><input type="checkbox" data-part="${k}" checked><span>${n} <span class="muted">· ${c(d)}</span></span></label>`).join('');
      $('#im-parts').classList.remove('hide'); $('#b-import').classList.remove('hide');
    } catch (x) { $('#im-info').textContent = /JSON/.test(x.message) ? 'อ่านไฟล์ไม่ได้ (ไม่ใช่ไฟล์ .json)' : x.message; }
  });
  document.addEventListener('click', async (e) => {
    const q = e.target.closest('[data-hq]'); if (q && !draft) { e.preventDefault(); const b = q.parentElement.querySelector(':scope > .hbox'); if (b) { b.classList.toggle('show'); q.classList.toggle('on', b.classList.contains('show')); } return; }
    if (view !== 'settings' || !TH) return;
    const bg = e.target.closest('[data-bgopt]'); if (bg) { TH.bg = bg.dataset.bgopt; return drawTheme(); }   // (ไม่ใช้ data-bg เพราะ <html> มี data-bg อยู่แล้ว)
    const sc = e.target.closest('[data-sc]'); if (sc) { TH.bgColor = sc.dataset.sc; return drawTheme(); }
    const tp = e.target.closest('[data-tp]'); if (tp) { const p = TPRE[+tp.dataset.tp]; TH.a = p[1]; TH.b = p[2]; return drawTheme(); }
    const id = e.target.id;
    try {
      if (id === 'b-theme') { await api('POST', '/api/settings/theme', TH); cfg.theme = { ...TH }; toast('บันทึกธีมแล้ว · ใช้กับทุกหน้าและทุกเครื่อง'); }
      if (id === 'b-reset') { TH = { ...TDEF }; drawTheme(); toast('คืนค่าเริ่มต้นแล้ว · กด บันทึกธีม เพื่อใช้'); }
      if (id === 'b-general') { await api('POST', '/api/settings/general', { siteName: $('#g-name').value, publicUrl: $('#g-url').value, logDays: +$('#g-days').value, allowGuest: $('#g-guest').checked }); setBrand($('#g-name').value); toast('บันทึกแล้ว'); }
      if (id === 'b-export') location.href = '/api/backup/export?secrets=' + ($('#ex-secrets').checked ? 1 : 0);
      if (id === 'b-import' && imData) {
        const parts = {}; document.querySelectorAll('[data-part]').forEach((c) => (parts[c.dataset.part] = c.checked));
        if (!Object.values(parts).some(Boolean)) return toast('ยังไม่ได้เลือกหัวข้อที่จะนำเข้า', true);
        if (!confirm('นำเข้าการตั้งค่าจากไฟล์นี้? ค่าที่เลือกจะถูกเขียนทับ')) return;
        await api('POST', '/api/backup/import', { data: imData, parts }); toast('นำเข้าการตั้งค่าเรียบร้อย · กำลังโหลดหน้าใหม่'); setTimeout(() => location.reload(), 1200);
      }
      if (id === 'b-pw') {
        await api('POST', '/api/me/password', { current: $('#pw-cur').value, username: $('#pw-user').value.trim() || undefined, password: $('#pw-new').value || undefined });
        $('#pw-cur').value = $('#pw-new').value = ''; toast('บันทึกบัญชีแล้ว'); await reload();
      }
    } catch (x) { toast(x.message, true); }
  });
  const setBrand = (n, logoUrl) => {
    const b = document.querySelector('.brand span'); if (b && n) b.textContent = n;
    document.title = (n || 'ThaiPLC IoT') + ' · Dashboard';
    if (logoUrl !== undefined) window.dispatchEvent(new CustomEvent('v2:brand-update', { detail: { logoUrl } }));
  };
  async function renderUsers() {
    $('#pg').innerHTML = '<div class="empty">กำลังโหลด…</div>';
    try { cfg.users = await api('GET', '/api/users'); } catch (e) { $('#pg').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (view !== 'users') return;
    const me = ME();
    $('#pg').innerHTML = `<div class="pghead"><h2>ผู้ใช้${isAdmin() ? 'ทั้งหมด' : 'ในโรงของฉัน'}</h2><span class="sp"></span><button class="btn primary" id="u-add">+ เพิ่มผู้ใช้</button></div>
      <div class="card tcard"><div class="table-wrap"><table class="t"><tr><th>ชื่อ</th><th>Username</th><th>บทบาท</th><th>โรงที่เข้าได้</th><th>สิทธิ์</th><th></th></tr>${cfg.users.map((u) => `<tr>
        <td><b>${esc(u.name)}</b>${u.id === me.id ? ' <span class="pill off">ฉัน</span>' : ''}</td><td style="font-family:'JetBrains Mono',Consolas,monospace">${esc(u.username)}</td><td><span class="role">${ROLES[u.role]}</span></td>
        <td>${u.role === 'admin' ? '<span class="pill ok">ทุกโรง</span>' : u.sites.map((sid) => `<span class="pill off">🏭 ${esc((cfg.sites.find((x) => x.id === sid) || {}).name || '(โรงที่ไม่มีสิทธิ์ดู)')}</span>`).join(' ') || '<span class="pill bad">ยังไม่ได้ให้สิทธิ์</span>'}</td>
        <td style="font-size:12.5px;color:var(--muted)">${PERM[u.role]}</td>
        <td>${u.id === me.id && !isAdmin() ? '' : `<button class="btn s mini" data-uedit="${u.id}">แก้ไข</button>`}</td></tr>`).join('')}</table></div></div>
      <div class="hint">${isAdmin() ? 'ผู้ดูแลโรงจะเห็นและจัดการได้เฉพาะผู้ใช้ในโรงของตัวเอง' : 'คุณเพิ่ม/แก้ไขได้เฉพาะผู้ใช้ในโรงที่คุณดูแล'} · เปลี่ยนรหัสผ่านของตัวเองได้ที่ชื่อผู้ใช้มุมขวาบน</div>`;
  }
  function openUser(u) {
    const me = ME();
    const d = u ? JSON.parse(JSON.stringify(u)) : { name: '', username: '', role: 'operator', sites: isAdmin() ? [] : [...me.sites] };
    const roleOpts = Object.entries(ROLES).filter(([k]) => isAdmin() || k !== 'admin');
    const siteOpts = isAdmin() ? cfg.sites : cfg.sites.filter((x) => me.sites.includes(x.id));
    const draw = () => {
      $('#modal').innerHTML = `<h3>${u ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้'}</h3>
        <div class="frow"><label class="f">ชื่อที่แสดง<input id="u-name" value="${esc(d.name)}" placeholder="เช่น ช่างกะเช้า"></label><label class="f">Username (ใช้ Login)<input id="u-user" value="${esc(d.username)}" autocapitalize="none" placeholder="a-z 0-9 . _ -"></label></div>
        <label class="f">รหัสผ่าน${u ? '' : ' (อย่างน้อย 6 ตัว)'}<input id="u-pass" type="password" autocomplete="new-password" placeholder="${u ? 'เว้นว่าง = ไม่เปลี่ยน' : 'ตั้งรหัสผ่าน'}"></label>
        <label class="f">บทบาท<select id="u-role">${roleOpts.map(([k, t]) => `<option value="${k}" ${d.role === k ? 'selected' : ''}>${t} — ${PERM[k]}</option>`).join('')}</select></label>
        ${d.role === 'admin' ? '<div class="hint">ผู้ดูแลระบบเข้าได้ทุกโรงอัตโนมัติ</div>' : `<label class="f">โรงที่เข้าได้<div class="chk">${siteOpts.map((x) => `<label><input type="checkbox" data-us="${x.id}" ${d.sites.includes(x.id) ? 'checked' : ''}>🏭 ${esc(x.name)}</label>`).join('')}</div></label>`}
        <div class="foot"><span>${u && u.id !== me.id ? '<button class="btn danger" id="u-del">ลบผู้ใช้</button>' : ''}</span><span style="display:flex;gap:8px"><button class="btn" id="u-cancel">ยกเลิก</button><button class="btn primary" id="u-save">บันทึก</button></span></div>`;
      const keep = () => { d.name = $('#u-name').value; d.username = $('#u-user').value; d.sites = [...document.querySelectorAll('[data-us]')].filter((x) => x.checked).map((x) => x.dataset.us); };
      $('#u-role').onchange = (e) => { keep(); d.role = e.target.value; draw(); };
      $('#u-cancel').onclick = close;
      $('#u-save').onclick = async () => {
        keep(); const body = { id: u && u.id, name: d.name.trim(), username: d.username.trim(), role: d.role, sites: d.role === 'admin' ? [] : d.sites, password: $('#u-pass').value };
        try { $('#u-save').disabled = true; await api('POST', '/api/users', body); close(); toast('บันทึกผู้ใช้แล้ว'); renderUsers(); }
        catch (e) { $('#u-save').disabled = false; toast(e.message, true); }
      };
      if ($('#u-del')) $('#u-del').onclick = async () => { if (!confirm(`ลบผู้ใช้ "${d.name}"?`)) return; try { await api('DELETE', '/api/users/' + u.id); close(); renderUsers(); } catch (e) { toast(e.message, true); } };
    };
    draw(); $('#mask').classList.add('show');
  }

  // =============== หน้า MQTT Broker (ผู้ดูแลระบบ) ===============
  function renderMqtt() {
    $('#pg').innerHTML = `<div class="pghead"><h2>การเชื่อมต่อ MQTT</h2><span class="sp"></span><button class="btn primary" id="b-add">+ เพิ่ม Broker</button></div>
      <div class="card tcard"><div class="table-wrap"><table class="t"><tr><th>ชื่อ</th><th>Host : Port</th><th>Username</th><th>Protocol</th><th>สถานะ</th><th>Topic ที่ Subscribe</th><th>ใช้กับการ์ด</th><th></th></tr>${cfg.brokers.map((b) => { const st = bstat[b.id] || {}; return `<tr>
        <td><b>${esc(b.name)}</b></td><td style="font-family:'JetBrains Mono',Consolas,monospace">${esc(b.host)}:${esc(b.port)}</td><td>${esc(b.username || '–')}</td><td>${esc(b.protocol || 'mqtt')}</td>
        <td>${st.connected ? '<span class="pill ok">● เชื่อมต่อแล้ว</span>' : `<span class="pill bad">ไม่ได้เชื่อมต่อ</span><div class="small muted">${esc(st.error || '')}</div>`}</td>
        <td>${st.topics ?? '–'}</td>
        <td>${cfg.widgets.filter((w) => w.type === 'card' && (w.items || []).some((it) => it.t !== 'txt' && brokerOfI(w, it) === b.id)).map((w) => `<span class="pill off">${esc(w.name || 'การ์ด')}</span>`).join(' ') || '–'}</td>
        <td><button class="btn s mini" data-bedit="${b.id}">แก้ไข</button></td></tr>`; }).join('')}</table></div></div>
      <div class="hint">โปรแกรม Subscribe เฉพาะ Topic ที่การ์ดใช้อยู่ให้อัตโนมัติ · เลือก Broker ของแต่ละโรงได้ที่ปุ่ม ✎ บนแท็บโรง (โหมดแก้ไข) · ข้อความที่รับเข้าและคำสั่งที่ส่งออก ดูได้ในกล่อง "ข้อความ MQTT ล่าสุด" ด้านล่าง</div>`;
  }
  function openBroker(b) {
    const d = b ? { ...b } : { name: '', host: '', port: 1883, protocol: 'mqtt', username: '', client_id: '' };
    $('#modal').innerHTML = `<h3>${b ? 'แก้ไข Broker' : 'เพิ่ม Broker'}</h3>
      <label class="f">ชื่อ<input id="bk-name" value="${esc(d.name)}" placeholder="เช่น Mosquitto หลัก"></label>
      <div class="frow" style="grid-template-columns:2fr 1fr 1fr"><label class="f">Host / Domain<input id="bk-host" value="${esc(d.host)}" placeholder="เช่น 127.0.0.1"></label>
        <label class="f">Port<input id="bk-port" type="number" value="${esc(d.port)}"></label>
        <label class="f">Protocol<select id="bk-proto">${['mqtt', 'mqtts', 'ws', 'wss'].map((p) => `<option ${d.protocol === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div>
      <div class="frow"><label class="f">Username<input id="bk-user" value="${esc(d.username || '')}" autocomplete="off"></label>
        <label class="f">Password<input id="bk-pass" type="password" autocomplete="new-password" placeholder="${b && b.hasPassword ? 'ตั้งไว้แล้ว · เว้นว่าง = ไม่เปลี่ยน' : 'ถ้าไม่มีให้เว้นว่าง'}"></label></div>
      ${b && b.hasPassword ? '<label class="f chkline"><input type="checkbox" id="bk-clear"> ลบรหัสผ่านที่ตั้งไว้</label>' : ''}
      <label class="f">Client ID (ไม่บังคับ)<input id="bk-cid" value="${esc(d.client_id || '')}" placeholder="เว้นว่าง = สุ่มให้อัตโนมัติ"></label>
      <div id="bk-test"></div>
      <div class="foot"><span class="inline" style="gap:8px">${b ? '<button class="btn danger" id="bk-del">ลบ</button>' : ''}<button class="btn" id="bk-try">ทดสอบการเชื่อมต่อ</button></span><span class="inline" style="gap:8px"><button class="btn" id="bk-cancel">ยกเลิก</button><button class="btn primary" id="bk-save">บันทึกและเชื่อมต่อ</button></span></div>`;
    $('#mask').classList.add('show');
    const val = () => ({ id: b && b.id, name: $('#bk-name').value.trim(), host: $('#bk-host').value.trim(), port: +$('#bk-port').value || 1883, protocol: $('#bk-proto').value,
      username: $('#bk-user').value, password: $('#bk-pass').value, clearPassword: !!($('#bk-clear') && $('#bk-clear').checked), client_id: $('#bk-cid').value.trim() });
    $('#bk-cancel').onclick = close;
    $('#bk-try').onclick = async () => { $('#bk-test').innerHTML = '<div class="test" style="background:#F2F5FA;color:var(--muted)">กำลังทดสอบ…</div>'; try { const r = await api('POST', '/api/brokers/test', val()); $('#bk-test').innerHTML = `<div class="test ${r.ok ? '' : 'bad'}">${r.ok ? '✓ ' : '✕ '}${esc(r.msg)}</div>`; } catch (e) { $('#bk-test').innerHTML = `<div class="test bad">${esc(e.message)}</div>`; } };
    $('#bk-save').onclick = async () => { try { await api('POST', '/api/brokers', val()); close(); toast('บันทึกแล้ว กำลังเชื่อมต่อ…'); reload(); } catch (e) { toast(e.message, true); } };
    if ($('#bk-del')) $('#bk-del').onclick = async () => { if (!confirm('ลบ Broker นี้?')) return; try { await api('DELETE', '/api/brokers/' + b.id); close(); reload(); } catch (e) { toast(e.message, true); } };
  }

  // =============== ปุ่ม ON/OFF และป้อนค่า ===============
  document.addEventListener('click', (e) => {
    if (editing) return;
    const b = e.target.closest('[data-cmd]');
    if (b) {
      const w = W(b.dataset.w), it = IT(w, b.dataset.i), payload = b.dataset.cmd === 'on' ? it.onPayload : it.offPayload;
      if (!canCtl(w)) return;
      document.querySelectorAll(`[data-cmd][data-i="${it.id}"]`).forEach((x) => (x.disabled = true));
      const wsx = $(`#ws-${w.id}-${it.id}`); if (wsx) wsx.textContent = `กำลังส่ง ${payload} …`;
      command(w, it, b.dataset.cmd).then(() => {
        if (!String(it.stateTopic || '').trim()) { live[w.id + ':' + it.id] = { v: b.dataset.cmd, t: Date.now() }; }
        else if (wsx) wsx.textContent = 'ส่งแล้ว · รอสถานะตอบกลับ';
        setTimeout(() => { paint(w.id); renderOvLive(); }, String(it.stateTopic || '').trim() ? 4000 : 0);
      }).catch((err) => { toast(err.message, true); paint(w.id); renderOvLive(); });
      return;
    }
    const pm = e.target.closest('[data-step]');
    if (pm) { const w = W(pm.dataset.w), it = IT(w, pm.dataset.i), i = $(`#in-${w.id}-${it.id}`);
      i.value = Math.min(+it.max, Math.max(+it.min, (parseFloat(i.value) || 0) + (+pm.dataset.step) * (+it.step || 1))).toFixed(+it.decimals || 0); return; }
    const sb = e.target.closest('[data-send]');
    if (sb) {
      const w = W(sb.dataset.send), it = IT(w, sb.dataset.i), k = `${w.id}-${it.id}`, v = parseFloat($('#in-' + k).value), wt = $('#wi-' + k);
      if (!canCtl(w)) return;
      if (!isFinite(v)) { wt.textContent = '⚠ กรุณาใส่ตัวเลข'; return; }
      if (v < +it.min || v > +it.max) { wt.textContent = `⚠ ต้องอยู่ระหว่าง ${it.min} – ${it.max}`; return; }
      sb.disabled = true; wt.textContent = 'กำลังส่ง …'; document.activeElement.blur();
      command(w, it, 'value', v).then((r) => {
        wt.textContent = `ส่งแล้ว: ${r.payload}`;
        if (!String(it.stateTopic || '').trim()) live[w.id + ':' + it.id] = { v, t: Date.now() };
        setTimeout(() => paint(w.id), String(it.stateTopic || '').trim() ? 3000 : 300);
      }).catch((err) => { toast(err.message, true); sb.disabled = false; wt.textContent = '⚠ ' + err.message; });
    }
  });
  // ----- ปุ่มกดแบบกำหนดเอง: Push / Momentary / Toggle -----
  const stateKnown = (it) => !!String(it.stateTopic || '').trim();
  function btnMsg(w, it, txt) { const x = $(`#wb-${w.id}-${it.id}`); if (x) x.textContent = txt; }
  function btnSend(w, it, action, node) {
    return command(w, it, action).then((r) => { btnMsg(w, it, `ส่งแล้ว: ${r.payload}`); setTimeout(() => btnMsg(w, it, ''), 2500); return r; })
      .catch((err) => { toast(err.message, true); btnMsg(w, it, '⚠ ' + err.message); if (node) node.classList.remove('act'); throw err; });
  }
  document.addEventListener('click', (e) => {
    if (editing) return;
    const b = e.target.closest('[data-ubtn]'); if (!b || b.dataset.mode === 'momentary') return;
    const w = W(b.dataset.w), it = IT(w, b.dataset.ubtn); if (!w || !it || !canCtl(w)) return;
    if (it.mode === 'toggle') {
      const k = w.id + ':' + it.id, on = live[k] && live[k].v === 'on', next = on ? 'off' : 'on';
      b.disabled = true;
      btnSend(w, it, next, b).then(() => { if (!stateKnown(it)) live[k] = { v: next, t: Date.now() }; }).finally(() => { b.disabled = false; setTimeout(() => { paint(w.id); renderOvLive(); }, stateKnown(it) ? 1500 : 0); });
    } else {
      b.classList.add('act'); setTimeout(() => { if (!(live[w.id + ':' + it.id] || {}).v || live[w.id + ':' + it.id].v !== 'on') b.classList.remove('act'); }, 350);
      btnSend(w, it, 'press', b).catch(() => {});
    }
  });
  // Momentary: กดค้าง = ส่งค่า "กด" · ปล่อย/ลากออก = ส่งค่า "ปล่อย" (ส่งตามลำดับเสมอ)
  let held = null;
  document.addEventListener('pointerdown', (e) => {
    if (editing) return;
    const b = e.target.closest('[data-ubtn][data-mode="momentary"]'); if (!b || b.disabled) return;
    const w = W(b.dataset.w), it = IT(w, b.dataset.ubtn); if (!w || !it || !canCtl(w)) return;
    e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {}
    b.classList.add('act');
    held = { w, it, b, p: btnSend(w, it, 'press', b).catch(() => null) };
  });
  const releaseHeld = () => {
    if (!held) return; const h = held; held = null;
    h.p.then((ok) => { if (ok) return btnSend(h.w, h.it, 'release'); }).catch(() => {}).finally(() => { if (!(live[h.w.id + ':' + h.it.id] || {}).v || live[h.w.id + ':' + h.it.id].v !== 'on') h.b.classList.remove('act'); });
  };
  document.addEventListener('pointerup', releaseHeld);
  document.addEventListener('pointercancel', releaseHeld);
  window.addEventListener('blur', releaseHeld);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-ubtn]')) e.preventDefault(); });

  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id && e.target.id.startsWith('in-')) { const p = e.target.closest('.vc-main'); const b = p && p.querySelector('[data-send]'); if (b) b.click(); } });

  // =============== ลากวางอิสระ + ย่อ/ขยาย (โหมดแก้ไข) ===============
  function saveLayout(gids) {
    if (editing) return checkpoint();   // โหมดแก้ไข: เก็บไว้ในเครื่องก่อน บันทึกจริงตอนกด เสร็จสิ้น
    const list = cfg.widgets.filter((w) => gids.includes(w.group)).map((w) => ({ id: w.id, group: w.group, x: w.x, y: w.y, w: w.w, h: w.h }));
    api('POST', '/api/widgets/layout', { list }).then((r) => { cfgVer = cfgVer; }).catch((e) => { toast(e.message, true); reload(); });
  }
  let drag = null, rsz = null, edrag = null, ersz = null;

  // ----- แถบเครื่องมือของชิ้นส่วนที่เลือก: ขนาดตัวอักษร / คืนตำแหน่ง -----
  const ELNAME = (key) => ({ title: 'ชื่อการ์ด', chip: 'ป้ายสถานะ', foot: 'แถบเวลาล่าสุด' })[key] || ({ box: 'กรอบ', lab: 'หัวข้อ', val: 'ค่า', unit: 'หน่วย', ctl: 'ปุ่ม ON/OFF', inrow: 'ช่องป้อนค่า', send: 'ปุ่มส่งค่า', rng: 'ข้อความช่วงค่า', txt: 'ข้อความ', btn: 'ปุ่มกด' })[key.split(':')[1]] || 'ชิ้นส่วน';
  // sel = ชิ้นหลัก (ชิ้นแรกที่เลือก ใช้เป็นตัวอ้างอิงตอนจัดแนว) · more = ชิ้นอื่นที่เลือกเพิ่มด้วย Shift (การ์ดเดียวกัน)
  let sel = null, more = [];
  const selKeys = () => sel ? [sel.key, ...more] : [];
  const nodeOf = (key) => sel && document.querySelector(`#c-${sel.w.id} [data-el="${CSS.escape(key)}"]`);
  const selNode = () => sel && nodeOf(sel.key);
  const visOf = (n, key) => (INNER[partOf(key)] && n.querySelector(INNER[partOf(key)])) || n;   // ส่วนที่มองเห็นจริง (เช่น ตัวปุ่ม)
  const scaleOf = (n) => (n.getBoundingClientRect().width / (n.offsetWidth || 1)) || 1;
  function markSel() {
    document.querySelectorAll('.wel.selel, .wel.selmore').forEach((x) => x.classList.remove('selel', 'selmore'));
    document.querySelectorAll('.erz').forEach((x) => x.remove());
    if (!sel) return;
    const n = selNode(); if (!n) return;
    n.classList.add('selel');
    more.forEach((k) => { const m = nodeOf(k); if (m) m.classList.add('selmore'); });
    if (!more.length) { const h = document.createElement('i'); h.className = 'erz'; h.title = 'ลากเพื่อปรับขนาด'; n.appendChild(h); placeErz(); }
  }
  // วางจุดเหลืองไว้ที่มุมขวาล่างของส่วนที่มองเห็นจริง
  function placeErz() {
    const h = document.querySelector('.erz'); if (!h || !sel) return;
    const n = h.parentElement, v = visOf(n, sel.key), pr = n.getBoundingClientRect(), br = v.getBoundingClientRect(), sc = scaleOf(n);
    h.style.left = ((br.right - pr.left) / sc - 9) + 'px'; h.style.top = ((br.bottom - pr.top) / sc - 9) + 'px';
  }
  function selectEl(w, key, add) {
    if (add && sel && sel.w === w) {
      if (key === sel.key) { if (more.length) { sel = { w, key: more.shift() }; } }
      else if (more.includes(key)) more = more.filter((k) => k !== key); else more.push(key);
    } else { sel = { w, key }; more = []; }
    hideCardTool(); markSel(); showTool();
  }
  function curSize(key = sel.key) {
    const it = key.includes(':') ? IT(sel.w, key.split(':')[0]) : null, part = key.split(':')[1];
    if (it && part === 'lab') return +it.lab.size || 14;
    if (it && part === 'txt') return +it.size || 14;
    const n = nodeOf(key); return stOf(sel.w, key).size || (n && +n.dataset.def) || (n ? Math.round(parseFloat(getComputedStyle(n).fontSize)) : 16);
  }
  // ขนาดปัจจุบัน: ค่าที่ตั้งไว้ หรือขนาดจริงบนจอถ้ายังเป็นอัตโนมัติ
  function dimOf(key) {
    const s0 = stOf(sel.w, key), n = nodeOf(key), v = n && visOf(n, key), sc = n ? scaleOf(n) : 1;
    return { w: s0.bw || (v ? Math.round(v.getBoundingClientRect().width / sc) : ''), h: s0.bh || (v ? Math.round(v.getBoundingClientRect().height / sc) : '') };
  }
  function showBsz() { if (!sel || more.length) return; const d = dimOf(sel.key), a = $('#bwv'), c = $('#bhv'); if (a && document.activeElement !== a) a.value = d.w; if (c && document.activeElement !== c) c.value = d.h; }
  // ใส่ขนาดให้ชิ้นส่วนทันที (ให้ตรงกับที่ el() สร้าง)
  function dimLive(n, key, bw, bh) {
    if (!n) return; const inner = INNER[partOf(key)];
    n.style.width = bw ? bw + 'px' : ''; n.style.maxWidth = bw ? 'none' : '';
    if (inner) { if (bh) n.style.setProperty('--bh', bh + 'px'); else n.style.removeProperty('--bh'); n.style.height = ''; }
    else n.style.height = bh ? bh + 'px' : '';
    n.classList.toggle('szw', !!bw); n.classList.toggle('szh', !!(bh && inner));
  }
  function setDim(key, bw, bh) {
    bw = bw ? Math.max(20, Math.min(3000, Math.round(bw))) : null; bh = bh ? Math.max(14, Math.min(3000, Math.round(bh))) : null;
    setSt(sel.w, key, { bw, bh }); dimLive(nodeOf(key), key, bw, bh);
  }
  function applyBtnSize() {
    if (!sel || more.length) return;
    const d = dimOf(sel.key); setDim(sel.key, +$('#bwv').value || d.w, +$('#bhv').value || d.h); showBsz(); placeTool();
  }
  const moveBy = (key, ddx, ddy) => {   // เลื่อนชิ้นส่วน (หน่วย px บนจอ)
    const n = nodeOf(key); if (!n) return; const sc = scaleOf(n), st = stOf(sel.w, key);
    const nx = Math.round((st.dx | 0) + ddx / sc), ny = Math.round((st.dy | 0) + ddy / sc);
    setSt(sel.w, key, { dx: nx || null, dy: ny || null }); n.style.transform = nx || ny ? `translate(${nx}px,${ny}px)` : '';
  };
  // จัดแนว: หลายชิ้น = ตามชิ้นแรกที่เลือก · ชิ้นเดียว = ตามกรอบที่อยู่ (กรอบย่อย หรือ การ์ด)
  function alignSel(mode) {
    if (!sel) return;
    const rectOf = (k) => { const n = nodeOf(k); return n && visOf(n, k).getBoundingClientRect(); };
    let ref = rectOf(sel.key); if (!ref) return;
    let keys = more;
    if (!more.length) {
      const n = selNode(), box2 = n.parentElement.closest('.vc-main, [data-card]'), b = box2.getBoundingClientRect(), cs = getComputedStyle(box2), sc = scaleOf(box2);
      const l = b.left + (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth)) * sc, r = b.right - (parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth)) * sc;
      ref = { left: l, right: r, width: r - l, top: b.top, bottom: b.bottom, height: b.height }; keys = [sel.key];
    }
    for (const k of keys) {
      const r = rectOf(k); if (!r) continue;
      const dx = mode === 'l' ? ref.left - r.left : mode === 'c' ? (ref.left + ref.width / 2) - (r.left + r.width / 2) : mode === 'r' ? ref.right - r.right : 0;
      const dy = mode === 't' ? ref.top - r.top : mode === 'm' ? (ref.top + ref.height / 2) - (r.top + r.height / 2) : mode === 'b' ? ref.bottom - r.bottom : 0;
      if (Math.abs(dx) > .4 || Math.abs(dy) > .4) moveBy(k, dx, dy);
    }
    placeTool();
  }
  function sameSize(mode) {   // ให้กว้าง/สูงเท่าชิ้นแรกที่เลือก
    const d = dimOf(sel.key);
    more.forEach((k) => { const c = dimOf(k), s0 = stOf(sel.w, k); setDim(k, mode !== 'h' ? d.w : (s0.bw || null), mode !== 'w' ? d.h : (s0.bh || null)); });
    placeTool();
  }
  function showTool() {
    let t = $('#eltool');
    if (!t) { t = document.createElement('div'); t.id = 'eltool'; document.body.appendChild(t); }
    const multi = more.length > 0;
    t.innerHTML = `<b>${multi ? `เลือก ${more.length + 1} ชิ้น` : ELNAME(sel.key)}</b><button data-fs="-2" title="ตัวอักษรเล็กลง">A−</button><input id="fsv" type="number" min="8" max="160" value="${curSize()}"><span>px</span><button data-fs="2" title="ตัวอักษรใหญ่ขึ้น">A+</button>
      ${multi ? '' : `<span class="tsep"></span><span class="small" style="opacity:.8">ขนาด</span><input id="bwv" class="bsv" type="number" min="20" max="3000" title="ความกว้าง (px)" value="${dimOf(sel.key).w}"><span>×</span><input id="bhv" class="bsv" type="number" min="14" max="3000" title="ความสูง (px)" value="${dimOf(sel.key).h}"><button data-tool="bsize" title="กลับเป็นขนาดอัตโนมัติ">⤢ อัตโนมัติ</button>`}
      <span class="tsep"></span><span class="small" style="opacity:.8">${multi ? 'จัดตามชิ้นแรก' : 'จัดในกรอบ'}</span>
      <button data-al="l" title="ชิดซ้าย">⇤</button><button data-al="c" title="กึ่งกลางแนวนอน">↔</button><button data-al="r" title="ชิดขวา">⇥</button>
      ${multi ? `<button data-al="t" title="ชิดบน">⤒</button><button data-al="m" title="กึ่งกลางแนวตั้ง">↕</button><button data-al="b" title="ชิดล่าง">⤓</button>
      <span class="tsep"></span><button data-ss="w" title="กว้างเท่าชิ้นแรก">กว้างเท่ากัน</button><button data-ss="h" title="สูงเท่าชิ้นแรก">สูงเท่ากัน</button><button data-ss="b" title="กว้างและสูงเท่าชิ้นแรก">ขนาดเท่ากัน</button>` : ''}
      ${!multi && sel.key === 'foot' ? `<span class="tsep"></span><button data-tool="hidefoot" title="${sel.w.hideFoot ? 'แสดงแถบเวลาล่าสุดของการ์ดนี้' : 'ซ่อนแถบเวลาล่าสุดของการ์ดนี้'}">${sel.w.hideFoot ? '👁 แสดง' : '🙈 ซ่อน'}</button>` : ''}
      <span class="tsep"></span><button data-tool="pos" title="กลับตำแหน่งเดิม">⟲ ตำแหน่ง</button><button data-tool="reset" title="คืนขนาดและตำแหน่งเดิม">คืนค่าเดิม</button><button data-tool="x" title="ปิด">✕</button>
      ${multi ? '' : '<span class="small thint">Shift+คลิก เพื่อเลือกหลายชิ้น</span>'}`;
    t.style.display = 'flex'; placeTool();
  }
  function placeTool() { placeErz();
    const t = $('#eltool'), n = selNode(); if (!t || !n || t.style.display === 'none') return;
    const r = n.getBoundingClientRect();
    t.style.left = Math.max(8, Math.min(window.innerWidth - t.offsetWidth - 8, r.left)) + 'px';
    t.style.top = (r.top - t.offsetHeight - 8 < 8 ? r.bottom + 8 : r.top - t.offsetHeight - 8) + 'px';
  }
  function hideTool() { const t = $('#eltool'); if (t) t.style.display = 'none'; sel = null; more = []; document.querySelectorAll('.wel.selel, .wel.selmore').forEach((x) => x.classList.remove('selel', 'selmore')); document.querySelectorAll('.erz').forEach((x) => x.remove()); }
  window.addEventListener('scroll', placeTool, true);
  function applySize(size, key = sel.key) {
    size = Math.max(8, Math.min(160, Math.round(size)));
    const it = key.includes(':') ? IT(sel.w, key.split(':')[0]) : null, part = key.split(':')[1];
    if (it && part === 'lab') { it.lab.size = size; saveCard(sel.w); }
    else if (it && part === 'txt') { it.size = size; saveCard(sel.w); }
    else setSt(sel.w, key, { size });
    const n = nodeOf(key); if (n) n.style.fontSize = size + 'px';
    if (part === 'cv') { const cd = document.getElementById('c-' + sel.w.id); if (cd) drawCharts(cd); }
    if (key === sel.key) { const v = $('#fsv'); if (v && +v.value !== size) v.value = size; }
  }
  function setSt(w, key, patch) {
    w.st = w.st || {}; const cur = { ...(w.st[key] || {}), ...patch };
    Object.keys(cur).forEach((k) => { if (cur[k] === null || cur[k] === undefined) delete cur[k]; });
    if (Object.keys(cur).length) w.st[key] = cur; else delete w.st[key];
    saveCard(w);
  }
  let saveT = {};
  function saveCard(w) {   // บันทึกแบบหน่วงเวลา (กดปรับหลายครั้งติดกันส่งครั้งเดียว)
    if (editing) return checkpoint();
    clearTimeout(saveT[w.id]);
    saveT[w.id] = setTimeout(() => api('POST', '/api/widgets', w).catch((e) => toast(e.message, true)), 500);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('#eltool button'); if (!t || !sel) return;
    if (t.dataset.fs) { const d = +t.dataset.fs; selKeys().forEach((k) => applySize(curSize(k) + d, k)); showBsz(); placeTool(); return; }
    if (t.dataset.al) return alignSel(t.dataset.al);
    if (t.dataset.ss) return sameSize(t.dataset.ss);
    if (t.dataset.tool === 'x') return hideTool();
    if (t.dataset.tool === 'hidefoot') { const w = sel.w; if (w.hideFoot) delete w.hideFoot; else w.hideFoot = true; hideTool(); saveCard(w); render(); return; }
    if (t.dataset.tool === 'bsize') { setDim(sel.key, null, null); showBsz(); placeTool(); return; }
    if (t.dataset.tool === 'pos') { selKeys().forEach((k) => { setSt(sel.w, k, { dx: null, dy: null }); const n = nodeOf(k); if (n) n.style.transform = ''; }); placeTool(); }
    if (t.dataset.tool === 'reset') {
      selKeys().forEach((k) => {
        const it = k.includes(':') ? IT(sel.w, k.split(':')[0]) : null, part = k.split(':')[1], n = nodeOf(k);
        if (it && part === 'lab') it.lab.size = 14; if (it && part === 'txt') it.size = 14;
        setSt(sel.w, k, { dx: null, dy: null, size: null, bw: null, bh: null }); dimLive(n, k, null, null);
        if (n) { n.style.transform = ''; n.style.fontSize = it && (part === 'lab' || part === 'txt') ? '14px' : (+n.dataset.def ? n.dataset.def + 'px' : ''); }
      });
      if (selKeys().some((k) => k.split(':')[1] === 'cv')) { const cd = document.getElementById('c-' + sel.w.id); if (cd) drawCharts(cd); }
      $('#fsv').value = curSize(); placeTool(); showBsz();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'fsv' && sel) { const v = +e.target.value || curSize(); selKeys().forEach((k) => applySize(v, k)); showBsz(); placeTool(); }
    if (e.target.id === 'bwv' || e.target.id === 'bhv') applyBtnSize();
  });
  document.addEventListener('keydown', (e) => { if ((e.target.id === 'bwv' || e.target.id === 'bhv') && e.key === 'Enter') { e.preventDefault(); applyBtnSize(); } });
  // =============== โหมดแก้ไข: แก้ในเครื่องก่อน · Undo / Redo · บันทึกจริงตอนกด เสร็จสิ้น ===============
  let origW = null, histCur = null, undoS = [], redoS = [], cpT = null;
  const snapW = () => JSON.stringify(cfg.widgets);
  function startEdit() { editing = true; origW = snapW(); histCur = origW; undoS = []; redoS = []; render(); }
  // บันทึกสถานะล่าสุดลงประวัติ (รวมการกดติดกันเร็วๆ เป็นขั้นเดียว)
  function checkpoint(now) {
    clearTimeout(cpT);
    const go = () => { if (!editing) return; const s2 = snapW(); if (s2 === histCur) return; undoS.push(histCur); if (undoS.length > 200) undoS.shift(); histCur = s2; redoS = []; editBar(); };
    if (now) go(); else cpT = setTimeout(go, 350);
  }
  function histGo(dir) {
    if (!editing) return; clearTimeout(cpT);
    const s2 = snapW(); if (s2 !== histCur) { undoS.push(histCur); histCur = s2; redoS = []; }   // เก็บขั้นล่าสุดที่ยังค้างอยู่ก่อน
    const from = dir < 0 ? undoS : redoS, to = dir < 0 ? redoS : undoS;
    if (!from.length) return;
    to.push(histCur); histCur = from.pop();
    hideTool(); hideCardTool(); cfg.widgets = JSON.parse(histCur); render();
  }
  const dirty = () => editing && origW !== null && (snapW() !== origW);
  function cancelEdit() { clearTimeout(cpT); hideTool(); hideCardTool(); if (origW) cfg.widgets = JSON.parse(origW); editing = false; origW = null; undoS = []; redoS = []; render(); }
  function leaveEdit() {   // ออกจากโหมดแก้ไขโดยไม่บันทึก (ถามก่อนถ้ามีการแก้ไข)
    if (dirty() && !confirm('ยังไม่ได้บันทึกการแก้ไข · ออกโดยไม่บันทึก?')) return false;
    cancelEdit(); return true;
  }
  async function finishEdit() {
    clearTimeout(cpT); hideTool(); hideCardTool();
    const before = JSON.parse(origW || '[]'), bm = new Map(before.map((w) => [w.id, JSON.stringify(w)])), now = cfg.widgets;
    const del = before.filter((w) => !now.find((x) => x.id === w.id)), ups = now.filter((w) => bm.get(w.id) !== JSON.stringify(w));
    const b = $('#b-edit'); b.disabled = true; b.textContent = 'กำลังบันทึก …';
    try {
      for (const w of del) await api('DELETE', '/api/widgets/' + w.id);
      for (const w of ups) await api('POST', '/api/widgets', w);
      editing = false; origW = null; undoS = []; redoS = [];
      toast(del.length || ups.length ? `บันทึกแล้ว (${ups.length + del.length} การ์ด)` : 'ไม่มีการเปลี่ยนแปลง');
      await reload();
    } catch (e) { toast('บันทึกไม่สำเร็จ: ' + e.message, true); render(); }
    finally { b.disabled = false; }
  }
  // ปุ่ม ↶ ↷ ✕ ข้างปุ่ม เสร็จสิ้น
  function editBar() {
    let bar = $('#editbar');
    if (!bar) { bar = document.createElement('span'); bar.id = 'editbar'; bar.className = 'inline'; bar.style.gap = '8px'; $('#b-edit').after(bar); }
    if (!editing) { bar.innerHTML = ''; return; }
    bar.innerHTML = `<button class="hero-btn" data-hist="-1" title="ย้อนกลับ (Ctrl+Z)" ${undoS.length || snapW() !== histCur ? '' : 'disabled'}>↶ Undo</button><button class="hero-btn" data-hist="1" title="ทำซ้ำ (Ctrl+Y)" ${redoS.length ? '' : 'disabled'}>↷ Redo</button><button class="hero-btn" id="b-cancel" title="ทิ้งการแก้ไขทั้งหมดตั้งแต่กด แก้ไข Dashboard">✕ ยกเลิกการแก้ไข</button>`;
  }
  document.addEventListener('click', (e) => {
    const h = e.target.closest('[data-hist]'); if (h) return histGo(+h.dataset.hist);
    if (e.target.closest('#b-cancel')) { if (!dirty() || confirm('ทิ้งการแก้ไขทั้งหมด กลับไปเป็นเหมือนก่อนกด แก้ไข Dashboard?')) cancelEdit(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!editing || draft || !(e.ctrlKey || e.metaKey)) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;   // ในช่องพิมพ์ ใช้ Ctrl+Z ของช่องนั้น
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); histGo(-1); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); histGo(1); }
  });
  // ----- คัดลอกการ์ด: สำเนาทุกอย่าง (รายการ สี ขนาด ตำแหน่งชิ้นส่วน) วางไว้ใต้การ์ดเดิม -----
  async function dupWidget(w) {
    const c = JSON.parse(JSON.stringify(w)), map = {};
    c.id = 'w-' + nid();
    if (c.type === 'card') c.name = (c.name || 'การ์ด') + ' (สำเนา)';
    (c.items || []).forEach((it) => { const n = nid(); map[it.id] = n; it.id = n; });
    if (c.st) { const st = {}; for (const [k, v] of Object.entries(c.st)) { const [a, b] = k.split(':'); st[b !== undefined && map[a] ? map[a] + ':' + b : k] = v; } c.st = st; }
    c.y = w.y + w.h;
    const snapshot = JSON.parse(JSON.stringify(cfg.widgets));
    cfg.widgets.push(c); resolve(c.group, c);
    try {
      checkpoint(true); render(); toast('คัดลอกแล้ว: ' + (c.name || 'กล่องข้อความ'));
      const n = $('#c-' + c.id); if (n) { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); n.classList.add('csel'); setTimeout(() => n.classList.remove('csel'), 1800); }
    } catch (e) { cfg.widgets = snapshot; toast(e.message, true); render(); }
  }
  // ----- แถบกำหนดขนาดการ์ด (คลิกพื้นที่ว่างของการ์ดในโหมดแก้ไข) -----
  let csel = null;
  const pxOfH = (h) => h * 10 - 20, hOfPx = (px) => Math.max(4, Math.min(300, Math.round((+px + 20) / 10)));
  function showCardTool(w) {
    hideTool(); csel = w; let t = $('#cardtool');
    if (!t) { t = document.createElement('div'); t.id = 'cardtool'; document.body.appendChild(t); }
    t.innerHTML = `<b>ขนาดการ์ด</b><span class="small" style="opacity:.8">กว้าง</span><input id="cw" type="number" min="2" max="12" value="${w.w}"><span>/12 ช่อง</span>
      <span class="tsep"></span><span class="small" style="opacity:.8">สูง</span><input id="ch" type="number" min="20" max="2980" step="10" value="${pxOfH(w.h)}"><span>px</span>
      <span class="tsep"></span><span class="small" style="opacity:.8">เนื้อหา <b>${Math.round(czOf(w) * 100)}%</b></span><button data-ct="dup" title="สร้างสำเนาการ์ดนี้ไว้ด้านล่าง">⧉ คัดลอก</button><button data-ct="base" title="ให้ขนาดการ์ดตอนนี้เป็นขนาดปกติของเนื้อหา (100%) · ใช้ตอนอยากจัดวางของในการ์ดใหม่ที่ขนาดนี้">ตั้งขนาดนี้เป็น 100%</button><button data-ct="x" title="ปิด">✕</button>`;
    t.style.display = 'flex';
    document.querySelectorAll('.csel').forEach((x) => x.classList.remove('csel'));
    const c = $('#c-' + w.id); if (c) c.classList.add('csel');
    placeCardTool();
  }
  function placeCardTool() {
    const t = $('#cardtool'), c = csel && $('#c-' + csel.id); if (!t || !c || t.style.display === 'none') return;
    const r = c.getBoundingClientRect();
    t.style.left = Math.max(8, Math.min(window.innerWidth - t.offsetWidth - 8, r.left)) + 'px';
    t.style.top = (r.top - t.offsetHeight - 8 < 8 ? Math.min(r.bottom + 8, window.innerHeight - t.offsetHeight - 8) : r.top - t.offsetHeight - 8) + 'px';
  }
  function hideCardTool() { const t = $('#cardtool'); if (t) t.style.display = 'none'; csel = null; document.querySelectorAll('.csel').forEach((x) => x.classList.remove('csel')); }
  window.addEventListener('scroll', placeCardTool, true);
  function applyCardSize() {
    const w = csel; if (!w) return; baseInit(w);
    const cw = Math.max(2, Math.min(12, Math.round(+$('#cw').value || w.w))), h = hOfPx(+$('#ch').value || pxOfH(w.h));
    w.w = cw; w.h = h; if (w.x + w.w > 13) w.x = 13 - w.w;
    resolve(w.group, w); saveLayout([w.group]); saveCard(w); render(); showCardTool(w);
  }
  document.addEventListener('change', (e) => { if ((e.target.id === 'cw' || e.target.id === 'ch') && csel) applyCardSize(); });
  document.addEventListener('keydown', (e) => { if ((e.target.id === 'cw' || e.target.id === 'ch') && e.key === 'Enter') { e.preventDefault(); applyCardSize(); } });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#cardtool [data-ct="x"]')) hideCardTool();
    if (e.target.closest('#cardtool [data-ct="dup"]') && csel) { const w = csel; hideCardTool(); dupWidget(w); }
    if (e.target.closest('#cardtool [data-ct="base"]') && csel) { const w = csel, c = cardPx(w); w.bw0 = Math.round(c.W); w.bh0 = Math.round(c.H); saveCard(w); render(); showCardTool(w); }
  });
  const cellAt = (grid, px, py, w) => {
    const gb = grid.getBoundingClientRect(), z = zOf(grid), unit = (gb.width + 20 * z) / 12;
    return { x: Math.max(1, Math.min(13 - w.w, Math.round((px - gb.left) / unit) + 1)), y: Math.max(1, Math.round((py - gb.top) / (10 * z)) + 1) };
  };
  document.addEventListener('pointerdown', (e) => {
    if (!editing) return;
    if (!e.target.closest('[data-card], #eltool, #cardtool, .mask')) { hideTool(); hideCardTool(); }
    const h = e.target.closest('[data-rs]');
    if (h) { e.preventDefault(); const w = W(h.dataset.rs); baseInit(w); rsz = { w, el: h.parentElement }; rsz.el.classList.add('resizing'); return; }
    if (e.target.closest('.wedit')) return;
    // ปรับขนาด: ลากจุดเหลืองที่มุมขวาล่างของชิ้นที่เลือก
    const ez = e.target.closest('.erz');
    if (ez && sel) {
      e.preventDefault(); e.stopPropagation();
      const n = ez.parentElement, d = dimOf(sel.key);
      ersz = { w: sel.w, key: sel.key, n, sc: scaleOf(n), sx: e.clientX, sy: e.clientY, w0: +d.w, h0: +d.h };
      return;
    }
    // ชิ้นส่วนในการ์ด: เลือก + ลากย้ายตำแหน่งภายในการ์ด
    const pe = e.target.closest('[data-el]');
    if (pe && pe.closest('.fgrid')) {
      e.preventDefault();
      const card = pe.closest('[data-card]'), w = W(card.dataset.card), key = pe.dataset.el;
      if (e.shiftKey) { selectEl(w, key, true); return; }
      const inSel = sel && sel.w === w && selKeys().includes(key);
      if (!inSel) selectEl(w, key);
      // ลากย้าย: ถ้าเลือกไว้หลายชิ้น จะย้ายไปพร้อมกันทั้งหมด
      const list = (inSel ? selKeys() : [key]).map((k) => { const st = stOf(w, k); return { k, node: nodeOf(k), ox: st.dx | 0, oy: st.dy | 0 }; }).filter((x) => x.node);
      edrag = { w, list, sc: scaleOf(pe), sx: e.clientX, sy: e.clientY, moved: false };
      return;
    }
    const c = e.target.closest('[data-card]'); if (!c) return;
    hideTool(); hideCardTool();
    e.preventDefault();
    const r = c.getBoundingClientRect(), w = W(c.dataset.card);
    drag = { w, el: c, dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY, ghost: null, grid: null, to: null, moved: false };
  });
  document.addEventListener('pointermove', (e) => {
    if (ersz) {
      ersz.nw = Math.max(20, Math.round((ersz.w0 + (e.clientX - ersz.sx) / ersz.sc) / 2) * 2); ersz.nh = Math.max(14, Math.round((ersz.h0 + (e.clientY - ersz.sy) / ersz.sc) / 2) * 2);
      dimLive(ersz.n, ersz.key, ersz.nw, ersz.nh);
      const a = $('#bwv'), c = $('#bhv'); if (a) a.value = ersz.nw; if (c) c.value = ersz.nh; placeTool();
      return;
    }
    if (edrag) {
      const dx = (e.clientX - edrag.sx) / edrag.sc, dy = (e.clientY - edrag.sy) / edrag.sc;
      if (!edrag.moved && Math.hypot(dx, dy) < 3) return;
      edrag.moved = true;
      edrag.list.forEach((x) => { x.nx = Math.round((x.ox + dx) / 2) * 2; x.ny = Math.round((x.oy + dy) / 2) * 2; x.node.style.transform = `translate(${x.nx}px,${x.ny}px)`; });
      placeTool();
      return;
    }
    if (rsz) {
      const grid = rsz.el.parentElement, gb = grid.getBoundingClientRect(), r = rsz.el.getBoundingClientRect(), z = zOf(grid), unit = (gb.width + 20 * z) / 12;
      const w = Math.max(2, Math.min(13 - rsz.w.x, Math.round((e.clientX - r.left + 20 * z) / unit)));
      const h = Math.max(4, Math.min(300, Math.round((e.clientY - r.top + 20 * z) / (10 * z))));
      if (w === rsz.w.w && h === rsz.w.h) return;
      rsz.w.w = w; rsz.w.h = h; rsz.el.style.gridColumn = `${rsz.w.x} / span ${w}`;
      rsz.el.classList.toggle('atedge', rsz.w.x + w >= 13 && rsz.w.x > 1); rsz.el.style.gridRow = `${rsz.w.y} / span ${h}`; rsz.el.style.zoom = czOf(rsz.w); czFit(rsz.el);
      rsz.el.querySelector('.rs').dataset.size = `${w}/12 · สูง ${h * 10 - 20}px · เนื้อหา ${Math.round((+rsz.el.style.zoom || 1) * 100)}%${rsz.w.x + w >= 13 && rsz.w.x > 1 ? ' · ชนขอบขวา (พิมพ์ความกว้างแทนได้)' : ''}`;
      return;
    }
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); drag.ghost = document.createElement('div'); drag.ghost.className = 'ghost'; }
    const dz = zOf(drag.el.parentElement) * (czOf(drag.w) || 1);
    drag.el.style.transform = `translate(${(e.clientX - drag.sx) / dz}px,${(e.clientY - drag.sy) / dz}px)`;
    const under = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest && x.closest('[data-grid]')).find(Boolean);
    if (!under) return;
    const to = cellAt(under, e.clientX - drag.dx, e.clientY - drag.dy, drag.w);
    drag.grid = under; drag.to = to;
    if (drag.ghost.parentElement !== under) under.appendChild(drag.ghost);
    drag.ghost.style.gridColumn = `${to.x} / span ${drag.w.w}`; drag.ghost.style.gridRow = `${to.y} / span ${drag.w.h}`;
  });
  document.addEventListener('pointerup', () => {
    if (ersz) { const d = ersz; ersz = null; if (d.nw) setSt(d.w, d.key, { bw: d.nw, bh: d.nh }); return; }
    if (edrag) { const d = edrag; edrag = null; if (d.moved) d.list.forEach((x) => setSt(d.w, x.k, { dx: x.nx || null, dy: x.ny || null })); return; }
    if (rsz) { rsz.el.classList.remove('resizing', 'atedge'); resolve(rsz.w.group, rsz.w); saveLayout([rsz.w.group]); const rw = rsz.w; rsz = null; saveCard(rw); render(); if (csel === rw) showCardTool(rw); return; }
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) return showCardTool(d.w);
    if (d.grid && d.to) { const from = d.w.group; d.w.group = d.grid.dataset.grid; d.w.x = d.to.x; d.w.y = d.to.y; resolve(d.w.group, d.w); saveLayout([from, d.w.group]); }
    render();
  });


  // =============== Data Log / กราฟ ===============
  const LOGINT = [['', 'ไม่บันทึก'], ['chg', 'ทุกครั้งที่ค่าเปลี่ยน / ทุกครั้งที่กด'], ['10', 'ทุก 10 วินาที'], ['30', 'ทุก 30 วินาที'], ['60', 'ทุก 1 นาที'], ['300', 'ทุก 5 นาที'], ['900', 'ทุก 15 นาที'], ['1800', 'ทุก 30 นาที'], ['3600', 'ทุก 1 ชั่วโมง']];
  const LCOL = ['#1E88E5', '#E53935', '#43A047', '#FB8C00', '#8E24AA', '#00ACC1', '#6D4C41', '#D81B60', '#3949AB', '#7CB342', '#F4511E', '#546E7A'];
  const itemName = (w, it) => (it.t === 'btn' && it.text) || (it.lab && it.lab.t) || it.text || ({ val: 'ค่า', map: 'สถานะ', inp: 'ค่าตั้ง', sw: 'ON/OFF', btn: 'ปุ่ม' })[it.t] || it.t;
  // รายการที่เปิดบันทึก Data Log (เฉพาะโรงที่มีสิทธิ์)
  // เส้นกราฟที่ใส่ Topic เอง → รายการ "แสดงค่า" เสมือน (id = กราฟ~เส้น) ใช้ร่วมกับ Data Log
  const chartLines = (it) => (it && it.t === 'chart' && Array.isArray(it.src) ? it.src.filter((l) => l && l.id).map((l) => ({ ...l, id: it.id + '~' + l.id, t: 'val', lab: { t: l.name || 'เส้นกราฟ' }, _chart: it.id })) : []);
  const allItems = (w) => (w.items || []).flatMap((it) => (it.t === 'chart' ? [it, ...chartLines(it)] : [it]));
  const loggedItems = () => { const sids = mySites().map((s) => s.id); return cfg.widgets.filter((w) => w.type === 'card' && sids.includes(siteOfW(w))).flatMap((w) => allItems(w).filter((it) => +it.logInt > 0 || it.logInt === 'chg').map((it) => ({ k: w.id + ':' + it.id, w, it }))); };
  const pad2 = (n) => String(n).padStart(2, '0');
  const fdt = (t, sec) => { const d = new Date(t); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear() + 543} ${pad2(d.getHours())}:${pad2(d.getMinutes())}${sec ? ':' + pad2(d.getSeconds()) : ''}`; };
  const ftick = (t, span) => { const d = new Date(t); return span > 2 * 86400000 ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const toLocalInput = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  // ระยะห่างเส้นแกนเวลาที่อ่านง่าย (ตรงนาที/ชั่วโมง/วัน ตามเวลาท้องถิ่น)
  const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].map((m) => m * 60000);
  function timeTicks(ax, fixed) {
    const span = ax.max - ax.min, step = (fixed && span / fixed <= 300) ? fixed : (STEPS.find((s) => span / s <= 9) || STEPS[STEPS.length - 1]), L = -new Date().getTimezoneOffset() * 60000, out = [];
    for (let t = Math.ceil((ax.min + L) / step) * step - L; t <= ax.max; t += step) out.push({ value: t });
    ax.ticks = out; ax._tstep = step;
  }
  const tickLabel = (v, ax) => { const d = new Date(v), st = ax._tstep || 0, span = ax.max - ax.min; return st >= 86400000 ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}` : span > 86400000 * 1.5 ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  let LG = null;
  try { LG = JSON.parse(localStorage.getItem('v2-log') || 'null'); } catch {}
  if (!LG) LG = { sel: [], preset: 24 * 3600000, from: 0, to: 0 };
  const saveLG = () => { try { localStorage.setItem('v2-log', JSON.stringify(LG)); } catch {} };
  const lgRange = () => LG.preset ? { from: Date.now() - LG.preset, to: Date.now() } : { from: LG.from, to: LG.to };
  let lgChart = null, lgOff = 0;
  // กราฟ Chart.js (ใช้ทั้งหน้า Data Log และกราฟในการ์ด)
  function makeChart(canvas, series, meta, opt = {}) {
    const units = [...new Set(meta.map((m) => m.unit || ''))], span = opt.to - opt.from;
    const datasets = meta.map((m, i) => {
      const s = series[m.k] || { data: [] }, step = ['sw', 'btn', 'map'].includes(m.it.t);
      const chg = m.it.logInt === 'chg', ev = chg && m.it.t === 'btn' && (m.it.mode || 'push') === 'push' && !String(m.it.stateTopic || '').trim();   // ปุ่ม Push: แสดงเป็นจุดตอนกด
      const data = s.data.filter((p) => p[1] !== null).map((p) => ({ x: p[0], y: p[1] }));
      if (chg && !ev && data.length && !s.bucket) data.push({ x: Math.min(opt.to, Date.now()), y: data[data.length - 1].y });   // ค่าเดิมคงอยู่จนถึงตอนนี้
      // สีไล่ระดับใต้เส้น (เข้มด้านบน จางลงด้านล่าง) · หลายเส้นใช้สีอ่อนลงไม่ให้ทับกันจนมืด
      const top = meta.length > 3 ? '30' : meta.length > 1 ? '45' : '70';
      const grad = (ctx) => { const ca = ctx.chart.chartArea; if (!ca) return m.color + '33'; const g = ctx.chart.ctx.createLinearGradient(0, ca.top, 0, ca.bottom); g.addColorStop(0, m.color + top); g.addColorStop(1, m.color + '05'); return g; };
      return { label: m.name + (m.unit ? ` (${m.unit})` : ''), data, borderColor: m.color, backgroundColor: ev ? m.color : grad, pointBackgroundColor: m.color, borderWidth: 2, showLine: !ev, pointRadius: ev ? 4 : (data.length > 120 ? 0 : 2), tension: 0, stepped: step || chg, yAxisID: 'y' + units.indexOf(m.unit || ''), fill: ev ? false : 'start' };
    });
    const FS = opt.fs ? { size: opt.fs } : undefined;   // ขนาดตัวอักษรในกราฟ (ปรับได้จากแถบเครื่องมือ)
    const scales = { x: { type: 'linear', min: opt.from, max: opt.to, afterBuildTicks: (ax) => timeTicks(ax, opt.tick), ticks: { color: opt.tc || '#6B6F85', font: FS, maxRotation: 0, autoSkip: !opt.tick, autoSkipPadding: 14, callback: function (v) { return tickLabel(v, this); } }, grid: { color: opt.gc || 'rgba(120,130,170,.15)' } } };
    units.forEach((u, i) => { scales['y' + i] = { position: i % 2 ? 'right' : 'left', ticks: { color: opt.tc || '#6B6F85', font: FS }, grid: { display: i === 0, color: opt.gc || 'rgba(120,130,170,.15)' }, title: { display: !!u && !opt.mini, text: u, color: opt.tc || '#6B6F85' } }; });
    return new Chart(canvas, {
      type: 'line', data: { datasets }, options: {
        responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
        interaction: { mode: 'nearest', axis: 'x', intersect: false }, scales,
        plugins: {
          legend: { display: !opt.mini || meta.length > 1, labels: { color: opt.tc || '#3B3F55', boxWidth: opt.fs || 12, boxHeight: opt.fs || 12, font: FS } },
          tooltip: { titleFont: FS, bodyFont: FS, callbacks: { title: (it) => it.length ? fdt(it[0].parsed.x, true) : '' } },
          zoom: opt.mini ? undefined : { zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x', onZoomComplete: opt.onView }, pan: { enabled: true, mode: 'x', onPanComplete: opt.onView } },
        },
      },
    });
  }
  function renderLog() {
    const items = loggedItems(), r = lgRange();
    LG.sel = LG.sel.filter((k) => items.find((x) => x.k === k));
    const PRE = [[3600000, '1 ชม.'], [6 * 3600000, '6 ชม.'], [24 * 3600000, '24 ชม.'], [7 * 86400000, '7 วัน'], [30 * 86400000, '30 วัน']];
    const bySite = {};
    items.forEach((x) => { const sn = siteName(x.w) + ' · ' + groupName(x.w); (bySite[sn] = bySite[sn] || []).push(x); });
    $('#pg').innerHTML = !items.length ? `<div class="card empty2"><h3>ยังไม่มีรายการที่บันทึก Data Log</h3><p>กด ✎ แก้ไข Dashboard → เปิดฟอร์มการ์ด → ในรายการ (แสดงค่า / ข้อความตามค่า / ป้อนค่า / ON-OFF / ปุ่มที่มี Topic สถานะ) เลือกช่อง <b>📈 บันทึก Data Log</b> เช่น ทุก 1 นาที → บันทึก → ✓ เสร็จสิ้น</p></div>` : `
      <div class="card lgbar"><div class="lgpre">${PRE.map(([v, t]) => `<button class="btn s ${LG.preset === v ? 'primary' : ''}" data-lgp="${v}">${t}</button>`).join('')}</div>
        <div class="lgcus"><span>จาก</span><input type="datetime-local" id="lg-from" value="${toLocalInput(r.from)}"><span>ถึง</span><input type="datetime-local" id="lg-to" value="${toLocalInput(r.to)}"><button class="btn s" id="lg-go">แสดง</button></div></div>
      <div class="lgwrap"><aside class="card lgpick"><h3>รายการที่บันทึก <small>เลือกได้สูงสุด 12</small></h3>${Object.entries(bySite).map(([g, xs]) => `<div class="lgg">${esc(g)}</div>${xs.map((x) => { const i = LG.sel.indexOf(x.k); return `<label class="lgi"><input type="checkbox" data-lgk="${x.k}" ${i >= 0 ? 'checked' : ''}>${i >= 0 ? `<input type="color" data-lgcol="${x.k}" value="${esc(colorOf(x.k, i, x.it))}" title="เลือกสีเส้น">` : '<i style="background:#D5D9E8"></i>'}<span><b>${esc(itemName(x.w, x.it))}</b><small>${esc(x.w.name || '')} · ${esc((LOGINT.find((o) => o[0] === String(x.it.logInt)) || [0, ''])[1])}</small></span></label>`; }).join('')}`).join('')}</aside>
        <section class="lgmain"><div class="card"><div class="lghead"><b>กราฟ</b><span class="small muted" id="lg-info"></span><label class="lgtk">ระยะห่างเวลา<select id="lg-tick">${[[0, 'อัตโนมัติ'], [1, '1 นาที'], [5, '5 นาที'], [10, '10 นาที'], [15, '15 นาที'], [30, '30 นาที'], [60, '1 ชั่วโมง'], [120, '2 ชั่วโมง'], [180, '3 ชั่วโมง'], [360, '6 ชั่วโมง'], [720, '12 ชั่วโมง'], [1440, '1 วัน']].map(([v, t]) => `<option value="${v * 60000}" ${(+LG.tick || 0) === v * 60000 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <span class="inline" style="gap:8px;margin-left:auto"><button class="btn s" id="lg-pv" title="เลื่อนไปช่วงก่อนหน้า (ครึ่งช่วง) · หรือลากกราฟไปทางขวา">◀ ก่อนหน้า</button><button class="btn s" id="lg-nx" title="เลื่อนไปช่วงถัดไป (ครึ่งช่วง) · หรือลากกราฟไปทางซ้าย" ${LG.preset ? 'disabled' : ''}>ถัดไป ▶</button><button class="btn s" id="lg-now" title="กลับไปดูช่วงล่าสุด">⏭ ล่าสุด</button><button class="btn s" id="lg-rz" title="กลับไปช่วงเวลาที่เลือกไว้ก่อนซูม/ลาก · ซูม: หมุนลูกกลิ้งเมาส์บนกราฟ · เลื่อน: ลากกราฟซ้าย/ขวา">⟲ รีเซ็ตซูม</button><button class="btn s primary" id="lg-csv">⬇ Export Excel (CSV)</button></span></div><div class="lgcv"><canvas id="lg-cv"></canvas></div></div>
          <div class="card"><div class="lghead"><b>ตารางข้อมูล</b><span class="small muted" id="lg-tinfo"></span><span class="inline" style="gap:6px;margin-left:auto"><button class="btn s" id="lg-prev">‹ ใหม่กว่า</button><button class="btn s" id="lg-next">เก่ากว่า ›</button></span></div><div class="table-wrap" id="lg-tb"></div></div></section></div>`;
    if (items.length) { lgOff = 0; lgLoad(); }
  }
  const lgQ = () => { const r = lgRange(); return `keys=${encodeURIComponent(LG.sel.join(','))}&from=${Math.round(r.from)}&to=${Math.round(r.to)}`; };
  async function lgLoad() {
    if (lgChart) { lgChart.destroy(); lgChart = null; }
    if (!LG.sel.length) { $('#lg-info').textContent = 'ยังไม่ได้เลือกรายการ · ติ๊กเลือกทางซ้ายเพื่อแสดงข้อมูล'; $('#lg-tinfo').textContent = ''; $('#lg-tb').innerHTML = ''; $('#lg-prev').disabled = $('#lg-next').disabled = true; return; }
    const r = lgRange(), all = loggedItems(), meta = LG.sel.map((k, i) => { const x = all.find((y) => y.k === k); return { k, it: x.it, name: itemName(x.w, x.it) + ' · ' + (x.w.name || ''), unit: x.it.unit || '', color: colorOf(k, i, x.it) }; });
    $('#lg-info').textContent = 'กำลังโหลด …';
    try {
      const d = await api('GET', '/api/logs?points=1200&' + lgQ());
      if (view !== 'log') return;
      const cnt = Object.values(d.series).reduce((s, x) => s + x.count, 0), avg = Object.values(d.series).some((x) => x.bucket);
      $('#lg-info').textContent = `${fdt(r.from)} – ${fdt(r.to)} · ${cnt.toLocaleString()} จุด${avg ? ' (ช่วงยาว แสดงค่าเฉลี่ย)' : ''}`;
      lgChart = makeChart($('#lg-cv'), d.series, meta, { ...r, onView: lgViewChanged, tick: +LG.tick || 0 });
    } catch (e) { $('#lg-info').textContent = '⚠ ' + e.message; }
    lgTable();
  }
  // ลาก/ซูมกราฟแล้ว → โหลดข้อมูลช่วงใหม่ตามที่เห็นบนกราฟ
  let lgVT = null;
  function lgViewChanged({ chart }) {
    clearTimeout(lgVT);
    lgVT = setTimeout(() => {
      const x = chart.scales.x, now = Date.now(); let from = Math.round(x.min), to = Math.round(x.max);
      if (!LG.base) LG.base = { preset: LG.preset, from: LG.from, to: LG.to };   // จำช่วงเดิมไว้ให้ปุ่ม รีเซ็ตซูม
      LG.preset = 0; LG.from = from; LG.to = to; saveLG(); lgSyncInputs(); lgOff = 0; lgLoad();
    }, 350);
  }
  function lgSyncInputs() {
    const r = lgRange(), f = $('#lg-from'), t = $('#lg-to'); if (f) f.value = toLocalInput(r.from); if (t) t.value = toLocalInput(r.to);
    document.querySelectorAll('[data-lgp]').forEach((b) => b.classList.toggle('primary', LG.preset === +b.dataset.lgp));
    const nx = $('#lg-nx'); if (nx) nx.disabled = !!LG.preset;
  }
  // เลื่อนช่วงเวลา ◀ ▶ ทีละครึ่งช่วง
  function lgShift(dir) {
    const r = lgRange(), span = r.to - r.from, now = Date.now();
    let from = r.from + dir * span / 2, to = r.to + dir * span / 2;
    if (to >= now - 1000) { to = now; from = now - span; }
    LG.preset = 0; LG.from = Math.round(from); LG.to = Math.round(to); saveLG(); lgSyncInputs(); lgOff = 0; lgLoad();
  }
  async function lgTable() {
    const all = loggedItems();
    try {
      const d = await api('GET', `/api/logs/table?limit=200&offset=${lgOff}&` + lgQ());
      const dec = d.cols.map((c) => { const x = all.find((y) => y.k === c.k); return x ? x.it.decimals : 2; });
      $('#lg-tinfo').textContent = d.total ? `แถว ${lgOff + 1}–${Math.min(lgOff + 200, d.total)} จาก ${d.total.toLocaleString()}` : 'ไม่มีข้อมูลในช่วงนี้';
      $('#lg-tb').innerHTML = `<table class="t"><tr><th>วันที่ เวลา</th>${d.cols.map((c) => `<th>${esc(c.label)}${c.unit ? ` (${esc(c.unit)})` : ''}</th>`).join('')}</tr>${d.rows.map(([ts, vs]) => `<tr><td>${fdt(ts, true)}</td>${vs.map((v, i) => `<td>${v === null ? '–' : typeof v === 'number' ? fmt(dec[i], v) : esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
      $('#lg-prev').disabled = lgOff <= 0; $('#lg-next').disabled = lgOff + 200 >= d.total;
    } catch (e) { $('#lg-tb').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  document.addEventListener('click', (e) => {
    if (view !== 'log') return;
    const p = e.target.closest('[data-lgp]'); if (p) { LG.preset = +p.dataset.lgp; LG.base = null; saveLG(); return renderLog(); }
    if (e.target.id === 'lg-go') { const f = new Date($('#lg-from').value).getTime(), t = new Date($('#lg-to').value).getTime(); if (!(t > f)) return toast('ช่วงเวลาไม่ถูกต้อง', true); LG.preset = 0; LG.from = f; LG.to = t; LG.base = null; saveLG(); return renderLog(); }
    if (e.target.id === 'lg-pv') return lgShift(-1);
    if (e.target.id === 'lg-nx') return lgShift(1);
    if (e.target.id === 'lg-now') { const r = lgRange(), span = r.to - r.from, P = [3600000, 21600000, 86400000, 604800000, 2592000000]; LG.preset = P.find((x) => Math.abs(x - span) < 60000) || 0; if (!LG.preset) { LG.to = Date.now(); LG.from = LG.to - span; } LG.base = null; saveLG(); return renderLog(); }
    if (e.target.id === 'lg-rz') { if (LG.base) { Object.assign(LG, LG.base); LG.base = null; saveLG(); } return renderLog(); }
    if (e.target.id === 'lg-csv') { if (!LG.sel.length) return toast('เลือกรายการก่อน', true); location.href = '/api/logs/export?' + lgQ(); return; }
    if (e.target.id === 'lg-prev') { lgOff = Math.max(0, lgOff - 200); return lgTable(); }
    if (e.target.id === 'lg-next') { lgOff += 200; return lgTable(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'lg-tick') { LG.tick = +e.target.value; saveLG(); if (lgChart) { const x = lgChart.options.scales.x; x.afterBuildTicks = (ax) => timeTicks(ax, LG.tick); x.ticks.autoSkip = !LG.tick; lgChart.update('none'); } return; }
    if (e.target.dataset && e.target.dataset.lgcol && view === 'log') { setColU(e.target.dataset.lgcol, e.target.value); return lgLoad(); }
    const k = e.target.dataset && e.target.dataset.lgk; if (!k || view !== 'log') return;
    if (e.target.checked) { if (LG.sel.length >= 12) { e.target.checked = false; return toast('เลือกได้สูงสุด 12 รายการ', true); } LG.sel.push(k); } else LG.sel = LG.sel.filter((x) => x !== k);
    saveLG(); renderLog();
  });
  // อัปเดตกราฟอัตโนมัติทุก 1 นาที (ถ้าเป็นช่วงล่าสุด)
  setInterval(() => { if (view === 'log' && LG.preset && !document.hidden && !(lgChart && lgChart.isZoomedOrPanned && lgChart.isZoomedOrPanned())) lgLoad(); }, 60000);

  // ----- กราฟในการ์ด (รายการ "กราฟ") -----
  const chartCache = {}, chartObj = {};
  function drawCharts(root = document) {
    root.querySelectorAll('canvas[data-chart]').forEach((cv) => {
      const [wid, iid] = cv.dataset.chart.split(':'), w = W(wid), it = w && IT(w, iid); if (!it) return;
      const key = cv.dataset.chart, c = chartCache[key], all = loggedItems();
      const own = chartLines(it).filter((v) => +v.logInt > 0 || v.logInt === 'chg').map((v, i) => ({ k: w.id + ':' + v.id, it: v, name: v.lab.t, unit: v.unit || '', color: v.color || LCOL[i % LCOL.length] }));
      const meta = [...own, ...(it.lines || []).map((k, i) => { const x = all.find((y) => y.k === k); return x && { k, it: x.it, name: itemName(x.w, x.it), unit: x.it.unit || '', color: (it.lcol || {})[k] || LCOL[(own.length + i) % LCOL.length] }; }).filter(Boolean)];
      if (chartObj[key]) { try { chartObj[key].destroy(); } catch {} delete chartObj[key]; }
      if (!meta.length) return;
      const draw = (d) => { if (!cv.isConnected) return; const to = Date.now(), from = to - (+it.hours || 24) * 3600000; chartObj[key] = makeChart(cv, d.series, meta, { from, to, mini: true, fs: +stOf(w, iid + ':cv').size || 0, tc: 'rgba(255,255,255,.85)', gc: 'rgba(255,255,255,.18)', fill: true }); };
      if (c && Date.now() - c.t < 60000) return draw(c.d);
      const to = Date.now(), from = to - (+it.hours || 24) * 3600000;
      api('GET', `/api/logs?points=300&keys=${encodeURIComponent(meta.map((m) => m.k).join(','))}&from=${from}&to=${to}`).then((d) => { chartCache[key] = { t: Date.now(), d }; draw(d); }).catch(() => {});
    });
  }
  setInterval(() => { if (view === 'site' && !editing && !document.hidden) drawCharts(); }, 60000);

  // =============== Scene: สั่งงานอัตโนมัติ ===============
  let SCN = { list: [], site: '', tab: 'list', hist: null, hoff: 0, hscene: '' }, SC = null;
  const DAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  const OPS = [['>', 'มากกว่า (>)'], ['>=', 'มากกว่าหรือเท่ากับ (≥)'], ['<', 'น้อยกว่า (<)'], ['<=', 'น้อยกว่าหรือเท่ากับ (≤)'], ['=', 'เท่ากับ (=)'], ['!=', 'ไม่เท่ากับ (≠)'], ['between', 'อยู่ระหว่าง'], ['outside', 'อยู่นอกช่วง']];
  const CTYPE = [['val', '📈 ค่าจากการ์ด'], ['time', '⏰ ถึงเวลา'], ['range', '🕒 อยู่ในช่วงเวลา'], ['offline', '📴 ไม่มีข้อมูล (Offline)']];
  const ATYPE = [['item', '🎛 สั่งรายการในการ์ด'], ['mqtt', '📡 ส่ง MQTT เอง'], ['tg', '✈️ แจ้ง Telegram'], ['wait', '⏳ รอ (หน่วงเวลา)']];
  const scSites = () => cfg.sites.filter((s) => canEdit(s.id));
  const siteCards = (sid) => cfg.widgets.filter((w) => w.type === 'card' && siteOfW(w) === sid);
  const condItems = (sid) => siteCards(sid).flatMap((w) => allItems(w).filter((it) => ['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'].includes(it.t)).map((it) => ({ k: w.id + ':' + it.id, w, it, label: `${w.name || 'การ์ด'} · ${itemName(w, it)}` })));
  const ctlItems = (sid) => siteCards(sid).flatMap((w) => (w.items || []).filter((it) => ['sw', 'btn', 'inp'].includes(it.t) && String(it.cmdTopic || '').trim()).map((it) => ({ k: w.id + ':' + it.id, w, it, label: `${w.name || 'การ์ด'} · ${itemName(w, it)}` })));
  const findK = (k) => { const [wid, iid] = String(k || '').split(':'), w = W(wid); const it = w && allItems(w).find((x) => x.id === iid); return it ? { w, it, label: `${w.name || 'การ์ด'} · ${itemName(w, it)}` } : null; };
  function cmdsOf(it) {
    if (!it) return [];
    if (it.t === 'sw') return [['on', 'สั่ง ON'], ['off', 'สั่ง OFF']];
    if (it.t === 'inp') return [['set', 'ตั้งค่าเป็น']];
    const m = it.mode || 'push';
    if (m === 'toggle') return [['on', 'สั่ง ON'], ['off', 'สั่ง OFF']];
    if (m === 'momentary') return [['press', 'กด (Press)'], ['release', 'ปล่อย (Release)']];
    return [['press', 'กดปุ่ม']];
  }
  const curOf = (k) => { const x = findK(k); if (!x) return null; const v = lv(x.w, x.it); return v ? v.v : null; };
  const daysTxt = (d) => (Array.isArray(d) && d.length && d.length < 7 ? ' (' + d.slice().sort().map((x) => DAYS[x]).join(' ') + ')' : '');
  function condTxt(c) {
    if (c.type === 'time') return `ถึงเวลา ${c.at || '-'}${daysTxt(c.days)}`;
    if (c.type === 'range') return `อยู่ในช่วง ${c.from || '-'}–${c.to || '-'}${daysTxt(c.days)}`;
    const x = findK(c.key), n = x ? x.label : '⚠ รายการที่ถูกลบ';
    if (c.type === 'offline') return `${n} ไม่มีข้อมูลเกิน ${c.min || 5} นาที`;
    const op = { '>': '>', '>=': '≥', '<': '<', '<=': '≤', '=': '=', '!=': '≠' }[c.op];
    return op ? `${n} ${op} ${c.v}` : `${n} ${c.op === 'between' ? 'อยู่ระหว่าง' : 'อยู่นอกช่วง'} ${c.v}–${c.v2}`;
  }
  function actTxt(a) {
    if (a.type === 'item') { const x = findK(a.key); return `${x ? x.label : '⚠ รายการที่ถูกลบ'} → ${a.cmd === 'set' ? 'ตั้งค่า ' + a.value : String(a.cmd).toUpperCase()}`; }
    if (a.type === 'mqtt') { const o = [Number(a.qos) === 1 ? 'QoS1' : '', a.retain ? 'Retain' : ''].filter(Boolean).join(','); return `MQTT ${a.topic} = ${a.payload}${o ? ` [${o}]` : ''}`; }
    if (a.type === 'tg') return 'แจ้ง Telegram';
    if (a.type === 'wait') return `รอ ${a.sec} วินาที`;
    return a.type;
  }
  async function loadScenes() { try { SCN.list = (await api('GET', '/api/scenes')).scenes; } catch (e) { toast(e.message, true); } }
  async function renderScene() {
    const sites = scSites();
    if (!sites.length) { $('#pg').innerHTML = '<div class="card empty2"><h3>ไม่มีสิทธิ์จัดการ Scene</h3><p>เฉพาะผู้ดูแลระบบ และผู้ดูแลโรง (เฉพาะโรงตัวเอง)</p></div>'; return; }
    if (!sites.find((s) => s.id === SCN.site)) SCN.site = sites[0].id;
    await loadScenes(); if (view !== 'scene') return;
    const list = SCN.list.filter((s) => s.site === SCN.site);
    $('#pg').innerHTML = `<div class="card scbar"><label class="inline" style="gap:8px">🏭 โรง <select id="sc-site">${sites.map((s) => `<option value="${esc(s.id)}" ${s.id === SCN.site ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <div class="inline" style="gap:6px"><button class="btn s ${SCN.tab === 'list' ? 'primary' : ''}" data-sctab="list">🤖 Scene ทั้งหมด (${list.length})</button><button class="btn s ${SCN.tab === 'hist' ? 'primary' : ''}" data-sctab="hist">📜 ประวัติการทำงาน</button></div>
        <span style="flex:1"></span><button class="btn primary" data-scnew>＋ สร้าง Scene</button></div>
      <div id="sc-body"></div>`;
    if (SCN.tab === 'hist') return scHist();
    $('#sc-body').innerHTML = !list.length ? `<div class="card empty2"><h3>ยังไม่มี Scene ในโรงนี้</h3><p>Scene = สั่งงานอัตโนมัติ เช่น “ถ้า อุณหภูมิ > 50 → สั่งพัดลม ON · พออุณหภูมิลดลง → สั่ง OFF” หรือ “ทุกวัน 08:00 → เปิดปั๊ม”<br>กด <b>＋ สร้าง Scene</b> เพื่อเริ่ม</p></div>`
      : `<div class="sclist">${list.map((s) => { const on = s.status && s.status.on; return `<div class="card scitem ${s.enabled ? '' : 'off'}">
        <div class="schead"><label class="tgl" title="${s.enabled ? 'กำลังใช้งาน · กดเพื่อปิด' : 'ปิดอยู่ · กดเพื่อเปิดใช้งาน'}"><input type="checkbox" data-scen="${esc(s.id)}" ${s.enabled ? 'checked' : ''}><span></span></label>
          <b class="scname">${esc(s.name)}</b><span class="scpill ${s.manualOnly ? 'wait' : !s.enabled ? '' : on ? 'on' : 'wait'}">${s.manualOnly ? '⚡ Manual / Macro' : !s.enabled ? 'ปิดอยู่' : on ? '● เงื่อนไขเป็นจริง' : '○ รอเงื่อนไข'}</span>
          <span style="flex:1"></span><button class="btn s" data-sctest="${esc(s.id)}" title="สั่งงานตามรายการ “เมื่อเงื่อนไขเป็นจริง” ทันที (สั่งอุปกรณ์จริง)">▶ ทดสอบ</button><button class="btn s" data-scedit="${esc(s.id)}">✎ แก้ไข</button><button class="btn s" data-scdup="${esc(s.id)}" title="สร้าง Scene ใหม่โดยคัดลอกการตั้งค่าทั้งหมดจากอันนี้">⧉ คัดลอก</button><button class="btn s danger" data-scdelid="${esc(s.id)}">🗑</button></div>
        <div class="scsum">${s.manualOnly ? '<div><span class="sclab">สั่งงาน</span><span class="sctag soft">กดจากปุ่ม Scene บน Dashboard</span></div>' : `<div><span class="sclab">ถ้า${s.conds.length > 1 ? (s.logic === 'or' ? ' (ข้อใดข้อหนึ่ง)' : ' (ทุกข้อ)') : ''}</span>${s.conds.map((c) => `<span class="sctag">${esc(condTxt(c))}</span>`).join('')}${+s.delaySec ? `<span class="sctag soft">ต่อเนื่อง ${s.delaySec} วิ.</span>` : ''}</div>`}
          ${s.actions.length ? `<div><span class="sclab">สั่ง</span>${s.actions.map((a) => `<span class="sctag act">${esc(actTxt(a))}</span>`).join('')}</div>` : ''}
          ${s.offActions.length ? `<div><span class="sclab">สั่งกลับเมื่อ</span>${s.offMode === 'cond' ? (s.offConds || []).map((c) => `<span class="sctag">${esc(condTxt(c))}</span>`).join(s.offLogic === 'or' ? ' หรือ ' : '') : '<span class="sctag soft">เงื่อนไขด้านบนหายไป</span>'}${+s.offDelaySec ? `<span class="sctag soft">ต่อเนื่อง ${s.offDelaySec} วิ.</span>` : ''}</div><div><span class="sclab">สั่งกลับ</span>${s.offActions.map((a) => `<span class="sctag act2">${esc(actTxt(a))}</span>`).join('')}</div>` : ''}
          ${s.days && s.days.length || s.from ? `<div><span class="sclab">ทำงานเฉพาะ</span><span class="sctag soft">${s.from && s.to ? `${s.from}–${s.to}` : 'ทั้งวัน'}${daysTxt(s.days)}</span></div>` : ''}</div>
        <div class="small muted">สั่งงานล่าสุด: ${s.status && s.status.last ? `${fdt(s.status.last, true)} (${ago(s.status.last)})` : '–'}</div></div>`; }).join('')}</div>`;
  }
  async function scHist() {
    const list = SCN.list.filter((s) => s.site === SCN.site);
    $('#sc-body').innerHTML = `<div class="card"><div class="lghead"><select id="sc-hf"><option value="">ทุก Scene</option>${list.map((s) => `<option value="${esc(s.id)}" ${SCN.hscene === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select><span class="small muted" id="sc-hinfo"></span>
      <span class="inline" style="gap:6px;margin-left:auto"><button class="btn s" data-schoff="-1">‹ ใหม่กว่า</button><button class="btn s" data-schoff="1">เก่ากว่า ›</button></span></div><div class="table-wrap" id="sc-htb">กำลังโหลด …</div></div>`;
    try {
      const d = await api('GET', `/api/scenes/log?site=${encodeURIComponent(SCN.site)}&scene=${encodeURIComponent(SCN.hscene)}&offset=${SCN.hoff}&limit=100`);
      const ph = (p) => { const [a, ...b] = String(p).split(':'), by = b.join(':'); return (a === 'off' ? '<span class="sctag act2">สั่งกลับ</span>' : '<span class="sctag act">เงื่อนไขเป็นจริง</span>') + (by ? `<br><small class="muted">${esc(by)}</small>` : ''); };
      $('#sc-hinfo').textContent = d.total ? `แถว ${SCN.hoff + 1}–${Math.min(SCN.hoff + 100, d.total)} จาก ${d.total.toLocaleString()}` : 'ยังไม่มีประวัติ';
      $('#sc-htb').innerHTML = `<table class="t"><tr><th>วันที่ เวลา</th><th>Scene</th><th>สาเหตุ</th><th>คำสั่ง</th><th>ผล</th></tr>${d.rows.map((r) => `<tr><td style="white-space:nowrap">${fdt(r.ts, true)}</td><td>${esc(r.name)}</td><td>${ph(r.phase)}</td><td>${esc(r.detail)}</td><td>${r.ok ? '<b style="color:#2E9E5B">✓ สำเร็จ</b>' : `<b style="color:#C0392B">✗ ไม่สำเร็จ</b><br><small>${esc(r.err)}</small>`}</td></tr>`).join('')}</table>`;
      document.querySelector('[data-schoff="-1"]').disabled = SCN.hoff <= 0; document.querySelector('[data-schoff="1"]').disabled = SCN.hoff + 100 >= d.total;
    } catch (e) { $('#sc-htb').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  // ----- ฟอร์ม Scene -----
  const NEWCOND = (t = 'val') => ({ type: t, key: '', op: '>', v: '', v2: '', hyst: '', at: '08:00', from: '08:00', to: '17:00', min: '5', days: [] });
  const NEWACT = (t = 'item') => ({ type: t, key: '', cmd: 'on', value: '', broker: '', topic: '', payload: '', qos: 0, retain: false, text: '', sec: 5 });
  function scOpen(s) {
    SC = s ? JSON.parse(JSON.stringify(s)) : { site: SCN.site, name: '', enabled: true, logic: 'and', conds: [NEWCOND()], actions: [NEWACT()], offActions: [], offMode: 'auto', offLogic: 'and', offConds: [], offDelaySec: 0, delaySec: 0, cooldownSec: 0, days: [], from: '', to: '' };
    delete SC.status; scDraw(); $('#mask').classList.add('show');
  }
  // คำอธิบาย + ตัวอย่าง (กด ? เพื่อดู) · คีย์ = c.(เงื่อนไข) / a.(คำสั่ง) / s.(ทั่วไป) + ชื่อช่อง
  const SCHELP = {
    's.name': 'ตั้งชื่อให้รู้ว่า Scene นี้ทำอะไร<br>ตัวอย่าง: <b>เปิดพัดลมเมื่อร้อน</b> · <b>เปิดปั๊มน้ำตอนเช้า</b> · <b>แจ้งเตือนเมื่อ PLC หลุด</b>',
    's.site': 'โรงที่ Scene นี้ทำงาน · เปลี่ยนโรงแล้วรายการที่เลือกไว้จะถูกล้าง (เพราะเป็นการ์ดของโรงอื่น)',
    's.delaySec': 'เงื่อนไขต้องเป็นจริง <b>ต่อเนื่อง</b> นานเท่านี้ก่อน ถึงจะสั่ง · กันค่ากระชากชั่วครู่<br>ตัวอย่าง: <b>0</b> = สั่งทันที · <b>10</b> = ต้องเกินค่าที่ตั้งติดกัน 10 วินาที ถ้าลดลงก่อนจะนับใหม่',
    's.cooldownSec': 'หลังสั่งไปแล้ว ต้องเว้นอย่างน้อยเท่านี้ ถึงจะสั่งครั้งต่อไปได้ · กันสั่งรัวเมื่อค่าแกว่งไปมา<br>ตัวอย่าง: <b>60</b> = สั่ง ON แล้ว ภายใน 1 นาทีจะไม่สั่ง ON ซ้ำ (ระบบบังคับขั้นต่ำ 2 วินาทีอยู่แล้ว)',
    's.offMode': '<b>เงื่อนไข ① ไม่เป็นจริงแล้ว</b> = เช่น ① ค่า > 45 → พอค่าลง ≤ 45 ก็สั่งกลับเลย<br><b>ตั้งเงื่อนไขเอง</b> = กำหนดจุดสั่งกลับแยก เช่น ① ค่า > 45 สั่ง ON · ③ ค่า < 30 สั่ง OFF (ระหว่าง 30–45 คงสถานะเดิม)',
    's.offDelaySec': 'เงื่อนไขสั่งกลับต้องเป็นจริงต่อเนื่องนานเท่านี้ก่อนถึงจะสั่งกลับ<br>ตัวอย่าง: <b>300</b> = ค่าต้องลดลงติดกัน 5 นาที ถึงสั่ง OFF (กันพัดลมเปิดๆ ปิดๆ)',
    's.from': 'ให้ Scene ทำงานเฉพาะช่วงเวลานี้ · ว่างทั้งคู่ = ตลอด 24 ชม.<br>ตัวอย่าง: <b>08:00 – 17:00</b> = เวลาทำงาน · <b>22:00 – 06:00</b> = ช่วงกลางคืน (ข้ามเที่ยงคืนได้)<br>ออกนอกช่วงเวลา = นับว่าเงื่อนไขไม่เป็นจริง',
    's.to': 'เวลาสิ้นสุดช่วงที่ให้ Scene ทำงาน (ดูตัวอย่างที่ช่อง “ตั้งแต่”)',
    's.logic': '<b>ทุกข้อเป็นจริง (AND)</b> = ต้องเป็นจริงพร้อมกันทุกข้อ เช่น อุณหภูมิ > 40 <u>และ</u> อยู่ในช่วง 08:00–17:00<br><b>ข้อใดข้อหนึ่ง (OR)</b> = ข้อไหนเป็นจริงก็สั่ง เช่น อุณหภูมิ > 40 <u>หรือ</u> ความชื้น > 80',
    'c.type': '<b>📈 ค่าจากการ์ด</b> = เทียบค่าที่อ่านได้ เช่น อุณหภูมิ > 45<br><b>⏰ ถึงเวลา</b> = สั่งครั้งเดียวตอนถึงเวลา เช่น ทุกวัน 08:00<br><b>🕒 อยู่ในช่วงเวลา</b> = เป็นจริงตลอดช่วง เช่น 08:00–17:00 (เข้าช่วง = สั่ง · ออกช่วง = สั่งกลับ)<br><b>📴 ไม่มีข้อมูล</b> = อุปกรณ์เงียบเกินกี่นาที เช่น PLC หลุด',
    'c.key': 'เลือกค่าจากการ์ดในโรงนี้ (แสดงเป็น ชื่อการ์ด · ชื่อรายการ) · ระบบใช้ค่าหลัง Scale แล้ว<br>ปุ่ม / ON-OFF: <b>ON = 1 · OFF = 0</b> · ข้อความตามค่า: ใช้ค่าดิบที่รับมา (เช่น 0, 1, 2)',
    'c.op': '<b>&gt;</b> มากกว่า · <b>≥</b> มากกว่าหรือเท่ากับ · <b>&lt;</b> น้อยกว่า · <b>≤</b> น้อยกว่าหรือเท่ากับ<br><b>=</b> เท่ากับ (ใช้กับข้อความได้ เช่น RUN) · <b>≠</b> ไม่เท่ากับ<br><b>อยู่ระหว่าง</b> 20–30 = ค่า 20 ถึง 30 · <b>อยู่นอกช่วง</b> 20–30 = ต่ำกว่า 20 หรือเกิน 30',
    'c.v': 'ตัวเลขหรือข้อความที่จะเทียบ<br>ตัวอย่าง: <b>45</b> · <b>12.5</b> · <b>1</b> (= ON) · <b>RUN</b> (ใช้กับ = / ≠)',
    'c.v2': 'ค่าสูงของช่วง (ใช้กับ อยู่ระหว่าง / อยู่นอกช่วง) เช่น ค่าต่ำ 20 · ค่าสูง 30',
    'c.hyst': 'ระยะกันแกว่ง (Deadband) · ไม่ใส่ = 0<br>ตัวอย่าง: <b>&gt; 50</b> และ Hysteresis <b>2</b> → เป็นจริงเมื่อเกิน 50 แต่จะกลับเป็นเท็จเมื่อลดต่ำกว่า <b>48</b><br>ค่าที่แกว่ง 49.9 ↔ 50.1 จะไม่ทำให้สั่ง ON/OFF รัว',
    'c.at': 'เวลาที่จะสั่ง (24 ชม.) · เป็นจริงแค่ 1 นาทีนั้น<br>ตัวอย่าง: <b>08:00</b> เลือกวัน จ–ศ = เปิดปั๊มทุกเช้าวันทำงาน<br>ถ้าต้องการเปิดเช้า-ปิดเย็น ใช้ “อยู่ในช่วงเวลา” แทน',
    'c.from': 'เวลาเริ่มช่วง · เข้าช่วง = เงื่อนไขเป็นจริง (สั่ง) · ออกช่วง = เงื่อนไขหายไป (สั่งกลับ)<br>ตัวอย่าง: <b>08:00 – 17:00</b> เปิดไฟ · <b>22:00 – 06:00</b> ข้ามเที่ยงคืนได้',
    'c.to': 'เวลาสิ้นสุดช่วง (ไม่นับนาทีนี้) เช่น 17:00 = ถึง 16:59',
    'c.min': 'ถ้าไม่มีค่าใหม่เข้ามาเกินกี่นาที ให้ถือว่า Offline<br>ตัวอย่าง: <b>5</b> = เงียบเกิน 5 นาที · ใส่ทศนิยมได้ เช่น <b>0.5</b> = 30 วินาที<br>ใช้คู่กับ “แจ้ง Telegram” เพื่อเตือนเมื่ออุปกรณ์หลุด',
    'a.type': '<b>🎛 สั่งรายการในการ์ด</b> = ใช้ปุ่ม / ON-OFF / ป้อนค่าที่สร้างไว้แล้ว (ใช้ Topic/Payload เดิม)<br><b>📡 ส่ง MQTT เอง</b> = พิมพ์ Topic และ Payload เอง<br><b>✈️ แจ้ง Telegram</b> = ส่งข้อความถึงผู้รับของโรงนี้<br><b>⏳ รอ</b> = หน่วงก่อนทำคำสั่งถัดไป เช่น เปิดวาล์ว → รอ 5 วิ → เปิดปั๊ม',
    'a.key': 'เลือกปุ่ม / ON-OFF / ป้อนค่า ในโรงนี้ที่ตั้ง Topic สั่งงานไว้แล้ว<br>ระบบจะส่งเหมือนกดจากหน้า Dashboard ทุกอย่าง',
    'a.cmd': '<b>ON-OFF</b>: สั่ง ON / สั่ง OFF<br><b>ปุ่มกด</b>: กดปุ่ม (ส่ง Payload ตอนกด) · ปุ่มค้าง: กด / ปล่อย<br><b>ป้อนค่า</b>: ตั้งค่าเป็นตัวเลขที่กำหนด',
    'a.value': 'ค่าที่จะส่ง (ค่าจริง · ระบบแปลงกลับเป็น Raw ตาม Scale ให้เอง) ต้องอยู่ในช่วงต่ำสุด–สูงสุดของรายการ<br>ตัวอย่าง: <b>50</b> = ตั้งความถี่ 50 Hz',
    'a.broker': 'Broker ที่จะส่งข้อความไป · ว่าง = ใช้ Broker หลักของโรง',
    'a.topic': 'Topic ที่จะส่ง (ต้องตรงกับที่ PLC/อุปกรณ์ Subscribe ไว้)<br>ตัวอย่าง: <b>PLC/Fan/Set</b> · <b>factory/line1/pump/cmd</b>',
    'a.payload': 'ข้อความที่จะส่ง<br>ตัวอย่าง: <b>1</b> · <b>ON</b> · <b>{"Value":1}</b> · <b>{"cmd":"start","speed":50}</b>',
    'a.qos': '<b>QoS 0</b> = ส่งครั้งเดียวเร็วที่สุด (ค่าเริ่มต้น)<br><b>QoS 1</b> = Broker ยืนยันการรับข้อความ เหมาะกับคำสั่งสำคัญ',
    'a.retain': '<b>Retain</b> = ให้ Broker จำค่าล่าสุดไว้ ส่งต่อให้อุปกรณ์ทันทีเมื่อกลับมาเชื่อมต่อใหม่ (เหมาะกับ Setpoint · ไม่แนะนำกับปุ่ม Push)',
    'a.sec': 'รอกี่วินาทีก่อนทำคำสั่งถัดไป (สูงสุด 3600)<br>ตัวอย่าง: สั่งวาล์ว ON → <b>รอ 5</b> → สั่งปั๊ม ON',
    'a.text': 'ข้อความที่จะส่ง Telegram · ว่าง = ข้อความมาตรฐาน · ใช้ตัวแปรได้:<br><code>{scene}</code> ชื่อ Scene · <code>{site}</code> ชื่อโรง · <code>{time}</code> วันเวลา · <code>{state}</code> เงื่อนไขเป็นจริง / เงื่อนไขหายไป<br>ตัวอย่าง: <b>🔥 {site}: อุณหภูมิสูง เปิดพัดลมแล้ว ({time})</b>',
  };
  const shq = (k) => (SCHELP[k] ? `<span class="hq" data-schq title="ดูคำอธิบาย / ตัวอย่าง">?</span><span class="hbox schb">${SCHELP[k]}</span>` : '');
  const skey = (p) => { const a = p.split('.'); return (/^(conds|offConds)$/.test(a[0]) ? 'c.' : /^(actions|offActions)$/.test(a[0]) ? 'a.' : 's.') + a[a.length - 1]; };
  const sget = (p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), SC);
  const sset = (p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((o, k) => (o[k] = o[k] || {}), SC)[last] = v; };
  const sIn = (p, label, ph = '', type = 'text', extra = '') => `<label class="f">${label}${label ? shq(skey(p)) : ''}<input data-sk="${p}" type="${type}" value="${esc(sget(p) ?? '')}" placeholder="${esc(ph)}" ${extra}></label>`;
  const sSel = (p, label, opts, cur) => { const o = `<select data-sk="${p}" ${label ? '' : 'style="flex:1;min-width:0"'}>${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`; return label ? `<label class="f">${label}${shq(skey(p))}${o}</label>` : `<label class="f scnol">${o}${shq(skey(p))}</label>`; };
  const dayPick = (p, d) => `<div class="scdays">${DAYS.map((n, i) => `<label><input type="checkbox" data-scday="${p}" value="${i}" ${(d || []).map(Number).includes(i) ? 'checked' : ''}><span>${n}</span></label>`).join('')}<small class="muted">ไม่เลือก = ทุกวัน</small></div>`;
  function condRow(c, i, L = 'conds') {
    const p = L + '.' + i, its = condItems(SC.site);
    const itemSel = (lab) => sSel(p + '.key', lab, [['', '— เลือกรายการ —'], ...its.map((x) => [x.k, x.label])], c.key);
    let body = '';
    if (c.type === 'val') {
      const cv = c.key ? curOf(c.key) : null, num = !['=', '!='].includes(c.op);
      body = `${itemSel('รายการ')}${c.key ? `<div class="small muted" style="margin:-4px 0 6px">ค่าตอนนี้: <b>${cv === null || cv === undefined ? '–' : esc(cv)}</b>${(findK(c.key) || {}).it && ['sw', 'btn'].includes(findK(c.key).it.t) ? ' · ปุ่ม/ON-OFF: ON = 1, OFF = 0' : ''}</div>` : ''}
        <div class="frow" style="grid-template-columns:1.3fr 1fr ${['between', 'outside'].includes(c.op) ? '1fr ' : ''}${num ? '1fr' : ''}">${sSel(p + '.op', 'เงื่อนไข', OPS, c.op)}${sIn(p + '.v', ['between', 'outside'].includes(c.op) ? 'ค่าต่ำ' : 'ค่า', 'เช่น 50')}${['between', 'outside'].includes(c.op) ? sIn(p + '.v2', 'ค่าสูง', 'เช่น 80') : ''}${num ? sIn(p + '.hyst', 'Hysteresis', '0', 'number', 'min="0" title="กันสั่งรัว: เช่น > 50 และ Hysteresis 2 → เป็นจริงที่ 50 แต่จะกลับเป็นเท็จเมื่อต่ำกว่า 48"') : ''}</div>`;
    } else if (c.type === 'time') body = `<div class="frow" style="grid-template-columns:160px 1fr">${sIn(p + '.at', 'เวลา', '', 'time')}<div></div></div>${dayPick(p, c.days)}`;
    else if (c.type === 'range') body = `<div class="frow" style="grid-template-columns:160px 160px 1fr">${sIn(p + '.from', 'ตั้งแต่', '', 'time')}${sIn(p + '.to', 'ถึง', '', 'time')}<div></div></div>${dayPick(p, c.days)}`;
    else body = `${itemSel('รายการ')}${sIn(p + '.min', 'ไม่มีข้อมูลเข้ามาเกิน (นาที)', '5', 'number', 'min="0.1" step="0.5"')}`;
    return `<div class="scrow"><div class="scrh"><span class="scno">${i + 1}</span>${sSel(p + '.type', '', CTYPE, c.type)}<button type="button" class="btn s" data-scrm="${L}.${i}" title="ลบเงื่อนไขนี้">✕</button></div>${body}</div>`;
  }
  function actRow(a, i, L) {
    const p = L + '.' + i; let body = '';
    if (a.type === 'item') {
      const its = ctlItems(SC.site), x = findK(a.key), cmds = cmdsOf(x && x.it);
      if (cmds.length && !cmds.find((c) => c[0] === a.cmd)) a.cmd = cmds[0][0];
      body = `${sSel(p + '.key', 'รายการที่จะสั่ง (ปุ่ม / ON-OFF / ป้อนค่า)', [['', '— เลือกรายการ —'], ...its.map((y) => [y.k, y.label])], a.key)}
        ${x ? `<div class="frow" style="grid-template-columns:1fr ${a.cmd === 'set' ? '1fr' : ''}">${sSel(p + '.cmd', 'คำสั่ง', cmds, a.cmd)}${a.cmd === 'set' ? sIn(p + '.value', `ค่า (${esc(x.it.min)} – ${esc(x.it.max)}${x.it.unit ? ' ' + esc(x.it.unit) : ''})`, '', 'number') : ''}</div>` : ''}
        ${!its.length ? '<div class="hint">โรงนี้ยังไม่มีปุ่ม / ON-OFF / ป้อนค่า ที่ตั้ง Topic สั่งงานไว้</div>' : ''}`;
    } else if (a.type === 'mqtt') {
      body = `${sSel(p + '.broker', 'MQTT Broker', [['', '(Broker หลักของโรง)'], ...cfg.brokers.map((b) => [b.id, `${b.name}${b.host ? ` (${b.host}:${b.port})` : ''}`])], a.broker)}${sIn(p + '.topic', 'Topic', 'เช่น plc/line1/fan/set')}${sIn(p + '.payload', 'Payload', 'เช่น 1 หรือ {"cmd":"on"}')}
        <div class="frow">${sSel(p + '.qos', 'QoS', [['0', 'QoS 0 (ส่งเร็ว · ปกติ)'], ['1', 'QoS 1 (ยืนยันส่งถึง Broker)']], Number(a.qos) === 1 ? '1' : '0')}${sSel(p + '.retain', 'Retain', [['', 'ไม่ Retain (ปกติ)'], ['1', 'Retain (ค้างค่าที่ Broker)']], a.retain ? '1' : '')}</div>`;
    } else if (a.type === 'tg') {
      body = `<label class="f">ข้อความ (ว่าง = ใช้ข้อความมาตรฐาน)${shq('a.text')}<textarea data-sk="${p}.text" rows="3" placeholder="🤖 Scene {scene} ทำงาน&#10;🏭 {site}&#10;🕒 {time}">${esc(a.text || '')}</textarea></label><div class="small muted">ตัวแปร: <code>{scene}</code> ชื่อ Scene · <code>{site}</code> โรง · <code>{time}</code> เวลา · <code>{state}</code> เงื่อนไขเป็นจริง/หายไป · ส่งถึงผู้รับในหน้า Telegram ที่ดูแลโรงนี้</div>`;
    } else body = `<div class="frow" style="grid-template-columns:180px 1fr">${sIn(p + '.sec', 'รอ (วินาที)', '5', 'number', 'min="0" max="3600"')}<div class="small muted" style="align-self:center">แล้วค่อยทำคำสั่งถัดไป</div></div>`;
    const n = (SC[L] || []).length;
    return `<div class="scrow act"><div class="scrh"><span class="scno">${i + 1}</span>${sSel(p + '.type', '', ATYPE, a.type)}<button type="button" class="btn s" data-scmv="${L}.${i}.-1" ${i ? '' : 'disabled'}>↑</button><button type="button" class="btn s" data-scmv="${L}.${i}.1" ${i < n - 1 ? '' : 'disabled'}>↓</button><button type="button" class="btn s" data-scrm="${L}.${i}" title="ลบคำสั่งนี้">✕</button></div>${body}</div>`;
  }
  const logicSeg = (k) => ` <span class="inline" style="gap:4px;align-items:center">${shq('s.logic').split('<span class="hbox">')[0]}</span><span class="fseg" style="display:inline-flex;margin-left:8px">${[['and', 'ทุกข้อเป็นจริง (AND)'], ['or', 'ข้อใดข้อหนึ่งเป็นจริง (OR)']].map(([v, t]) => `<button type="button" data-sklogic="${k}:${v}" class="${(SC[k] || 'and') === v ? 'on' : ''}">${t}</button>`).join('')}</span>`;
  function scDraw() {
    const s = SC, scroll = $('#mask').scrollTop;
    $('#modal').innerHTML = `<h3>${s.id ? 'แก้ไข Scene' : s._copy ? 'คัดลอก Scene' : 'สร้าง Scene'}</h3>${s._copy ? '<div class="gpmiss" style="margin-top:0">⧉ คัดลอกการตั้งค่ามาแล้ว · แก้ส่วนที่ต้องการ แล้วกด <b>บันทึก</b> เพื่อสร้างเป็น Scene ใหม่ (ยังไม่เปิดใช้งาน · ติ๊ก “เปิดใช้งาน” ถ้าพร้อมใช้)</div>' : ''}
      <div class="scex"><span class="hq" data-schq>?</span> <b>ตัวอย่างการตั้ง Scene</b> <small class="muted">(กด ? เพื่อดู)</small><span class="hbox">
        <b>1) เปิดพัดลมเมื่อร้อน ปิดเมื่อเย็นลง</b><br>① ค่าจากการ์ด: อุณหภูมิ <b>&gt; 45</b> · Hysteresis 2 · ต่อเนื่อง 10 วิ<br>② สั่งรายการในการ์ด: พัดลม → <b>สั่ง ON</b><br>③ สั่งกลับเมื่อ: ตั้งเงื่อนไขเอง → อุณหภูมิ <b>&lt; 35</b> · คำสั่ง: พัดลม → <b>สั่ง OFF</b><br><br>
        <b>2) เปิดปั๊มเวลาทำงาน</b><br>① อยู่ในช่วงเวลา <b>08:00 – 17:00</b> วัน จ–ศ<br>② ปั๊ม → สั่ง ON · ③ สั่งกลับเมื่อ: เงื่อนไข ① ไม่เป็นจริงแล้ว → ปั๊ม → สั่ง OFF<br><br>
        <b>3) แจ้งเตือนเมื่อ PLC หลุด</b><br>① ไม่มีข้อมูล: สถานะ PLC เกิน <b>5</b> นาที<br>② แจ้ง Telegram: <b>⚠️ {site}: PLC ไม่ส่งข้อมูล ({time})</b><br>③ ตั้งเงื่อนไขเอง: ไม่ต้องมี · หรือใช้ เงื่อนไข ① ไม่เป็นจริงแล้ว → แจ้ง Telegram “PLC กลับมาแล้ว”<br><br>
        <b>4) ระดับน้ำต่ำ → เปิดวาล์วก่อนแล้วค่อยเปิดปั๊ม</b><br>① ระดับน้ำ <b>&lt; 20</b> และ (AND) ปั๊ม = <b>0</b> (OFF)<br>② วาล์ว → ON · ⏳ รอ 5 วิ · ปั๊ม → ON · ป้อนค่า ความถี่ → ตั้งค่าเป็น <b>45</b></span></div>
      <div class="frow" style="grid-template-columns:2fr 1fr">${sIn('name', 'ชื่อ Scene', 'เช่น เปิดพัดลมเมื่อร้อน')}${sSel('site', 'โรง', scSites().map((x) => [x.id, x.name]), s.site)}</div>
      <div class="inline" style="gap:18px;margin:4px 0 10px;flex-wrap:wrap">
        <label class="inline" style="gap:8px"><input type="checkbox" data-scbool="enabled" ${s.enabled ? 'checked' : ''}> เปิดใช้งาน Scene นี้</label>
        <label class="inline" style="gap:8px"><input type="checkbox" data-scbool="manualOnly" ${s.manualOnly ? 'checked' : ''}> ⚡ โหมดปุ่มกดล้วน (Manual / Macro · ไม่ต้องตั้งเงื่อนไขอัตโนมัติ)</label>
      </div>
      ${s.manualOnly ? '<div class="hint" style="margin-bottom:10px">โหมดปุ่มกดล้วน: Scene นี้จะไม่ทำงานเองอัตโนมัติ แต่สามารถผูกกับ <b>ปุ่ม Scene / Macro</b> บนหน้า Dashboard ให้ operator กดรันได้ทันที</div>' : `<div class="scsec"><div class="scsech">① เงื่อนไข${s.conds.length > 1 ? logicSeg('logic') : ''}</div>${s.conds.length > 1 ? `<span class="hbox">${SCHELP['s.logic']}</span>` : ''}
        ${s.conds.map((c, i) => condRow(c, i, 'conds')).join('')}<button type="button" class="btn s" data-scadd="conds">＋ เพิ่มเงื่อนไข</button>
        <div class="frow" style="margin-top:10px">${sIn('delaySec', 'เงื่อนไขต้องเป็นจริงต่อเนื่อง (วินาที)', '0 = สั่งทันที', 'number', 'min="0"')}${sIn('cooldownSec', 'เว้นระยะก่อนสั่งซ้ำได้อีก (วินาที)', '0', 'number', 'min="0"')}</div></div>`}
      <div class="scsec"><div class="scsech">② เมื่อเงื่อนไขเป็นจริง → สั่ง</div>${s.actions.map((a, i) => actRow(a, i, 'actions')).join('') || '<div class="hint">ยังไม่มีคำสั่ง</div>'}<button type="button" class="btn s" data-scadd="actions">＋ เพิ่มคำสั่ง</button></div>
      <div class="scsec"><div class="scsech">③ สั่งกลับ <small class="muted">(ไม่บังคับ เช่น สั่ง OFF กลับ)</small></div>
        <div class="frow" style="grid-template-columns:1.4fr 1fr">${sSel('offMode', 'สั่งกลับเมื่อ', [['auto', 'เงื่อนไข ① ไม่เป็นจริงแล้ว'], ['cond', 'ตั้งเงื่อนไขเอง']], s.offMode || 'auto')}${sIn('offDelaySec', (s.offMode === 'cond' ? 'เงื่อนไขสั่งกลับต้องเป็นจริงต่อเนื่อง' : 'เงื่อนไข ① ต้องหายไปต่อเนื่อง') + ' (วินาที)', '0 = สั่งทันที', 'number', 'min="0"')}</div>
        ${s.offMode === 'cond' ? `<div class="scsub"><div class="scsech" style="font-size:13.5px">เงื่อนไขสั่งกลับ${(s.offConds || []).length > 1 ? logicSeg('offLogic') : ''}</div>${(s.offConds || []).length > 1 ? `<span class="hbox">${SCHELP['s.logic']}</span>` : ''}${(s.offConds || []).map((c, i) => condRow(c, i, 'offConds')).join('')}<button type="button" class="btn s" data-scadd="offConds">＋ เพิ่มเงื่อนไขสั่งกลับ</button>
          <div class="small muted" style="margin-top:6px">เช่น ① อุณหภูมิ > 45 → สั่ง ON · ③ อุณหภูมิ < 30 → สั่ง OFF · สั่งกลับแล้ว จะสั่ง ON ใหม่ได้เมื่อเงื่อนไข ① หายไปก่อน</div></div>` : ''}
        <div class="scsech" style="font-size:13.5px;margin-top:10px">คำสั่งตอนสั่งกลับ</div>${s.offActions.map((a, i) => actRow(a, i, 'offActions')).join('')}<button type="button" class="btn s" data-scadd="offActions">＋ เพิ่มคำสั่ง</button></div>
      <div class="scsec"><div class="scsech">④ ให้ Scene ทำงานเฉพาะช่วง <small class="muted">(ไม่บังคับ · ว่าง = ตลอดเวลา · ไม่เลือกวัน = ทุกวัน)</small></div>
        <div class="frow" style="grid-template-columns:160px 160px 1fr">${sIn('from', 'ตั้งแต่', '', 'time')}${sIn('to', 'ถึง', '', 'time')}<div></div></div>${dayPick('', s.days)}</div>
      <div class="foot"><span>${s.id ? '<button class="btn danger" id="sc-del">ลบ Scene</button>' : ''}</span><span class="inline" style="gap:8px"><button class="btn" id="sc-cancel">ยกเลิก</button><button class="btn primary" id="sc-save">บันทึก</button></span></div>`;
    $('#mask').scrollTop = scroll;
  }
  const scList = (p) => sget(p);
  document.addEventListener('input', (e) => { if (!SC) return; const k = e.target.dataset && e.target.dataset.sk; if (k && e.target.tagName !== 'SELECT') sset(k, e.target.value); });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'sc-site' && view === 'scene') { SCN.site = e.target.value; SCN.hoff = 0; SCN.hscene = ''; return renderScene(); }
    if (e.target.id === 'sc-hf' && view === 'scene') { SCN.hscene = e.target.value; SCN.hoff = 0; return scHist(); }
    const en = e.target.dataset && e.target.dataset.scen;
    if (en) { api('POST', `/api/scenes/${encodeURIComponent(en)}/enable`, { enabled: e.target.checked }).then(() => { toast(e.target.checked ? 'เปิดใช้งาน Scene แล้ว' : 'ปิด Scene แล้ว'); renderScene(); }).catch((x) => toast(x.message, true)); return; }
    if (!SC) return;
    const k = e.target.dataset.sk;
    if (k) {
      sset(k, /\.qos$/.test(k) ? (Number(e.target.value) === 1 ? 1 : 0) : /\.retain$/.test(k) ? !!e.target.value : e.target.value);
      if (k === 'site') { [...SC.conds, ...(SC.offConds || [])].forEach((c) => { c.key = ''; }); [...SC.actions, ...SC.offActions].forEach((a) => { a.key = ''; }); }
      if (k === 'offMode' && e.target.value === 'cond' && !(SC.offConds || []).length) SC.offConds = [NEWCOND()];
      if (/\.type$/.test(k)) { const [L, i] = k.split('.'); const fresh = /onds$/.test(L) ? NEWCOND(e.target.value) : NEWACT(e.target.value); SC[L][+i] = fresh; }
      if (e.target.tagName === 'SELECT') scDraw();
      return;
    }
    const dp = e.target.dataset.scday;
    if (dp !== undefined) { const o = dp ? sget(dp) : SC; o.days = [...e.target.closest('.scdays').querySelectorAll('input:checked')].map((x) => +x.value); return; }
    const b = e.target.dataset.scbool; if (b) { SC[b] = e.target.checked; if (b === 'manualOnly') scDraw(); }
  });
  document.addEventListener('click', async (e) => {
    if (view === 'scene' && !SC) {
      const t = e.target.closest('[data-sctab]'); if (t) { SCN.tab = t.dataset.sctab; SCN.hoff = 0; return renderScene(); }
      if (e.target.closest('[data-scnew]')) return scOpen(null);
      const du = e.target.closest('[data-scdup]');
      if (du) { const src = SCN.list.find((s) => s.id === du.dataset.scdup); if (!src) return; const c = JSON.parse(JSON.stringify(src)); delete c.id; c.name = (c.name || 'Scene') + ' (สำเนา)'; c.enabled = false; scOpen(c); SC._copy = true; return scDraw(); }
      const ed = e.target.closest('[data-scedit]'); if (ed) return scOpen(SCN.list.find((s) => s.id === ed.dataset.scedit));
      const dl = e.target.closest('[data-scdelid]');
      if (dl) { const s = SCN.list.find((x) => x.id === dl.dataset.scdelid); if (!confirm(`ลบ Scene “${s ? s.name : ''}”?`)) return; try { await api('DELETE', '/api/scenes/' + encodeURIComponent(dl.dataset.scdelid)); toast('ลบแล้ว'); renderScene(); } catch (x) { toast(x.message, true); } return; }
      const ts = e.target.closest('[data-sctest]');
      if (ts) { const s = SCN.list.find((x) => x.id === ts.dataset.sctest); if (!confirm(`ทดสอบ Scene “${s ? s.name : ''}”\nระบบจะสั่งงานอุปกรณ์จริงตามรายการ “เมื่อเงื่อนไขเป็นจริง” ทันที\nดำเนินการต่อ?`)) return; ts.disabled = true; try { const r = await api('POST', `/api/scenes/${encodeURIComponent(ts.dataset.sctest)}/test`, {}); toast(r.ok ? 'ทดสอบสำเร็จ · ดูรายละเอียดในประวัติการทำงาน' : 'มีคำสั่งไม่สำเร็จ: ' + ((r.out || []).find((x) => !x.ok) || {}).err, !r.ok); } catch (x) { toast(x.message, true); } ts.disabled = false; return; }
      const ho = e.target.closest('[data-schoff]'); if (ho) { SCN.hoff = Math.max(0, SCN.hoff + 100 * +ho.dataset.schoff); return scHist(); }
      return;
    }
    if (!SC) return;
    const hq = e.target.closest('[data-schq]');
    if (hq && hq.nextElementSibling && hq.nextElementSibling.classList.contains('schb')) {   // คำอธิบายของช่อง: แสดงเต็มความกว้างใต้แถวนั้น
      e.preventDefault();
      const host = hq.closest('.frow, .scrh') || hq.closest('label'), html = hq.nextElementSibling.innerHTML;
      const nx = host.nextElementSibling, open = nx && nx.classList.contains('schelp') && nx.innerHTML === html;
      if (nx && nx.classList.contains('schelp')) nx.remove();
      document.querySelectorAll('[data-schq].on').forEach((x) => { if (host.contains(x)) x.classList.remove('on'); });
      if (!open) { const d = document.createElement('div'); d.className = 'hbox show schelp'; d.innerHTML = html; host.after(d); hq.classList.add('on'); }
      return;
    }
    if (hq) { e.preventDefault(); let b = hq.nextElementSibling; if (!b || !b.classList.contains('hbox')) b = hq.closest('.scsech, .scex, label') && hq.closest('.scsech, .scex, label').parentElement.querySelector(':scope > .hbox'); if (!b) b = hq.parentElement.querySelector('.hbox'); if (b) { b.classList.toggle('show'); hq.classList.toggle('on', b.classList.contains('show')); } return; }
    const lg = e.target.closest('[data-sklogic]'); if (lg) { const [k, v] = lg.dataset.sklogic.split(':'); SC[k] = v; return scDraw(); }
    const ad = e.target.closest('[data-scadd]'); if (ad) { const L = ad.dataset.scadd; if ((SC[L] || []).length >= 20) return toast('ใส่ได้สูงสุด 20 ข้อ', true); SC[L] = SC[L] || []; SC[L].push(/onds$/.test(L) ? NEWCOND() : NEWACT()); return scDraw(); }
    const rm = e.target.closest('[data-scrm]'); if (rm) { const [L, i] = rm.dataset.scrm.split('.'); SC[L].splice(+i, 1); return scDraw(); }
    const mv = e.target.closest('[data-scmv]'); if (mv) { const [L, i, d] = mv.dataset.scmv.split('.'), a = +i, b = a + +d; [SC[L][a], SC[L][b]] = [SC[L][b], SC[L][a]]; return scDraw(); }
    if (e.target.id === 'sc-cancel') { SC = null; $('#mask').classList.remove('show'); return; }
    if (e.target.id === 'sc-del') { if (!confirm('ลบ Scene นี้?')) return; try { await api('DELETE', '/api/scenes/' + encodeURIComponent(SC.id)); SC = null; $('#mask').classList.remove('show'); toast('ลบแล้ว'); renderScene(); } catch (x) { toast(x.message, true); } return; }
    if (e.target.id === 'sc-save') {
      const s = SC;
      if (!String(s.name || '').trim()) return toast('ใส่ชื่อ Scene ก่อน', true);
      if (!s.manualOnly) {
        for (const [i, c] of s.conds.entries()) {
          if ((c.type === 'val' || c.type === 'offline') && !c.key) return toast(`เงื่อนไขข้อ ${i + 1}: ยังไม่ได้เลือกรายการ`, true);
          if (c.type === 'val' && String(c.v).trim() === '') return toast(`เงื่อนไขข้อ ${i + 1}: ยังไม่ได้ใส่ค่า`, true);
          if (c.type === 'val' && ['between', 'outside'].includes(c.op) && String(c.v2).trim() === '') return toast(`เงื่อนไขข้อ ${i + 1}: ยังไม่ได้ใส่ค่าสูง`, true);
        }
        if (s.offMode === 'cond') {
          if (!(s.offConds || []).length) return toast('③ เลือก “ตั้งเงื่อนไขเอง” แต่ยังไม่มีเงื่อนไขสั่งกลับ', true);
          for (const [i, c] of s.offConds.entries()) {
            if ((c.type === 'val' || c.type === 'offline') && !c.key) return toast(`③ เงื่อนไขสั่งกลับข้อ ${i + 1}: ยังไม่ได้เลือกรายการ`, true);
            if (c.type === 'val' && String(c.v).trim() === '') return toast(`③ เงื่อนไขสั่งกลับข้อ ${i + 1}: ยังไม่ได้ใส่ค่า`, true);
          }
        }
      }
      for (const L of ['actions', 'offActions']) for (const [i, a] of s[L].entries()) {
        const n = `${L === 'actions' ? '②' : '③'} คำสั่งข้อ ${i + 1}`;
        if (a.type === 'item' && !a.key) return toast(`${n}: ยังไม่ได้เลือกรายการ`, true);
        if (a.type === 'item' && a.cmd === 'set' && String(a.value).trim() === '') return toast(`${n}: ยังไม่ได้ใส่ค่า`, true);
        if (a.type === 'mqtt' && !String(a.topic).trim()) return toast(`${n}: ยังไม่ได้ใส่ Topic`, true);
      }
      if (!s.actions.length && !s.offActions.length) return toast('ต้องมีคำสั่งอย่างน้อย 1 ข้อ', true);
      delete s._copy;
      try { await api('POST', '/api/scenes', s); SC = null; $('#mask').classList.remove('show'); toast('บันทึก Scene แล้ว'); SCN.site = s.site; renderScene(); } catch (x) { toast(x.message, true); }
    }
  });
  setInterval(() => { if (view === 'scene' && SCN.tab === 'list' && !SC && !document.hidden) renderScene(); }, 10000);

  // ===== โหมด สั่งงาน / Monitor (จำไว้ในเครื่อง · เปิดเว็บมาเริ่มที่ Monitor) =====
  // Monitor: กดค่าในการ์ด = กราฟย้อนหลังของค่านั้น · กดหัวการ์ด = กราฟทุกค่าในการ์ด · สั่งงานปุ่ม/ป้อนค่าไม่ได้
  let MODE = 'mon';
  const isMon = () => MODE === 'mon' && view === 'site' && !editing;
  function syncMode() {
    const b = $('#b-mode'); if (b) { b.style.display = view === 'site' && !editing ? '' : 'none'; b.textContent = MODE === 'mon' ? '📊 โหมด Monitor' : '🎛 โหมดสั่งงาน'; b.title = MODE === 'mon' ? 'ตอนนี้: กดค่าในการ์ดเพื่อดูกราฟย้อนหลัง (สั่งงานไม่ได้) · กดเพื่อสลับเป็นโหมดสั่งงาน' : 'ตอนนี้: สั่งงานปุ่ม/ป้อนค่าได้ (ดูกราฟไม่ได้) · กดเพื่อสลับเป็นโหมด Monitor'; b.classList.toggle('on', MODE === 'mon'); }
    document.body.classList.toggle('monmode', isMon());
  }
  // สีเส้นที่ผู้ใช้เลือกเอง (ใช้ร่วมกันทั้งหน้าต่างกราฟและหน้า Data Log · จำไว้ในเครื่อง)
  let COLU = {};
  try { COLU = JSON.parse(localStorage.getItem('v2-lcol') || '{}') || {}; } catch {}
  const setColU = (k, c) => { COLU[k] = c; try { localStorage.setItem('v2-lcol', JSON.stringify(COLU)); } catch {} };
  const colorOf = (k, i, it) => COLU[k] || (it && it._chart && it.color) || LCOL[i % LCOL.length];
  const LOGT = ['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'];
  const isLogged = (it) => +it.logInt > 0 || it.logInt === 'chg';
  // ค่าที่จะแสดงเมื่อกด: ทั้งการ์ด หรือรายการเดียว
  function keysOf(w, it) {
    const list = it ? [it] : (w.items || []), keys = [], miss = [];
    for (const x of list) {
      if (x.t === 'chart') { chartLines(x).forEach((v) => (isLogged(v) ? keys : miss).push(isLogged(v) ? w.id + ':' + v.id : v.lab.t)); (x.lines || []).forEach((k) => keys.push(k)); }
      else if (LOGT.includes(x.t)) { if (isLogged(x)) keys.push(w.id + ':' + x.id); else miss.push(itemName(w, x)); }
    }
    return { keys: [...new Set(keys)], miss };
  }
  let GP = null, gpChart = null, gpVT = null;
  const GPRE = [[3600000, '1 ชม.'], [6 * 3600000, '6 ชม.'], [24 * 3600000, '24 ชม.'], [7 * 86400000, '7 วัน'], [30 * 86400000, '30 วัน']];
  const gpRange = () => (GP.preset ? { from: Date.now() - GP.preset, to: Date.now() } : { from: GP.from, to: GP.to });
  const gpQ = () => { const r = gpRange(); return `keys=${encodeURIComponent(GP.keys.join(','))}&from=${Math.round(r.from)}&to=${Math.round(r.to)}`; };
  function openGraph(w, it) {
    const { keys, miss } = keysOf(w, it);
    GP = { title: it ? `${itemName(w, it)} · ${w.name || ''}` : (w.name || 'การ์ด'), keys, base: [...keys], miss, preset: 24 * 3600000, from: 0, to: 0, off: 0, table: false };
    let m = $('#gpop'); if (!m) { m = document.createElement('div'); m.id = 'gpop'; m.className = 'mask'; document.body.appendChild(m); }
    gpDraw(); m.classList.add('show');
  }
  function gpClose() { const m = $('#gpop'); if (m) m.classList.remove('show'); if (gpChart) { gpChart.destroy(); gpChart = null; } GP = null; }
  function gpDraw() {
    const all = loggedItems(), r = gpRange(), m = $('#gpop');
    const metaOf = (k) => all.find((y) => y.k === k);
    const chips = GP.keys.map((k, i) => { const x = metaOf(k); if (!x) return ''; return `<span class="gpchip"><input type="color" data-gpcol="${esc(k)}" value="${esc(colorOf(k, i, x.it))}" title="เลือกสีเส้น"><b>${esc(itemName(x.w, x.it))}</b>${GP.base.includes(k) ? '' : `<button data-gprm="${esc(k)}" title="เอาออก">✕</button>`}</span>`; }).join('');
    const others = all.filter((x) => !GP.keys.includes(x.k));
    m.innerHTML = `<div class="modal gpm"><div class="gphead"><h3>📈 ${esc(GP.title)}</h3><button class="btn s" data-gpx>✕ ปิด</button></div>
      ${GP.miss.length ? `<div class="gpmiss">⚠ ยังไม่ได้เปิดบันทึก Data Log จึงไม่มีกราฟย้อนหลัง: <b>${GP.miss.map(esc).join(', ')}</b><br><small>เปิดได้ที่ ✎ แก้ไข Dashboard → ฟอร์มการ์ด → 📈 บันทึก Data Log</small></div>` : ''}
      ${GP.keys.length ? `<div class="gpbar">${GPRE.map(([v, t]) => `<button class="btn s ${GP.preset === v ? 'primary' : ''}" data-gpp="${v}">${t}</button>`).join('')}
        <span class="gpsp"></span><span class="lgcus"><span>จาก</span><input type="datetime-local" id="gp-from" value="${toLocalInput(r.from)}"><span>ถึง</span><input type="datetime-local" id="gp-to" value="${toLocalInput(r.to)}"><button class="btn s" data-gpgo>🔍 ค้นหา</button></span><button class="btn s" data-gpsh="-1" title="ช่วงก่อนหน้า · หรือลากกราฟ">◀</button><button class="btn s" data-gpsh="1" ${GP.preset ? 'disabled' : ''} title="ช่วงถัดไป">▶</button><button class="btn s" data-gpnow title="กลับไปช่วงล่าสุด">ล่าสุด</button></div>
      <div class="small muted" id="gp-info" style="margin:6px 0"></div>
      <div class="gpcv"><canvas id="gp-cv"></canvas></div>
      <div class="small muted" style="margin:4px 0 10px">ลากกราฟซ้าย/ขวาเพื่อเลื่อนเวลา · หมุนลูกกลิ้งเมาส์เพื่อซูม</div>
      <div class="gpchips">${chips}</div>` : ''}
      <div class="gpbar" style="margin-top:10px"><select id="gp-add"><option value="">＋ เปรียบเทียบกับค่าอื่น …</option>${others.map((x) => `<option value="${esc(x.k)}">${esc(itemName(x.w, x.it))} · ${esc(x.w.name || '')} · ${esc(siteName(x.w))}</option>`).join('')}</select>
        ${GP.keys.length ? `<span class="gpsp"></span><button class="btn s ${GP.table ? 'primary' : ''}" data-gptb>▦ ตารางค่า</button><button class="btn s" data-gpcsv>⬇ Export CSV</button>` : ''}</div>
      ${GP.table && GP.keys.length ? `<div class="lghead" style="margin-top:12px"><span class="small muted" id="gp-tinfo"></span><span class="inline" style="gap:6px;margin-left:auto"><button class="btn s" data-gpoff="-1">‹ ใหม่กว่า</button><button class="btn s" data-gpoff="1">เก่ากว่า ›</button></span></div><div class="table-wrap" id="gp-tb"></div>` : ''}</div>`;
    gpLoad();
  }
  async function gpLoad() {
    if (gpChart) { gpChart.destroy(); gpChart = null; }
    if (!GP || !GP.keys.length) return;
    const all = loggedItems(), r = gpRange();
    const meta = GP.keys.map((k, i) => { const x = all.find((y) => y.k === k); return x && { k, it: x.it, name: itemName(x.w, x.it), unit: x.it.unit || '', color: colorOf(k, i, x.it) }; }).filter(Boolean);
    const info = $('#gp-info'); if (info) info.textContent = 'กำลังโหลด …';
    try {
      const d = await api('GET', '/api/logs?points=1000&' + gpQ()); if (!GP || !$('#gp-cv')) return;
      const cnt = Object.values(d.series).reduce((s, x) => s + x.count, 0), avg = Object.values(d.series).some((x) => x.bucket);
      $('#gp-info').textContent = `${fdt(r.from)} – ${fdt(r.to)} · ${cnt.toLocaleString()} จุด${avg ? ' (ช่วงยาว แสดงค่าเฉลี่ย)' : ''}${cnt ? '' : ' · ไม่มีข้อมูลในช่วงนี้'}`;
      gpChart = makeChart($('#gp-cv'), d.series, meta, { ...r, onView: gpView });
    } catch (e) { if ($('#gp-info')) $('#gp-info').textContent = '⚠ ' + e.message; }
    if (GP && GP.table) gpTable();
  }
  function gpView({ chart }) {
    clearTimeout(gpVT);
    gpVT = setTimeout(() => {
      if (!GP) return;
      const x = chart.scales.x;
      const from = Math.round(x.min), to = Math.round(x.max);
      if (!(to > from)) return;
      GP.preset = 0; GP.from = from; GP.to = to; GP.off = 0;
      const fEl = $('#gp-from'), tEl = $('#gp-to'), nx = document.querySelector('#gpop [data-gpsh="1"]');
      if (fEl) fEl.value = toLocalInput(from);
      if (tEl) tEl.value = toLocalInput(to);
      if (nx) nx.disabled = false;
      document.querySelectorAll('#gpop [data-gpp]').forEach((b) => b.classList.remove('primary'));
      gpLoad();
    }, 450);
  }
  async function gpTable() {
    const all = loggedItems();
    try {
      const d = await api('GET', `/api/logs/table?limit=100&offset=${GP.off}&` + gpQ()); if (!$('#gp-tb')) return;
      const dec = d.cols.map((c) => { const x = all.find((y) => y.k === c.k); return x ? x.it.decimals : 2; });
      $('#gp-tinfo').textContent = d.total ? `แถว ${GP.off + 1}–${Math.min(GP.off + 100, d.total)} จาก ${d.total.toLocaleString()}` : 'ไม่มีข้อมูลในช่วงนี้';
      $('#gp-tb').innerHTML = `<table class="t"><tr><th>วันที่ เวลา</th>${d.cols.map((c) => `<th>${esc(c.label)}${c.unit ? ` (${esc(c.unit)})` : ''}</th>`).join('')}</tr>${d.rows.map(([ts, vs]) => `<tr><td>${fdt(ts, true)}</td>${vs.map((v, i) => `<td>${v === null ? '–' : typeof v === 'number' ? fmt(dec[i], v) : esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
      document.querySelector('[data-gpoff="-1"]').disabled = GP.off <= 0; document.querySelector('[data-gpoff="1"]').disabled = GP.off + 100 >= d.total;
    } catch (e) { $('#gp-tb').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#b-mode')) { MODE = MODE === 'mon' ? 'ctl' : 'mon'; syncMode(); toast(MODE === 'mon' ? 'โหมด Monitor: กดค่าในการ์ดเพื่อดูกราฟย้อนหลัง' : 'โหมดสั่งงาน: สั่งปุ่ม / ป้อนค่าได้'); return; }
    if (!GP) return;
    if (e.target.id === 'gpop' || e.target.closest('[data-gpx]')) return gpClose();
    const p = e.target.closest('[data-gpp]'); if (p) { GP.preset = +p.dataset.gpp; GP.off = 0; return gpDraw(); }
    const sh = e.target.closest('[data-gpsh]');
    if (sh) { const r = gpRange(), span = r.to - r.from, now = Date.now(), d = +sh.dataset.gpsh; let from = r.from + d * span / 2, to = r.to + d * span / 2; if (to >= now - 1000) { to = now; from = now - span; } GP.preset = 0; GP.from = Math.round(from); GP.to = Math.round(to); GP.off = 0; return gpDraw(); }
    if (e.target.closest('[data-gpnow]')) { const r = gpRange(), span = r.to - r.from; GP.preset = GPRE.map((x) => x[0]).find((x) => Math.abs(x - span) < 60000) || 0; if (!GP.preset) { GP.to = Date.now(); GP.from = GP.to - span; } return gpDraw(); }
    if (e.target.closest('[data-gpgo]')) { const f = new Date($('#gp-from').value).getTime(), t = new Date($('#gp-to').value).getTime(); if (!(t > f)) return toast('ช่วงเวลาไม่ถูกต้อง (เวลาเริ่มต้องก่อนเวลาสิ้นสุด)', true); GP.preset = 0; GP.from = f; GP.to = t; GP.off = 0; return gpDraw(); }
    const rm = e.target.closest('[data-gprm]'); if (rm) { GP.keys = GP.keys.filter((k) => k !== rm.dataset.gprm); return gpDraw(); }
    if (e.target.closest('[data-gptb]')) { GP.table = !GP.table; GP.off = 0; return gpDraw(); }
    if (e.target.closest('[data-gpcsv]')) { location.href = '/api/logs/export?' + gpQ(); return; }
    const of = e.target.closest('[data-gpoff]'); if (of) { GP.off = Math.max(0, GP.off + 100 * +of.dataset.gpoff); return gpTable(); }
  });
  document.addEventListener('change', (e) => {
    if (!GP) return;
    if (e.target.id === 'gp-add' && e.target.value) { if (GP.keys.length >= 12) return toast('ใส่ได้สูงสุด 12 เส้น', true); GP.keys.push(e.target.value); return gpDraw(); }
    if (e.target.dataset.gpcol) { setColU(e.target.dataset.gpcol, e.target.value); gpLoad(); }
  });
  document.addEventListener('keydown', (e) => { if (GP && e.key === 'Escape') gpClose(); if (GP && e.key === 'Enter' && (e.target.id === 'gp-from' || e.target.id === 'gp-to')) { const b = document.querySelector('[data-gpgo]'); if (b) b.click(); } });
  // โหมด Monitor: กดในการ์ด → เปิดกราฟแทนการสั่งงาน (ดักไว้ก่อนตัวจัดการปุ่มทุกตัว)
  const monHit = (e) => isMon() && e.target.closest && e.target.closest('.fgrid [data-card]') && !e.target.closest('#gpop');
  document.addEventListener('pointerdown', (e) => { if (monHit(e)) { e.stopImmediatePropagation(); } }, true);
  document.addEventListener('click', (e) => {
    if (!monHit(e)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const c = e.target.closest('[data-card]'), w = W(c.dataset.card); if (!w || w.type !== 'card') return;
    const pe = e.target.closest('[data-el]'), key = pe ? pe.dataset.el : '', iid = key.includes(':') ? key.split(':')[0] : '';
    const it = iid ? IT(w, iid) : null;
    openGraph(w, it && it.t !== 'txt' ? it : null);
  }, true);

  // =============== ฟอร์มการ์ด: เลือกเองว่าในการ์ดมีอะไรบ้าง ===============
  let draft = null;
  const NEWITEM = {
    chart: () => ({ id: nid(), t: 'chart', lab: L('แนวโน้ม'), lines: [], hours: 24, height: 180 }),
    val: () => ({ id: nid(), t: 'val', lab: L('ค่าที่วัดได้'), topic: '', format: 'json', key: '', unit: '', decimals: 1 }),
    btn: () => ({ id: nid(), t: 'btn', lab: L(''), text: 'ปุ่ม', mode: 'push', cmdTopic: '', pressPayload: '1', releasePayload: '0', onPayload: '1', offPayload: '0',
      stateTopic: '', stateFormat: 'raw', stateKey: '', stateOn: '1', stateOff: '0', bg: '#FFFFFF', fg: '#2A2440', abg: '#2E9E5B', afg: '#FFFFFF', full: true }),
    sw: () => ({ id: nid(), t: 'sw', lab: L('สั่ง ON / OFF'), cmdTopic: '', onPayload: 'ON', offPayload: 'OFF', stateTopic: '', stateFormat: 'raw', stateKey: '', stateOn: 'ON', stateOff: 'OFF' }),
    inp: () => ({ id: nid(), t: 'inp', lab: L('ป้อนค่า'), cmdTopic: '', tpl: '{value}', min: 0, max: 100, step: 1, unit: '', decimals: 1, stateTopic: '', stateFormat: 'raw', stateKey: '' }),
    map: () => ({ id: nid(), t: 'map', lab: L('สถานะ'), topic: '', format: 'raw', key: '', defText: 'ไม่ทราบสถานะ ({value})', defColor: '#FFFFFF',
      rules: [{ v: '0', text: 'หยุดการทำงาน', color: '#FFFFFF', bg: '#E53935', bgOn: false }, { v: '1', text: 'กำลังทำงาน', color: '#FFFFFF', bg: '#2E9E5B', bgOn: false }] }),
    txt: () => ({ id: nid(), t: 'txt', content: 'ข้อความ', size: 14, bold: false, color: '#FFFFFF', align: 'left' })
  };
  function openCard(w, gid, addType, focusAdd) {
    draft = w ? JSON.parse(JSON.stringify(w)) : { id: 'w-' + nid(), group: gid, type: 'card', name: '', grad: 'g1', items: [], pin: false };
    draft._new = !w; draft._open = null;
    if (addType) { const it = NEWITEM[addType](); draft.items.push(it); draft._open = it.id; }
    hideTool(); hideCardTool(); drawForm(); $('#mask').classList.add('show');
    if (focusAdd) { const a = $('.iadd'); if (a) { a.scrollIntoView({ block: 'center' }); a.classList.add('flash'); } }
  }
  function openCardWithItem(w, gid, patch) {
    const t = (patch && patch.t && NEWITEM[patch.t]) ? patch.t : 'val';
    draft = w ? JSON.parse(JSON.stringify(w)) : { id: 'w-' + nid(), group: gid, type: 'card', name: (patch && patch.lab && patch.lab.t) || '', grad: 'g1', items: [], pin: false };
    draft._new = !w;
    const base = NEWITEM[t]();
    const it = { ...base, ...patch, id: base.id, lab: { ...(base.lab || {}), ...((patch && patch.lab) || {}) } };
    draft.items.push(it);
    draft._open = it.id;
    hideTool(); hideCardTool(); drawForm(); $('#mask').classList.add('show');
  }
  function openText(w, gid) {
    draft = w ? JSON.parse(JSON.stringify(w)) : { id: 'w-' + nid(), group: gid, type: 'text', grad: 'g1', text: { content: 'ข้อความ', size: 18, bold: true, align: 'left', color: '#2A2440', bg: 'none' } };
    draft._new = !w; hideTool(); hideCardTool(); drawForm(); $('#mask').classList.add('show');
  }
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), draft);
  const set = (path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => (o[k] = o[k] || {}), draft)[last] = v; };
  const seg = (path, val, opts) => `<div class="fseg">${opts.map(([v, t]) => `<button type="button" data-seg="${path}" data-v="${v}" class="${String(val) === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  // ----- คำอธิบาย + ตัวอย่างของแต่ละช่อง (ซ่อนไว้ กด ? เพื่อดู) -----
  const KEYHELP = `ใส่ <b>ชื่อคีย์อย่างเดียว</b> ไม่ต้องใส่ { } เครื่องหมายคำพูด หรือ {value}
<table class="htab"><tr><th>Payload ที่ส่งมา</th><th>ใส่คีย์</th></tr>
<tr><td>{"Value":25.3}</td><td>Value</td></tr>
<tr><td>{"Sensor":12.5}</td><td>Sensor</td></tr>
<tr><td>{"data":{"t":30.1}}</td><td>data.t</td></tr>
<tr><td>{"values":[11,22,33]}</td><td>values.0 (ตัวแรก) · values.2 (ตัวที่ 3)</td></tr></table>
ตัวพิมพ์เล็ก/ใหญ่ต้องตรงกัน: Value กับ value ถือเป็นคนละคีย์`;
  const FMTHELP = `<b>JSON (เลือกคีย์)</b> = ข้อความเป็น JSON เช่น {"Value":25.3} แล้วใส่ชื่อคีย์ในช่องถัดไป<br><b>ค่าล้วน</b> = ข้อความเป็นค่าเดี่ยวๆ เช่น 25.3 · 1 · RUN`;
  const HELP = {
    'lab.t': 'ชื่อที่แสดงเหนือค่า เช่น อุณหภูมิห้อง 1 · แรงดัน L1 · สถานะมอเตอร์<br>เว้นว่าง = ไม่แสดงหัวข้อ',
    'lab.size': 'ขนาดตัวอักษรหัวข้อ (px) เช่น 14 = ปกติ · 18 = ใหญ่ · 24 = ใหญ่มาก',
    topic: 'Topic MQTT ที่ PLC / อุปกรณ์ส่งค่ามา ต้องตรงทุกตัวอักษร<br>ตัวอย่าง: PLC/Sensor · factory/line1/temp · TWEV/VOLT220',
    format: FMTHELP, stateFormat: FMTHELP, key: KEYHELP, stateKey: KEYHELP,
    unit: 'หน่วยที่แสดงต่อท้ายค่า เช่น °C · V · A · kW · Hz · bar · %',
    decimals: 'จำนวนทศนิยมที่แสดง เช่น 0 → 25 · 1 → 25.3 · 2 → 25.30',
    cmdTopic: 'Topic ที่จะส่งคำสั่งไปให้ PLC เช่น PLC/CMD · plc/motor1/start · plc/line1/speed/set',
    text: 'ข้อความบนปุ่ม เช่น START · STOP · RESET · FORWARD · เดินหน้า',
    full: '<b>เต็มแถว</b> = ปุ่มยาวเต็มความกว้างการ์ด · <b>พอดีข้อความ</b> = ปุ่มกว้างเท่าข้อความ<br>(ปรับขนาดเองได้อีกในโหมดแก้ไข)',
    mode: '<b>Push</b> = กด 1 ครั้ง ส่งค่า 1 ครั้ง เช่น Reset, Start pulse<br><b>Momentary</b> = กดค้างส่งค่า "ตอนกด" ปล่อยนิ้วส่งค่า "ตอนปล่อย" เช่น Jog<br><b>Toggle</b> = กดครั้งแรกส่งค่า "เปิด" กดอีกครั้งส่งค่า "ปิด" สลับไปมา (แนะนำใส่ Topic สถานะ)',
    pressPayload: 'ข้อความที่ส่งตอนกด พิมพ์อะไรก็ได้ เช่น 1 · ON · START · {"Value":1}',
    releasePayload: 'ข้อความที่ส่งตอนปล่อยนิ้ว เช่น 0 · OFF · {"Value":0}',
    onPayload: 'ข้อความที่ส่งตอนสั่งเปิด เช่น 1 · ON · {"relay":1}',
    offPayload: 'ข้อความที่ส่งตอนสั่งปิด เช่น 0 · OFF · {"relay":0}',
    qos: '<b>QoS 0</b> = ส่งครั้งเดียวเร็วที่สุด (ค่าเริ่มต้น)<br><b>QoS 1</b> = Broker ยืนยันการรับข้อความ เหมาะกับคำสั่งสำคัญหรือ Setpoint',
    retain: '<b>ไม่ Retain</b> = ส่งแล้วจบ (เหมาะกับปุ่มกด Push/Momentary)<br><b>Retain</b> = ให้ Broker เก็บค่าล่าสุดไว้ ส่งให้ PLC ทันทีตอนรีบูตหรือเชื่อมใหม่ (เหมาะกับ Setpoint / สถานะเปิด-ปิด)',
    confirmMode: '<b>ไม่ต้องยืนยัน</b> = กดแล้วสั่งทันที (ปกติ)<br><b>ถามยืนยันก่อนสั่ง</b> = เด้งหน้าต่างยืนยันเพื่อกันกดพลาด<br><b>ต้องใส่รหัส PIN</b> = ต้องใส่ PIN 4–6 หลักและตรวจฝั่ง Server ก่อนยิง MQTT (ตั้ง PIN ได้ที่เมนู ตั้งค่า หรือคลิกชื่อผู้ใช้มุมขวาบน)',
    fbTimeoutSec: 'ตรวจว่าหลังส่งคำสั่งแล้ว PLC ตอบกลับบน <b>Topic สถานะ</b> ภายในกี่วินาที (0 = ปิด)<br>ถ้าไม่ตอบกลับภายในเวลาที่ตั้ง จะแจ้งเตือนบนจอและบันทึกใน Audit Log ทันที',
    stateTopic: 'Topic ที่ PLC ส่งสถานะ / ค่าปัจจุบันกลับมา ใช้ Topic เดียวกับคำสั่งก็ได้<br>เว้นว่าง = จำค่าที่กด / ส่งล่าสุดแทน',
    stateOn: 'ค่าที่อ่านกลับมาแล้วหมายถึง "ทำงาน / ON" เช่น 1 · ON · true<br>(ถ้าเลือก JSON ให้ใส่ค่าหลังดึงคีย์แล้ว เช่น {"Value":1} → ใส่ 1)',
    stateOff: 'ค่าที่หมายถึง "ไม่ทำงาน / OFF" เช่น 0 · OFF · false',
    onText: 'ข้อความบนปุ่มเปิด เช่น ON · เปิด · RUN', offText: 'ข้อความบนปุ่มปิด เช่น OFF · ปิด · STOP',
    tpl: 'ใช้ <b>{value}</b> แทนตัวเลขที่ป้อน<table class="htab"><tr><th>ใส่</th><th>ป้อน 42 จะส่ง</th></tr><tr><td>{value}</td><td>42</td></tr><tr><td>{"sp":{value}}</td><td>{"sp":42}</td></tr><tr><td>{"Value":{value}}</td><td>{"Value":42}</td></tr><tr><td>SET:{value}</td><td>SET:42</td></tr></table>',
    min: 'ค่าต่ำสุดที่ยอมให้ส่ง เช่น 0 (ถ้าตั้ง Scale = ค่าจริง)', max: 'ค่าสูงสุดที่ยอมให้ส่ง เช่น 60 (ถ้าตั้ง Scale = ค่าจริง)',
    step: 'กดปุ่ม + / − แล้วเพิ่ม/ลดทีละเท่าไร เช่น 1 · 0.5 · 10',
    sendText: 'ข้อความบนปุ่มส่ง เช่น ส่งค่า · SET · ตั้งค่า',
    sc: '<b>ไม่ Scale</b> = ใช้ค่าที่ได้มาตรงๆ<br><b>ช่วงค่า Raw → ค่าจริง</b> เช่น Analog 0–4095 → 0–100 °C · 4–20 mA → 0–10 bar<br><b>คูณ / บวก</b> เช่น PLC ส่ง 253 หมายถึง 25.3 → ตัวคูณ 0.1<br>ใช้กับ ข้อความตามค่า: เงื่อนไขเทียบกับค่าหลัง Scale · ใช้กับ ป้อนค่า: ผู้ใช้ป้อนค่าจริง ระบบแปลงกลับเป็น Raw ก่อนส่ง',
    rmin: 'ค่าดิบต่ำสุดจาก PLC เช่น 0 (Analog) · 4 (4–20 mA) · 6400 (Siemens 4mA)', rmax: 'ค่าดิบสูงสุดจาก PLC เช่น 4095 · 32000 · 20 (mA) · 27648 (Siemens)',
    emin: 'ค่าจริงเมื่อ Raw ต่ำสุด เช่น 0 °C · 0 bar', emax: 'ค่าจริงเมื่อ Raw สูงสุด เช่น 100 °C · 10 bar',
    mul: 'ค่าจริง = Raw × ตัวคูณ + ค่าชดเชย<br>เช่น 253 → 25.3 ใส่ 0.1 · 2530 → 25.30 ใส่ 0.01 · หน่วย W → kW ใส่ 0.001', add: 'บวก/ลบเพิ่มหลังคูณ เช่น 0 · -2.5 (ชดเชยเซนเซอร์อ่านเกิน 2.5)',
    rdec: 'ทศนิยมของค่าที่ส่งไป PLC หลังแปลงกลับ<br>0 = จำนวนเต็ม (เหมาะกับ Register PLC) เช่น ป้อน 25.3 ตัวคูณ 0.1 → ส่ง 253',
    rules: 'ใส่ค่าที่ได้รับ (หลัง Scale) และข้อความที่จะแสดง<table class="htab"><tr><th>ค่า</th><th>ข้อความ</th></tr><tr><td>0</td><td>หยุดการทำงาน</td></tr><tr><td>1</td><td>กำลังหมุนซ้าย</td></tr><tr><td>2</td><td>กำลังหมุนขวา</td></tr><tr><td>RUN</td><td>กำลังทำงาน</td></tr></table>ขนาดว่าง = ใช้ขนาดบนการ์ด · ติ๊กสีพื้นเพื่อใส่พื้นหลังให้ข้อความ',
    defText: 'แสดงเมื่อค่าไม่ตรงกับเงื่อนไขไหนเลย ใช้ {value} แทนค่าที่ได้<br>เช่น ไม่ทราบสถานะ ({value}) → ได้ค่า 5 จะแสดง "ไม่ทราบสถานะ (5)"',
    al_tpl: '<b>ใช้ข้อความมาตรฐาน</b> = ข้อความรูปแบบเดียวกันทุกกฎ (หัวข้อ · โรง · รายการ · ค่า · เงื่อนไข · เวลา)<br><b>ตั้งข้อความเอง</b> = กฎนี้ใช้ข้อความของตัวเอง เช่น ปุ่ม STOP ค้าง ให้ขึ้นว่า "⛔ มอเตอร์หยุดค้าง ตรวจสอบด่วน" · ตัวอย่างด้านขวาใช้ชื่อจริงของรายการที่เลือก<br>เว้นช่องไหนว่าง ช่องนั้นจะใช้ข้อความมาตรฐานแทน',
    al_item: 'เลือกรายการในการ์ดที่จะเฝ้าดู (แสดงค่า / ข้อความตามค่า / ป้อนค่า / ON-OFF / ปุ่ม)<br>ค่าที่ใช้ตรวจ = ค่าหลัง Scale · ON/OFF = 1 / 0',
    al_mode: '<b>สูง / ต่ำ</b> = แจ้งเมื่อค่าต่ำกว่า หรือ สูงกว่าที่ตั้ง เช่น อุณหภูมิ > 80 °C<br><b>เท่ากับค่า</b> = แจ้งเมื่อค่าเป็นค่านั้นพอดี เช่น Alarm bit = 1 · สถานะ = FAULT<br><b>ไม่มีข้อมูล</b> = PLC / อุปกรณ์หยุดส่งค่าเกินเวลาที่ตั้ง (Offline)',
    al_name: 'ชื่อที่จะแสดงในแจ้งเตือนและ Telegram · เว้นว่าง = ใช้ชื่อการ์ด · ชื่อรายการ',
    al_low: 'แจ้งเมื่อค่าต่ำกว่านี้ เช่น แรงดัน < 200 V · เว้นว่างถ้าไม่ใช้', al_high: 'แจ้งเมื่อค่าสูงกว่านี้ เช่น อุณหภูมิ > 80 · เว้นว่างถ้าไม่ใช้',
    al_hyst: 'กันแจ้งเตือนรัวเมื่อค่าแกว่งใกล้เกณฑ์: ตั้ง 2 กับสูงกว่า 80 → แจ้งเมื่อเกิน 80 และจะ "กลับปกติ" เมื่อต่ำกว่า 78 เท่านั้น',
    al_eqv: 'ค่าที่จะแจ้งเตือน (เทียบหลัง Scale) เช่น 1 · 0 · FAULT · ERROR',
    al_offMin: 'ถ้าไม่มีข้อความเข้ามาจาก Topic นี้นานเกินกี่นาที ให้แจ้งว่าไม่มีข้อมูล · กลับปกติทันทีเมื่อมีข้อมูลเข้ามา',
    al_delaySec: 'ค่าต้องผิดปกติค้างต่อเนื่องนานเท่านี้ก่อนจึงแจ้ง เช่น 30 = เกินค้าง 30 วินาทีจึงแจ้ง (กันค่ากระโดดชั่วขณะ) · 0 = แจ้งทันที',
    al_longMin: 'ถ้าแจ้งเตือนยังค้างอยู่นานเกินนี้ จะแจ้ง ⏰ อีกครั้งและล้างสถานะรับทราบ เช่น 30 · 0 = ไม่ใช้',
    al_msg: 'ข้อความแนบท้ายใน Telegram เช่น วิธีแก้ไข หรือผู้ที่ต้องไปตรวจ',
    tg_token: 'สร้างบอทใน Telegram: ทัก <b>@BotFather</b> → พิมพ์ /newbot → ตั้งชื่อ → จะได้ Token รูปแบบ 123456789:AAH... นำมาวางที่นี่แล้วกดบันทึก',
    tg_url: 'ถ้าใส่ลิงก์ (เช่น ลิงก์ Cloudflare ของเว็บนี้) ข้อความแจ้งเตือนจะมีปุ่ม "📊 เปิด Dashboard"',
    tg_seen: 'หลังบันทึก Token แล้ว ให้ทักบอท (พิมพ์อะไรก็ได้) หรือเพิ่มบอทเข้ากลุ่ม แชทนั้นจะขึ้นที่นี่ กด "+ เพิ่มเป็นผู้รับ" ได้เลย ไม่ต้องหา Chat ID เอง · กลุ่มจะมี Chat ID ขึ้นต้นด้วย -',
    logInt: 'บันทึกค่าของรายการนี้ลงฐานข้อมูลตามช่วงเวลาที่เลือก (บันทึกค่าล่าสุด ณ เวลานั้น เช่น ทุก 1 นาทีที่วินาที 00)<br>ดูกราฟ / ตาราง / Export ได้ที่เมนู <b>Data Log / กราฟ</b> · ตั้งจำนวนวันที่เก็บได้ที่เมนู ตั้งค่า<br><b>ทุกครั้งที่ค่าเปลี่ยน / ทุกครั้งที่กด</b> = บันทึกทันทีที่ค่าเปลี่ยน (เวลาจริงถึงวินาที) · ปุ่มกดที่ไม่มี Topic สถานะ บันทึกทุกครั้งที่กด (กด = 1 · ปล่อย/ปิด = 0) เหมาะกับสถานะ ON/OFF, ปุ่ม, Alarm<br>ค่าวัดที่เปลี่ยนตลอด (อุณหภูมิ แรงดัน) แนะนำแบบช่วงเวลา เช่น ทุก 1 นาที · ON/OFF = 1 / 0',
    lines: 'เลือกรายการที่เปิด 📈 บันทึก Data Log ไว้แล้ว (จากการ์ดไหนก็ได้) สูงสุด 8 เส้น<br>รายการที่เพิ่งตั้งบันทึก ต้องกด ✓ เสร็จสิ้น ก่อนจึงจะมีให้เลือก · กราฟอัปเดตทุก 1 นาที',
    content: 'ข้อความอิสระในการ์ด เช่น หมายเหตุ ชื่อเครื่อง วิธีใช้ · กด Enter เพื่อขึ้นบรรทัดใหม่',
    size: 'ขนาดตัวอักษร (px) เช่น 14 = ปกติ · 20 = ใหญ่', align: 'ตำแหน่งข้อความ ชิดซ้าย / กึ่งกลาง / ชิดขวา',
  };
  // เลือก Broker ของการ์ด (ว่าง = ใช้ Broker ของโรง)
  // เลือก Broker ของรายการนี้ (อยู่ก่อนช่อง Topic) · ค่าเริ่มต้น = Broker ที่การ์ด/โรงเคยใช้
  function brokerSel(p, it) {
    const bn = (b) => esc(b.name) + (b.host ? ` (${esc(b.host)}:${esc(b.port)})` : '');
    if (it.broker !== '__virtual__' && (!it.broker || !cfg.brokers.find((b) => b.id === it.broker))) it.broker = brokerOfI(draft, it) || (cfg.brokers[0] || {}).id || '';
    return `<label class="f">MQTT Broker<span class="hq" data-hq>?</span><select data-k="${p}.broker">${cfg.brokers.map((b) => `<option value="${esc(b.id)}" ${it.broker === b.id ? 'selected' : ''}>${bn(b)}</option>`).join('')}<option value="__virtual__" ${it.broker === '__virtual__' ? 'selected' : ''}>🧮 Virtual Tag (ค่าคำนวณในระบบ)</option></select><span class="hbox">เลือก Broker ที่รายการนี้รับ/ส่งค่า แล้วค่อยใส่ Topic ของ Broker นั้น<br>แต่ละรายการในการ์ดใช้คนละ Broker หรือเลือก Virtual Tag ได้</span></label>`;
  }
  // ปุ่ม ? + กล่องคำอธิบาย (ซ่อนอยู่) — ใส่ไว้ใน <label>
  const hq = (key) => HELP[key] ? `<span class="hq" data-hq title="ดูคำอธิบาย / ตัวอย่าง">?</span><span class="hbox">${HELP[key]}</span>` : '';
  const hkey = (path) => { const r = path.replace(/^items\.\d+\./, ''); return HELP[r] ? r : r.split('.').pop(); };
  const inp = (path, label, ph = '', type = 'text') => { const hk = /^items\./.test(path) ? hkey(path) : ''; return `<label class="f">${label}${hk ? hq(hk).split('<span class="hbox">')[0] : ''}<input data-k="${path}" type="${type}" value="${esc(get(path))}" placeholder="${esc(ph)}">${hk && HELP[hk] ? `<span class="hbox">${HELP[hk]}</span>` : ''}</label>`; };
  const labRow = (p) => `<div class="frow" style="grid-template-columns:2fr 1fr .8fr 1fr;align-items:end">${inp(p + '.lab.t', 'หัวข้อ (ว่าง = ไม่แสดง)')}${inp(p + '.lab.size', 'ขนาด (px)', '', 'number')}
      <label class="f">สี<input data-k="${p}.lab.color" type="color" value="${esc(get(p + '.lab.color'))}" style="padding:4px"></label>
      <label class="f">ตัวหนา<select data-k="${p}.lab.bold"><option value="">ปกติ</option><option value="1" ${get(p + '.lab.bold') ? 'selected' : ''}>หนา</option></select></label></div>`;
  const fmtSeg = (p, key) => hq(key).split('<span class="hbox">')[0] + seg(p + '.' + key, get(p + '.' + key), [['json', 'JSON (เลือกคีย์)'], ['raw', 'ค่าล้วน']]) + `<span class="hbox">${HELP[key]}</span>`;
  // ช่องตั้งค่า Scale (ใช้กับ แสดงค่า / ข้อความตามค่า / ป้อนค่า)
  function scaleFields(p, it, i) {
    const m = it.sc || '';
    let body = '';
    if (m === 'range') body = `<div class="frow" style="grid-template-columns:1fr 1fr">${inp(p + '.rmin', 'Raw ต่ำสุด', 'เช่น 0', 'number')}${inp(p + '.rmax', 'Raw สูงสุด', 'เช่น 4095', 'number')}</div>
      <div class="frow" style="grid-template-columns:1fr 1fr">${inp(p + '.emin', 'ค่าจริงต่ำสุด', 'เช่น 0', 'number')}${inp(p + '.emax', 'ค่าจริงสูงสุด', 'เช่น 100', 'number')}</div>`;
    if (m === 'lin') body = `<div class="frow" style="grid-template-columns:1fr 1fr">${inp(p + '.mul', 'ตัวคูณ (×)', 'เช่น 0.1', 'number')}${inp(p + '.add', 'ค่าชดเชย (+)', 'เช่น 0 หรือ -2.5', 'number')}</div>`;
    if (m && it.t === 'inp') body += `${inp(p + '.rdec', 'ทศนิยมของค่า Raw ที่ส่งไป', '0 = จำนวนเต็ม', 'number')}`;
    return `<div class="scbox"><label class="f">Scale ค่า${hq('sc')} ${seg(p + '.sc', m, [['', 'ไม่ Scale'], ['range', 'ช่วงค่า Raw → ค่าจริง'], ['lin', 'คูณ / บวก']])}</label>${body}${m ? `<div class="test" id="scp-${i}">${scPrev(it)}</div>` : ''}</div>`;
  }
  function scPrev(it) {
    if (it.sc === 'range') { const a = num(it.rmin, 0), b = num(it.rmax, 1); if (a === b) return '⚠ Raw ต่ำสุดกับสูงสุดต้องไม่เท่ากัน'; const mid = (a + b) / 2; return `ตัวอย่าง: Raw ${a} → <b>${scl(it, a)}</b> · Raw ${mid} → <b>${scl(it, mid)}</b> · Raw ${b} → <b>${scl(it, b)}</b>`; }
    if (it.sc === 'lin') { if (it.t === 'inp' && num(it.mul, 1) === 0) return '⚠ ตัวคูณต้องไม่เป็น 0'; return `สูตร: ค่าจริง = Raw × ${num(it.mul, 1)} + ${num(it.add, 0)} · ตัวอย่าง Raw 100 → <b>${scl(it, 100)}</b>`; }
    return '';
  }
  // ช่องตั้งค่า Data Log ของรายการ
  function logField(p, it) {
    return `<div class="scbox"><label class="f">📈 บันทึก Data Log${hq('logInt')}<select data-k="${p}.logInt">${LOGINT.map(([v, t]) => `<option value="${v}" ${String(it.logInt || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
  }
  // ช่องตั้งค่ารายการ "กราฟ"
  function chartFields(p, it, i) {
    const all = loggedItems().filter((x) => x.it._chart !== it.id), sel = it.lines || [], src = it.src || [];
    const lines = src.map((l, j) => { const q = `${p}.src.${j}`; return `<div class="scbox chsrc">
        <div class="frow" style="grid-template-columns:1fr 110px auto;align-items:end">${inp(q + '.name', 'ชื่อเส้น', 'เช่น อุณหภูมิ')}<label class="f">สีเส้น<input data-k="${q}.color" type="color" value="${esc(l.color || LCOL[j % LCOL.length])}" style="padding:4px"></label><button type="button" class="btn" data-srcdel="${i}.${j}" title="ลบเส้นนี้" style="margin-bottom:2px">✕ ลบ</button></div>
        ${brokerSel(q, l)}${inp(q + '.topic', 'Topic', 'เช่น PLC/Sensor')}
        <label class="f">รูปแบบ Payload ${fmtSeg(q, 'format')}</label>
        ${l.format === 'json' ? inp(q + '.key', 'คีย์ใน JSON', 'เช่น Value') : ''}
        <div class="frow">${inp(q + '.unit', 'หน่วย', 'เช่น °C')}${inp(q + '.decimals', 'ทศนิยม', '', 'number')}</div>
        ${scaleFields(q, l, i + '-' + j)}
        <label class="f">📈 เก็บค่าสำหรับกราฟ${hq('logInt')}<select data-k="${q}.logInt">${LOGINT.filter(([v]) => v).map(([v, t]) => `<option value="${v}" ${String(l.logInt || 'chg') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>`; }).join('');
    return `${labRow(p)}<label class="f">เส้นกราฟ (ใส่ Broker / Topic เอง)</label>${lines}
      <button type="button" class="btn" data-srcadd="${i}" style="margin:6px 0 12px">+ เพิ่มเส้นกราฟ</button>
      <button type="button" class="btn" data-chlopen="${it.id}" style="display:flex;width:100%;justify-content:space-between;margin-bottom:10px">หรือเลือกจากรายการที่บันทึก Data Log ไว้แล้ว${sel.length ? ` (เลือกอยู่ ${sel.length})` : ''}<span>${draft._chlOpen === it.id ? '▲' : '▼'}</span></button>
      ${draft._chlOpen !== it.id ? '' : `<div class="chlist">${all.length ? all.map((x) => { const j = sel.indexOf(x.k), c = (it.lcol || {})[x.k] || LCOL[(src.length + j) % LCOL.length]; return `<div class="lgi" style="display:flex;align-items:center;gap:8px"><label style="display:flex;align-items:center;gap:8px;flex:1;cursor:pointer"><input type="checkbox" data-chl="${i}|${x.k}" ${j >= 0 ? 'checked' : ''}><span><b>${esc(itemName(x.w, x.it))}</b><small>${esc(x.w.name || '')} · ${esc(siteName(x.w))}</small></span></label>${j >= 0 ? `<input type="color" data-lcol="${i}|${x.k}" value="${esc(c)}" title="สีเส้น" style="width:42px;height:30px;padding:2px;border-radius:8px">` : ''}</div>`; }).join('') : '<div class="hint">ยังไม่มีรายการที่บันทึก Data Log</div>'}</div>`}
      <div class="frow"><label class="f">แสดงย้อนหลัง<select data-k="${p}.hours">${[[1, '1 ชั่วโมง'], [6, '6 ชั่วโมง'], [12, '12 ชั่วโมง'], [24, '24 ชั่วโมง'], [48, '2 วัน'], [168, '7 วัน'], [720, '30 วัน']].map(([v, t]) => `<option value="${v}" ${+(it.hours || 24) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${inp(p + '.height', 'ความสูงกราฟ (px)', '180', 'number')}</div>`;
  }
  function itemFields(it, i) {
    const p0 = 'items.' + i;
    if (extItemTypes[it.t] && typeof extItemTypes[it.t].fields === 'function') {
      return extItemTypes[it.t].fields(it, i, { inp, seg, labRow, brokerSel, fmtSeg, scaleFields, logSel: logField, hq, esc, draft, cfg });
    }
    if (it.t === 'chart') return chartFields(p0, it, i);
    return itemFields0(it, i) + (['val', 'map', 'inp', 'sw', 'btn'].includes(it.t) ? logField(p0, it) : '');
  }
  // ตั้งสีของรายการ "ป้อนค่า"
  function icolFields(p, it, i) {
    const c = it.icol || {}, D = { nb: '#FFFFFF', nf: '#2A2440', sb: '#FFFFFF', sf: '#2A2440', pb: '#FFFFFF', pf: '#FFFFFF' };
    const row = (g, name) => `<div class="icrow"><span>${name}</span><label>พื้น <input type="color" data-k="${p}.icol.${g}b" value="${esc(hx6(c[g + 'b']) ? c[g + 'b'] : D[g + 'b'])}"></label><label>ตัวอักษร <input type="color" data-k="${p}.icol.${g}f" value="${esc(hx6(c[g + 'f']) ? c[g + 'f'] : D[g + 'f'])}"></label>${c[g + 'b'] || c[g + 'f'] ? `<button type="button" class="btn s" data-icr="${i}.${g}">คืนสีเดิม</button>` : '<small class="muted">สีเดิม</small>'}</div>`;
    return `<div class="scbox"><label class="f">🎨 สีของช่องป้อนค่า</label>${row('n', 'ช่องตัวเลข')}${row('s', 'ปุ่ม ส่งค่า')}${row('p', 'ปุ่ม − / +')}</div>`;
  }
  function itemFields0(it, i) {
    const p = 'items.' + i;
    const pubOpts = () => `<div class="frow"><label class="f">QoS${hq('qos').split('<span class="hbox">')[0]}<select data-k="${p}.qos"><option value="0" ${Number(it.qos) !== 1 ? 'selected' : ''}>QoS 0 (ส่งเร็ว · ปกติ)</option><option value="1" ${Number(it.qos) === 1 ? 'selected' : ''}>QoS 1 (ยืนยันส่งถึง Broker)</option></select><span class="hbox">${HELP.qos}</span></label><label class="f">Retain${hq('retain').split('<span class="hbox">')[0]}<select data-k="${p}.retain"><option value="" ${!it.retain ? 'selected' : ''}>ไม่ Retain (ปกติ)</option><option value="1" ${it.retain ? 'selected' : ''}>Retain (ค้างค่าที่ Broker)</option></select><span class="hbox">${HELP.retain}</span></label></div>
      <div class="frow"><label class="f">🛡 ความปลอดภัยก่อนสั่งงาน${hq('confirmMode').split('<span class="hbox">')[0]}<select data-k="${p}.confirmMode"><option value="none" ${!it.confirmMode || it.confirmMode === 'none' ? 'selected' : ''}>ไม่ต้องยืนยัน (ปกติ)</option><option value="confirm" ${it.confirmMode === 'confirm' ? 'selected' : ''}>ถามยืนยันก่อนสั่ง</option><option value="pin" ${it.confirmMode === 'pin' ? 'selected' : ''}>ต้องใส่รหัส PIN (ตรวจฝั่ง Server)</option></select><span class="hbox">${HELP.confirmMode}</span></label><label class="f">⏱ ตรวจ PLC ตอบกลับ (วินาที)${hq('fbTimeoutSec').split('<span class="hbox">')[0]}<input data-k="${p}.fbTimeoutSec" type="number" min="0" max="300" value="${esc(it.fbTimeoutSec || 0)}" placeholder="0 = ปิด"><span class="hbox">${HELP.fbTimeoutSec}</span></label></div>`;
    if (it.t === 'val') return `${labRow(p)}${brokerSel(p, it)}${inp(p + '.topic', 'Topic', 'เช่น factory/line1')}
      <label class="f">รูปแบบ Payload ${fmtSeg(p, 'format')}</label>
      ${it.format === 'json' ? inp(p + '.key', 'คีย์ใน JSON', 'เช่น Value') : ''}
      <div class="frow">${inp(p + '.unit', 'หน่วย', 'เช่น °C')}${inp(p + '.decimals', 'ทศนิยม', '', 'number')}</div>
      ${scaleFields(p, it, i)}
`;
    if (it.t === 'map') {
      const rows = (it.rules || []).map((r, j) => `<div class="mrow">
          <input data-k="${p}.rules.${j}.v" value="${esc(r.v)}" placeholder="ค่า">
          <input data-k="${p}.rules.${j}.text" value="${esc(r.text)}" placeholder="ข้อความที่จะแสดง">
          <input data-k="${p}.rules.${j}.size" type="number" min="8" max="160" value="${esc(r.size || '')}" placeholder="ปกติ" title="ขนาดตัวอักษร (px) · ว่าง = ใช้ขนาดเดียวกับที่ตั้งบนการ์ด">
          ${wsel(`${p}.rules.${j}.weight`, r.weight)}
          <input data-k="${p}.rules.${j}.color" type="color" value="${esc(r.color || '#FFFFFF')}" title="สีตัวอักษร">
          <label class="mbg" title="ใส่สีพื้นหลังให้ข้อความ"><input type="checkbox" data-mbg="${i}.${j}" ${r.bgOn ? 'checked' : ''}><input data-k="${p}.rules.${j}.bg" type="color" value="${esc(r.bg || '#2E9E5B')}" ${r.bgOn ? '' : 'disabled'}></label>
          <span class="mprev" style="${+r.size > 0 ? `font-size:${Math.min(+r.size, 22)}px;` : ''}${r.weight ? `font-weight:${+r.weight};` : ''}color:${esc(r.color)};${r.bgOn ? `background:${esc(r.bg || '#2E9E5B')}` : ''}">${esc(r.text || '…')}</span>
          <button type="button" data-mdel="${i}.${j}" title="ลบเงื่อนไข">✕</button></div>`).join('');
      return `${labRow(p)}${brokerSel(p, it)}${inp(p + '.topic', 'Topic', 'เช่น PLC/STATUS')}
      <label class="f">รูปแบบ Payload ${fmtSeg(p, 'format')}</label>
      ${it.format === 'json' ? inp(p + '.key', 'คีย์ใน JSON', 'เช่น Value') : ''}
      ${scaleFields(p, it, i)}
      <label class="f">ค่า → ข้อความ${hq('rules')}</label>
      <div class="mrow mhead"><span>ค่า</span><span>ข้อความ</span><span>ขนาด (px)</span><span>ความหนา</span><span>สีอักษร</span><span>สีพื้น</span><span>ตัวอย่าง</span><span></span></div>
      ${rows || '<div class="hint">ยังไม่มีเงื่อนไข</div>'}
      <button type="button" class="btn s" data-madd="${i}" style="margin-top:8px">+ เพิ่มเงื่อนไข</button>
      <div class="frow" style="grid-template-columns:3fr 1fr 1fr 1fr;align-items:end">${inp(p + '.defText', 'ถ้าค่าไม่ตรงกับข้อไหนเลย ให้แสดง', 'ใช้ {value} แทนค่าที่ได้')}<label class="f">ขนาด (px)<input data-k="${p}.defSize" type="number" min="8" max="160" value="${esc(it.defSize || '')}" placeholder="อัตโนมัติ"></label><label class="f">ความหนา${wsel(`${p}.defWeight`, it.defWeight)}</label><label class="f">สีอักษร<input data-k="${p}.defColor" type="color" value="${esc(it.defColor || '#FFFFFF')}" style="padding:4px"></label></div>`;
    }
    if (it.t === 'btn') {
      const m = it.mode || 'push';
      const col = (k, label) => `<label class="f">${label}<input data-k="${p}.${k}" type="color" value="${esc(it[k])}" style="padding:4px"></label>`;
      return `${labRow(p)}
      <div class="frow">${inp(p + '.text', 'ข้อความบนปุ่ม', 'เช่น START, STOP, RESET')}<label class="f">ความกว้าง${hq('full')} ${seg(p + '.full', String(it.full !== false), [['true', 'เต็มแถว'], ['false', 'พอดีข้อความ']])}</label></div>
      <label class="f">รูปแบบการกด${hq('mode')} ${seg(p + '.mode', m, Object.entries(BMODES))}</label>
      ${brokerSel(p, it)}${inp(p + '.cmdTopic', 'Topic คำสั่ง', 'เช่น plc/motor1/cmd')}
      ${m === 'push' ? inp(p + '.pressPayload', 'Payload ที่ส่ง', 'เช่น 1 หรือ {"Value":1}') : m === 'momentary'
        ? `<div class="frow">${inp(p + '.pressPayload', 'Payload ตอนกด', 'เช่น 1')}${inp(p + '.releasePayload', 'Payload ตอนปล่อย', 'เช่น 0')}</div>`
        : `<div class="frow">${inp(p + '.onPayload', 'Payload ตอนเปิด', 'เช่น 1')}${inp(p + '.offPayload', 'Payload ตอนปิด', 'เช่น 0')}</div>`}
      ${pubOpts()}
      ${inp(p + '.stateTopic', 'Topic สถานะ (ไม่บังคับ)', 'ใช้เปลี่ยนสีปุ่มตามสถานะจริง · Toggle แนะนำให้ใส่')}
      ${String(it.stateTopic || '').trim() ? `<label class="f">รูปแบบ Payload สถานะ ${fmtSeg(p, 'stateFormat')}</label>
      ${it.stateFormat === 'json' ? inp(p + '.stateKey', 'คีย์ใน JSON', 'เช่น Value') : ''}
      <div class="frow">${inp(p + '.stateOn', 'ค่าที่หมายถึง "ทำงาน"', 'เช่น 1')}${inp(p + '.stateOff', 'ค่าที่หมายถึง "ไม่ทำงาน"', 'เช่น 0 (ว่าง = ค่าอื่นทั้งหมด)')}</div>` : ''}
      <div class="frow" style="grid-template-columns:repeat(4,1fr);align-items:end">${col('bg', 'สีปุ่มปกติ')}${col('fg', 'สีตัวอักษรปกติ')}${col('abg', 'สีตอนกด/ทำงาน')}${col('afg', 'สีตัวอักษรตอนกด')}</div>
      <div class="bprev"><button type="button" class="ubtn" style="--bi:${esc(it.bg)};--bit:${esc(it.fg)}">${esc(it.text || 'ปุ่ม')}</button><button type="button" class="ubtn act" style="--ba:${esc(it.abg)};--bat:${esc(it.afg)}">${esc(it.text || 'ปุ่ม')}</button><span class="small muted">← ตัวอย่าง: ปกติ / ตอนกด</span></div>`;
    }
    if (it.t === 'sw') return `${labRow(p)}<div class="frow">${inp(p + '.onText', 'ข้อความปุ่มเปิด', 'ON')}${inp(p + '.offText', 'ข้อความปุ่มปิด', 'OFF')}</div>${brokerSel(p, it)}${inp(p + '.cmdTopic', 'Topic คำสั่ง', 'เช่น plc/pump1/set')}
      <div class="frow">${inp(p + '.onPayload', 'Payload เมื่อกด ON')}${inp(p + '.offPayload', 'Payload เมื่อกด OFF')}</div>
      ${pubOpts()}
      ${inp(p + '.stateTopic', 'Topic สถานะ (อ่านกลับ)', 'ใช้ Topic เดียวกับคำสั่งก็ได้ · เว้นว่าง = จำค่าที่กดล่าสุด')}
      <label class="f">รูปแบบ Payload สถานะ ${fmtSeg(p, 'stateFormat')}</label>
      ${it.stateFormat === 'json' ? inp(p + '.stateKey', 'คีย์ใน JSON', 'เช่น relay') : ''}
      <div class="frow">${inp(p + '.stateOn', 'ค่าที่หมายถึง ON')}${inp(p + '.stateOff', 'ค่าที่หมายถึง OFF')}</div>`;
    if (it.t === 'inp') return `${labRow(p)}${brokerSel(p, it)}${inp(p + '.cmdTopic', 'Topic ที่จะส่งไป', 'เช่น plc/line1/speed/set')}
      ${inp(p + '.tpl', 'รูปแบบ Payload', '{value}')}
      ${pubOpts()}
      <div class="frow">${inp(p + '.min', 'ค่าต่ำสุด', '', 'number')}${inp(p + '.max', 'ค่าสูงสุด', '', 'number')}</div>
      <div class="frow">${inp(p + '.step', 'ปุ่ม + / − เพิ่มทีละ', '', 'number')}${inp(p + '.unit', 'หน่วย')}</div>
      <div class="frow">${inp(p + '.decimals', 'ทศนิยม', '', 'number')}${inp(p + '.sendText', 'ข้อความปุ่มส่ง', 'ส่งค่า')}</div><div id="tpl-${i}"></div>
      ${icolFields(p, it, i)}
      ${inp(p + '.stateTopic', 'Topic ค่าปัจจุบัน (ไม่บังคับ)', 'เว้นว่าง = แสดงค่าที่ส่งล่าสุด')}
      <label class="f">รูปแบบ Payload ค่าปัจจุบัน ${fmtSeg(p, 'stateFormat')}</label>
      ${it.stateFormat === 'json' ? inp(p + '.stateKey', 'คีย์ใน JSON', 'เช่น sp') : ''}
      ${scaleFields(p, it, i)}`;
    return `<label class="f">ข้อความ (ขึ้นบรรทัดใหม่ได้)${hq('content')}<textarea data-k="${p}.content" style="font-family:inherit;font-size:14px">${esc(it.content)}</textarea></label>
      <div class="frow" style="grid-template-columns:1fr .8fr 1fr;align-items:end">${inp(p + '.size', 'ขนาด (px)', '', 'number')}<label class="f">สี<input data-k="${p}.color" type="color" value="${esc(it.color)}" style="padding:4px"></label>
      <label class="f">ตัวหนา<select data-k="${p}.bold"><option value="">ปกติ</option><option value="1" ${it.bold ? 'selected' : ''}>หนา</option></select></label></div>
      <label class="f">จัดวาง${hq('align')} ${seg(p + '.align', it.align, [['left', 'ชิดซ้าย'], ['center', 'กึ่งกลาง'], ['right', 'ชิดขวา']])}</label>`;
  }
  const summary = (it) => (extItemTypes[it.t] && extItemTypes[it.t].summary) ? extItemTypes[it.t].summary(it) : it.t === 'chart' ? [(it.lab || {}).t, `${(it.lines || []).length + (it.src || []).length} เส้น`, `ย้อนหลัง ${it.hours || 24} ชม.`].filter(Boolean).join(' · ') : it.t === 'map' ? [(it.lab || {}).t, it.topic, (it.rules || []).map((r) => `${r.v}=${r.text}`).join(', ')].filter(Boolean).join(' · ') : it.t === 'txt' ? String(it.content).split('\n')[0] : it.t === 'btn' ? [`[${it.text || 'ปุ่ม'}]`, BMODES[it.mode || 'push'], it.cmdTopic].filter(Boolean).join(' · ') : [(it.lab || {}).t, it.t === 'val' ? it.topic : it.cmdTopic].filter(Boolean).join(' · ');
  const groupsSel = (gid) => cfg.sites.filter((s) => canEdit(s.id)).map((s) => `<optgroup label="🏭 ${esc(s.name)}">${cfg.groups.filter((g) => g.site === s.id).map((g) => `<option value="${g.id}" ${g.id === gid ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</optgroup>`).join('');
  const gradPick = () => { const [a, b] = gcOf(draft);
    return `<label class="f">สีการ์ด (ไล่ระดับสี)</label>
      <button type="button" class="gdrop ${draft._gopen ? 'on' : ''}" data-gopen><span class="gprev" id="gc-prev" style="background:linear-gradient(135deg,${esc(a)},${esc(b)})"></span><span class="gtxt">${draft._gopen ? 'ซ่อน ▴' : 'เปลี่ยนสี ▾'}</span></button>
      ${draft._gopen ? `<div class="gpick">
      <div class="gsw">${GSW.map(([x, y], i) => `<button type="button" data-gsw="${i}" class="${x === a && y === b ? 'on' : ''}" style="background:linear-gradient(135deg,${x},${y})" title="ชุดสีที่ ${i + 1}"></button>`).join('')}</div>
      <div class="frow" style="grid-template-columns:1fr 1fr"><label class="f">สีเริ่มต้น<input type="color" id="gc-a" value="${esc(a)}" style="padding:4px"></label><label class="f">สีปลายทาง<input type="color" id="gc-b" value="${esc(b)}" style="padding:4px"></label></div></div>` : ''}`; };
  function drawForm() {
    const d = draft, scroll = $('#mask').scrollTop;
    if (d.type === 'text') {
      const t = d.text;
      $('#modal').innerHTML = `<h3>${d._new ? 'เพิ่มข้อความ' : 'แก้ไขข้อความ'}</h3>
        <label class="f">อยู่ในโรง / กลุ่ม<select data-k="group">${groupsSel(d.group)}</select></label>
        <label class="f">ข้อความ (ขึ้นบรรทัดใหม่ได้)<textarea data-k="text.content" style="font-family:inherit;font-size:14px">${esc(t.content)}</textarea></label>
        <div class="frow" style="grid-template-columns:1fr .8fr 1fr;align-items:end">${inp('text.size', 'ขนาด (px)', '', 'number')}<label class="f">สีตัวอักษร<input data-k="text.color" type="color" value="${esc(t.color)}" style="padding:4px"></label>
          <label class="f">ตัวหนา<select data-k="text.bold"><option value="">ปกติ</option><option value="1" ${t.bold ? 'selected' : ''}>หนา</option></select></label></div>
        <label class="f">จัดวาง ${seg('text.align', t.align, [['left', 'ชิดซ้าย'], ['center', 'กึ่งกลาง'], ['right', 'ชิดขวา']])}</label>
        <label class="f">พื้นหลัง ${seg('text.bg', t.bg, [['none', 'โปร่งใส'], ['white', 'กล่องขาว'], ['grad', 'สีการ์ด']])}</label>
        ${t.bg === 'grad' ? gradPick() : ''}
        <div class="foot"><span class="inline" style="gap:8px">${d._new ? '' : '<button class="btn danger" id="f-del">ลบ</button><button class="btn" id="f-dup" title="สร้างสำเนาของกล่องข้อความนี้ (ใช้ค่าที่บันทึกไว้)">⧉ คัดลอก</button>'}</span><span class="inline" style="gap:8px"><button class="btn" id="f-cancel">ยกเลิก</button><button class="btn primary" id="f-save">บันทึก</button></span></div>`;
      $('#mask').scrollTop = scroll; return;
    }
    $('#modal').innerHTML = `<h3>${d._new ? 'เพิ่มการ์ด' : 'แก้ไขการ์ด'}</h3>
      <div class="frow">${inp('name', 'ชื่อการ์ด', 'เช่น ปั๊มน้ำ 1')}<label class="f">อยู่ในโรง / กลุ่ม<select data-k="group">${groupsSel(d.group)}</select></label></div>

      <div class="ilist-h"><b>รายการในการ์ด</b><span class="muted small">เรียงจากบนลงล่างตามลำดับนี้ · กดที่หัวรายการเพื่อเปิด/ปิดการตั้งค่า</span></div>
      ${d.items.map((it, i) => `<div class="ibox ${d._open === it.id ? 'open' : ''}">
        <div class="ihead" data-toggle="${it.id}"><span class="itag t-${it.t}">${ITYPES[it.t]}</span><span class="isum">${esc(summary(it)) || '<i class="muted">ยังไม่ได้ตั้งค่า</i>'}</span>
          <span class="iact"><button type="button" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'} title="เลื่อนขึ้น">↑</button><button type="button" data-mv="${i}" data-d="1" ${i < d.items.length - 1 ? '' : 'disabled'} title="เลื่อนลง">↓</button><button type="button" data-rm="${i}" title="ลบรายการ">✕</button></span></div>
        ${d._open === it.id ? `<div class="ibody">${itemFields(it, i)}</div>` : ''}</div>`).join('') || '<div class="empty box2" style="padding:18px">ยังไม่มีรายการ · เลือกจากปุ่มด้านล่างว่าจะใส่อะไรในการ์ด</div>'}
      <div class="iadd"><span>+ เพิ่มในการ์ด:</span>${Object.entries(ITYPES).map(([k, t]) => `<button type="button" class="btn s" data-additem="${k}">+ ${t}</button>`).join('')}</div>
      ${gradPick()}
      <div class="foot"><span class="inline" style="gap:8px">${d._new ? '' : '<button class="btn danger" id="f-del">ลบการ์ด</button><button class="btn" id="f-dup" title="สร้างสำเนาการ์ดนี้ (ใช้ค่าที่บันทึกไว้)">⧉ คัดลอกการ์ด</button>'}</span><span class="inline" style="gap:8px"><button class="btn" id="f-cancel">ยกเลิก</button><button class="btn primary" id="f-save">บันทึก</button></span></div>`;
    d.items.forEach((it, i) => { testPayload(i); tplPrev(i); });
    $('#mask').scrollTop = scroll;
  }
  function tplPrev(i) {
    const out = $('#tpl-' + i), it = draft.items[i]; if (!out || !it) return;
    const ex = (+it.min || 0) + (+it.step || 1);
    out.innerHTML = `<div class="test">ตัวอย่าง: ป้อน ${ex} → ส่ง <b>${esc(String(it.tpl || '{value}').split('{value}').join(String(ex)))}</b></div>`;
  }
  function testPayload(i) {
    const out = $('#tres-' + i), it = draft.items[i]; if (!out || !it) return;
    if (!it._sample) { out.innerHTML = ''; return; }
    try { const r = pick(it._sample, it.format, it.key), v = scl(it, r); out.innerHTML = `<div class="test">ได้ค่า: <b>${fmt(it.decimals, v)} ${esc(it.unit)}</b>${it.sc && String(v) !== String(r) ? ` <span class="small">(Raw ${esc(r)})</span>` : ''}</div>`; }
    catch (err) { out.innerHTML = `<div class="test bad">${esc(err.message)}</div>`; }
  }
  $('#modal').addEventListener('input', (e) => {
    if (draft && (e.target.id === 'gc-a' || e.target.id === 'gc-b')) {
      const [a0, b0] = gcOf(draft); draft.gc = { a: e.target.id === 'gc-a' ? e.target.value : a0, b: e.target.id === 'gc-b' ? e.target.value : b0 };
      $('#gc-prev').style.background = `linear-gradient(135deg,${draft.gc.a},${draft.gc.b})`; document.querySelectorAll('[data-gsw].on').forEach((x) => x.classList.remove('on')); return;
    }
    const lc = e.target.dataset.lcol; if (lc && draft) { const [ii, kk] = lc.split('|'), it = draft.items[+ii]; it.lcol = { ...(it.lcol || {}), [kk]: e.target.value }; return; }
    const k = e.target.dataset.k; if (!k || !draft) return;
    set(k, e.target.tagName === 'SELECT' && /(bold|retain)$/.test(k) ? !!e.target.value : /\.qos$/.test(k) ? (Number(e.target.value) === 1 ? 1 : 0) : e.target.value);
    const ms = k.match(/^items\.(\d+)\.src\.(\d+)\./); if (ms) { const sp = $(`#scp-${ms[1]}-${ms[2]}`); if (sp) sp.innerHTML = scPrev(draft.items[+ms[1]].src[+ms[2]]); }
    const mr = k.match(/^items\.(\d+)\.rules\.(\d+)\./);
    if (mr) { const r = draft.items[+mr[1]].rules[+mr[2]], pv = e.target.closest('.mrow') && e.target.closest('.mrow').querySelector('.mprev'); if (pv) { pv.textContent = r.text || '…'; pv.style.color = r.color; pv.style.fontSize = +r.size > 0 ? Math.min(+r.size, 22) + 'px' : ''; pv.style.fontWeight = r.weight ? +r.weight : ''; pv.style.background = r.bgOn ? (r.bg || '#2E9E5B') : ''; } }
    const m = k.match(/^items\.(\d+)\./); if (m) { const sp = $('#scp-' + m[1]); if (sp) sp.innerHTML = scPrev(draft.items[+m[1]]); testPayload(+m[1]); tplPrev(+m[1]); if (/\.(bg|fg|abg|afg|text)$/.test(k)) { const it = draft.items[+m[1]], bp = e.target.closest('.ibody') && e.target.closest('.ibody').querySelector('.bprev'); if (bp) { const [a, b] = bp.querySelectorAll('.ubtn'); a.style.cssText = `--bi:${it.bg};--bit:${it.fg}`; b.style.cssText = `--ba:${it.abg};--bat:${it.afg}`; a.textContent = b.textContent = it.text || 'ปุ่ม'; } } }
  });
  $('#modal').addEventListener('change', (e) => {
    if (draft) {
      for (const def of Object.values(extItemTypes)) if (def.onModalChange && def.onModalChange(e, draft, drawForm)) return;
    }
    const k = e.target.dataset.k; if (k && draft) { set(k, /(bold|retain)$/.test(k) ? !!e.target.value : /\.qos$/.test(k) ? (Number(e.target.value) === 1 ? 1 : 0) : /\.fbTimeoutSec$/.test(k) ? Math.max(0, Math.min(300, Math.round(+e.target.value || 0))) : e.target.value); if (/^items\.\d+\.stateTopic$/.test(k) || /\.icol\.\w+$/.test(k) || /\.refKey$/.test(k) || /\.pins\.\d+\.mode$/.test(k)) drawForm(); }
  });
  $('#modal').addEventListener('click', (e) => {
    if (!draft) return;
    for (const def of Object.values(extItemTypes)) if (def.onModalClick && def.onModalClick(e, draft, drawForm)) return;
    const co = e.target.closest('[data-chlopen]');
    if (co) { draft._chlOpen = draft._chlOpen === co.dataset.chlopen ? null : co.dataset.chlopen; drawForm(); return; }
    const icr = e.target.closest('[data-icr]');
    if (icr) { const [a, g] = icr.dataset.icr.split('.'), it = draft.items[+a]; if (it.icol) { delete it.icol[g + 'b']; delete it.icol[g + 'f']; } drawForm(); return; }
    const sa = e.target.closest('[data-srcadd]');
    if (sa) { const it = draft.items[+sa.dataset.srcadd]; it.src = it.src || []; if (it.src.length + (it.lines || []).length >= 8) { toast('กราฟเดียวใส่ได้สูงสุด 8 เส้น', true); return; } it.src.push({ id: nid(), name: '', topic: '', format: 'json', key: '', unit: '', decimals: '', color: LCOL[it.src.length % LCOL.length], logInt: 'chg' }); drawForm(); return; }
    const sd = e.target.closest('[data-srcdel]');
    if (sd) { const [a, b] = sd.dataset.srcdel.split('.').map(Number); if (confirm('ลบเส้นกราฟนี้?')) { draft.items[a].src.splice(b, 1); drawForm(); } return; }
    const cl = e.target.closest('[data-chl]');
    if (cl && e.target.tagName === 'INPUT') { const [ii, k] = cl.dataset.chl.split('|'), it = draft.items[+ii]; it.lines = it.lines || []; if (cl.checked) { if (it.lines.length + (it.src || []).length >= 8) { cl.checked = false; toast('กราฟเดียวใส่ได้สูงสุด 8 เส้น', true); return; } it.lines.push(k); } else it.lines = it.lines.filter((x) => x !== k); drawForm(); return; }
    const q = e.target.closest('[data-hq]');
    if (q) { e.preventDefault(); const b = q.parentElement.querySelector(':scope > .hbox'); if (b) { b.classList.toggle('show'); q.classList.toggle('on', b.classList.contains('show')); } return; }
    const s = e.target.closest('[data-seg]');
    if (s) { set(s.dataset.seg, /\.full$/.test(s.dataset.seg) ? s.dataset.v === 'true' : s.dataset.v); drawForm(); return; }
    const tg = e.target.closest('[data-toggle]');
    if (tg && !e.target.closest('.iact')) { draft._open = draft._open === tg.dataset.toggle ? null : tg.dataset.toggle; drawForm(); return; }
    const mv = e.target.closest('[data-mv]');
    if (mv) { const i = +mv.dataset.mv, j = i + (+mv.dataset.d); [draft.items[i], draft.items[j]] = [draft.items[j], draft.items[i]]; drawForm(); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { if (confirm('ลบรายการนี้ออกจากการ์ด?')) { draft.items.splice(+rm.dataset.rm, 1); drawForm(); } return; }
    if (e.target.closest('[data-gopen]')) { draft._gopen = !draft._gopen; drawForm(); return; }
    const gs = e.target.closest('[data-gsw]');
    if (gs) { const [a, b] = GSW[+gs.dataset.gsw]; draft.gc = { a, b }; drawForm(); return; }
    const ma = e.target.closest('[data-madd]');
    if (ma) { const it = draft.items[+ma.dataset.madd]; it.rules = it.rules || []; it.rules.push({ v: String(it.rules.length), text: '', color: '#FFFFFF', bg: '#2E9E5B', bgOn: false }); drawForm(); return; }
    const md = e.target.closest('[data-mdel]');
    if (md) { const [a, b] = md.dataset.mdel.split('.').map(Number); draft.items[a].rules.splice(b, 1); drawForm(); return; }
    const mb = e.target.closest('[data-mbg]');
    if (mb) { const [a, b] = mb.dataset.mbg.split('.').map(Number); draft.items[a].rules[b].bgOn = mb.checked; if (!draft.items[a].rules[b].bg) draft.items[a].rules[b].bg = '#2E9E5B'; drawForm(); return; }
    const ad = e.target.closest('[data-additem]');
    if (ad) { const it = NEWITEM[ad.dataset.additem](); draft.items.push(it); draft._open = it.id; drawForm(); return; }
    if (e.target.id === 'f-cancel') return close();
    if (e.target.id === 'f-dup') { const w = W(draft.id); if (w) { close(); dupWidget(w); } return; }
    if (e.target.id === 'f-del') { if (confirm('ลบการ์ดนี้? (กด ↶ ย้อนกลับได้ จนกว่าจะกด เสร็จสิ้น)')) { const id = draft.id; close(); hideTool(); hideCardTool(); cfg.widgets = cfg.widgets.filter((w) => w.id !== id); checkpoint(true); render(); } return; }
    if (e.target.id !== 'f-save') return;
    const d = draft;
    if (d.type === 'card') {
      if (!String(d.name).trim()) return alert('กรุณาใส่ชื่อการ์ด');
      for (const [i, it] of d.items.entries()) {
        const n = `รายการที่ ${i + 1} (${ITYPES[it.t]}): `;
        if (extItemTypes[it.t] && extItemTypes[it.t].validate) { const err = extItemTypes[it.t].validate(it, n); if (err) { d._open = it.id; drawForm(); return alert(err); } }
        if ((it.t === 'val' || it.t === 'map') && !String(it.topic).trim()) { d._open = it.id; drawForm(); return alert(n + 'กรุณาใส่ Topic'); }
        if ((it.t === 'sw' || it.t === 'inp' || it.t === 'btn') && !String(it.cmdTopic).trim()) { d._open = it.id; drawForm(); return alert(n + 'กรุณาใส่ Topic ที่จะส่งไป'); }
        if (it.t === 'inp' && !String(it.tpl).includes('{value}')) { d._open = it.id; drawForm(); return alert(n + 'รูปแบบ Payload ต้องมี {value}'); }
        if (it.sc === 'range' && num(it.rmin, 0) === num(it.rmax, 1)) { d._open = it.id; drawForm(); return alert(n + 'Scale: Raw ต่ำสุดกับสูงสุดต้องไม่เท่ากัน'); }
        if (it.sc === 'range' && it.t === 'inp' && num(it.emin, 0) === num(it.emax, 1)) { d._open = it.id; drawForm(); return alert(n + 'Scale: ค่าจริงต่ำสุดกับสูงสุดต้องไม่เท่ากัน'); }
        if (it.sc === 'lin' && it.t === 'inp' && num(it.mul, 1) === 0) { d._open = it.id; drawForm(); return alert(n + 'Scale: ตัวคูณต้องไม่เป็น 0'); }
        if (it.t === 'inp' && +it.min >= +it.max) { d._open = it.id; drawForm(); return alert(n + 'ค่าต่ำสุดต้องน้อยกว่าค่าสูงสุด'); }
      }
      d.pin = false;
    }
    const clean = JSON.parse(JSON.stringify(d)); delete clean._new; delete clean._open; delete clean._gopen; delete clean._chlOpen; (clean.items || []).forEach((it) => delete it._sample);
    const i = cfg.widgets.findIndex((w) => w.id === d.id), old = cfg.widgets[i], snapshot = JSON.parse(JSON.stringify(cfg.widgets));
    const itemsChanged = !old || (old.items || []).map((x) => x.t).join() !== (clean.items || []).map((x) => x.t).join();
    if (!clean.w) clean.w = clean.type === 'text' ? 6 : 3;
    if (!old || itemsChanged) clean.h = Math.max(old ? old.h : 0, estH(clean));   // เพิ่มรายการแล้วการ์ดสูงขึ้นให้เอง
    if (old && old.group !== clean.group) { clean.x = 0; clean.y = 0; }
    if (i >= 0) cfg.widgets[i] = clean; else { clean.x = 0; clean.y = 0; cfg.widgets.push(clean); }
    if (!clean.x) Object.assign(clean, firstFree(clean.group, clean)); else resolve(clean.group, clean);
    const g = cfg.groups.find((x) => x.id === clean.group); if (g) site = g.site;
    // บันทึกการ์ด + ตำแหน่งการ์ดอื่นที่ถูกเลื่อนหลบ
    const moved = cfg.widgets.filter((w) => w.group === clean.group && w.id !== clean.id).map((w) => ({ id: w.id, group: w.group, x: w.x, y: w.y, w: w.w, h: w.h }));
    if (editing) { hideTool(); hideCardTool(); close(); checkpoint(true); render(); return; }   // โหมดแก้ไข: บันทึกจริงตอนกด เสร็จสิ้น
    $('#f-save').disabled = true;
    api('POST', '/api/widgets', clean).then(() => (moved.length ? api('POST', '/api/widgets/layout', { list: moved }) : null))
      .then(() => { close(); reload(); toast('บันทึกแล้ว'); })
      .catch((x) => { cfg.widgets = snapshot; $('#f-save').disabled = false; toast(x.message, true); });
  });
  const close = () => { $('#mask').classList.remove('show'); draft = null; SC = null; };

  // =============== ฟอร์มโรง / กลุ่ม ===============
  function simpleForm(title, fields, onSave, onDel) {
    $('#modal').innerHTML = `<h3>${title}</h3>${fields.map((f) => f.type === 'select'
      ? `<label class="f">${f.label}<select id="sf-${f.id}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>${f.hint ? `<div class="hint">${f.hint}</div>` : ''}`
      : `<label class="f">${f.label}<input id="sf-${f.id}" type="${f.type || 'text'}" value="${esc(f.value)}" placeholder="${esc(f.ph || '')}"></label>${f.hint ? `<div class="hint">${f.hint}</div>` : ''}`).join('')}
      <div class="foot"><span>${onDel ? '<button class="btn danger" id="sf-del">ลบ</button>' : ''}</span><span style="display:flex;gap:8px"><button class="btn" id="sf-cancel">ยกเลิก</button><button class="btn primary" id="sf-save">บันทึก</button></span></div>`;
    $('#mask').classList.add('show');
    $('#sf-cancel').onclick = close;
    $('#sf-save').onclick = async () => {
      const v = {}; fields.forEach((f) => (v[f.id] = $('#sf-' + f.id).value.trim()));
      if (!v[fields[0].id]) return alert('กรุณาใส่' + fields[0].label);
      try { $('#sf-save').disabled = true; await onSave(v); close(); reload(); } catch (e) { $('#sf-save').disabled = false; toast(e.message, true); }
    };
    if (onDel) $('#sf-del').onclick = async () => { try { if (await onDel()) { close(); reload(); } } catch (e) { toast(e.message, true); } };
  }
  function openSite(s) {
    simpleForm(s ? 'แก้ไขโรง' : 'เพิ่มโรง', [
      { id: 'name', label: 'ชื่อโรง', value: s ? s.name : '', ph: 'เช่น โรงงาน 3' },
      { id: 'note', label: 'สถานที่ / คำอธิบาย', value: s ? s.note : '', ph: 'เช่น ระยอง', hint: 'แสดงเป็นตัวเล็กข้างชื่อแท็บ' }],
    async (v) => { const r = await api('POST', '/api/sites', { id: s && s.id, broker: s ? s.broker : '', ...v }); if (!s) site = r.id; },
    s && (async () => {
      const n = cfg.groups.filter((g) => g.site === s.id).length;
      if (!confirm(`ลบ "${s.name}" พร้อม ${n} กลุ่มและการ์ดทั้งหมดในโรงนี้? ลบแล้วกู้คืนไม่ได้`)) return false;
      await api('DELETE', '/api/sites/' + s.id); site = null; return true;
    }));
  }
  function openGroup(g) {
    simpleForm(g ? 'แก้ไขกลุ่ม' : 'เพิ่มกลุ่ม (พื้นที่)', [
      { id: 'name', label: 'ชื่อกลุ่ม', value: g ? g.name : '', ph: 'เช่น ห้องผลิต 2', hint: 'การ์ดในกลุ่มเดียวกันรับค่าจาก Topic ไหนก็ได้' },
      { id: 'color', label: 'สีประจำกลุ่ม', value: g ? g.color : '#1E88E5', type: 'color' }],
    (v) => api('POST', '/api/groups', { id: g && g.id, site, ...v }),
    g && (async () => {
      const n = cfg.widgets.filter((w) => w.group === g.id).length;
      if (!confirm(n ? `กลุ่มนี้มี ${n} การ์ด ลบกลุ่มจะลบการ์ดด้วย ยืนยัน?` : 'ลบกลุ่มนี้?')) return false;
      await api('DELETE', '/api/groups/' + g.id); return true;
    }));
  }
  function openPassword() {
    $('#modal').innerHTML = `<h3>เปลี่ยนรหัสผ่านของฉัน</h3>
      <label class="f">รหัสผ่านเดิม<input id="pw0" type="password" autocomplete="current-password"></label>
      <label class="f">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)<input id="pw1" type="password" autocomplete="new-password"></label>
      <label class="f">ยืนยันรหัสผ่านใหม่<input id="pw2" type="password" autocomplete="new-password"></label>
      <div class="foot"><span></span><span class="inline" style="gap:8px"><button class="btn" id="pw-cancel">ยกเลิก</button><button class="btn primary" id="pw-save">บันทึก</button></span></div>`;
    $('#mask').classList.add('show');
    $('#pw-cancel').onclick = close;
    $('#pw-save').onclick = async () => {
      if ($('#pw1').value !== $('#pw2').value) return toast('รหัสผ่านใหม่ 2 ช่องไม่ตรงกัน', true);
      try { await api('POST', '/api/me/password', { current: $('#pw0').value, password: $('#pw1').value }); close(); toast('เปลี่ยนรหัสผ่านแล้ว'); } catch (e) { toast(e.message, true); }
    };
    window.dispatchEvent(new CustomEvent('v2:password-modal', { detail: { modal: $('#modal') } }));
  }

  // =============== ปุ่มทั่วไป ===============
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-edit],[data-addi],[data-add],[data-addtext],[data-gedit],[data-site],[data-sedit],[data-view],[data-goto],[data-uedit],[data-bedit],#u-add,#b-add,#b-edit,#b-group,#b-site'); if (!t) return;
    if (t.dataset.view) { e.preventDefault(); if (t.dataset.view !== 'site' && editing && !leaveEdit()) return; view = t.dataset.view; return render(); }
    if (t.dataset.goto) { site = t.dataset.goto; view = 'site'; return render(); }
    if (t.dataset.uedit) return openUser(cfg.users.find((u) => u.id === t.dataset.uedit));
    if (t.id === 'u-add') return openUser(null);
    if (t.dataset.bedit) return openBroker(cfg.brokers.find((b) => b.id === t.dataset.bedit));
    if (t.id === 'b-add') return openBroker(null);
    if (t.dataset.sedit) { e.stopPropagation(); return openSite(cfg.sites.find((s) => s.id === t.dataset.sedit)); }
    if (t.dataset.site) { site = t.dataset.site; return render(); }
    if (t.id === 'b-edit') { if (editing) finishEdit(); else startEdit(); return; }
    if (t.id === 'b-group') return openGroup(null);
    if (t.id === 'b-site') return openSite(null);
    if (t.dataset.edit) { const w = W(t.dataset.edit); return w.type === 'text' ? openText(w) : openCard(w); }
    if (t.dataset.addi) return openCard(W(t.dataset.addi), null, null, true);
    if (t.dataset.add) return openCard(null, t.dataset.add);
    if (t.dataset.addtext) return openText(null, t.dataset.addtext);
    if (t.dataset.gedit) return openGroup(cfg.groups.find((g) => g.id === t.dataset.gedit));
  });
  // ปิดหน้าต่างเมื่อ "กดลงและปล่อย" บนพื้นหลังเท่านั้น — ลากคลุมตัวหนังสือแล้วปล่อยเมาส์นอกหน้าต่าง จะไม่ปิด
  let maskDown = false;
  $('#mask').addEventListener('pointerdown', (e) => { maskDown = e.target.id === 'mask'; });
  $('#mask').addEventListener('click', (e) => { if (e.target.id === 'mask' && maskDown) close(); maskDown = false; });
  $('#u-pw').addEventListener('click', (e) => { e.preventDefault(); openPassword(); });
  const logout = async (e) => { e.preventDefault(); if (!confirm('ออกจากระบบ?')) return; await fetch('/api/logout', { method: 'POST' }); location.href = '/login.html'; };
  $('#nav-logout').addEventListener('click', logout);
  $('#avatar').addEventListener('click', logout);
  const clock = () => { $('#now').textContent = new Date().toLocaleString('th-TH', { dateStyle: 'full', timeStyle: 'short' }); };
  clock(); setInterval(clock, 30000);
  window.V2 = { api, esc, toast, fdt, ago, ME, isAdmin, cfg, live, canEdit, canCtl, siteOfW, itemName, durTxt, loadAlarms, renderAlarm, registerView, registerItemType, openCardWithItem, nid, L, brokerOfI, paint, reload, W, IT, command, closeModal: close };
  loadState().then(() => { render(); startLive(); }).catch((e) => { $('#ov').innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
})();

