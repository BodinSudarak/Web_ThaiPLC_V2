// Scheduled Summary Reports UI — ตั้งเวลาส่งสรุปรายวัน/รายสัปดาห์เข้า Telegram (admin & site_admin)
(() => {
  const V2 = window.V2;
  if (!V2 || typeof V2.registerView !== 'function') return;

  const DAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
  let list = [];
  let filterSite = '';

  const editSites = () => (V2.cfg.sites || []).filter((s) => V2.canEdit(s.id));
  const siteName = (sid) => ((V2.cfg.sites || []).find((s) => s.id === sid) || {}).name || sid;

  function siteItems(sid) {
    const gids = new Set((V2.cfg.groups || []).filter((g) => g.site === sid).map((g) => g.id));
    const out = [];
    for (const w of (V2.cfg.widgets || [])) {
      if (w.type !== 'card' || !gids.has(w.group)) continue;
      for (const it of (w.items || [])) {
        if (['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'].includes(it.t)) {
          out.push({ k: `${w.id}:${it.id}`, label: `${w.name || 'การ์ด'} · ${V2.itemName(w, it)}`, unit: it.unit || '', logged: +it.logInt > 0 || it.logInt === 'chg' });
        }
      }
    }
    return out;
  }

  function ensureMask() {
    let m = document.getElementById('v2-rep-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-rep-mask';
      m.className = 'mask';
      m.style.zIndex = '1155';
      m.innerHTML = '<div class="modal" id="v2-rep-modal" style="max-width:600px"></div>';
      document.body.appendChild(m);
    }
    return m;
  }

  function openPreview(title, htmlText) {
    const m = ensureMask(), box = document.getElementById('v2-rep-modal');
    const safeHtml = String(htmlText || '')
      .replace(/<(?!\/?(b|i|code)>)/g, '&lt;')
      .replace(/\n/g, '<br>');
    box.innerHTML = `<h3>👁 ตัวอย่างรายงาน: ${V2.esc(title)}</h3>
      <div class="box2" style="padding:14px 16px;font-size:13.5px;line-height:1.55;max-height:60vh;overflow:auto;background:#F8FAFC">${safeHtml}</div>
      <div class="foot"><span></span><button type="button" class="btn primary" id="rp-close">ปิด</button></div>`;
    m.classList.add('show');
    document.getElementById('rp-close').onclick = () => m.classList.remove('show');
  }

  function openEditor(rec) {
    const sites = editSites();
    if (!sites.length) return V2.toast('ไม่มีสิทธิ์จัดการรายงาน', true);
    const d = rec ? JSON.parse(JSON.stringify(rec)) : {
      id: '',
      name: 'รายงานสรุปประจำวัน',
      site: filterSite || sites[0].id,
      enabled: true,
      freq: 'daily',
      time: '08:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      windowHours: 24,
      items: [],
      includeAlarms: true
    };
    const m = ensureMask(), box = document.getElementById('v2-rep-modal');

    const draw = () => {
      const items = siteItems(d.site);
      box.innerHTML = `<h3>${d.id ? 'แก้ไขตารางรายงาน' : '＋ สร้างตารางรายงานอัตโนมัติ'}</h3>
        <div class="frow">
          <label class="f">ชื่อรายงาน<input id="rp-name" value="${V2.esc(d.name)}" placeholder="เช่น สรุปประจำวันโรงงาน 1"></label>
          <label class="f">โรง<select id="rp-site">${sites.map((s) => `<option value="${V2.esc(s.id)}" ${s.id === d.site ? 'selected' : ''}>🏭 ${V2.esc(s.name)}</option>`).join('')}</select></label>
        </div>
        <div class="frow" style="grid-template-columns:1fr 1fr 1fr">
          <label class="f">ความถี่<select id="rp-freq">
            <option value="daily" ${d.freq === 'daily' ? 'selected' : ''}>รายวัน</option>
            <option value="weekly" ${d.freq === 'weekly' ? 'selected' : ''}>รายสัปดาห์</option>
          </select></label>
          <label class="f">เวลาส่ง (เวลาไทย)<input id="rp-time" type="time" value="${V2.esc(d.time || '08:00')}"></label>
          <label class="f">สรุปย้อนหลัง (ชั่วโมง)<input id="rp-win" type="number" min="1" max="720" value="${V2.esc(d.windowHours || 24)}"></label>
        </div>
        <label class="f">วันที่ส่ง (ไม่เลือก = ทุกวัน)</label>
        <div class="chk" style="margin-bottom:8px">
          ${DAYS.map((dn, idx) => `<label><input type="checkbox" data-rpday="${idx}" ${(d.days || []).includes(idx) ? 'checked' : ''}>${dn}</label>`).join('')}
        </div>
        <label class="f">รายการที่ต้องการสรุป <small class="muted">(ไม่เลือกเลย = สรุปทุกรายการที่เปิด Data Log ในโรงนี้)</small></label>
        <div style="max-height:180px;overflow:auto;border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-top:4px">
          ${items.length ? items.map((it) => `<label class="chkline" style="margin:4px 0;font-size:13px">
            <input type="checkbox" data-rpit="${V2.esc(it.k)}" ${(d.items || []).includes(it.k) ? 'checked' : ''}>
            <span>${V2.esc(it.label)}${it.unit ? ` (${V2.esc(it.unit)})` : ''} ${it.logged ? '<span class="pill ok" style="font-size:10px">Log</span>' : '<span class="pill off" style="font-size:10px">ค่าล่าสุด</span>'}</span>
          </label>`).join('') : '<div class="small muted">ยังไม่มีรายการในการ์ดของโรงนี้</div>'}
        </div>
        <div class="inline" style="gap:18px;margin-top:10px;flex-wrap:wrap">
          <label class="chkline" style="margin:0"><input type="checkbox" id="rp-al" ${d.includeAlarms !== false ? 'checked' : ''}> รวมสรุปจำนวน Alarm</label>
          <label class="chkline" style="margin:0"><input type="checkbox" id="rp-en" ${d.enabled !== false ? 'checked' : ''}> เปิดใช้งานตารางนี้</label>
        </div>
        <div class="foot">
          <span>${d.id ? '<button type="button" class="btn danger" id="rp-del">ลบ</button>' : ''}</span>
          <span class="inline" style="gap:8px">
            <button type="button" class="btn" id="rp-cancel">ยกเลิก</button>
            <button type="button" class="btn primary" id="rp-save">บันทึก</button>
          </span>
        </div>`;

      const collect = () => {
        d.name = (document.getElementById('rp-name') || {}).value.trim();
        d.site = (document.getElementById('rp-site') || {}).value;
        d.freq = (document.getElementById('rp-freq') || {}).value;
        d.time = (document.getElementById('rp-time') || {}).value || '08:00';
        d.windowHours = Math.max(1, Math.min(720, Math.round(+(document.getElementById('rp-win') || {}).value || 24)));
        d.days = [...box.querySelectorAll('[data-rpday]:checked')].map((x) => +x.dataset.rpday);
        d.items = [...box.querySelectorAll('[data-rpit]:checked')].map((x) => x.dataset.rpit);
        d.includeAlarms = (document.getElementById('rp-al') || {}).checked !== false;
        d.enabled = (document.getElementById('rp-en') || {}).checked !== false;
      };

      document.getElementById('rp-site').onchange = () => { collect(); d.items = []; draw(); };
      document.getElementById('rp-freq').onchange = () => {
        collect();
        if (d.freq === 'weekly' && d.windowHours === 24) { d.windowHours = 168; d.days = [1]; }
        if (d.freq === 'daily' && d.windowHours === 168) { d.windowHours = 24; d.days = [0, 1, 2, 3, 4, 5, 6]; }
        draw();
      };
      document.getElementById('rp-cancel').onclick = () => m.classList.remove('show');
      if (document.getElementById('rp-del')) {
        document.getElementById('rp-del').onclick = async () => {
          if (!confirm(`ลบตารางรายงาน "${d.name}"?`)) return;
          try { await V2.api('DELETE', '/api/reports/' + encodeURIComponent(d.id)); m.classList.remove('show'); V2.toast('ลบแล้ว'); render(); }
          catch (e) { V2.toast(e.message, true); }
        };
      }
      document.getElementById('rp-save').onclick = async () => {
        collect();
        if (!d.name) return V2.toast('กรุณาใส่ชื่อรายงาน', true);
        const btn = document.getElementById('rp-save'); btn.disabled = true;
        try {
          await V2.api('POST', '/api/reports', d);
          m.classList.remove('show');
          V2.toast('บันทึกตารางรายงานแล้ว');
          render();
        } catch (e) { btn.disabled = false; V2.toast(e.message, true); }
      };
    };

    draw();
    m.classList.add('show');
  }

  async function render() {
    const pg = document.getElementById('pg');
    if (!pg) return;
    const sites = editSites();
    if (!sites.length) {
      pg.innerHTML = '<div class="card empty2"><h3>ไม่มีสิทธิ์จัดการรายงาน</h3><p>เฉพาะผู้ดูแลระบบและผู้ดูแลโรง</p></div>';
      return;
    }
    pg.innerHTML = '<div class="card">กำลังโหลด …</div>';
    try {
      const r = await V2.api('GET', '/api/reports');
      list = r.reports || [];
    } catch (e) {
      pg.innerHTML = `<div class="card">${V2.esc(e.message)}</div>`;
      return;
    }

    const shown = filterSite ? list.filter((x) => x.site === filterSite) : list;
    const daysTxt = (days) => (!Array.isArray(days) || !days.length || days.length === 7 ? 'ทุกวัน' : days.slice().sort().map((x) => DAYS[x]).join(', '));

    pg.innerHTML = `<div class="stack" style="gap:14px">
      <div class="card scbar" style="padding:14px 16px">
        <div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center;width:100%">
          ${sites.length > 1 ? `<label class="inline" style="gap:6px">🏭 โรง <select id="rp-fsite" class="input" style="width:auto;padding:6px 10px">
            <option value="">ทุกโรงที่มีสิทธิ์</option>
            ${sites.map((s) => `<option value="${V2.esc(s.id)}" ${filterSite === s.id ? 'selected' : ''}>${V2.esc(s.name)}</option>`).join('')}
          </select></label>` : ''}
          <span class="small muted">สรุปค่า Min / Max / Avg / Latest / Delta + จำนวน Alarm ส่งเข้า Telegram อัตโนมัติตามเวลาไทย</span>
          <button type="button" class="btn primary" id="rp-new" style="margin-left:auto">＋ สร้างรายงานอัตโนมัติ</button>
        </div>
      </div>

      <div class="card tcard"><div class="table-wrap"><table class="t">
        <tr><th>ชื่อรายงาน</th><th>โรง</th><th>ตารางเวลา (เวลาไทย)</th><th>ช่วงข้อมูล</th><th>สถานะ</th><th>ส่งล่าสุด</th><th></th></tr>
        ${shown.length ? shown.map((r) => `<tr>
          <td><b>${V2.esc(r.name)}</b><div class="small muted">${r.items && r.items.length ? `${r.items.length} รายการที่เลือก` : 'ทุกรายการที่เปิด Data Log'}${r.includeAlarms !== false ? ' · รวม Alarm' : ''}</div></td>
          <td>🏭 ${V2.esc(siteName(r.site))}</td>
          <td><b>${V2.esc(r.time || '08:00')} น.</b><div class="small muted">${r.freq === 'weekly' ? 'รายสัปดาห์' : 'รายวัน'} · ${V2.esc(daysTxt(r.days))}</div></td>
          <td>${V2.esc(r.windowHours || 24)} ชม.</td>
          <td>${r.enabled ? '<span class="pill ok">เปิดใช้งาน</span>' : '<span class="pill off">ปิดอยู่</span>'}</td>
          <td>${r.lastSentAt ? `<span class="small">${V2.fdt(r.lastSentAt)}</span>` : '<span class="small muted">ยังไม่เคยส่ง</span>'}${r.lastErr ? `<div class="small" style="color:#C0392B">⚠ ${V2.esc(r.lastErr)}</div>` : ''}</td>
          <td style="white-space:nowrap;text-align:right">
            <button type="button" class="btn s" data-rpprev="${V2.esc(r.id)}" title="ดูตัวอย่างสรุปรายงาน">👁 ตัวอย่าง</button>
            <button type="button" class="btn s primary" data-rpsend="${V2.esc(r.id)}" title="ทดสอบส่งเข้า Telegram ทันที">📤 ทดสอบส่งทันที</button>
            <button type="button" class="btn s" data-rpedit="${V2.esc(r.id)}">✎ แก้ไข</button>
            <button type="button" class="btn s danger" data-rpdel="${V2.esc(r.id)}">🗑</button>
          </td>
        </tr>`).join('') : '<tr><td colspan="7" class="empty">ยังไม่มีตารางรายงานอัตโนมัติ · กด “＋ สร้างรายงานอัตโนมัติ” เพื่อเริ่มต้น</td></tr>'}
      </table></div></div>
    </div>`;

    const fs = document.getElementById('rp-fsite');
    if (fs) fs.onchange = () => { filterSite = fs.value; render(); };
    const nb = document.getElementById('rp-new');
    if (nb) nb.onclick = () => openEditor(null);

    pg.querySelectorAll('[data-rpedit]').forEach((b) => {
      b.onclick = () => openEditor(list.find((x) => x.id === b.dataset.rpedit));
    });
    pg.querySelectorAll('[data-rpdel]').forEach((b) => {
      b.onclick = async () => {
        const r = list.find((x) => x.id === b.dataset.rpdel);
        if (!confirm(`ลบรายงาน "${r ? r.name : ''}"?`)) return;
        try { await V2.api('DELETE', '/api/reports/' + encodeURIComponent(b.dataset.rpdel)); V2.toast('ลบแล้ว'); render(); }
        catch (e) { V2.toast(e.message, true); }
      };
    });
    pg.querySelectorAll('[data-rpprev]').forEach((b) => {
      b.onclick = async () => {
        const r = list.find((x) => x.id === b.dataset.rpprev);
        b.disabled = true;
        try {
          const res = await V2.api('POST', `/api/reports/${encodeURIComponent(b.dataset.rpprev)}/preview`, {});
          openPreview(r ? r.name : 'รายงาน', res.text);
        } catch (e) { V2.toast(e.message, true); }
        b.disabled = false;
      };
    });
    pg.querySelectorAll('[data-rpsend]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true; b.textContent = 'กำลังส่ง …';
        try {
          const res = await V2.api('POST', `/api/reports/${encodeURIComponent(b.dataset.rpsend)}/send`, {});
          if (res.ok) V2.toast(`ส่งรายงานเข้า Telegram แล้ว (${res.sent} ห้อง)`);
          else V2.toast('ส่งไม่สำเร็จ: ' + (res.error || 'ตรวจสอบ Bot Token และผู้รับ'), true);
        } catch (e) { V2.toast(e.message, true); }
        b.disabled = false; b.textContent = '📤 ทดสอบส่งทันที';
      };
    });
  }

  V2.registerView('reports', {
    title: 'รายงานสรุปอัตโนมัติ (Scheduled Reports)',
    roles: ['admin', 'site_admin'],
    render
  });
})();
