// White-label Branding (อัปโหลดโลโก้บริษัท) + PWA Install Button ในหน้า "ตั้งค่า" (Phase 4.3)
(() => {
  const V2 = window.V2;
  if (!V2) return;

  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    const btn = document.getElementById('br-pwa-btn');
    if (btn) btn.style.display = '';
  });

  const DEFAULT_LOGO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12a7 7 0 0 1 14 0M8.5 12a3.5 3.5 0 0 1 7 0"/><path d="M12 13v8"/></svg>';

  function applyBrandLogo(logoUrl) {
    const logoBox = document.querySelector('.brand .logo');
    if (!logoBox) return;
    const resetDefault = () => {
      logoBox.style.padding = '';
      logoBox.style.background = '';
      logoBox.innerHTML = DEFAULT_LOGO_SVG;
    };
    if (logoUrl) {
      const img = document.createElement('img');
      img.src = logoUrl;
      img.alt = 'Logo';
      img.style.cssText = 'width:100%;height:100%;object-fit:contain;border-radius:6px';
      img.onerror = resetDefault;
      logoBox.innerHTML = '';
      logoBox.appendChild(img);
      logoBox.style.padding = '2px';
      logoBox.style.background = '#fff';
    } else {
      resetDefault();
    }
  }

  window.addEventListener('v2:brand-update', (e) => {
    applyBrandLogo(e.detail && e.detail.logoUrl);
  });

  window.addEventListener('v2:settings-rendered', async (e) => {
    const stack = e.detail && e.detail.stack;
    if (!stack || !V2.isAdmin() || document.getElementById('v2-brand-acc')) return;

    let st = {};
    try { st = await V2.api('GET', '/api/settings'); } catch {}
    const logoUrl = st.logoUrl || '';
    const openList = (e.detail.accOpen && e.detail.accOpen()) || [];

    const det = document.createElement('details');
    det.id = 'v2-brand-acc';
    det.className = 'card acc';
    det.dataset.acc = 'branding';
    if (openList.includes('branding')) det.open = true;

    const drawBody = (curUrl) => {
      const body = det.querySelector('#v2-brand-body');
      if (!body) return;
      body.innerHTML = `
        <div class="small muted">อัปโหลดโลโก้บริษัทเพื่อแสดงแทนไอคอนเริ่มต้นทั้งในหน้า <b>เข้าสู่ระบบ (Login)</b> และแถบด้านข้างของ <b>Dashboard</b> (รองรับ PNG, JPG, WebP, SVG · สูงสุด 2 MB)</div>
        <div class="bkbox inline" style="gap:16px;flex-wrap:wrap;align-items:center">
          <div id="br-logo-preview" style="width:68px;height:68px;border-radius:14px;background:#fff;border:1px solid var(--border);display:flex;align-items:center;justify-content:center;padding:6px;flex-shrink:0">
            ${curUrl
              ? `<img src="${V2.esc(curUrl)}" alt="Company Logo" style="max-width:100%;max-height:100%;object-fit:contain">`
              : '<span class="small muted">ค่าเริ่มต้น</span>'}
          </div>
          <div class="stack" style="gap:8px;flex:1;min-width:220px">
            <input type="file" id="br-logo-file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="input" style="padding:7px">
            <div class="inline" style="gap:8px;flex-wrap:wrap">
              <button type="button" class="btn s primary" id="br-logo-up">⬆ อัปโหลดโลโก้</button>
              ${curUrl ? '<button type="button" class="btn s danger" id="br-logo-del">🗑 ลบโลโก้ (กลับค่าเริ่มต้น)</button>' : ''}
            </div>
          </div>
        </div>
        <div class="bkbox inline" style="justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
          <div>
            <b>📱 แอปมือถือ (PWA · Add to Home Screen)</b>
            <div class="small muted">รองรับการติดตั้งบน iOS Safari (แชร์ → เพิ่มไปยังหน้าจอโฮม) และ Android Chrome</div>
          </div>
          <button type="button" class="btn s primary" id="br-pwa-btn" style="${deferredInstall ? '' : 'display:none'}">📲 ติดตั้งแอปบนเครื่องนี้</button>
        </div>`;

      const prevImg = body.querySelector('#br-logo-preview img');
      if (prevImg) prevImg.onerror = () => { prevImg.parentElement.innerHTML = '<span class="small muted">ไม่พบรูป</span>'; };

      const upBtn = body.querySelector('#br-logo-up');
      if (upBtn) upBtn.onclick = () => {
        const inp = body.querySelector('#br-logo-file');
        const f = inp && inp.files && inp.files[0];
        if (!f) return V2.toast('กรุณาเลือกไฟล์รูปโลโก้ก่อน', true);
        if (f.size > 2 * 1024 * 1024) return V2.toast('ไฟล์โลโก้ต้องไม่เกิน 2 MB', true);
        upBtn.disabled = true; upBtn.textContent = 'กำลังอัปโหลด …';
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const r = await V2.api('POST', '/api/settings/logo', { dataUrl: reader.result });
            applyBrandLogo(r.logoUrl);
            drawBody(r.logoUrl);
            V2.toast('อัปโหลดโลโก้บริษัทเรียบร้อยแล้ว');
          } catch (err) {
            V2.toast(err.message, true);
            upBtn.disabled = false; upBtn.textContent = '⬆ อัปโหลดโลโก้';
          }
        };
        reader.readAsDataURL(f);
      };

      const delBtn = body.querySelector('#br-logo-del');
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm('ลบโลโก้บริษัทและกลับไปใช้ไอคอนเริ่มต้น?')) return;
        try {
          await V2.api('DELETE', '/api/settings/logo');
          applyBrandLogo('');
          drawBody('');
          V2.toast('ลบโลโก้แล้ว');
        } catch (err) { V2.toast(err.message, true); }
      };

      const pwaBtn = body.querySelector('#br-pwa-btn');
      if (pwaBtn) pwaBtn.onclick = async () => {
        if (!deferredInstall) return;
        deferredInstall.prompt();
        await deferredInstall.userChoice.catch(() => {});
        deferredInstall = null;
        pwaBtn.style.display = 'none';
      };
    };

    det.innerHTML = `<summary><div><h2>โลโก้บริษัท &amp; PWA (White-label Branding)</h2><div class="small muted acc-sub">อัปโหลดโลโก้ลูกค้า · ติดตั้งเป็นแอปบนมือถือ (Add to Home Screen)</div></div><span class="acc-arrow" aria-hidden="true"></span></summary><div class="acc-body stack" id="v2-brand-body"></div>`;
    det.addEventListener('toggle', () => {
      try {
        localStorage.setItem('v2-set-open', JSON.stringify([...document.querySelectorAll('details.acc')].filter((x) => x.open).map((x) => x.dataset.acc)));
      } catch {}
    });

    // แทรกถัดจากหมวด "ทั่วไป"
    const genAcc = stack.querySelector('details[data-acc="general"]');
    if (genAcc && genAcc.nextSibling) stack.insertBefore(det, genAcc.nextSibling);
    else stack.appendChild(det);

    drawBody(logoUrl);
  });
})();
