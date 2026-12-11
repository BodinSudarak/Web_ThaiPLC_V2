// Industrial SCADA Widgets (Phase 4.2: Gauge, Tank/Level, LED Status Bank, Floor Plan/P&ID Overlay) + Manual Scene Button (Phase 3.4)
(() => {
  const V2 = window.V2;
  if (!V2 || typeof V2.registerItemType !== 'function') return;

  // แคชรายการ Scene สำหรับDropdown และปุ่ม Manual Scene
  let sceneOptions = [];
  async function loadSceneOptions() {
    try {
      const r = await V2.api('GET', '/api/scenes/options');
      sceneOptions = r.scenes || [];
    } catch { sceneOptions = []; }
  }
  setTimeout(loadSceneOptions, 800);
  window.addEventListener('v2:state-loaded', loadSceneOptions);

  // CSS เฉพาะของ Widget อุตสาหกรรม (ฉีดครั้งเดียว)
  function injectStyles() {
    if (document.getElementById('v2-ext-widgets-css')) return;
    const st = document.createElement('style');
    st.id = 'v2-ext-widgets-css';
    st.textContent = `
      .itag.t-scene{background:#7B3FC4}.itag.t-gauge{background:#00897B}.itag.t-tank{background:#0288D1}.itag.t-led{background:#455A64}.itag.t-floorplan{background:#5C6BC0}
      .wg-gauge{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;padding:4px 0}
      .wg-gauge svg{width:100%;max-width:240px;height:auto;display:block;overflow:visible}
      .wg-tank-wrap{display:flex;align-items:center;justify-content:center;gap:14px;width:100%;padding:6px 2px}
      .wg-tank-v{position:relative;width:76px;height:130px;border-radius:14px;border:2.5px solid rgba(255,255,255,.78);background:rgba(0,0,0,.22);overflow:hidden;flex-shrink:0;box-shadow:inset 0 2px 10px rgba(0,0,0,.25)}
      .wg-tank-fill{position:absolute;left:0;right:0;bottom:0;transition:height .6s cubic-bezier(.22,1,.36,1),background-color .4s ease}
      .wg-tank-wave{position:absolute;left:-20%;top:-7px;width:140%;height:14px;border-radius:45%;background:rgba(255,255,255,.32);animation:v2wave 3.2s ease-in-out infinite}
      @keyframes v2wave{0%,100%{transform:translateX(-6%) scaleY(1)}50%{transform:translateX(6%) scaleY(1.25)}}
      .wg-tank-mark{position:absolute;left:0;right:0;border-top:2px dashed rgba(255,255,255,.85);pointer-events:none;z-index:2}
      .wg-tank-mark span{position:absolute;right:3px;top:-14px;font-size:9.5px;font-weight:700;padding:0 3px;border-radius:3px;background:rgba(0,0,0,.45);color:#fff}
      .wg-tank-h{position:relative;width:100%;height:28px;border-radius:10px;border:2px solid rgba(255,255,255,.75);background:rgba(0,0,0,.22);overflow:hidden}
      .wg-tank-hfill{position:absolute;left:0;top:0;bottom:0;transition:width .6s cubic-bezier(.22,1,.36,1),background-color .4s ease}
      .wg-tank-hmark{position:absolute;top:0;bottom:0;border-left:2px dashed rgba(255,255,255,.85);z-index:2}
      .wg-tank-info{display:flex;flex-direction:column;gap:2px;min-width:0}
      .wg-tank-pct{font-size:28px;font-weight:700;line-height:1.1}
      .wg-tank-val{font-size:14px;opacity:.92}
      .wg-led-grid{display:grid;gap:8px;width:100%;margin-top:4px}
      .wg-led-item{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;background:rgba(0,0,0,.18);border:1px solid rgba(255,255,255,.18);min-width:0}
      .wg-led-dot{width:13px;height:13px;border-radius:50%;flex-shrink:0;background:rgba(255,255,255,.28);border:1px solid rgba(255,255,255,.35);transition:all .25s ease}
      .wg-led-item.on .wg-led-dot{background:var(--lc,#2EE86C);border-color:#fff;box-shadow:0 0 10px var(--lc,#2EE86C),0 0 18px var(--lc,#2EE86C)}
      .wg-led-item.on.blink .wg-led-dot{animation:v2blink .9s infinite}
      @keyframes v2blink{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.28;transform:scale(.85)}}
      .wg-led-lbl{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .wg-fp-stage{position:relative;width:100%;border-radius:12px;overflow:hidden;background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.28);user-select:none}
      .wg-fp-stage img{width:100%;height:auto;display:block;pointer-events:none}
      .wg-fp-pin{position:absolute;transform:translate(-50%,-50%);padding:3px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;background:rgba(15,23,42,.86);color:#fff;border:1.5px solid rgba(255,255,255,.85);box-shadow:0 3px 10px rgba(0,0,0,.35);display:inline-flex;align-items:center;gap:5px;line-height:1.25}
      .wg-fp-pin .fp-dot{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.4);flex-shrink:0}
      .wg-fp-pin.on .fp-dot{background:var(--pc,#2EE86C);box-shadow:0 0 8px var(--pc,#2EE86C)}
      .wg-fp-pin.edit-drag{cursor:grab;z-index:5}
      .wg-fp-pin.edit-drag:active{cursor:grabbing}
      .wg-sc-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px}
    `;
    document.head.appendChild(st);
  }
  injectStyles();

  const LED_COLORS = {
    green: '#2EE86C',
    red: '#FF4D4F',
    amber: '#FFB020',
    blue: '#38BDF8',
    cyan: '#22D3EE'
  };

  function isLedOn(rawVal, onVal) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return false;
    const sv = String(rawVal).trim(), ov = String(onVal ?? '1').trim();
    if (sv.toLowerCase() === ov.toLowerCase()) return true;
    if (isFinite(+sv) && isFinite(+ov) && +sv === +ov) return true;
    return false;
  }

  // ==================== 1. Manual Scene / Macro Button (Phase 3.4) ====================
  V2.registerItemType('scene', {
    label: 'ปุ่ม Scene / Macro',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>',
    defaultItem: () => ({
      id: V2.nid(),
      t: 'scene',
      lab: V2.L(''),
      text: 'รัน Scene',
      sceneId: '',
      scenePhase: 'on',
      confirmMode: 'confirm',
      bg: '#FFFFFF',
      fg: '#2A2440',
      abg: '#7B3FC4',
      afg: '#FFFFFF',
      full: true
    }),
    render(w, it, H) {
      const c = H.canCtl(w);
      const k = `${w.id}-${it.id}`;
      const vars = `--bi:${H.esc(it.bg || '#FFFFFF')};--bit:${H.esc(it.fg || '#2A2440')};--ba:${H.esc(it.abg || '#7B3FC4')};--bat:${H.esc(it.afg || '#FFFFFF')}`;
      const sc = sceneOptions.find((s) => s.id === it.sceneId);
      const label = it.text || (sc ? sc.name : 'รัน Scene');
      return `<div class="ibtn-wrap">${H.mk(w, it)}${H.el(w, it.id + ':btn',
        `<button class="ubtn wg-sc-btn" data-scbtn="${H.esc(it.id)}" data-w="${H.esc(w.id)}" style="${vars}" ${c ? '' : 'disabled'}>⚡ ${H.esc(label)}</button>`,
        H.ELDEF.btn, 'btnel' + (it.full === false ? ' fit' : ''))}
        <div class="wait" id="wb-${k}">${c ? '' : '🔒 ดูอย่างเดียว'}</div></div>`;
    },
    fields(it, i, H) {
      const p = `items.${i}`;
      const g = (H.cfg.groups || []).find((x) => x.id === H.draft.group);
      const sid = g ? g.site : '';
      const scs = sceneOptions.filter((s) => !sid || s.site === sid);
      const col = (k, t) => `<label class="f">${t}<input data-k="${p}.${k}" type="color" value="${H.esc(it[k])}" style="padding:4px"></label>`;
      return `${H.labRow(p)}
        <div class="frow">
          ${H.inp(p + '.text', 'ข้อความบนปุ่ม', 'เช่น เปิดสายการผลิตทั้งหมด')}
          <label class="f">ขนาดปุ่ม ${H.seg(p + '.full', String(it.full !== false), [['true', 'เต็มแถว'], ['false', 'พอดีข้อความ']])}</label>
        </div>
        <div class="frow">
          <label class="f">Scene ที่จะรัน (ในโรงนี้)
            <select data-k="${p}.sceneId">
              <option value="">-- เลือก Scene --</option>
              ${scs.map((s) => `<option value="${H.esc(s.id)}" ${s.id === it.sceneId ? 'selected' : ''}>⚡ ${H.esc(s.name)}${s.manualOnly ? ' (Manual)' : ''}</option>`).join('')}
            </select>
          </label>
          <label class="f">ชุดคำสั่งที่จะรัน
            <select data-k="${p}.scenePhase">
              <option value="on" ${(it.scenePhase || 'on') === 'on' ? 'selected' : ''}>② คำสั่งหลัก (ON / Run)</option>
              <option value="off" ${it.scenePhase === 'off' ? 'selected' : ''}>③ คำสั่งกลับ (OFF)</option>
            </select>
          </label>
        </div>
        <label class="f">🛡 ความปลอดภัยก่อนกดรัน
          <select data-k="${p}.confirmMode">
            <option value="none" ${(it.confirmMode || 'none') === 'none' ? 'selected' : ''}>ไม่ต้องยืนยัน</option>
            <option value="confirm" ${it.confirmMode === 'confirm' ? 'selected' : ''}>ถามยืนยันก่อนสั่ง</option>
            <option value="pin" ${it.confirmMode === 'pin' ? 'selected' : ''}>ต้องใส่รหัส PIN</option>
          </select>
        </label>
        <div class="frow" style="grid-template-columns:repeat(4,1fr);align-items:end">${col('bg', 'สีปุ่มปกติ')}${col('fg', 'สีอักษรปกติ')}${col('abg', 'สีตอนกด')}${col('afg', 'สีอักษรตอนกด')}</div>
        <div class="hint">สิทธิ์ <b>operator</b> ขึ้นไปสามารถกดปุ่มนี้จาก Dashboard ได้โดยตรง พร้อมบันทึกใน Audit Log และ Scene Log</div>`;
    },
    summary(it) {
      const sc = sceneOptions.find((s) => s.id === it.sceneId);
      return [`[⚡ ${it.text || 'Scene'}]`, sc ? sc.name : (it.sceneId || 'ยังไม่เลือก Scene'), it.scenePhase === 'off' ? 'OFF' : 'ON'].join(' · ');
    },
    estH: (it) => 7 + ((it.lab || {}).t ? 3 : 0),
    validate(it, n) {
      if (!String(it.sceneId || '').trim()) return n + 'กรุณาเลือก Scene ที่ต้องการรัน';
      return null;
    }
  });

  // คลิกปุ่ม Manual Scene บน Dashboard
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scbtn]');
    if (!b) return;
    if (document.getElementById('main') && document.getElementById('main').classList.contains('editing')) return;
    const w = V2.W(b.dataset.w), it = w && V2.IT(w, b.dataset.scbtn);
    if (!w || !it || !V2.canCtl(w)) return;
    const msgEl = document.getElementById(`wb-${w.id}-${it.id}`);
    b.disabled = true;
    b.classList.add('act');
    if (msgEl) msgEl.textContent = 'กำลังรัน Scene …';
    V2.command(w, it, it.scenePhase === 'off' ? 'off' : 'on')
      .then((r) => {
        const cnt = (r.out || []).length;
        const okAll = r.ok !== false;
        if (msgEl) msgEl.textContent = okAll ? `✓ รันสำเร็จ (${cnt} คำสั่ง)` : '⚠ มีคำสั่งบางข้อไม่สำเร็จ';
        V2.toast(okAll ? `รัน Scene "${r.sceneName || it.text}" สำเร็จ` : 'มีคำสั่งใน Scene ไม่สำเร็จ', !okAll);
        setTimeout(() => { if (msgEl) msgEl.textContent = ''; }, 3500);
      })
      .catch((err) => {
        V2.toast(err.message, true);
        if (msgEl) msgEl.textContent = '⚠ ' + err.message;
      })
      .finally(() => {
        b.disabled = false;
        b.classList.remove('act');
      });
  });

  // ==================== 2. Gauge (เกจ์ครึ่งวงกลม / วงกลม) ====================
  function polar(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }
  function arcPath(cx, cy, r, startDeg, endDeg) {
    const s = polar(cx, cy, r, startDeg), e = polar(cx, cy, r, endDeg);
    const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
  }

  V2.registerItemType('gauge', {
    label: 'เกจ์ (Gauge)',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
    defaultItem: () => ({
      id: V2.nid(),
      t: 'gauge',
      lab: V2.L('เกจ์วัดค่า'),
      topic: '',
      format: 'json',
      key: '',
      unit: '',
      decimals: 1,
      min: 0,
      max: 100,
      warn: 70,
      crit: 85,
      style: 'semi'
    }),
    subs(w, it) {
      const tt = String(it.topic || '').trim();
      return tt ? [{ it, b: V2.brokerOfI(w, it), topic: tt, format: it.format, key: it.key }] : [];
    },
    render(w, it, H) {
      const l = H.lv(w, it);
      const mn = isFinite(+it.min) ? +it.min : 0;
      const mx = isFinite(+it.max) && +it.max > mn ? +it.max : mn + 100;
      const warn = it.warn !== '' && it.warn !== undefined && isFinite(+it.warn) ? +it.warn : mn + (mx - mn) * 0.7;
      const crit = it.crit !== '' && it.crit !== undefined && isFinite(+it.crit) ? +it.crit : mn + (mx - mn) * 0.85;
      const raw = l && isFinite(+l.v) ? +l.v : null;
      const clamped = raw === null ? mn : Math.max(mn, Math.min(mx, raw));
      const pct = (clamped - mn) / (mx - mn);
      const isFull = it.style === 'full';
      const startDeg = isFull ? 135 : 180;
      const sweep = isFull ? 270 : 180;
      const endDeg = startDeg + sweep;
      const valDeg = startDeg + sweep * pct;

      const warnPct = Math.max(0, Math.min(1, (warn - mn) / (mx - mn)));
      const critPct = Math.max(warnPct, Math.min(1, (crit - mn) / (mx - mn)));
      const warnDeg = startDeg + sweep * warnPct;
      const critDeg = startDeg + sweep * critPct;

      const valColor = raw === null ? 'rgba(255,255,255,.55)' : raw >= crit ? '#FF5252' : raw >= warn ? '#FFC107' : '#4ADE80';
      const cx = 100, cy = isFull ? 96 : 106, r = 74;
      const needle = polar(cx, cy, r - 12, valDeg);
      const vbH = isFull ? 175 : 124;

      const svg = `<svg viewBox="0 0 200 ${vbH}" aria-label="${H.esc((it.lab && it.lab.t) || 'Gauge')}">
        <path d="${arcPath(cx, cy, r, startDeg, endDeg)}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="14" stroke-linecap="round"/>
        ${warnPct > 0.005 ? `<path d="${arcPath(cx, cy, r, startDeg, warnDeg)}" fill="none" stroke="rgba(74,222,128,.55)" stroke-width="6"/>` : ''}
        ${critPct > warnPct + 0.005 ? `<path d="${arcPath(cx, cy, r, warnDeg, critDeg)}" fill="none" stroke="rgba(255,193,7,.7)" stroke-width="6"/>` : ''}
        ${critPct < 0.995 ? `<path d="${arcPath(cx, cy, r, critDeg, endDeg)}" fill="none" stroke="rgba(255,82,82,.8)" stroke-width="6"/>` : ''}
        ${raw !== null && pct > 0.003 ? `<path d="${arcPath(cx, cy, r, startDeg, valDeg)}" fill="none" stroke="${valColor}" stroke-width="14" stroke-linecap="round"/>` : ''}
        ${raw !== null ? `<line x1="${cx}" y1="${cy}" x2="${needle.x.toFixed(2)}" y2="${needle.y.toFixed(2)}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="5.5" fill="#fff"/>` : ''}
        <text x="${cx}" y="${isFull ? cy + 36 : cy - 16}" text-anchor="middle" fill="#fff" font-size="24" font-weight="700" font-family="Prompt,sans-serif">${raw !== null ? H.fmt(it.decimals, raw) : '–'}</text>
        ${it.unit ? `<text x="${cx}" y="${isFull ? cy + 54 : cy + 4}" text-anchor="middle" fill="rgba(255,255,255,.82)" font-size="12.5" font-family="Prompt,sans-serif">${H.esc(it.unit)}</text>` : ''}
        <text x="${polar(cx, cy, r + 4, startDeg).x.toFixed(0)}" y="${(isFull ? 166 : 120)}" text-anchor="middle" fill="rgba(255,255,255,.68)" font-size="10.5">${H.esc(mn)}</text>
        <text x="${polar(cx, cy, r + 4, endDeg).x.toFixed(0)}" y="${(isFull ? 166 : 120)}" text-anchor="middle" fill="rgba(255,255,255,.68)" font-size="10.5">${H.esc(mx)}</text>
      </svg>`;

      return H.box(w, it, `${H.mk(w, it)}${H.el(w, it.id + ':val', `<div class="wg-gauge">${svg}</div>`, 0, 'wg-gbox')}`);
    },
    fields(it, i, H) {
      const p = `items.${i}`;
      return `${H.labRow(p)}${H.brokerSel(p, it)}${H.inp(p + '.topic', 'Topic MQTT (หรือ virtual/vt-...)', 'เช่น factory/pump1/temp')}
        <label class="f">รูปแบบ Payload ${H.fmtSeg(p, 'format')}</label>
        ${it.format === 'json' ? H.inp(p + '.key', 'คีย์ใน JSON', 'เช่น temp') : ''}
        <label class="f">รูปแบบเกจ์ ${H.seg(p + '.style', it.style || 'semi', [['semi', 'ครึ่งวงกลม (180°)'], ['full', 'วงกลม (270°)']])}</label>
        <div class="frow">${H.inp(p + '.min', 'ค่าต่ำสุด (Min)', '0', 'number')}${H.inp(p + '.max', 'ค่าสูงสุด (Max)', '100', 'number')}</div>
        <div class="frow">${H.inp(p + '.warn', 'โซนเตือน สีเหลือง (Warn)', '70', 'number')}${H.inp(p + '.crit', 'โซนวิกฤต สีแดง (Crit)', '85', 'number')}</div>
        <div class="frow">${H.inp(p + '.unit', 'หน่วย', '°C / bar / %')}${H.inp(p + '.decimals', 'ทศนิยม', '1', 'number')}</div>
        ${H.scaleFields(p, it, i)}${H.logSel(p, it)}`;
    },
    summary: (it) => [(it.lab || {}).t, it.topic, `${it.min ?? 0}–${it.max ?? 100}${it.unit || ''}`].filter(Boolean).join(' · '),
    estH: (it) => (it.style === 'full' ? 22 : 18),
    validate(it, n) {
      if (!String(it.topic || '').trim()) return n + 'กรุณาใส่ Topic';
      if (isFinite(+it.min) && isFinite(+it.max) && +it.min >= +it.max) return n + 'Min ต้องน้อยกว่า Max';
      return null;
    }
  });

  // ==================== 3. Tank / Level Bar ====================
  V2.registerItemType('tank', {
    label: 'ระดับถัง (Tank)',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M5 12h14"/></svg>',
    defaultItem: () => ({
      id: V2.nid(),
      t: 'tank',
      lab: V2.L('ระดับถังน้ำ'),
      topic: '',
      format: 'json',
      key: '',
      unit: '%',
      decimals: 1,
      min: 0,
      max: 100,
      low: 20,
      high: 85,
      orient: 'vertical',
      liquidColor: '#38BDF8'
    }),
    subs(w, it) {
      const tt = String(it.topic || '').trim();
      return tt ? [{ it, b: V2.brokerOfI(w, it), topic: tt, format: it.format, key: it.key }] : [];
    },
    render(w, it, H) {
      const l = H.lv(w, it);
      const mn = isFinite(+it.min) ? +it.min : 0;
      const mx = isFinite(+it.max) && +it.max > mn ? +it.max : mn + 100;
      const raw = l && isFinite(+l.v) ? +l.v : null;
      const pct = raw === null ? 0 : Math.max(0, Math.min(100, ((raw - mn) / (mx - mn)) * 100));
      const lowV = it.low !== '' && it.low !== undefined && isFinite(+it.low) ? +it.low : null;
      const highV = it.high !== '' && it.high !== undefined && isFinite(+it.high) ? +it.high : null;
      const lowPct = lowV !== null ? Math.max(0, Math.min(100, ((lowV - mn) / (mx - mn)) * 100)) : null;
      const highPct = highV !== null ? Math.max(0, Math.min(100, ((highV - mn) / (mx - mn)) * 100)) : null;

      let fillCol = it.liquidColor || '#38BDF8';
      let stateTag = '';
      if (raw !== null) {
        if (highV !== null && raw >= highV) { fillCol = '#EF4444'; stateTag = '<span class="pill" style="background:rgba(239,68,68,.9);color:#fff;font-size:11px;margin-top:4px;align-self:flex-start">▲ สูง (HIGH)</span>'; }
        else if (lowV !== null && raw <= lowV) { fillCol = '#F59E0B'; stateTag = '<span class="pill" style="background:rgba(245,158,11,.92);color:#fff;font-size:11px;margin-top:4px;align-self:flex-start">▼ ต่ำ (LOW)</span>'; }
      }

      if (it.orient === 'horizontal') {
        const html = `<div style="width:100%;padding:4px 0">
          <div class="inline" style="justify-content:space-between;margin-bottom:6px">
            <b style="font-size:22px">${raw !== null ? `${pct.toFixed(0)}%` : '–'}</b>
            <span style="font-size:14px;opacity:.9">${raw !== null ? `${H.fmt(it.decimals, raw)} ${H.esc(it.unit || '')}` : ''}</span>
          </div>
          <div class="wg-tank-h">
            <div class="wg-tank-hfill" style="width:${pct.toFixed(1)}%;background:${H.esc(fillCol)}"></div>
            ${lowPct !== null ? `<div class="wg-tank-hmark" style="left:${lowPct.toFixed(1)}%" title="Low ${lowV}"></div>` : ''}
            ${highPct !== null ? `<div class="wg-tank-hmark" style="left:${highPct.toFixed(1)}%" title="High ${highV}"></div>` : ''}
          </div>
          ${stateTag}
        </div>`;
        return H.box(w, it, `${H.mk(w, it)}${H.el(w, it.id + ':val', html, 0, 'wg-tbox')}`);
      }

      const html = `<div class="wg-tank-wrap">
        <div class="wg-tank-v">
          <div class="wg-tank-fill" style="height:${pct.toFixed(1)}%;background:${H.esc(fillCol)}">${pct > 3 ? '<div class="wg-tank-wave"></div>' : ''}</div>
          ${highPct !== null ? `<div class="wg-tank-mark" style="bottom:${highPct.toFixed(1)}%"><span>H</span></div>` : ''}
          ${lowPct !== null ? `<div class="wg-tank-mark" style="bottom:${lowPct.toFixed(1)}%"><span>L</span></div>` : ''}
        </div>
        <div class="wg-tank-info">
          <div class="wg-tank-pct">${raw !== null ? `${pct.toFixed(0)}%` : '–'}</div>
          <div class="wg-tank-val">${raw !== null ? `${H.fmt(it.decimals, raw)} ${H.esc(it.unit || '')}` : 'รอข้อมูล'}</div>
          <div class="small" style="opacity:.75">${H.esc(mn)} – ${H.esc(mx)} ${H.esc(it.unit || '')}</div>
          ${stateTag}
        </div>
      </div>`;
      return H.box(w, it, `${H.mk(w, it)}${H.el(w, it.id + ':val', html, 0, 'wg-tbox')}`);
    },
    fields(it, i, H) {
      const p = `items.${i}`;
      return `${H.labRow(p)}${H.brokerSel(p, it)}${H.inp(p + '.topic', 'Topic MQTT (หรือ virtual/vt-...)', 'เช่น factory/tank1/level')}
        <label class="f">รูปแบบ Payload ${H.fmtSeg(p, 'format')}</label>
        ${it.format === 'json' ? H.inp(p + '.key', 'คีย์ใน JSON', 'เช่น level') : ''}
        <div class="frow">
          <label class="f">รูปแบบถัง ${H.seg(p + '.orient', it.orient || 'vertical', [['vertical', 'ถังแนวตั้ง'], ['horizontal', 'แถบแนวนอน']])}</label>
          <label class="f">สีของเหลวปกติ<input data-k="${p}.liquidColor" type="color" value="${H.esc(it.liquidColor || '#38BDF8')}" style="padding:4px"></label>
        </div>
        <div class="frow">${H.inp(p + '.min', 'ระดับต่ำสุด (0%)', '0', 'number')}${H.inp(p + '.max', 'ระดับสูงสุด (100%)', '100', 'number')}</div>
        <div class="frow">${H.inp(p + '.low', 'เกณฑ์ต่ำ (Low)', '20', 'number')}${H.inp(p + '.high', 'เกณฑ์สูง (High)', '85', 'number')}</div>
        <div class="frow">${H.inp(p + '.unit', 'หน่วย', '% / ลิตร / m')}${H.inp(p + '.decimals', 'ทศนิยม', '1', 'number')}</div>
        ${H.scaleFields(p, it, i)}${H.logSel(p, it)}`;
    },
    summary: (it) => [(it.lab || {}).t, it.topic, `${it.min ?? 0}–${it.max ?? 100}${it.unit || ''}`].filter(Boolean).join(' · '),
    estH: (it) => (it.orient === 'horizontal' ? 12 : 20),
    validate(it, n) {
      if (!String(it.topic || '').trim()) return n + 'กรุณาใส่ Topic';
      if (isFinite(+it.min) && isFinite(+it.max) && +it.min >= +it.max) return n + 'Min ต้องน้อยกว่า Max';
      return null;
    }
  });

  // ==================== 4. LED Status Bank (ชุดไฟสถานะหลายจุด) ====================
  V2.registerItemType('led', {
    label: 'ไฟสถานะ (LED Bank)',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><circle cx="7" cy="16" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    defaultItem: () => ({
      id: V2.nid(),
      t: 'led',
      lab: V2.L('สถานะเครื่องจักร'),
      topic: '',
      format: 'json',
      cols: 2,
      leds: [
        { id: V2.nid(), label: 'RUN', topic: '', format: 'json', key: 'run', onVal: '1', color: 'green', blink: false },
        { id: V2.nid(), label: 'AUTO', topic: '', format: 'json', key: 'auto', onVal: '1', color: 'blue', blink: false },
        { id: V2.nid(), label: 'TRIP', topic: '', format: 'json', key: 'trip', onVal: '1', color: 'amber', blink: true },
        { id: V2.nid(), label: 'FAULT', topic: '', format: 'json', key: 'fault', onVal: '1', color: 'red', blink: true }
      ]
    }),
    subs(w, it) {
      const out = [];
      for (const ld of (it.leds || [])) {
        if (!ld || !ld.id) continue;
        const tt = String(ld.topic || it.topic || '').trim();
        if (!tt) continue;
        const fmtMode = ld.topic ? (ld.format || 'raw') : (it.format || 'json');
        const subIt = { id: `${it.id}~${ld.id}`, t: 'val', topic: tt, format: fmtMode, key: ld.key || '' };
        out.push({ it: subIt, b: V2.brokerOfI(w, ld.broker ? ld : it), topic: tt, format: fmtMode, key: ld.key || '' });
      }
      return out;
    },
    render(w, it, H) {
      const cols = Math.max(1, Math.min(4, +it.cols || 2));
      const leds = Array.isArray(it.leds) ? it.leds : [];
      const html = `<div class="wg-led-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${leds.map((ld) => {
        const rec = H.live[`${w.id}:${it.id}~${ld.id}`];
        const on = rec && isLedOn(rec.v, ld.onVal);
        const col = LED_COLORS[ld.color] || ld.color || LED_COLORS.green;
        return `<div class="wg-led-item ${on ? 'on' : ''} ${ld.blink ? 'blink' : ''}" style="--lc:${H.esc(col)}" title="${H.esc(ld.label)}: ${on ? 'ON' : 'OFF'}">
          <span class="wg-led-dot"></span>
          <span class="wg-led-lbl">${H.esc(ld.label || 'LED')}</span>
        </div>`;
      }).join('') || '<div class="small" style="opacity:.75">ยังไม่มีจุดไฟ LED</div>'}</div>`;
      return H.box(w, it, `${H.mk(w, it)}${H.el(w, it.id + ':val', html, 0, 'wg-lbox')}`);
    },
    fields(it, i, H) {
      const p = `items.${i}`;
      const leds = Array.isArray(it.leds) ? it.leds : [];
      return `${H.labRow(p)}${H.brokerSel(p, it)}
        <div class="frow" style="grid-template-columns:2fr 1fr">
          ${H.inp(p + '.topic', 'Topic หลัก (ใช้ร่วมกันทุกหลอด · ใส่แยกต่อหลอดได้)', 'เช่น plc/motor1/status')}
          <label class="f">คอลัมน์<select data-k="${p}.cols">${[1, 2, 3, 4].map((n) => `<option value="${n}" ${(+it.cols || 2) === n ? 'selected' : ''}>${n} คอลัมน์</option>`).join('')}</select></label>
        </div>
        <label class="f">รูปแบบ Payload หลัก ${H.fmtSeg(p, 'format')}</label>
        <div class="box stack" style="gap:8px">
          <div class="inline" style="justify-content:space-between"><b>จุดไฟสถานะ (${leds.length} จุด)</b><button type="button" class="btn s" data-ledadd="${i}">＋ เพิ่มไฟ LED</button></div>
          ${leds.map((ld, j) => `<div style="border:1px solid var(--border);border-radius:10px;padding:8px 10px;background:#fff">
            <div class="frow" style="grid-template-columns:1.2fr 1fr .8fr .8fr auto;align-items:end;gap:6px">
              ${H.inp(`${p}.leds.${j}.label`, 'ชื่อป้าย', 'RUN')}
              ${H.inp(`${p}.leds.${j}.key`, 'JSON Key', 'run')}
              ${H.inp(`${p}.leds.${j}.onVal`, 'ค่า ON', '1')}
              <label class="f">สีไฟ<select data-k="${p}.leds.${j}.color">
                <option value="green" ${ld.color === 'green' ? 'selected' : ''}>เขียว</option>
                <option value="red" ${ld.color === 'red' ? 'selected' : ''}>แดง</option>
                <option value="amber" ${ld.color === 'amber' ? 'selected' : ''}>เหลือง/ส้ม</option>
                <option value="blue" ${ld.color === 'blue' ? 'selected' : ''}>ฟ้า</option>
                <option value="cyan" ${ld.color === 'cyan' ? 'selected' : ''}>เขียวอมฟ้า</option>
              </select></label>
              <button type="button" class="btn s danger" data-leddel="${i}.${j}" style="height:44px">✕</button>
            </div>
            <div class="frow" style="grid-template-columns:2fr 1fr;align-items:end;gap:6px;margin-top:4px">
              ${H.inp(`${p}.leds.${j}.topic`, 'Topic เฉพาะหลอด (ว่าง = ใช้ Topic หลัก)', '')}
              <label class="chkline" style="margin:0;height:44px"><input type="checkbox" data-ledblink="${i}.${j}" ${ld.blink ? 'checked' : ''}> กระพริบตอนติด</label>
            </div>
          </div>`).join('')}
        </div>`;
    },
    onModalClick(e, draft, drawForm) {
      const add = e.target.closest('[data-ledadd]');
      if (add) {
        const it = draft.items[+add.dataset.ledadd];
        it.leds = it.leds || [];
        if (it.leds.length >= 16) return V2.toast('ใส่ได้สูงสุด 16 ดวงต่อชุด', true);
        it.leds.push({ id: V2.nid(), label: 'LED ' + (it.leds.length + 1), topic: '', format: 'raw', key: '', onVal: '1', color: 'green', blink: false });
        drawForm();
        return true;
      }
      const del = e.target.closest('[data-leddel]');
      if (del) {
        const [a, b] = del.dataset.leddel.split('.').map(Number);
        draft.items[a].leds.splice(b, 1);
        drawForm();
        return true;
      }
      const blk = e.target.closest('[data-ledblink]');
      if (blk) {
        const [a, b] = blk.dataset.ledblink.split('.').map(Number);
        draft.items[a].leds[b].blink = blk.checked;
        return true;
      }
      return false;
    },
    summary: (it) => [(it.lab || {}).t, `${(it.leds || []).length} ดวง`, (it.leds || []).map((l) => l.label).slice(0, 4).join('/')].filter(Boolean).join(' · '),
    estH: (it) => 8 + Math.ceil(((it.leds || []).length || 1) / Math.max(1, +it.cols || 2)) * 5,
    validate(it, n) {
      if (!(it.leds || []).length) return n + 'ต้องมีไฟ LED อย่างน้อย 1 ดวง';
      return null;
    }
  });

  // ==================== 5. Floor Plan / P&ID Overlay ====================
  function openPinPlacer(it, drawForm) {
    if (!it.imageUrl) return V2.toast('กรุณาอัปโหลดหรือใส่ URL รูปแปลนก่อน', true);
    let m = document.getElementById('v2-fp-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-fp-mask';
      m.className = 'mask';
      m.style.zIndex = '1180';
      m.innerHTML = '<div class="modal" id="v2-fp-modal" style="max-width:860px"></div>';
      document.body.appendChild(m);
    }
    const box = document.getElementById('v2-fp-modal');
    it.pins = it.pins || [];

    const drawStage = () => {
      box.innerHTML = `<h3>📍 จัดวางตำแหน่งป้ายค่าบนรูปแปลน / ตู้คอนโทรล</h3>
        <div class="small muted" style="margin-bottom:8px">ลากป้ายแต่ละจุดไปวางบนตำแหน่งจริง หรือคลิกบนรูปเพื่อเพิ่มจุดใหม่ (เก็บพิกัดแบบ % รองรับทั้งจอใหญ่และมือถือ)</div>
        <div class="wg-fp-stage" id="fp-ed-stage" style="background:#1E293B">
          <img src="${V2.esc(it.imageUrl)}" alt="Floor plan">
          ${it.pins.map((pn, idx) => `<div class="wg-fp-pin edit-drag on" data-fpin="${idx}" style="left:${+pn.xPct || 50}%;top:${+pn.yPct || 50}%;--pc:${V2.esc(LED_COLORS[pn.color] || pn.color || '#2EE86C')}">
            <span class="fp-dot"></span><span>${V2.esc(pn.label || 'จุด ' + (idx + 1))}</span>
          </div>`).join('')}
        </div>
        <div class="foot">
          <span class="small muted">คลิกที่รูปเพื่อเพิ่มจุดใหม่ · ลากป้ายเพื่อย้ายตำแหน่ง</span>
          <button type="button" class="btn primary" id="fp-done">✓ เสร็จสิ้น</button>
        </div>`;

      const stage = document.getElementById('fp-ed-stage');
      let dragging = null;

      stage.addEventListener('pointerdown', (e) => {
        const pinEl = e.target.closest('[data-fpin]');
        if (pinEl) {
          e.preventDefault();
          e.stopPropagation();
          dragging = { idx: +pinEl.dataset.fpin, el: pinEl };
          pinEl.setPointerCapture(e.pointerId);
          return;
        }
        // คลิกพื้นที่ว่างบนรูป = เพิ่มป้ายใหม่ตรงจุดนั้น
        const r = stage.getBoundingClientRect();
        const xPct = Math.max(2, Math.min(98, Math.round(((e.clientX - r.left) / r.width) * 1000) / 10));
        const yPct = Math.max(2, Math.min(98, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10));
        if (it.pins.length >= 25) return V2.toast('วางได้สูงสุด 25 จุดต่อแปลน', true);
        it.pins.push({ id: V2.nid(), label: 'จุด ' + (it.pins.length + 1), mode: 'badge', xPct, yPct, refKey: '', topic: '', format: 'raw', key: '', unit: '', onVal: '1', color: 'green' });
        drawStage();
      });

      stage.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const r = stage.getBoundingClientRect();
        const xPct = Math.max(2, Math.min(98, Math.round(((e.clientX - r.left) / r.width) * 1000) / 10));
        const yPct = Math.max(2, Math.min(98, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10));
        it.pins[dragging.idx].xPct = xPct;
        it.pins[dragging.idx].yPct = yPct;
        dragging.el.style.left = xPct + '%';
        dragging.el.style.top = yPct + '%';
      });

      stage.addEventListener('pointerup', () => { dragging = null; });
      document.getElementById('fp-done').onclick = () => { m.classList.remove('show'); drawForm(); };
    };

    drawStage();
    m.classList.add('show');
  }

  function siteCardItemsForPin(draft) {
    const g = (V2.cfg.groups || []).find((x) => x.id === draft.group);
    const sid = g ? g.site : '';
    const gids = new Set((V2.cfg.groups || []).filter((x) => !sid || x.site === sid).map((x) => x.id));
    const out = [];
    for (const w of (V2.cfg.widgets || [])) {
      if (w.type !== 'card' || !gids.has(w.group)) continue;
      for (const it of (w.items || [])) {
        if (['val', 'map', 'sw', 'inp', 'btn', 'gauge', 'tank'].includes(it.t)) {
          out.push({ k: `${w.id}:${it.id}`, label: `${w.name || 'การ์ด'} · ${V2.itemName(w, it)}` });
        }
      }
    }
    return out;
  }

  V2.registerItemType('floorplan', {
    label: 'แผนผัง (Floor Plan)',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>',
    defaultItem: () => ({
      id: V2.nid(),
      t: 'floorplan',
      lab: V2.L('แผนผัง / ตู้คอนโทรล'),
      imageUrl: '',
      pins: []
    }),
    subs(w, it) {
      const out = [];
      for (const pn of (it.pins || [])) {
        if (!pn || !pn.id) continue;
        const tt = String(pn.topic || '').trim();
        if (!tt) continue;
        const subIt = { id: `${it.id}~${pn.id}`, t: 'val', topic: tt, format: pn.format || 'raw', key: pn.key || '' };
        out.push({ it: subIt, b: V2.brokerOfI(w, pn.broker ? pn : it), topic: tt, format: pn.format || 'raw', key: pn.key || '' });
      }
      return out;
    },
    render(w, it, H) {
      if (!it.imageUrl) {
        return H.box(w, it, `${H.mk(w, it)}<div class="small" style="opacity:.8;padding:18px;text-align:center;border:1px dashed rgba(255,255,255,.4);border-radius:12px">ยังไม่ได้อัปโหลดรูปแปลน · กด ✎ แก้ไขการ์ดเพื่ออัปโหลดรูปและวางป้ายเซนเซอร์</div>`);
      }
      const pins = Array.isArray(it.pins) ? it.pins : [];
      const html = `<div class="wg-fp-stage">
        <img src="${H.esc(it.imageUrl)}" alt="${H.esc((it.lab && it.lab.t) || 'Floor Plan')}" onerror="this.style.display='none';if(!this.parentElement.querySelector('.wg-fp-err')){const d=document.createElement('div');d.className='wg-fp-err small';d.style.cssText='padding:24px 12px;text-align:center;opacity:.85';d.textContent='⚠ โหลดรูปแปลนไม่สำเร็จ · กดแก้ไขการ์ดเพื่ออัปโหลดใหม่';this.parentElement.prepend(d);}">
        ${pins.map((pn) => {
          const rec = pn.refKey ? H.live[pn.refKey] : H.live[`${w.id}:${it.id}~${pn.id}`];
          const val = rec ? rec.v : null;
          const col = LED_COLORS[pn.color] || pn.color || '#2EE86C';
          const isLed = pn.mode === 'led';
          const active = isLed ? (val !== null && isLedOn(val, pn.onVal || '1')) : (val !== null && val !== undefined);
          const text = isLed
            ? (pn.label || 'LED')
            : `${pn.label ? pn.label + ': ' : ''}${val !== null && val !== undefined ? (isFinite(+val) && String(val).trim() !== '' ? H.fmt(pn.decimals ?? 1, val) : H.esc(val)) : '–'}${pn.unit ? ' ' + pn.unit : ''}`;
          return `<div class="wg-fp-pin ${active ? 'on' : ''}" style="left:${+pn.xPct || 50}%;top:${+pn.yPct || 50}%;--pc:${H.esc(col)}">
            <span class="fp-dot"></span><span>${H.esc(text)}</span>
          </div>`;
        }).join('')}
      </div>`;
      return H.box(w, it, `${H.mk(w, it)}${H.el(w, it.id + ':val', html, 0, 'wg-fpbox')}`);
    },
    fields(it, i, H) {
      const p = `items.${i}`;
      const pins = Array.isArray(it.pins) ? it.pins : [];
      const refOpts = siteCardItemsForPin(H.draft);
      return `${H.labRow(p)}
        <div class="box stack" style="gap:8px">
          <b>รูปภาพแปลน / P&amp;ID / ตู้คอนโทรล</b>
          <div class="inline" style="gap:8px;flex-wrap:wrap;align-items:center">
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-fpupload="${i}" class="input" style="padding:7px;flex:1;min-width:200px">
            <button type="button" class="btn s primary" data-fpplace="${i}" ${it.imageUrl ? '' : 'disabled'}>📍 จัดวางจุดบนรูป (${pins.length})</button>
          </div>
          ${H.inp(p + '.imageUrl', 'หรือระบุ URL รูปภาพ', '/uploads/fp_...')}
          ${it.imageUrl ? `<div style="max-height:140px;overflow:hidden;border-radius:10px;border:1px solid var(--border)"><img src="${H.esc(it.imageUrl)}" style="width:100%;height:140px;object-fit:contain;background:#F1F5F9" onerror="this.parentElement.innerHTML='<div class=\\'small muted\\' style=\\'padding:18px;text-align:center\\'>⚠ โหลดรูปแปลนไม่สำเร็จ กรุณาอัปโหลดใหม่</div>'"></div>` : ''}
        </div>
        <div class="box stack" style="gap:8px">
          <div class="inline" style="justify-content:space-between"><b>ป้ายค่าบนแปลน (${pins.length} จุด)</b><button type="button" class="btn s" data-fpadd="${i}">＋ เพิ่มจุด</button></div>
          ${pins.map((pn, j) => `<div style="border:1px solid var(--border);border-radius:10px;padding:8px 10px;background:#fff">
            <div class="frow" style="grid-template-columns:1.2fr 1fr .8fr .8fr auto;gap:6px;align-items:end">
              ${H.inp(`${p}.pins.${j}.label`, 'ชื่อป้าย', 'T1 / Pump')}
              <label class="f">โหมด<select data-k="${p}.pins.${j}.mode">
                <option value="badge" ${(pn.mode || 'badge') === 'badge' ? 'selected' : ''}>ป้ายตัวเลข</option>
                <option value="led" ${pn.mode === 'led' ? 'selected' : ''}>ไฟสถานะ</option>
              </select></label>
              ${H.inp(`${p}.pins.${j}.xPct`, 'X (%)', '50', 'number')}
              ${H.inp(`${p}.pins.${j}.yPct`, 'Y (%)', '50', 'number')}
              <button type="button" class="btn s danger" data-fpdel="${i}.${j}" style="height:44px">✕</button>
            </div>
            <div class="frow" style="grid-template-columns:1.5fr 1fr .8fr;gap:6px;align-items:end;margin-top:4px">
              <label class="f">ดึงค่าจากรายการในการ์ดอื่น (แนะนำ)
                <select data-k="${p}.pins.${j}.refKey">
                  <option value="">-- หรือใส่ Topic เองด้านล่าง --</option>
                  ${refOpts.map((o) => `<option value="${H.esc(o.k)}" ${o.k === pn.refKey ? 'selected' : ''}>${H.esc(o.label)}</option>`).join('')}
                </select>
              </label>
              ${pn.mode === 'led' ? H.inp(`${p}.pins.${j}.onVal`, 'ค่า ON', '1') : H.inp(`${p}.pins.${j}.unit`, 'หน่วย', '°C')}
              <label class="f">สีไฟ<select data-k="${p}.pins.${j}.color">
                <option value="green" ${pn.color === 'green' ? 'selected' : ''}>เขียว</option>
                <option value="red" ${pn.color === 'red' ? 'selected' : ''}>แดง</option>
                <option value="amber" ${pn.color === 'amber' ? 'selected' : ''}>ส้ม</option>
                <option value="blue" ${pn.color === 'blue' ? 'selected' : ''}>ฟ้า</option>
              </select></label>
            </div>
            ${!pn.refKey ? `<div class="frow" style="grid-template-columns:2fr 1fr 1fr;gap:6px;margin-top:4px">
              ${H.inp(`${p}.pins.${j}.topic`, 'Topic MQTT (หรือ virtual/...)', 'plc/temp1')}
              <label class="f">รูปแบบ<select data-k="${p}.pins.${j}.format"><option value="raw" ${(pn.format || 'raw') === 'raw' ? 'selected' : ''}>Raw</option><option value="json" ${pn.format === 'json' ? 'selected' : ''}>JSON</option></select></label>
              ${H.inp(`${p}.pins.${j}.key`, 'JSON Key', '')}
            </div>` : ''}
          </div>`).join('')}
        </div>`;
    },
    onModalClick(e, draft, drawForm) {
      const pl = e.target.closest('[data-fpplace]');
      if (pl) { openPinPlacer(draft.items[+pl.dataset.fpplace], drawForm); return true; }
      const add = e.target.closest('[data-fpadd]');
      if (add) {
        const it = draft.items[+add.dataset.fpadd];
        it.pins = it.pins || [];
        if (it.pins.length >= 25) return V2.toast('วางได้สูงสุด 25 จุด', true);
        it.pins.push({ id: V2.nid(), label: 'จุด ' + (it.pins.length + 1), mode: 'badge', xPct: 50, yPct: 50, refKey: '', topic: '', format: 'raw', key: '', unit: '', onVal: '1', color: 'green' });
        drawForm();
        return true;
      }
      const del = e.target.closest('[data-fpdel]');
      if (del) {
        const [a, b] = del.dataset.fpdel.split('.').map(Number);
        draft.items[a].pins.splice(b, 1);
        drawForm();
        return true;
      }
      return false;
    },
    onModalChange(e, draft, drawForm) {
      const up = e.target.closest('[data-fpupload]');
      if (!up || !up.files || !up.files[0]) return false;
      const idx = +up.dataset.fpupload;
      const file = up.files[0];
      if (file.size > 5 * 1024 * 1024) { V2.toast('ไฟล์รูปใหญ่เกิน 5 MB', true); return true; }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const r = await V2.api('POST', '/api/uploads/floorplan', { dataUrl: reader.result });
          draft.items[idx].imageUrl = r.url;
          V2.toast('อัปโหลดรูปแปลนเรียบร้อยแล้ว');
          drawForm();
        } catch (err) { V2.toast(err.message, true); }
      };
      reader.readAsDataURL(file);
      return true;
    },
    summary: (it) => [(it.lab || {}).t, it.imageUrl ? 'มีรูปแปลน' : 'ยังไม่ใส่รูป', `${(it.pins || []).length} จุด`].filter(Boolean).join(' · '),
    estH: () => 28,
    validate(it, n) {
      if (!String(it.imageUrl || '').trim()) return n + 'กรุณาอัปโหลดรูปแปลนหรือระบุ URL รูป';
      return null;
    }
  });
})();
