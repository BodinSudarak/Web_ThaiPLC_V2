// โมดูลเสริม Phase 1: สถานะระบบ (System Health) & สำรองฐานข้อมูล SQLite อัตโนมัติ (VACUUM INTO)
(() => {
  const fmtBytes = (b) => {
    const n = +b || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(2)} MB`;
    return `${(n / 1073741824).toFixed(2)} GB`;
  };
  const fmtUp = (sec) => {
    const s = Math.max(0, Math.floor(+sec || 0));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d) return `${d} วัน ${h} ชม. ${m} นาที`;
    if (h) return `${h} ชม. ${m} นาที`;
    return m ? `${m} นาที ${s % 60} วิ.` : `${s} วินาที`;
  };

  let box = null;
  let data = null;

  function renderPanel() {
    if (!box || !box.isConnected) return;
    const { esc, fdt } = window.V2;
    if (!data) {
      box.innerHTML = '<div class="small muted">กำลังโหลดสถานะระบบ …</div>';
      return;
    }
    const h = data, bk = h.backup || { config: {}, files: [] }, c = bk.config || {}, files = bk.files || [];
    const stat = (label, val, sub) => `<div class="bkbox" style="padding:12px 14px"><div class="small muted">${esc(label)}</div><div style="font-size:20px;font-weight:700;margin:2px 0">${esc(val)}</div>${sub ? `<div class="small muted">${esc(sub)}</div>` : ''}</div>`;
    const hours = Array.from({ length: 24 }, (_, i) => `<option value="${i}" ${+c.hour === i ? 'selected' : ''}>${String(i).padStart(2, '0')}:00 น.</option>`).join('');
    box.innerHTML = `
      <div class="inline" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div class="small muted">Node.js ${esc(h.nodeVersion)} · ${esc(h.platform)} · DB: <b>${h.turso && h.turso.enabled ? `☁️ Turso Cloud (${esc(h.turso.host)} · คิว ${h.turso.pending})` : '💾 Local SQLite'}</b> · Endpoint: <code>/healthz</code></div>
        <button class="btn s" id="sys-refresh">↻ รีเฟรชสถานะ</button>
      </div>
      <div class="grid" style="--min:170px;gap:12px">
        ${stat('Uptime', fmtUp(h.uptimeSec), `อัปเดต ${fdt(h.now, true)}`)}
        ${stat('หน่วยความจำ (RAM)', fmtBytes(h.memory.rss), `Heap ${fmtBytes(h.memory.heapUsed)} / ${fmtBytes(h.memory.heapTotal)}`)}
        ${stat('ขนาดฐานข้อมูลรวม', fmtBytes(h.db.totalSize), `DB ${fmtBytes(h.db.fileSize)} · WAL ${fmtBytes(h.db.walSize)}`)}
        ${stat('MQTT', `${h.mqtt.brokersConnected} / ${h.mqtt.brokersTotal} Broker`, `${h.mqtt.msgPerMin.toLocaleString()} msg/นาที · รวม ${h.mqtt.totalMsgs.toLocaleString()}`)}
        ${stat('หน้าเว็บที่ออนไลน์', `${h.sseClients} เครื่อง`, `โรง ${h.db.sites} · การ์ด ${h.db.widgets} · Scene ${h.db.scenes}`)}
        ${stat('ข้อมูลในระบบ', `${Number(h.db.logRows || 0).toLocaleString()} แถว`, `ผู้ใช้ ${h.db.users} · กฎเตือน ${h.db.alarmRules} (ค้าง ${h.db.activeAlarms})`)}
      </div>

      <div class="bkbox stack" style="gap:12px;margin-top:6px">
        <div class="inline" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <b>สำรองฐานข้อมูล SQLite อัตโนมัติ (VACUUM INTO)</b>
            <div class="small muted">สร้างไฟล์ <code>.db</code> แบบสมบูรณ์พร้อมข้อมูล Data Log ทั้งหมด แม้ระบบกำลังทำงานในโหมด WAL</div>
          </div>
          <button class="btn primary s" id="sys-bk-run">💾 สำรองฐานข้อมูลทันที</button>
        </div>
        <div class="grid" style="--min:180px;gap:12px;align-items:end">
          <label class="check" style="justify-content:flex-start;gap:8px;min-height:40px"><input type="checkbox" id="sys-bk-en" ${c.enabled ? 'checked' : ''}>เปิดสำรองอัตโนมัติรายวัน</label>
          <label class="label">เวลาสำรอง (เวลาไทย)<select class="input" id="sys-bk-hour">${hours}</select></label>
          <label class="label">เก็บไฟล์ย้อนหลัง (วัน · 0 = ไม่ลบ)<input class="input" type="number" min="0" max="365" id="sys-bk-keep" value="${esc(c.keepDays ?? 14)}"></label>
          <button class="btn s" id="sys-bk-save" style="height:40px">บันทึกตารางสำรอง</button>
        </div>
        ${c.lastRun ? `<div class="small muted">สำรองล่าสุด: ${esc(fdt(c.lastRun, true))} · <code>${esc(c.lastFile || '-')}</code></div>` : ''}
        ${c.lastErr ? `<div class="small" style="color:#C0392B">⚠ สำรองครั้งล่าสุดผิดพลาด: ${esc(c.lastErr)}</div>` : ''}
        <div class="table-wrap">
          <table class="t">
            <tr><th>ชื่อไฟล์สำรอง</th><th>ขนาด</th><th>วันที่สร้าง</th><th></th></tr>
            ${files.length ? files.map((f) => `<tr>
              <td style="font-family:'JetBrains Mono',Consolas,monospace;font-size:12.5px">${esc(f.name)}</td>
              <td>${esc(fmtBytes(f.size))}</td>
              <td style="white-space:nowrap">${esc(fdt(f.mtime, true))}</td>
              <td style="white-space:nowrap;text-align:right">
                <a class="btn s" href="/api/system/backups/${encodeURIComponent(f.name)}" style="text-decoration:none">⬇ ดาวน์โหลด</a>
                <button class="btn s danger" data-bkdel="${esc(f.name)}">🗑</button>
              </td>
            </tr>`).join('') : '<tr><td colspan="4" class="empty">ยังไม่มีไฟล์สำรองฐานข้อมูล · กด “สำรองฐานข้อมูลทันที” เพื่อสร้างไฟล์แรก</td></tr>'}
          </table>
        </div>
      </div>`;
  }

  async function loadHealth() {
    if (!window.V2 || !window.V2.isAdmin()) return;
    try {
      data = await window.V2.api('GET', '/api/system/health');
      renderPanel();
    } catch (e) {
      if (box && box.isConnected) box.innerHTML = `<div class="small" style="color:#C0392B">โหลดสถานะระบบไม่สำเร็จ: ${window.V2.esc(e.message)}</div>`;
    }
  }

  window.addEventListener('v2:settings-rendered', (e) => {
    const stack = e.detail && e.detail.stack;
    if (!stack || !window.V2 || !window.V2.isAdmin()) return;
    const openList = (e.detail.accOpen && e.detail.accOpen()) || [];
    const det = document.createElement('details');
    det.className = 'card acc';
    det.dataset.acc = 'health';
    if (openList.includes('health')) det.open = true;
    det.innerHTML = `<summary><div><h2>สถานะระบบ &amp; สำรองฐานข้อมูลอัตโนมัติ</h2><div class="small muted acc-sub">RAM · ขนาด DB · อัตรา MQTT · สำรองไฟล์ SQLite รายวัน</div></div><span class="acc-arrow" aria-hidden="true"></span></summary><div class="acc-body stack" id="sys-health-body"></div>`;
    det.addEventListener('toggle', () => {
      try {
        localStorage.setItem('v2-set-open', JSON.stringify([...document.querySelectorAll('details.acc')].filter((x) => x.open).map((x) => x.dataset.acc)));
      } catch {}
      if (det.open && !data) loadHealth();
    });
    stack.appendChild(det);
    box = det.querySelector('#sys-health-body');
    data = null;
    renderPanel();
    loadHealth();
  });

  document.addEventListener('click', async (e) => {
    if (!box || !box.isConnected || !window.V2) return;
    const { api, toast } = window.V2;
    if (e.target.id === 'sys-refresh') {
      e.target.disabled = true;
      await loadHealth();
      return;
    }
    if (e.target.id === 'sys-bk-save') {
      const btn = e.target; btn.disabled = true;
      try {
        const r = await api('POST', '/api/system/backups/config', {
          enabled: document.querySelector('#sys-bk-en').checked,
          hour: +document.querySelector('#sys-bk-hour').value,
          keepDays: +document.querySelector('#sys-bk-keep').value
        });
        if (data) data.backup = { config: r.config, files: r.files };
        renderPanel();
        toast('บันทึกตารางสำรองฐานข้อมูลแล้ว');
      } catch (err) { toast(err.message, true); btn.disabled = false; }
      return;
    }
    if (e.target.id === 'sys-bk-run') {
      const btn = e.target; btn.disabled = true; btn.textContent = 'กำลังสำรอง …';
      try {
        const r = await api('POST', '/api/system/backups/run', {});
        if (data) data.backup = { config: r.config, files: r.files };
        renderPanel();
        toast(`สำรองฐานข้อมูลแล้ว (${r.file.name})`);
      } catch (err) { toast(err.message, true); renderPanel(); }
      return;
    }
    const del = e.target.closest('[data-bkdel]');
    if (del) {
      const name = del.dataset.bkdel;
      if (!confirm(`ลบไฟล์สำรอง "${name}"?`)) return;
      try {
        const r = await api('DELETE', '/api/system/backups/' + encodeURIComponent(name));
        if (data) data.backup.files = r.files;
        renderPanel();
        toast('ลบไฟล์สำรองแล้ว');
      } catch (err) { toast(err.message, true); }
    }
  });
})();
