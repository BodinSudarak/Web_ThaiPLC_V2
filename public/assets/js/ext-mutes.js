// Alarm Maintenance / Snooze Mode — โหมดพักแจ้งเตือนชั่วคราว (ทั้งโรง หรือ รายกฎ)
(() => {
  const V2 = window.V2;
  if (!V2) return;

  let mutes = [];
  const remMin = (until) => Math.max(1, Math.ceil((until - Date.now()) / 60000));
  const fmtRem = (until) => {
    const m = remMin(until);
    if (m < 60) return `${m} นาที`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} ชม. ${r} นาที` : `${h} ชม.`;
  };
  const canCtlSite = (sid) => {
    const u = V2.ME();
    return u.role === 'admin' || (['site_admin', 'operator'].includes(u.role) && (u.sites || []).includes(sid));
  };
  const ctlSites = () => (V2.cfg.sites || []).filter((s) => canCtlSite(s.id));

  function ensureMask() {
    let m = document.getElementById('v2-mute-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-mute-mask';
      m.className = 'mask';
      m.style.zIndex = '1150';
      m.innerHTML = '<div class="modal" id="v2-mute-modal" style="max-width:440px"></div>';
      document.body.appendChild(m);
    }
    return m;
  }

  function openMuteDialog({ scope, target, label }) {
    const m = ensureMask(), box = document.getElementById('v2-mute-modal');
    const sites = ctlSites();
    const isSitePick = scope === 'site' && !target;
    const PRESETS = [[30, '30 นาที'], [60, '1 ชม.'], [120, '2 ชม.'], [240, '4 ชม.']];
    let selMin = 60;

    box.innerHTML = `<h3>🛠 โหมดซ่อมบำรุง / พักแจ้งเตือนชั่วคราว</h3>
      <div class="small muted" style="margin-bottom:10px">ระหว่างพัก ระบบจะไม่ส่ง Telegram และไม่ส่งเสียงเตือน เมื่อครบเวลาจะกลับมาแจ้งเตือนอัตโนมัติ</div>
      ${isSitePick ? `<label class="f">เลือกโรงที่จะพักแจ้งเตือน
        <select id="vm-target">${sites.map((s) => `<option value="${V2.esc(s.id)}">🏭 ${V2.esc(s.name)}</option>`).join('')}</select>
      </label>` : `<div class="box2" style="padding:10px 12px;margin-bottom:10px"><b>${scope === 'site' ? '🏭 ทั้งโรง' : '🔔 รายกฎ'}:</b> ${V2.esc(label || target)}</div>`}
      <label class="f">ระยะเวลาพักแจ้งเตือน</label>
      <div class="inline" style="gap:6px;flex-wrap:wrap;margin:6px 0 10px" id="vm-pre">
        ${PRESETS.map(([v, t]) => `<button type="button" class="btn s ${v === selMin ? 'primary' : ''}" data-vm="${v}">${t}</button>`).join('')}
      </div>
      <label class="f">หรือกำหนดเอง (นาที · สูงสุด 10080 = 7 วัน)
        <input id="vm-min" type="number" min="1" max="10080" value="${selMin}">
      </label>
      <label class="f">หมายเหตุ / เหตุผล (ไม่บังคับ)
        <input id="vm-reason" type="text" maxlength="200" placeholder="เช่น ซ่อมปั๊มน้ำ 1, ล้างเซนเซอร์, ปรับจูน PLC">
      </label>
      <div class="foot"><span></span><span class="inline" style="gap:8px">
        <button type="button" class="btn" id="vm-cancel">ยกเลิก</button>
        <button type="button" class="btn primary" id="vm-save">⏸ เริ่มพักแจ้งเตือน</button>
      </span></div>`;

    m.classList.add('show');
    const minEl = document.getElementById('vm-min');
    box.querySelectorAll('[data-vm]').forEach((b) => {
      b.onclick = () => {
        selMin = +b.dataset.vm;
        minEl.value = selMin;
        box.querySelectorAll('[data-vm]').forEach((x) => x.classList.toggle('primary', +x.dataset.vm === selMin));
      };
    });
    minEl.oninput = () => {
      const v = +minEl.value;
      box.querySelectorAll('[data-vm]').forEach((x) => x.classList.toggle('primary', +x.dataset.vm === v));
    };
    document.getElementById('vm-cancel').onclick = () => m.classList.remove('show');
    document.getElementById('vm-save').onclick = async () => {
      const tg = isSitePick ? (document.getElementById('vm-target') || {}).value : target;
      const minutes = Math.round(+minEl.value || 0);
      const reason = (document.getElementById('vm-reason') || {}).value.trim();
      if (!(minutes >= 1 && minutes <= 10080)) return V2.toast('ระยะเวลาต้องอยู่ระหว่าง 1 – 10080 นาที', true);
      const btn = document.getElementById('vm-save'); btn.disabled = true;
      try {
        await V2.api('POST', '/api/alarms/mutes', { scope, target: tg, minutes, reason });
        m.classList.remove('show');
        V2.toast(`พักแจ้งเตือน ${fmtRem(Date.now() + minutes * 60000)} แล้ว`);
        await V2.loadAlarms();
        V2.renderAlarm();
      } catch (e) {
        btn.disabled = false;
        V2.toast(e.message, true);
      }
    };
  }

  function targetLabel(m, rules) {
    if (m.scope === 'site') {
      const s = (V2.cfg.sites || []).find((x) => x.id === m.target);
      return `🏭 ทั้งโรง: ${s ? s.name : m.target}`;
    }
    const r = (rules || []).find((x) => x.id === m.target);
    return `🔔 กฎ: ${r ? (r.name || r.id) : m.target}`;
  }

  function activeMuteFor(siteId, ruleId) {
    const now = Date.now();
    return mutes.find((m) => m.until > now && m.scope === 'rule' && m.target === ruleId)
      || mutes.find((m) => m.until > now && m.scope === 'site' && m.target === siteId)
      || null;
  }

  async function decorateAlarms(ev) {
    const body = document.getElementById('al-body');
    if (!body) return;
    const detail = ev.detail || {};
    const rules = (detail.data && detail.data.rules) || [];
    try {
      mutes = (detail.data && Array.isArray(detail.data.mutes)) ? detail.data.mutes : await V2.api('GET', '/api/alarms/mutes');
    } catch { mutes = []; }
    if (!document.getElementById('al-body')) return;

    const now = Date.now();
    const active = mutes.filter((m) => m.until > now);
    const canAny = ctlSites().length > 0;

    // 1) แถบโหมดซ่อมบำรุงด้านบนสุดของ #al-body
    let bar = document.getElementById('v2-mute-bar');
    if (bar) bar.remove();
    if (active.length || canAny) {
      bar = document.createElement('div');
      bar.id = 'v2-mute-bar';
      bar.className = 'card';
      bar.style.cssText = 'padding:12px 16px;margin-bottom:12px;' + (active.length ? 'border-left:4px solid #F59E0B;background:rgba(255,251,235,.92)' : '');
      bar.innerHTML = `<div class="inline" style="justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div>
          <b>🛠 โหมดซ่อมบำรุง / พักแจ้งเตือน (Snooze)</b>
          <span class="small muted" style="margin-left:8px">${active.length ? `กำลังพักอยู่ ${active.length} รายการ (งดส่ง Telegram และเสียงเตือนชั่วคราว)` : 'พักแจ้งเตือนทั้งโรงหรือรายกฎระหว่างซ่อมบำรุงเครื่องจักร'}</span>
        </div>
        ${canAny ? '<button type="button" class="btn s" id="vm-add-site">⏸ พักแจ้งเตือนทั้งโรง</button>' : ''}
      </div>
      ${active.length ? `<div class="stack" style="gap:6px;margin-top:10px">${active.map((m) => `<div class="inline" style="justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:8px;background:rgba(245,158,11,.12)">
        <div class="inline" style="gap:8px;flex-wrap:wrap;align-items:center">
          <span class="pill" style="background:#FEF3C7;color:#B45309;font-weight:600">🛠 เหลืออีก ${V2.esc(fmtRem(m.until))}</span>
          <b>${V2.esc(targetLabel(m, rules))}</b>
          ${m.reason ? `<span class="small">· ${V2.esc(m.reason)}</span>` : ''}
          <span class="small muted">โดย ${V2.esc(m.by_user || '-')} · หมด ${V2.fdt(m.until)}</span>
        </div>
        ${canCtlSite(m.site) ? `<button type="button" class="btn s danger" data-vmdel="${V2.esc(m.id)}">ยกเลิกพัก</button>` : ''}
      </div>`).join('')}</div>` : ''}`;
      body.insertBefore(bar, body.firstChild);

      const addSiteBtn = document.getElementById('vm-add-site');
      if (addSiteBtn) addSiteBtn.onclick = () => openMuteDialog({ scope: 'site', target: '' });
      bar.querySelectorAll('[data-vmdel]').forEach((b) => {
        b.onclick = async () => {
          try {
            await V2.api('DELETE', '/api/alarms/mutes/' + b.dataset.vmdel);
            V2.toast('ยกเลิกโหมดซ่อมบำรุงแล้ว');
            await V2.loadAlarms();
            V2.renderAlarm();
          } catch (e) { V2.toast(e.message, true); }
        };
      });
    }

    // 2) แท็บ "กำลังแจ้งเตือน": แสดงป้าย "โหมดซ่อมบำรุง" และปุ่มพักกฎนี้
    if (detail.tab === 'active') {
      const actList = detail.active || [];
      body.querySelectorAll('[data-alcard]').forEach((card) => {
        const id = +card.dataset.alcard;
        const e = actList.find((x) => x.id === id);
        if (!e) return;
        const mt = e.muted || activeMuteFor(e.site, e.rule);
        if (mt && mt.until > now) {
          const left = card.querySelector('.alc-l');
          if (left && !left.querySelector('.v2-mbadge')) {
            const b = document.createElement('div');
            b.className = 'v2-mbadge';
            b.style.marginTop = '4px';
            b.innerHTML = `<span class="pill" style="background:#FEF3C7;color:#B45309;font-weight:600">🛠 โหมดซ่อมบำรุง · เหลืออีก ${V2.esc(fmtRem(mt.until))}${mt.reason ? ' · ' + V2.esc(mt.reason) : ''}</span>`;
            left.appendChild(b);
          }
        } else if (canCtlSite(e.site) && !card.querySelector('[data-vmsnooze]')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn s';
          btn.dataset.vmsnooze = e.rule;
          btn.textContent = '⏸ พักกฎนี้';
          btn.style.marginLeft = '6px';
          btn.onclick = () => openMuteDialog({ scope: 'rule', target: e.rule, label: e.name });
          card.appendChild(btn);
        }
      });
    }

    // 3) แท็บ "กฎแจ้งเตือน": แสดงสถานะพักและปุ่มพักรายกฎ
    if (detail.tab === 'rules') {
      body.querySelectorAll('[data-alrrow]').forEach((tr) => {
        const rid = tr.dataset.alrrow, sid = tr.dataset.alrsite;
        const r = rules.find((x) => x.id === rid);
        const mt = activeMuteFor(sid, rid);
        const tds = tr.querySelectorAll('td');
        if (tds.length < 9) return;
        if (mt && mt.until > now) {
          tds[7].innerHTML += ` <span class="pill" style="background:#FEF3C7;color:#B45309" title="${V2.esc(mt.reason || 'โหมดซ่อมบำรุง')}">🛠 พัก ${V2.esc(fmtRem(mt.until))}</span>`;
        }
        if (canCtlSite(sid) && !tds[8].querySelector('[data-vmsnooze]')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn s';
          btn.dataset.vmsnooze = rid;
          btn.style.marginLeft = '4px';
          btn.textContent = '⏸ พัก';
          btn.title = 'พักแจ้งเตือนกฎนี้ชั่วคราว (โหมดซ่อมบำรุง)';
          btn.onclick = () => openMuteDialog({ scope: 'rule', target: rid, label: (r && r.name) || rid });
          tds[8].appendChild(btn);
        }
      });
    }
  }

  window.addEventListener('v2:alarms-rendered', decorateAlarms);
})();
