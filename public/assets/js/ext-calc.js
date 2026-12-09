// Virtual / Calculated Tags, Runtime / Operating Hours & Daily Totalizer UI (Phase 4.1)
(() => {
  const V2 = window.V2;
  if (!V2 || typeof V2.registerView !== 'function') return;

  const KIND_LABEL = {
    runtime: '⏱ ชั่วโมงการทำงาน (Runtime)',
    formula: '🧮 สูตรคำนวณ (Calculated)',
    totalizer: '📊 ยอดสะสมรายวัน (Daily Delta)'
  };
  const KIND_STYLE = {
    runtime: 'background:#E8F5E9;color:#2E7D32',
    formula: 'background:#E3F2FD;color:#1565C0',
    totalizer: 'background:#FFF3E0;color:#E65100'
  };

  let tags = [];
  let filterSite = '';
  let refreshTimer = null;

  const editSites = () => (V2.cfg.sites || []).filter((s) => V2.canEdit(s.id));
  const siteName = (sid) => ((V2.cfg.sites || []).find((s) => s.id === sid) || {}).name || sid;

  function siteSourceOptions(sid, excludeId) {
    const gids = new Set((V2.cfg.groups || []).filter((g) => g.site === sid).map((g) => g.id));
    const opts = [];
    for (const w of (V2.cfg.widgets || [])) {
      if (w.type !== 'card' || !gids.has(w.group)) continue;
      for (const it of (w.items || [])) {
        if (['val', 'map', 'inp', 'sw', 'btn', 'gauge', 'tank'].includes(it.t)) {
          opts.push({ k: `${w.id}:${it.id}`, label: `${w.name || 'การ์ด'} · ${V2.itemName(w, it)}${it.unit ? ' (' + it.unit + ')' : ''}` });
        }
      }
    }
    for (const t of tags) {
      if (t.site === sid && t.id !== excludeId) {
        opts.push({ k: `virtual:${t.id}`, label: `🧮 [Virtual] ${t.name}${t.unit ? ' (' + t.unit + ')' : ''}` });
      }
    }
    return opts;
  }

  function ensureMask() {
    let m = document.getElementById('v2-calc-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-calc-mask';
      m.className = 'mask';
      m.style.zIndex = '1158';
      m.innerHTML = '<div class="modal" id="v2-calc-modal" style="max-width:620px"></div>';
      document.body.appendChild(m);
    }
    return m;
  }

  function openUseInCard(tag) {
    const m = ensureMask(), box = document.getElementById('v2-calc-modal');
    const gids = new Set((V2.cfg.groups || []).filter((g) => g.site === tag.site).map((g) => g.id));
    const groups = (V2.cfg.groups || []).filter((g) => g.site === tag.site);
    const cards = (V2.cfg.widgets || []).filter((w) => w.type === 'card' && gids.has(w.group));

    box.innerHTML = `<h3>📌 นำ Virtual Tag ไปแสดงในการ์ด</h3>
      <div class="box2" style="padding:10px 12px;margin-bottom:10px;font-size:13px">
        <div><b>ชื่อ:</b> ${V2.esc(tag.name)}</div>
        <div><b>Topic เสมือน:</b> <code>${V2.esc(tag.topic)}</code> (ใช้สร้าง Alarm / Scene / Data Log ได้ทันที)</div>
      </div>
      <div class="frow">
        <label class="f">ชนิด Widget
          <select id="vcu-type">
            <option value="val">แสดงค่า (Value)</option>
            <option value="gauge">เกจ์วัดค่า (Gauge)</option>
            <option value="tank">ระดับถัง (Tank / Level)</option>
          </select>
        </label>
        <label class="f">ปลายทาง
          <select id="vcu-target">
            <option value="__new__">＋ สร้างการ์ดใหม่ …</option>
            ${cards.map((w) => `<option value="${V2.esc(w.id)}">📟 ${V2.esc(w.name || 'การ์ด')}</option>`).join('')}
          </select>
        </label>
      </div>
      <label class="f" id="vcu-grprow">กลุ่มสำหรับการ์ดใหม่
        <select id="vcu-grp">${groups.map((g) => `<option value="${V2.esc(g.id)}">${V2.esc(g.name)}</option>`).join('')}</select>
      </label>
      <div class="foot"><span></span><span class="inline" style="gap:8px">
        <button type="button" class="btn" id="vcu-cancel">ยกเลิก</button>
        <button type="button" class="btn primary" id="vcu-go">เปิดฟอร์มการ์ด →</button>
      </span></div>`;

    m.classList.add('show');
    const tgt = document.getElementById('vcu-target');
    const gr = document.getElementById('vcu-grprow');
    const sync = () => { if (gr) gr.style.display = tgt.value === '__new__' ? '' : 'none'; };
    tgt.onchange = sync; sync();
    document.getElementById('vcu-cancel').onclick = () => m.classList.remove('show');
    document.getElementById('vcu-go').onclick = () => {
      const t = document.getElementById('vcu-type').value;
      const w = tgt.value === '__new__' ? null : cards.find((x) => x.id === tgt.value);
      const gid = w ? w.group : ((document.getElementById('vcu-grp') || {}).value || (groups[0] && groups[0].id));
      m.classList.remove('show');
      if (typeof V2.openCardWithItem === 'function') {
        V2.openCardWithItem(w, gid, {
          t,
          broker: '__virtual__',
          topic: tag.topic,
          format: 'raw',
          key: '',
          unit: tag.unit || (tag.kind === 'runtime' ? 'ชม.' : ''),
          decimals: tag.decimals !== undefined && tag.decimals !== '' ? +tag.decimals : 2,
          lab: { t: tag.name, size: 14, color: '#FFFFFF', bold: false }
        });
      }
    };
  }

  function openResetModal(tag) {
    const m = ensureMask(), box = document.getElementById('v2-calc-modal');
    const curHrs = tag.runtime ? tag.runtime.hours : (tag.value ?? 0);
    box.innerHTML = `<h3>🔧 รีเซ็ตชั่วโมงการทำงาน (PM Reset)</h3>
      <div class="box2" style="padding:10px 14px;margin:8px 0">
        <div><b>${V2.esc(tag.name)}</b></div>
        <div class="small muted">ชั่วโมงสะสมปัจจุบัน: <b>${V2.esc(curHrs)} ชม.</b> → จะถูกรีเซ็ตเป็น <b>0 ชม.</b> และบันทึกใน Audit Log</div>
      </div>
      <label class="f">หมายเหตุการซ่อมบำรุง (PM Note)
        <input id="vr-note" maxlength="200" placeholder="เช่น เปลี่ยนน้ำมันเครื่อง / ซ่อมบำรุงรอบ 500 ชม.">
      </label>
      <div class="foot"><span></span><span class="inline" style="gap:8px">
        <button type="button" class="btn" id="vr-cancel">ยกเลิก</button>
        <button type="button" class="btn danger" id="vr-ok">ยืนยันรีเซ็ตเป็น 0</button>
      </span></div>`;
    m.classList.add('show');
    document.getElementById('vr-cancel').onclick = () => m.classList.remove('show');
    document.getElementById('vr-ok').onclick = async () => {
      const note = (document.getElementById('vr-note') || {}).value.trim();
      const btn = document.getElementById('vr-ok'); btn.disabled = true;
      try {
        await V2.api('POST', `/api/calc/tags/${encodeURIComponent(tag.id)}/reset`, { note });
        m.classList.remove('show');
        V2.toast('รีเซ็ตชั่วโมงการทำงานเป็น 0 แล้ว');
        render();
      } catch (e) { btn.disabled = false; V2.toast(e.message, true); }
    };
  }

  function openEditor(rec) {
    const sites = editSites();
    if (!sites.length) return V2.toast('ไม่มีสิทธิ์จัดการ Virtual Tags', true);
    const d = rec ? JSON.parse(JSON.stringify(rec)) : {
      id: '',
      site: filterSite || sites[0].id,
      kind: 'runtime',
      name: '',
      unit: 'ชม.',
      decimals: 2,
      sourceKey: '',
      onMode: 'eq',
      onValue: '1',
      pmHours: '',
      formula: 'a - b',
      vars: { a: '', b: '' }
    };
    if (!d.vars || typeof d.vars !== 'object') d.vars = { a: '', b: '' };
    const m = ensureMask(), box = document.getElementById('v2-calc-modal');

    const draw = () => {
      const opts = siteSourceOptions(d.site, d.id);
      const optHtml = (val) => `<option value="">-- เลือกรายการ --</option>` + opts.map((o) => `<option value="${V2.esc(o.k)}" ${o.k === val ? 'selected' : ''}>${V2.esc(o.label)}</option>`).join('');
      const varEntries = Object.entries(d.vars || {});

      box.innerHTML = `<h3>${d.id ? 'แก้ไข Virtual Tag' : '＋ สร้าง Virtual Tag ใหม่'}</h3>
        <div class="frow">
          <label class="f">ชื่อ Virtual Tag<input id="vc-name" value="${V2.esc(d.name)}" placeholder="เช่น ชั่วโมงปั๊ม 1 · Delta T · ไฟวันนี้"></label>
          <label class="f">โรง<select id="vc-site" ${d.id ? 'disabled' : ''}>${sites.map((s) => `<option value="${V2.esc(s.id)}" ${s.id === d.site ? 'selected' : ''}>🏭 ${V2.esc(s.name)}</option>`).join('')}</select></label>
        </div>
        <div class="frow" style="grid-template-columns:2fr 1fr 1fr">
          <label class="f">ประเภท<select id="vc-kind" ${d.id ? 'disabled' : ''}>
            <option value="runtime" ${d.kind === 'runtime' ? 'selected' : ''}>⏱ Runtime / Operating Hours (นับชั่วโมงทำงาน)</option>
            <option value="formula" ${d.kind === 'formula' ? 'selected' : ''}>🧮 Calculated Tag (สูตรคำนวณปลอดภัย)</option>
            <option value="totalizer" ${d.kind === 'totalizer' ? 'selected' : ''}>📊 Daily Totalizer / Delta (ยอดสะสมวันนี้ตั้งแต่ 00:00)</option>
          </select></label>
          <label class="f">หน่วย<input id="vc-unit" value="${V2.esc(d.unit || '')}" placeholder="ชม. / kW / °C"></label>
          <label class="f">ทศนิยม<input id="vc-dec" type="number" min="0" max="4" value="${V2.esc(d.decimals ?? 2)}"></label>
        </div>

        ${d.kind === 'runtime' ? `<div class="box stack" style="gap:8px">
          <b>ตั้งค่าตัวนับชั่วโมงการทำงาน (สะสมลง DB ไม่หายเมื่อรีสตาร์ท)</b>
          <label class="f">ผูกกับรายการสถานะ (ON/OFF หรือค่าที่วัดได้)
            <select id="vc-src">${optHtml(d.sourceKey)}</select>
          </label>
          <div class="frow" style="grid-template-columns:1fr 1fr 1fr">
            <label class="f">เงื่อนไขที่นับว่าทำงาน (ON)
              <select id="vc-onmode">
                <option value="eq" ${(d.onMode || 'eq') === 'eq' ? 'selected' : ''}>เท่ากับค่า (เช่น 1 / ON)</option>
                <option value="gt" ${d.onMode === 'gt' ? 'selected' : ''}>มากกว่าค่า (เช่น กระแส &gt; 0.5)</option>
              </select>
            </label>
            <label class="f">ค่าที่ถือว่า ON<input id="vc-onval" value="${V2.esc(d.onValue ?? '1')}" placeholder="1"></label>
            <label class="f">เป้ารอบซ่อมบำรุง PM (ชม. · ไม่บังคับ)<input id="vc-pm" type="number" min="0" value="${V2.esc(d.pmHours ?? '')}" placeholder="เช่น 500"></label>
          </div>
        </div>` : ''}

        ${d.kind === 'totalizer' ? `<div class="box stack" style="gap:8px">
          <b>ตั้งค่ายอดสะสมรายวัน (Daily Delta = ค่าปัจจุบัน − ค่าตอน 00:00 เวลาไทย)</b>
          <label class="f">ผูกกับรายการมิเตอร์สะสม (เช่น kWh, m³, Counter)
            <select id="vc-src">${optHtml(d.sourceKey)}</select>
          </label>
          <div class="small muted">เหมาะสำหรับ kWh มิเตอร์ไฟ หรือมิเตอร์น้ำ เพื่อดูปริมาณใช้งานเฉพาะของวันนี้ (รีเซ็ตอัตโนมัติทุกเที่ยงคืนเวลาไทย)</div>
        </div>` : ''}

        ${d.kind === 'formula' ? `<div class="box stack" style="gap:8px">
          <b>สูตรคำนวณปลอดภัย (ไม่ใช้ eval · รองรับ <code>+ - * / ( ) min() max() abs() round()</code>)</b>
          <label class="f">สูตรคำนวณ
            <input id="vc-formula" value="${V2.esc(d.formula || '')}" placeholder="เช่น a - b หรือ round(a * b * 0.85 / 1000, 2)" style="font-family:'JetBrains Mono',Consolas,monospace">
          </label>
          <div class="inline" style="justify-content:space-between;align-items:center">
            <span class="small muted">ตัวแปรที่ใช้ในสูตร (a, b, c ...)</span>
            <button type="button" class="btn s" id="vc-addvar">＋ เพิ่มตัวแปร</button>
          </div>
          <div id="vc-vars" class="stack" style="gap:6px">
            ${varEntries.map(([vn, sk], idx) => `<div class="inline" style="gap:8px">
              <input class="input" data-vname="${idx}" value="${V2.esc(vn)}" style="width:74px;font-family:'JetBrains Mono',Consolas,monospace;text-align:center" placeholder="a">
              <span>=</span>
              <select class="input" data-vsrc="${idx}" style="flex:1">${optHtml(sk)}</select>
              <button type="button" class="btn s danger" data-vdel="${idx}">✕</button>
            </div>`).join('')}
          </div>
          <div class="inline" style="gap:8px;margin-top:4px;align-items:center">
            <button type="button" class="btn s" id="vc-test">🧪 ทดสอบสูตร (ใส่ค่าสมมติ a=10, b=4...)</button>
            <span id="vc-test-out" class="small"></span>
          </div>
        </div>` : ''}

        <div class="foot">
          <span>${d.id ? '<button type="button" class="btn danger" id="vc-del">ลบ</button>' : ''}</span>
          <span class="inline" style="gap:8px">
            <button type="button" class="btn" id="vc-cancel">ยกเลิก</button>
            <button type="button" class="btn primary" id="vc-save">บันทึก</button>
          </span>
        </div>`;

      const collect = () => {
        d.name = (document.getElementById('vc-name') || {}).value.trim();
        if (!d.id) {
          d.site = (document.getElementById('vc-site') || {}).value;
          d.kind = (document.getElementById('vc-kind') || {}).value;
        }
        d.unit = (document.getElementById('vc-unit') || {}).value.trim();
        d.decimals = Math.max(0, Math.min(4, Math.round(+(document.getElementById('vc-dec') || {}).value || 0)));
        if (d.kind === 'runtime' || d.kind === 'totalizer') {
          d.sourceKey = (document.getElementById('vc-src') || {}).value;
        }
        if (d.kind === 'runtime') {
          d.onMode = (document.getElementById('vc-onmode') || {}).value || 'eq';
          d.onValue = (document.getElementById('vc-onval') || {}).value.trim();
          const pm = (document.getElementById('vc-pm') || {}).value;
          d.pmHours = pm === '' ? '' : Math.max(0, +pm || 0);
        }
        if (d.kind === 'formula') {
          d.formula = (document.getElementById('vc-formula') || {}).value.trim();
          const nv = {};
          box.querySelectorAll('[data-vname]').forEach((inp) => {
            const idx = inp.dataset.vname;
            const k = inp.value.trim().replace(/[^a-zA-Z0-9_]/g, '');
            const sel = box.querySelector(`[data-vsrc="${idx}"]`);
            if (k) nv[k] = sel ? sel.value : '';
          });
          d.vars = nv;
        }
      };

      const siteEl = document.getElementById('vc-site');
      if (siteEl) siteEl.onchange = () => { collect(); d.sourceKey = ''; d.vars = { a: '', b: '' }; draw(); };
      const kindEl = document.getElementById('vc-kind');
      if (kindEl) kindEl.onchange = () => {
        collect();
        if (d.kind === 'runtime' && !d.unit) d.unit = 'ชม.';
        if (d.kind !== 'runtime' && d.unit === 'ชม.') d.unit = '';
        draw();
      };
      const addVarBtn = document.getElementById('vc-addvar');
      if (addVarBtn) addVarBtn.onclick = () => {
        collect();
        const letters = 'abcdefghijklmnopqrstuvwxyz';
        const nextName = [...letters].find((ch) => !(ch in d.vars)) || ('v' + (Object.keys(d.vars).length + 1));
        d.vars[nextName] = '';
        draw();
      };
      box.querySelectorAll('[data-vdel]').forEach((b) => {
        b.onclick = () => {
          collect();
          const keys = Object.keys(d.vars);
          delete d.vars[keys[+b.dataset.vdel]];
          draw();
        };
      });
      const testBtn = document.getElementById('vc-test');
      if (testBtn) testBtn.onclick = async () => {
        collect();
        const out = document.getElementById('vc-test-out');
        const sample = {};
        Object.keys(d.vars || {}).forEach((k, idx) => { sample[k] = [10, 4, 2, 5, 8][idx] ?? (idx + 1); });
        try {
          const r = await V2.api('POST', '/api/calc/test', { formula: d.formula, sample });
          if (out) out.innerHTML = `<span style="color:#2E7D32">✓ ผลลัพธ์ = <b>${V2.esc(r.result)}</b> (${Object.entries(sample).map(([k, v]) => `${k}=${v}`).join(', ')})</span>`;
        } catch (e) {
          if (out) out.innerHTML = `<span style="color:#C62828">✕ ${V2.esc(e.message)}</span>`;
        }
      };

      document.getElementById('vc-cancel').onclick = () => m.classList.remove('show');
      if (document.getElementById('vc-del')) {
        document.getElementById('vc-del').onclick = async () => {
          if (!confirm(`ลบ Virtual Tag "${d.name}"?`)) return;
          try { await V2.api('DELETE', '/api/calc/tags/' + encodeURIComponent(d.id)); m.classList.remove('show'); V2.toast('ลบแล้ว'); render(); }
          catch (e) { V2.toast(e.message, true); }
        };
      }
      document.getElementById('vc-save').onclick = async () => {
        collect();
        if (!d.name) return V2.toast('กรุณาใส่ชื่อ Virtual Tag', true);
        if ((d.kind === 'runtime' || d.kind === 'totalizer') && !d.sourceKey) return V2.toast('กรุณาเลือกรายการต้นทาง', true);
        if (d.kind === 'formula' && !d.formula) return V2.toast('กรุณาใส่สูตรคำนวณ', true);
        const btn = document.getElementById('vc-save'); btn.disabled = true;
        try {
          await V2.api('POST', '/api/calc/tags', d);
          m.classList.remove('show');
          V2.toast('บันทึก Virtual Tag แล้ว');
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
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    const sites = editSites();
    if (!sites.length) {
      pg.innerHTML = '<div class="card empty2"><h3>ไม่มีสิทธิ์จัดการ Virtual Tags</h3><p>เฉพาะผู้ดูแลระบบและผู้ดูแลโรง</p></div>';
      return;
    }
    try {
      const r = await V2.api('GET', '/api/calc/tags');
      tags = r.tags || [];
    } catch (e) {
      pg.innerHTML = `<div class="card">${V2.esc(e.message)}</div>`;
      return;
    }
    if (!document.getElementById('pg')) return;

    const shown = filterSite ? tags.filter((t) => t.site === filterSite) : tags;

    pg.innerHTML = `<div class="stack" style="gap:14px">
      <div class="card scbar" style="padding:14px 16px">
        <div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center;width:100%">
          ${sites.length > 1 ? `<label class="inline" style="gap:6px">🏭 โรง <select id="vc-fsite" class="input" style="width:auto;padding:6px 10px">
            <option value="">ทุกโรงที่มีสิทธิ์</option>
            ${sites.map((s) => `<option value="${V2.esc(s.id)}" ${filterSite === s.id ? 'selected' : ''}>${V2.esc(s.name)}</option>`).join('')}
          </select></label>` : ''}
          <span class="small muted">สร้างตัวนับชั่วโมง PM, สูตรคำนวณ (Delta T / kW) และยอดสะสมรายวัน · ใช้บนการ์ด, Alarm และ Scene ได้ทันที</span>
          <button type="button" class="btn primary" id="vc-new" style="margin-left:auto">＋ สร้าง Virtual Tag</button>
        </div>
      </div>

      <div class="card tcard"><div class="table-wrap"><table class="t">
        <tr><th>ชื่อ / Topic เสมือน</th><th>ประเภท</th><th>โรง</th><th>ค่าปัจจุบัน</th><th>รายละเอียด / PM</th><th></th></tr>
        ${shown.length ? shown.map((t) => {
          const valDisp = t.value === null || t.value === undefined ? '–' : `${t.value}${t.unit ? ' ' + t.unit : ''}`;
          let detail = '';
          if (t.kind === 'runtime') {
            const rt = t.runtime || { isOn: false, hours: 0 };
            const pm = +t.pmHours > 0 ? Math.min(100, Math.round((rt.hours / +t.pmHours) * 100)) : null;
            detail = `${rt.isOn ? '<span class="pill ok">● กำลังนับเวลา</span>' : '<span class="pill off">หยุดนับ</span>'}`
              + (pm !== null ? ` <span class="small">PM ${rt.hours}/${t.pmHours} ชม. (${pm}%)</span><div style="height:6px;border-radius:4px;background:#E5E7EB;overflow:hidden;margin-top:4px;max-width:180px"><div style="height:100%;width:${pm}%;background:${pm >= 100 ? '#DC2626' : pm >= 80 ? '#F59E0B' : '#2E9E5B'}"></div></div>` : '')
              + (rt.resetAt ? `<div class="small muted">รีเซ็ตล่าสุด: ${V2.fdt(rt.resetAt)} (${V2.esc(rt.resetBy || '-')})</div>` : '');
          } else if (t.kind === 'formula') {
            detail = `<code style="font-size:12px">${V2.esc(t.formula || '')}</code>`;
          } else if (t.kind === 'totalizer') {
            const tot = t.totalizer || {};
            detail = `<span class="small muted">วัน ${V2.esc(tot.dayKey || '-')} · ค่าเริ่มต้น 00:00 = ${tot.baseVal ?? '–'}</span>`;
          }
          return `<tr>
            <td><b>${V2.esc(t.name)}</b><div class="small muted" style="font-family:'JetBrains Mono',Consolas,monospace">${V2.esc(t.topic)}</div></td>
            <td><span class="pill" style="${KIND_STYLE[t.kind] || ''}">${V2.esc(KIND_LABEL[t.kind] || t.kind)}</span></td>
            <td>🏭 ${V2.esc(siteName(t.site))}</td>
            <td><b style="font-size:16px">${V2.esc(valDisp)}</b></td>
            <td>${detail}</td>
            <td style="white-space:nowrap;text-align:right">
              <button type="button" class="btn s primary" data-vcuse="${V2.esc(t.id)}" title="นำไปสร้างรายการบนการ์ด">📌 ใช้ในการ์ด</button>
              ${t.kind === 'runtime' ? `<button type="button" class="btn s" data-vcreset="${V2.esc(t.id)}" title="รีเซ็ตชั่วโมง PM">🔧 รีเซ็ต PM</button>` : ''}
              <button type="button" class="btn s" data-vcedit="${V2.esc(t.id)}">✎ แก้ไข</button>
              <button type="button" class="btn s danger" data-vcdel="${V2.esc(t.id)}">🗑</button>
            </td>
          </tr>`;
        }).join('') : '<tr><td colspan="6" class="empty">ยังไม่มี Virtual Tag · กด “＋ สร้าง Virtual Tag” เพื่อสร้างตัวนับชั่วโมงทำงานหรือสูตรคำนวณ</td></tr>'}
      </table></div></div>
    </div>`;

    const fs = document.getElementById('vc-fsite');
    if (fs) fs.onchange = () => { filterSite = fs.value; render(); };
    const nb = document.getElementById('vc-new');
    if (nb) nb.onclick = () => openEditor(null);

    pg.querySelectorAll('[data-vcuse]').forEach((b) => {
      b.onclick = () => { const t = tags.find((x) => x.id === b.dataset.vcuse); if (t) openUseInCard(t); };
    });
    pg.querySelectorAll('[data-vcreset]').forEach((b) => {
      b.onclick = () => { const t = tags.find((x) => x.id === b.dataset.vcreset); if (t) openResetModal(t); };
    });
    pg.querySelectorAll('[data-vcedit]').forEach((b) => {
      b.onclick = () => openEditor(tags.find((x) => x.id === b.dataset.vcedit));
    });
    pg.querySelectorAll('[data-vcdel]').forEach((b) => {
      b.onclick = async () => {
        const t = tags.find((x) => x.id === b.dataset.vcdel);
        if (!confirm(`ลบ Virtual Tag "${t ? t.name : ''}"?`)) return;
        try { await V2.api('DELETE', '/api/calc/tags/' + encodeURIComponent(b.dataset.vcdel)); V2.toast('ลบแล้ว'); render(); }
        catch (e) { V2.toast(e.message, true); }
      };
    });

    // อัปเดตค่าสดทุก 5 วินาทีเมื่ออยู่ในหน้านี้
    refreshTimer = setInterval(() => {
      if (document.getElementById('vc-new') && !document.hidden && !document.querySelector('#v2-calc-mask.show')) {
        render();
      } else if (!document.getElementById('vc-new')) {
        clearInterval(refreshTimer); refreshTimer = null;
      }
    }, 5000);
  }

  window.addEventListener('v2:view-change', (e) => {
    if (e.detail && e.detail.to !== 'calc' && refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
  });

  V2.registerView('calc', {
    title: 'Virtual Tags · ชั่วโมงการทำงาน & สูตรคำนวณ',
    roles: ['admin', 'site_admin'],
    render
  });
})();
