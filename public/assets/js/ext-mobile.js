// Mobile Responsive Navigation Drawer + Bottom Tab Bar (แยกโมดูลจาก app.js)
(() => {
  const sidebar = document.getElementById('sidebar');
  const menuBtn = document.getElementById('menu-btn');
  const nav = document.getElementById('main-nav') || (sidebar && sidebar.querySelector('.nav'));
  if (!sidebar || !menuBtn || !nav) return;

  // Backdrop สำหรับปิด Drawer เมื่อแตะพื้นที่ว่าง
  const backdrop = document.createElement('div');
  backdrop.id = 'mob-backdrop';
  backdrop.className = 'mob-backdrop';
  document.body.appendChild(backdrop);

  function setDrawer(open) {
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('show', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('mob-nav-open', open);
  }

  menuBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDrawer(!sidebar.classList.contains('open'));
  });
  backdrop.addEventListener('click', () => setDrawer(false));

  // ปิด Drawer อัตโนมัติเมื่อเลือกเมนูใดๆ หรือกด Esc
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a[data-view], #nav-logout')) setDrawer(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('open')) setDrawer(false);
  });

  // แถบเมนูด้านล่างสำหรับมือถือ (Quick Bottom Nav) — สลับหน้าหลักได้ในแตะเดียว + ปุ่ม "เมนู" เปิดรายการทั้งหมด
  const bnav = document.createElement('nav');
  bnav.id = 'mob-bnav';
  bnav.className = 'mob-bnav';
  bnav.setAttribute('aria-label', 'เมนูหลักมือถือ');
  bnav.innerHTML = `
    <button type="button" class="mb-item" data-mbview="site">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
      <span>Dashboard</span>
    </button>
    <button type="button" class="mb-item" data-mbview="alarm">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
      <span>แจ้งเตือน</span>
      <i class="mb-badge" id="mb-al-badge" style="display:none"></i>
    </button>
    <button type="button" class="mb-item adm-users" data-mbview="scene">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
      <span>Scene</span>
    </button>
    <button type="button" class="mb-item adm" data-mbview="settings">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>
      <span>ตั้งค่า</span>
    </button>
    <button type="button" class="mb-item" id="mb-more">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      <span>เมนูทั้งหมด</span>
    </button>`;
  document.body.appendChild(bnav);

  function syncBottomNav() {
    const u = window.V2 && typeof window.V2.ME === 'function' ? window.V2.ME() : null;
    const activeLink = nav.querySelector('a[data-view].active');
    const curView = activeLink ? activeLink.dataset.view : 'site';
    const isAdmin = u && u.role === 'admin';
    const canUsers = u && ['admin', 'site_admin'].includes(u.role);
    const isGuest = !!(u && u.guest);

    const alBtn = bnav.querySelector('[data-mbview="alarm"]');
    if (alBtn) alBtn.classList.toggle('hide', isGuest);
    const scBtn = bnav.querySelector('[data-mbview="scene"]');
    if (scBtn) scBtn.classList.toggle('hide', !canUsers);
    const stBtn = bnav.querySelector('[data-mbview="settings"]');
    if (stBtn) stBtn.classList.toggle('hide', !isAdmin);

    const directViews = new Set(['site', 'alarm', 'scene', 'settings']);
    bnav.querySelectorAll('[data-mbview]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mbview === curView);
    });
    const moreBtn = document.getElementById('mb-more');
    if (moreBtn) moreBtn.classList.toggle('active', !directViews.has(curView));

    // ซิงก์ตัวเลข badge แจ้งเตือนจากเมนูซ้าย (ถ้ามี)
    const navBadge = nav.querySelector('a[data-view="alarm"] .badge');
    const mbBadge = document.getElementById('mb-al-badge');
    if (mbBadge) {
      const txt = navBadge ? navBadge.textContent.trim() : '';
      mbBadge.textContent = txt;
      mbBadge.style.display = txt && txt !== '0' ? '' : 'none';
    }
  }

  bnav.addEventListener('click', (e) => {
    const more = e.target.closest('#mb-more');
    if (more) {
      setDrawer(!sidebar.classList.contains('open'));
      return;
    }
    const btn = e.target.closest('[data-mbview]');
    if (!btn) return;
    setDrawer(false);
    const target = nav.querySelector(`a[data-view="${btn.dataset.mbview}"]`);
    if (target) target.click();
    setTimeout(syncBottomNav, 40);
  });

  // ซิงก์สถานะเมื่อเปลี่ยนหน้าหรือโหลด state ใหม่
  const obs = new MutationObserver(syncBottomNav);
  obs.observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  window.addEventListener('v2:state-loaded', () => setTimeout(syncBottomNav, 50));
  window.addEventListener('v2:view-change', () => setTimeout(syncBottomNav, 30));
  setTimeout(syncBottomNav, 400);
})();
