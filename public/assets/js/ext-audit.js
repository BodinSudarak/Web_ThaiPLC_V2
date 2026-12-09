// Audit Log UI (ประวัติการใช้งาน) — โมดูลแยกจาก app.js · สำหรับ admin และ site_admin
(() => {
  const V2 = window.V2;
  if (!V2 || typeof V2.registerView !== 'function') return;

  const CAT = {
    '': 'ทุกหมวดหมู่',
    control: 'สั่งงานอุปกรณ์',
    auth: 'เข้าสู่ระบบ / บัญชี',
    dashboard: 'Dashboard',
    alarm: 'แจ้งเตือน',
    scene: 'Scene อัตโนมัติ',
    admin: 'ตั้งค่าระบบ'
  };
  const CAT_STYLE = {
    control: 'background:#E3F2FD;color:#1565C0',
    auth: 'background:#EDE7F6;color:#5E35B1',
    dashboard: 'background:#E8F5E9;color:#2E7D32',
    alarm: 'background:#FFEBEE;color:#C62828',
    scene: 'background:#FFF3E0;color:#E65100',
    admin: 'background:#ECEFF1;color:#37474F'
  };
  const ACT = {
    login_ok: 'เข้าสู่ระบบ',
    login_fail: 'เข้าสู่ระบบไม่สำเร็จ',
    login_guest: 'เข้าดูแบบ Guest',
    logout: 'ออกจากระบบ',
    password_change: 'เปลี่ยนรหัสผ่าน/ชื่อผู้ใช้',
    pin_change: 'ตั้ง/เปลี่ยน PIN ส่วนตัว',
    publish: 'สั่งงาน PLC/MQTT',
    pin_fail: 'ใส่รหัส PIN ผิด',
    feedback_timeout: 'PLC ไม่ตอบกลับ',
    site_save: 'บันทึกโรง',
    site_delete: 'ลบโรง',
    group_save: 'บันทึกกลุ่ม',
    group_delete: 'ลบกลุ่ม',
    widget_save: 'บันทึกการ์ด',
    widget_layout: 'จัดตำแหน่งการ์ด',
    widget_delete: 'ลบการ์ด',
    rule_save: 'บันทึกกฎแจ้งเตือน',
    rule_delete: 'ลบกฎแจ้งเตือน',
    alarm_ack: 'รับทราบแจ้งเตือน',
    alarm_settings: 'แก้ตั้งค่าแจ้งเตือน',
    mute_add: 'พักแจ้งเตือน (ซ่อมบำรุง)',
    mute_delete: 'ยกเลิกพักแจ้งเตือน',
    scene_save: 'บันทึก Scene',
    scene_enable: 'เปิด/ปิด Scene',
    scene_test: 'ทดสอบ Scene',
    scene_manual: 'รัน Manual Scene',
    scene_delete: 'ลบ Scene',
    explorer_start: 'เปิด MQTT Explorer',
    explorer_stop: 'ปิด MQTT Explorer',
    report_save: 'บันทึกรายงานอัตโนมัติ',
    report_delete: 'ลบรายงานอัตโนมัติ',
    report_send: 'ส่งรายงาน Telegram',
    calc_save: 'บันทึก Virtual Tag',
    calc_delete: 'ลบ Virtual Tag',
    runtime_reset: 'รีเซ็ตชั่วโมง PM',
    logo_upload: 'อัปโหลดโลโก้บริษัท',
    logo_delete: 'ลบโลโก้บริษัท',
    floorplan_upload: 'อัปโหลดรูปแปลน',
    user_save: 'บันทึกผู้ใช้',
    user_delete: 'ลบผู้ใช้',
    broker_save: 'บันทึก MQTT Broker',
    broker_delete: 'ลบ MQTT Broker',
    settings_theme: 'แก้ธีมระบบ',
    settings_general: 'แก้ตั้งค่าทั่วไป',
    settings_pin: 'ตั้ง/เปลี่ยน PIN สั่งงาน',
    telegram_save: 'แก้ตั้งค่า Telegram',
    backup_import: 'นำเข้าการตั้งค่า',
    backup_config: 'ตั้งค่า Auto Backup',
    backup_run: 'สำรองฐานข้อมูลทันที',
    backup_delete: 'ลบไฟล์สำรอง'
  };

  const PAGE = 50;
  const st = { preset: 7 * 86400000, from: 0, to: 0, site: '', category: '', ok: '', q: '', offset: 0 };
  const pad2 = (n) => String(n).padStart(2, '0');
  const toLocal = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  const rangeOf = () => {
    if (st.preset === -1) return { from: 0, to: 0 };
    if (st.preset > 0) return { from: Date.now() - st.preset, to: Date.now() };
    return { from: st.from, to: st.to };
  };
  const qs = (withPage) => {
    const p = new URLSearchParams(), r = rangeOf();
    if (r.from) p.set('from', String(r.from));
    if (r.to) p.set('to', String(r.to));
    if (st.site) p.set('site', st.site);
    if (st.category) p.set('category', st.category);
    if (st.ok !== '') p.set('ok', st.ok);
    if (st.q) p.set('q', st.q);
    if (withPage) { p.set('offset', String(st.offset)); p.set('limit', String(PAGE)); }
    return p.toString();
  };

  function siteName(sid) {
    if (!sid) return '—';
    const s = (V2.cfg.sites || []).find((x) => x.id === sid);
    return s ? s.name : sid;
  }

  function renderShell() {
    const pg = document.getElementById('pg');
    if (!pg) return;
    const sites = V2.cfg.sites || [];
    const r = rangeOf(), now = Date.now();
    const fVal = toLocal(r.from || (now - 7 * 86400000));
    const tVal = toLocal(r.to || now);
    const PRE = [[86400000, '24 ชม.'], [7 * 86400000, '7 วัน'], [30 * 86400000, '30 วัน'], [-1, 'ทั้งหมด']];

    pg.innerHTML = `<div class="stack" style="gap:14px">
      <div class="card" style="padding:14px 16px">
        <div class="inline" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <div class="lgpre">${PRE.map(([v, t]) => `<button type="button" class="btn s ${st.preset === v ? 'primary' : ''}" data-aup="${v}">${t}</button>`).join('')}</div>
          <div class="lgcus" style="margin-left:auto">
            <span>จาก</span><input type="datetime-local" id="au-from" value="${fVal}">
            <span>ถึง</span><input type="datetime-local" id="au-to" value="${tVal}">
            <button type="button" class="btn s" id="au-apply-dt">ใช้ช่วงนี้</button>
          </div>
        </div>
        <div class="inline" style="gap:8px;flex-wrap:wrap;align-items:center">
          ${sites.length > 1 ? `<select id="au-site" class="input" style="width:auto;min-width:140px;padding:7px 10px">
            <option value="">ทุกโรงที่มีสิทธิ์</option>
            ${sites.map((s) => `<option value="${V2.esc(s.id)}" ${st.site === s.id ? 'selected' : ''}>🏭 ${V2.esc(s.name)}</option>`).join('')}
          </select>` : ''}
          <select id="au-cat" class="input" style="width:auto;min-width:150px;padding:7px 10px">
            ${Object.entries(CAT).map(([k, t]) => `<option value="${k}" ${st.category === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <select id="au-ok" class="input" style="width:auto;min-width:110px;padding:7px 10px">
            <option value="" ${st.ok === '' ? 'selected' : ''}>ทุกสถานะ</option>
            <option value="1" ${st.ok === '1' ? 'selected' : ''}>✔ สำเร็จ</option>
            <option value="0" ${st.ok === '0' ? 'selected' : ''}>✕ ล้มเหลว</option>
          </select>
          <input id="au-q" class="input" style="flex:1;min-width:200px;padding:7px 10px" value="${V2.esc(st.q)}" placeholder="ค้นหา ผู้ใช้ / เป้าหมาย / รายละเอียด / IP ...">
          <button type="button" class="btn s primary" id="au-search">🔍 ค้นหา</button>
          <button type="button" class="btn s" id="au-refresh">⟳ รีเฟรช</button>
          <a class="btn s primary" id="au-csv" href="/api/audit/export?${qs(false)}">⬇ Export Excel (CSV)</a>
        </div>
      </div>
      <div class="card tcard">
        <div class="lghead" style="padding:12px 16px;border-bottom:1px solid rgba(120,130,170,.15)">
          <b>รายการประวัติการใช้งาน (Audit Log)</b>
          <span class="small muted" id="au-info">กำลังโหลด …</span>
          <span class="inline" style="gap:6px;margin-left:auto">
            <button type="button" class="btn s" id="au-prev" disabled>◀ ก่อนหน้า</button>
            <button type="button" class="btn s" id="au-next" disabled>ถัดไป ▶</button>
          </span>
        </div>
        <div class="table-wrap" id="au-table"><div style="padding:20px" class="muted">กำลังโหลด …</div></div>
      </div>
    </div>`;

    bindEvents();
    loadRows();
  }

  async function loadRows() {
    const tb = document.getElementById('au-table');
    const info = document.getElementById('au-info');
    const csv = document.getElementById('au-csv');
    if (!tb) return;
    if (csv) csv.href = '/api/audit/export?' + qs(false);
    try {
      const d = await V2.api('GET', '/api/audit?' + qs(true));
      if (!document.getElementById('au-table')) return;
      const fromN = d.total ? st.offset + 1 : 0;
      const toN = Math.min(st.offset + PAGE, d.total);
      if (info) info.textContent = d.total ? `แสดง ${fromN}–${toN} จากทั้งหมด ${d.total.toLocaleString()} รายการ` : 'ไม่พบข้อมูลตามเงื่อนไข';
      const prev = document.getElementById('au-prev'), next = document.getElementById('au-next');
      if (prev) prev.disabled = st.offset <= 0;
      if (next) next.disabled = st.offset + PAGE >= d.total;

      tb.innerHTML = `<table class="t">
        <tr><th>วันที่ เวลา</th><th>ผู้ใช้งาน</th><th>โรง</th><th>หมวด</th><th>การกระทำ</th><th>เป้าหมาย</th><th>รายละเอียด</th><th>สถานะ</th></tr>
        ${d.rows.length ? d.rows.map((r) => `<tr>
          <td style="white-space:nowrap">${V2.fdt(r.ts, true)}</td>
          <td><b>${V2.esc(r.actor_name || r.actor_id || '-')}</b>${r.ip ? `<div class="small muted">${V2.esc(r.ip)}</div>` : ''}</td>
          <td>${V2.esc(siteName(r.site))}</td>
          <td><span class="pill" style="${CAT_STYLE[r.category] || ''}">${V2.esc(CAT[r.category] || r.category || '-')}</span></td>
          <td>${V2.esc(ACT[r.action] || r.action || '-')}</td>
          <td><b>${V2.esc(r.target || '-')}</b></td>
          <td style="max-width:340px;word-break:break-word">${V2.esc(r.detail || '—')}</td>
          <td>${r.ok ? '<span class="pill ok">สำเร็จ</span>' : '<span class="pill bad">ล้มเหลว</span>'}</td>
        </tr>`).join('') : '<tr><td colspan="8" class="empty">ยังไม่มีประวัติในช่วงนี้</td></tr>'}
      </table>`;
    } catch (e) {
      tb.innerHTML = `<div class="empty">${V2.esc(e.message)}</div>`;
    }
  }

  function bindEvents() {
    document.querySelectorAll('[data-aup]').forEach((b) => {
      b.onclick = () => { st.preset = +b.dataset.aup; st.offset = 0; renderShell(); };
    });
    const applyDt = document.getElementById('au-apply-dt');
    if (applyDt) applyDt.onclick = () => {
      const f = new Date(document.getElementById('au-from').value).getTime();
      const t = new Date(document.getElementById('au-to').value).getTime();
      if (!(t > f)) return V2.toast('ช่วงเวลาไม่ถูกต้อง (เวลาเริ่มต้องก่อนเวลาสิ้นสุด)', true);
      st.preset = 0; st.from = f; st.to = t; st.offset = 0; renderShell();
    };
    const syncFilters = () => {
      const s = document.getElementById('au-site');
      st.site = s ? s.value : '';
      st.category = (document.getElementById('au-cat') || {}).value || '';
      st.ok = (document.getElementById('au-ok') || {}).value ?? '';
      st.q = ((document.getElementById('au-q') || {}).value || '').trim();
      st.offset = 0;
      loadRows();
    };
    ['au-site', 'au-cat', 'au-ok'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onchange = syncFilters;
    });
    const qEl = document.getElementById('au-q');
    if (qEl) qEl.onkeydown = (e) => { if (e.key === 'Enter') syncFilters(); };
    const sb = document.getElementById('au-search'); if (sb) sb.onclick = syncFilters;
    const rb = document.getElementById('au-refresh'); if (rb) rb.onclick = () => loadRows();
    const pb = document.getElementById('au-prev'); if (pb) pb.onclick = () => { st.offset = Math.max(0, st.offset - PAGE); loadRows(); };
    const nb = document.getElementById('au-next'); if (nb) nb.onclick = () => { st.offset += PAGE; loadRows(); };
  }

  V2.registerView('audit', {
    title: 'ประวัติการใช้งาน (Audit Log)',
    roles: ['admin', 'site_admin'],
    render: renderShell
  });
})();
