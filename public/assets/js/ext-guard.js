// Control Guardrails: Confirm / PIN Modal + PLC Feedback Timeout Watcher + ตั้งค่า Control PIN
(() => {
  const V2 = window.V2;
  if (!V2) return;

  const fbTimers = new Map();

  function ensureMask() {
    let m = document.getElementById('v2-guard-mask');
    if (!m) {
      m = document.createElement('div');
      m.id = 'v2-guard-mask';
      m.className = 'mask';
      m.style.zIndex = '1200';
      m.innerHTML = '<div class="modal" id="v2-guard-modal" style="max-width:420px"></div>';
      document.body.appendChild(m);
    }
    return m;
  }

  function actionSummary(w, it, action, value) {
    const label = `${w.name || 'การ์ด'} · ${V2.itemName(w, it)}`;
    let actText = String(action || '').toUpperCase();
    if (it.t === 'sw') actText = action === 'on' ? (it.onText || 'ON') : (it.offText || 'OFF');
    else if (it.t === 'btn') actText = it.mode === 'toggle' ? (action === 'on' ? 'เปิด (ON)' : 'ปิด (OFF)') : (it.text || 'กดปุ่ม');
    else if (it.t === 'inp') actText = `ตั้งค่าเป็น ${value}${it.unit ? ' ' + it.unit : ''}`;
    else if (it.t === 'scene') actText = `รัน Scene "${it.text || 'Macro'}" (${action === 'off' ? 'คำสั่งกลับ OFF' : 'คำสั่งหลัก ON'})`;
    return { label, actText };
  }

  function askConfirm(w, it, action, value) {
    return new Promise((resolve) => {
      const m = ensureMask(), box = document.getElementById('v2-guard-modal');
      const { label, actText } = actionSummary(w, it, action, value);
      box.innerHTML = `<h3>🛡 ยืนยันการสั่งงาน</h3>
        <div class="box2" style="padding:12px 14px;margin:10px 0">
          <div class="small muted">อุปกรณ์</div>
          <div style="font-weight:600;font-size:15px;margin-bottom:6px">${V2.esc(label)}</div>
          <div class="small muted">คำสั่งที่จะส่ง</div>
          <div style="font-weight:700;font-size:16px;color:var(--accent,#1E88E5)">${V2.esc(actText)}</div>
        </div>
        <div class="foot"><span></span><span class="inline" style="gap:8px">
          <button type="button" class="btn" id="vg-no">ยกเลิก</button>
          <button type="button" class="btn primary" id="vg-yes">✓ ยืนยันสั่งงาน</button>
        </span></div>`;
      const done = (ok) => { m.classList.remove('show'); document.removeEventListener('keydown', onKey); resolve(ok); };
      const onKey = (e) => { if (e.key === 'Escape') done(false); if (e.key === 'Enter') { e.preventDefault(); done(true); } };
      document.addEventListener('keydown', onKey);
      m.classList.add('show');
      document.getElementById('vg-no').onclick = () => done(false);
      document.getElementById('vg-yes').onclick = () => done(true);
      setTimeout(() => { const b = document.getElementById('vg-yes'); if (b) b.focus(); }, 30);
    });
  }

  function askPinAndPublish(w, it, action, value) {
    return new Promise((resolve, reject) => {
      const m = ensureMask(), box = document.getElementById('v2-guard-modal');
      const { label, actText } = actionSummary(w, it, action, value);
      box.innerHTML = `<h3>🔐 ใส่รหัส PIN ก่อนสั่งงาน</h3>
        <div class="box2" style="padding:10px 14px;margin:8px 0">
          <div style="font-weight:600">${V2.esc(label)}</div>
          <div class="small muted">คำสั่ง: <b style="color:var(--text)">${V2.esc(actText)}</b></div>
        </div>
        <label class="f">รหัส PIN (4–6 หลัก)
          <input id="vg-pin" type="password" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••" style="font-size:20px;letter-spacing:6px;text-align:center">
        </label>
        <div id="vg-err" class="small" style="color:#D64545;min-height:18px;margin-top:4px"></div>
        <div class="foot"><span></span><span class="inline" style="gap:8px">
          <button type="button" class="btn" id="vg-cancel">ยกเลิก</button>
          <button type="button" class="btn primary" id="vg-ok">ยืนยันและส่งคำสั่ง</button>
        </span></div>`;
      const pinEl = document.getElementById('vg-pin');
      const errEl = document.getElementById('vg-err');
      const okBtn = document.getElementById('vg-ok');
      const cancel = () => { m.classList.remove('show'); document.removeEventListener('keydown', onKey); reject(new Error('ยกเลิกการสั่งงาน')); };
      const submit = async () => {
        const pin = String(pinEl.value || '').trim();
        if (!/^\d{4,6}$/.test(pin)) { errEl.textContent = 'กรุณาใส่รหัส PIN ตัวเลข 4–6 หลัก'; pinEl.focus(); return; }
        okBtn.disabled = true; errEl.textContent = '';
        try {
          const r = await V2.api('POST', '/api/publish', { widget: w.id, item: it.id, action, value, pin });
          m.classList.remove('show'); document.removeEventListener('keydown', onKey);
          resolve(r);
        } catch (e) {
          okBtn.disabled = false;
          if (e.data && e.data.needPin) {
            errEl.textContent = e.message;
            pinEl.value = ''; pinEl.focus();
          } else {
            m.classList.remove('show'); document.removeEventListener('keydown', onKey);
            reject(e);
          }
        }
      };
      const onKey = (e) => { if (e.key === 'Escape') cancel(); if (e.key === 'Enter') { e.preventDefault(); submit(); } };
      document.addEventListener('keydown', onKey);
      m.classList.add('show');
      document.getElementById('vg-cancel').onclick = cancel;
      okBtn.onclick = submit;
      setTimeout(() => pinEl.focus(), 30);
    });
  }

  function watchFeedback(w, it, action, value, prevRef) {
    const sec = Math.max(0, Math.round(+it.fbTimeoutSec || 0));
    if (!(sec > 0) || !String(it.stateTopic || '').trim()) return;
    const k = w.id + ':' + it.id;
    if (fbTimers.has(k)) clearTimeout(fbTimers.get(k));
    const timer = setTimeout(() => {
      fbTimers.delete(k);
      if (V2.live[k] !== prevRef) return; // มีค่าอัปเดตกลับมาจาก stateTopic แล้ว
      const label = `${w.name || 'การ์ด'} · ${V2.itemName(w, it)}`;
      V2.toast(`⚠ ส่งคำสั่ง "${label}" แล้ว แต่ PLC ไม่ตอบกลับภายใน ${sec} วินาที`, true);
      const idSuffix = `${w.id}-${it.id}`;
      const waitEl = document.getElementById('ws-' + idSuffix) || document.getElementById('wb-' + idSuffix) || document.getElementById('wi-' + idSuffix);
      if (waitEl) waitEl.textContent = `⚠ PLC ไม่ตอบกลับ (${sec} วิ.)`;
      V2.api('POST', '/api/audit/feedback-timeout', { widget: w.id, item: it.id, action, value, timeoutSec: sec }).catch(() => {});
    }, sec * 1000);
    fbTimers.set(k, timer);
  }

  // ดักคำสั่งจาก app.js
  V2.guardCommand = async function guardCommand(w, it, action, value) {
    const mode = it.confirmMode || 'none';
    const isMomRelease = it.t === 'btn' && it.mode === 'momentary' && action === 'release';
    const prevRef = V2.live[w.id + ':' + it.id];
    let res;
    if (!isMomRelease && mode === 'confirm') {
      const ok = await askConfirm(w, it, action, value);
      if (!ok) throw new Error('ยกเลิกการสั่งงาน');
      res = await V2.api('POST', '/api/publish', { widget: w.id, item: it.id, action, value });
    } else if (!isMomRelease && mode === 'pin') {
      res = await askPinAndPublish(w, it, action, value);
    } else {
      res = await V2.api('POST', '/api/publish', { widget: w.id, item: it.id, action, value });
    }
    if (!isMomRelease) watchFeedback(w, it, action, value, prevRef);
    return res;
  };

  // ---------- ตั้งค่า Control PIN ในหน้า "ตั้งค่า" (Admin) ----------
  async function mountSettingsPin() {
    if (!V2.isAdmin()) return;
    const host = document.querySelector('#pg .setwrap > .stack');
    if (!host || document.getElementById('v2-pin-acc')) return;
    const acc = document.createElement('details');
    acc.id = 'v2-pin-acc';
    acc.className = 'card acc';
    acc.dataset.acc = 'pin';
    acc.innerHTML = `<summary><div><h2>รหัส PIN สั่งงานอุปกรณ์ (Control PIN)</h2><div class="small muted acc-sub">ป้องกันการกดสั่งงาน PLC ผิดพลาด · เก็บแบบเข้ารหัส Hash</div></div><span class="acc-arrow" aria-hidden="true"></span></summary>
      <div class="acc-body stack" id="v2-pin-body"><div class="small muted">กำลังโหลด …</div></div>`;
    const health = document.getElementById('v2-health-acc');
    if (health) host.insertBefore(acc, health); else host.appendChild(acc);
    loadSettingsPin();
  }

  async function loadSettingsPin() {
    const body = document.getElementById('v2-pin-body');
    if (!body) return;
    try {
      const st = await V2.api('GET', '/api/pin/status');
      const sites = V2.cfg.sites || [];
      body.innerHTML = `<div class="small muted">ใช้เมื่อรายการในการ์ดตั้ง "ความปลอดภัยก่อนสั่งงาน" เป็น <b>ต้องใส่รหัส PIN</b> · ลำดับการตรวจ: PIN ส่วนตัวของผู้ใช้ → PIN ประจำโรง → PIN กลางของระบบ</div>
        <div class="bkbox stack" style="gap:10px">
          <div class="inline" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
            <b>PIN กลางของระบบ (ใช้ได้ทุกโรง)</b>
            ${st.hasGlobalPin ? '<span class="pill ok">ตั้งไว้แล้ว ✓</span>' : '<span class="pill off">ยังไม่ตั้ง</span>'}
          </div>
          <div class="inline" style="gap:8px;flex-wrap:wrap">
            <input class="input" id="sp-pin-global" type="password" inputmode="numeric" maxlength="6" placeholder="ใส่ PIN 4–6 หลัก" style="max-width:200px">
            <button type="button" class="btn s primary" data-pinsave="global">บันทึก PIN กลาง</button>
            ${st.hasGlobalPin ? '<button type="button" class="btn s danger" data-pinclr="global">ลบ PIN กลาง</button>' : ''}
          </div>
        </div>
        ${sites.length ? `<div class="table-wrap"><table class="t">
          <tr><th>โรง</th><th>สถานะ PIN ประจำโรง</th><th>ตั้ง / เปลี่ยน PIN (4–6 หลัก)</th></tr>
          ${sites.map((s) => `<tr>
            <td><b>🏭 ${V2.esc(s.name)}</b></td>
            <td>${st.sitePins[s.id] ? '<span class="pill ok">ตั้งไว้แล้ว ✓</span>' : '<span class="pill off">ใช้ PIN กลาง</span>'}</td>
            <td><div class="inline" style="gap:6px;flex-wrap:wrap">
              <input class="input" id="sp-pin-${V2.esc(s.id)}" type="password" inputmode="numeric" maxlength="6" placeholder="4–6 หลัก" style="width:130px;padding:6px 8px">
              <button type="button" class="btn s primary" data-pinsave="${V2.esc(s.id)}">บันทึก</button>
              ${st.sitePins[s.id] ? `<button type="button" class="btn s danger" data-pinclr="${V2.esc(s.id)}">ลบ</button>` : ''}
            </div></td>
          </tr>`).join('')}
        </table></div>` : ''}`;

      body.querySelectorAll('[data-pinsave]').forEach((b) => {
        b.onclick = async () => {
          const sc = b.dataset.pinsave;
          const inp = document.getElementById('sp-pin-' + sc);
          const pin = String(inp ? inp.value : '').trim();
          if (!/^\d{4,6}$/.test(pin)) return V2.toast('รหัส PIN ต้องเป็นตัวเลข 4–6 หลัก', true);
          try { await V2.api('POST', '/api/settings/pin', { scope: sc, pin }); V2.toast('บันทึกรหัส PIN แล้ว'); loadSettingsPin(); } catch (e) { V2.toast(e.message, true); }
        };
      });
      body.querySelectorAll('[data-pinclr]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('ลบรหัส PIN นี้?')) return;
          try { await V2.api('POST', '/api/settings/pin', { scope: b.dataset.pinclr, clear: true }); V2.toast('ลบรหัส PIN แล้ว'); loadSettingsPin(); } catch (e) { V2.toast(e.message, true); }
        };
      });
    } catch (e) {
      body.innerHTML = `<div class="small muted">⚠ ${V2.esc(e.message)}</div>`;
    }
  }

  // ---------- ตั้งรหัส PIN ส่วนตัวในหน้าต่าง "เปลี่ยนรหัสผ่านของฉัน" ----------
  async function mountUserPin(ev) {
    const modal = (ev.detail && ev.detail.modal) || document.getElementById('modal');
    if (!modal || modal.querySelector('#v2-my-pin') || V2.ME().guest) return;
    const sec = document.createElement('div');
    sec.id = 'v2-my-pin';
    sec.style.cssText = 'margin-top:16px;padding-top:14px;border-top:1px solid rgba(120,130,170,.2)';
    sec.innerHTML = `<div class="inline" style="justify-content:space-between;margin-bottom:8px">
        <h4 style="margin:0">🔐 รหัส PIN สั่งงานของฉัน (4–6 หลัก)</h4>
        <span id="mp-stat" class="pill off">กำลังโหลด…</span>
      </div>
      <div class="small muted" style="margin-bottom:8px">ใช้ยืนยันตอนสั่งงานปุ่ม/ค่าตั้งที่ล็อก PIN (ต้องกรอก "รหัสผ่านเดิม" ด้านบนเพื่อยืนยันตัวตน)</div>
      <div class="inline" style="gap:8px;flex-wrap:wrap">
        <input id="mp-val" class="input" type="password" inputmode="numeric" maxlength="6" placeholder="PIN 4–6 หลัก" style="width:150px">
        <button type="button" class="btn s primary" id="mp-save">บันทึก PIN</button>
        <button type="button" class="btn s danger hide" id="mp-clr">ลบ PIN</button>
      </div>`;
    modal.appendChild(sec);
    const refresh = async () => {
      try {
        const st = await V2.api('GET', '/api/pin/status');
        const pill = document.getElementById('mp-stat'), clr = document.getElementById('mp-clr');
        if (pill) { pill.className = st.hasUserPin ? 'pill ok' : 'pill off'; pill.textContent = st.hasUserPin ? 'ตั้งไว้แล้ว ✓' : 'ยังไม่ตั้ง'; }
        if (clr) clr.classList.toggle('hide', !st.hasUserPin);
      } catch {}
    };
    refresh();
    document.getElementById('mp-save').onclick = async () => {
      const cur = (document.getElementById('pw0') || {}).value || '';
      const pin = (document.getElementById('mp-val') || {}).value.trim();
      if (!cur) return V2.toast('กรุณาใส่รหัสผ่านเดิมในช่องด้านบนก่อน', true);
      if (!/^\d{4,6}$/.test(pin)) return V2.toast('รหัส PIN ต้องเป็นตัวเลข 4–6 หลัก', true);
      try { await V2.api('POST', '/api/me/pin', { current: cur, pin }); document.getElementById('mp-val').value = ''; V2.toast('บันทึก PIN สั่งงานส่วนตัวแล้ว'); refresh(); } catch (e) { V2.toast(e.message, true); }
    };
    document.getElementById('mp-clr').onclick = async () => {
      const cur = (document.getElementById('pw0') || {}).value || '';
      if (!cur) return V2.toast('กรุณาใส่รหัสผ่านเดิมในช่องด้านบนก่อน', true);
      try { await V2.api('POST', '/api/me/pin', { current: cur, clear: true }); V2.toast('ลบ PIN ส่วนตัวแล้ว'); refresh(); } catch (e) { V2.toast(e.message, true); }
    };
  }

  window.addEventListener('v2:settings-rendered', mountSettingsPin);
  window.addEventListener('v2:password-modal', mountUserPin);
})();
