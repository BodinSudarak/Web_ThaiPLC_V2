# ThaiPLC IoT V2 — Development Roadmap & Architecture Guide

> เอกสารแผนการพัฒนาและแนวทางการเขียนโค้ดสำหรับ `D:\Web_ThaiPLC_V2`
> ออกแบบเพื่อให้ทำงานทีละ Phase ในแชทใหม่ได้อย่างแม่นยำและประหยัด Token สูงสุด

---

## กฎการพัฒนา (ต้องทำตามทุก Phase)

1. **ห้ามจับยัดโค้ดจำนวนมากเพิ่มใน `public/assets/js/app.js`** (ไฟล์เดิมมี ~2,230 บรรทัด / 286 KB)
   - ฟีเจอร์ฝั่ง Frontend ใหม่ให้แยกเป็นไฟล์ย่อย เช่น `public/assets/js/ext-health.js`, `ext-audit.js`, `ext-explorer.js`, `ext-widgets.js`, `ext-floorplan.js` แล้วโหลดผ่าน `<script>` ใน `public/index.html`
   - แก้ไข `app.js` เท่าที่จำเป็น (เช่น จุดเชื่อม hook/event เล็กๆ เท่านั้น)
2. **แยกโมดูลฝั่ง Backend ใน `src/`** แทนการขยาย `server.js` ให้ยาวเกินไป
   - ใช้โมดูลแยก เช่น `src/backup.js`, `src/audit.js`, `src/reports.js`, `src/calc.js` และต่อ route ใน `server.js` แบบกระชับ
3. **รักษา Compatibility เดิม 100%**
   - คง Stack เดิม: Node.js `>=22.13` (`node:sqlite` WAL mode), Express 4, MQTT.js 5, ไม่มี build step ฝั่ง Frontend
   - ทุกตารางใหม่ใช้ `CREATE TABLE IF NOT EXISTS` และ migration แบบปลอดภัย (ไม่ทำลายข้อมูลใน `data/thaiplc-v2.db`)
   - ทุก API ตรวจ RBAC (`admin`, `site_admin`, `operator`, `viewer`, `guest`) และ escape HTML ป้องกัน XSS ทุกจุด
4. **หลังจบแต่ละ Phase**
   - ทดสอบสตาร์ท `node --no-warnings server.js` และเช็ก syntax ทุกไฟล์ด้วย `node --check`
   - อัปเดตเครื่องหมาย `[x]` ในไฟล์นี้ และสรุปไฟล์ที่เพิ่ม/แก้สั้นๆ เพื่อให้แชทถัดไปต่อได้ทันที

---

## สรุปโครงสร้างเดิมของโปรเจกต์ (เพื่อไม่ต้องอ่านโค้ดซ้ำ)

- `server.js` — Express API, HMAC session cookie, RBAC, `/api/stream` (SSE), `/api/last`, `/api/publish`, `/api/scenes`, `/api/alarms`, `/api/logs`, `/api/telegram`, `/api/backup`
- `src/db.js` — SQLite (`data/thaiplc-v2.db`, WAL mode): `settings`, `users`, `brokers`, `sites`, `groups_`, `widgets`, `last_msgs`, `logs`
- `src/mqttman.js` — Multi-broker MQTT client manager (`subsOfWidget`, `itemBroker`, `publish`, `test`)
- `src/vals.js` — `pick`, `scl`, `itemSrc`, `logValue`, `chartLines`, `allItems`
- `src/logger.js` — DataLogger (ตามรอบเวลา + เมื่อค่าเปลี่ยน `chg`, auto-purge ตาม `logDays`)
- `src/alarms.js` — AlarmEngine (`alarm_rules`, `alarm_events`, `hilo`+deadband/`eq`/`offline`, delay, escalation, repeat, quiet hours, Telegram ACK)
- `src/scenes.js` — SceneEngine (`scenes`, `scene_log`, เงื่อนไข `val`/`time`/`range`/`offline`, `offMode: 'cond'`, warmup 15s, cooldown)
- `src/telegram.js` — Telegram Bot API + `getUpdates` long polling + callback `ack:<id>`
- `public/index.html`, `public/login.html`, `public/assets/js/app.js`, `public/assets/css/v2.css`

---

## Phase 1: เสถียรภาพ ประสิทธิภาพ และการดูแลระบบ (Foundation & Reliability) — ✅ เสร็จสิ้น

- [x] **1.1 Cache + Timezone ใน `src/scenes.js`**
  - Cache รายการ scenes และ lookup widget/group/site/broker ใน memory (`scenes.refresh()` ถูกเรียกใน `changed()` ของ `server.js` แทนการ query SQLite ทุกๆ 1 วินาที)
  - แก้การอ่านเวลาใน `cond()` / `active()` ให้ใช้ Timezone `Asia/Bangkok` (`bkkTime()`) แทน local timezone ของ OS
- [x] **1.2 Cache User Map ใน SSE Broadcast (`server.js`)**
  - ใช้ `getCachedUser()` + `clearUserCache()` ใน `mq.on('msg')` (รองรับ guest SSE ด้วย)
  - ปรับ `src/alarms.js` และ `/api/alarms/rules` ใน `server.js` ให้ใช้ `allItems(w)` สอดคล้องกับ `vals.js` และ `scenes.js`
- [x] **1.3 รองรับ `qos` (0/1) และ `retain` (true/false) ใน `src/mqttman.js` & `execItem`**
  - รองรับ `qos` และ `retain` ใน `mq.publish()`, `execItem()`, Scene `mqtt` action และเพิ่มตัวเลือกในฟอร์มการ์ด/Scene (`public/assets/js/app.js`)
- [x] **1.4 Auto Backup SQLite ปลอดภัย (`src/backup.js`)**
  - สร้าง `src/backup.js` ใช้ `VACUUM INTO` เก็บไฟล์ใน `data/backups/thaiplc-v2_YYYY-MM-DD_HHmmss.db` พร้อมตั้งเวลารายวัน (เวลาไทย), auto-purge ตาม `keepDays` และป้องกัน path traversal
  - API (admin): `GET /api/system/backups`, `POST /api/system/backups/config`, `POST /api/system/backups/run`, `GET /api/system/backups/:file`, `DELETE /api/system/backups/:file`
- [x] **1.5 System Health Endpoint & UI (`GET /healthz`, `GET /api/system/health`, `public/assets/js/ext-health.js`)**
  - เพิ่ม `GET /healthz` (public) และ `GET /api/system/health` (admin) พร้อม rolling 60s MQTT message rate (`mq.stats()`)
  - สร้าง `public/assets/js/ext-health.js` โหลดใน `public/index.html` เชื่อมผ่าน `window.V2` และ event `v2:settings-rendered` แสดงในหน้า "ตั้งค่า"

> **หมายเหตุ Phase 1 (สำหรับแชทถัดไป):**
> - ไฟล์ที่เพิ่มใหม่: `src/backup.js`, `public/assets/js/ext-health.js`
> - ไฟล์ที่แก้ไข: `src/scenes.js`, `src/alarms.js`, `src/mqttman.js`, `server.js`, `public/assets/js/app.js`, `public/index.html`
> - Hook ที่พร้อมให้โมดูล `ext-*.js` ใน Phase 2–4 ใช้ต่อได้ทันที: `window.V2 = { api, esc, toast, fdt, ago, ME, isAdmin }` และ event `v2:settings-rendered`
> - `server.js` รองรับ `process.env.DB_FILE` สำหรับรันทดสอบแยกฐานข้อมูลได้โดยไม่กระทบไฟล์จริง

**เกณฑ์ผ่าน Phase 1:**
- `node --check` ผ่านทุกไฟล์, `server.js` รันปกติ
- `/healthz` และ `/api/system/health` คืนข้อมูลถูกต้อง
- สั่ง Manual Backup แล้วเกิดไฟล์ `.db` ที่เปิดอ่านได้จริงใน `data/backups/`
- Scene ทำงานตรงเวลา `Asia/Bangkok` โดยไม่ query SQLite ซ้ำทุกวินาที

---

## Phase 2: ความปลอดภัยหน้างาน & การตรวจสอบย้อนหลัง (Industrial Safety & Audit) — ✅ เสร็จสิ้น

- [x] **2.1 Audit Log ถาวร (`src/audit.js`, `public/assets/js/ext-audit.js`)**
  - ตาราง `audit_log (id, ts, actor_id, actor_name, ip, site, category, action, target, detail, ok)` + index `(ts)`, `(site, ts)` พร้อม auto-purge ตาม `logDays`
  - บันทึกอัตโนมัติสำหรับ Login สำเร็จ/ล้มเหลว, เปลี่ยนรหัสผ่าน/PIN, สั่งงานอุปกรณ์ (`execItem` ทั้งจากคนและจาก Scene พร้อมค่าเดิม→ค่าใหม่ + `pin_fail` + `feedback_timeout`), แก้ไข/ลบ โรง กลุ่ม การ์ด ผู้ใช้ Broker Alarm Rule/Mute Scene Settings Telegram และ Backup
  - API: `GET /api/audit`, `GET /api/audit/export` (CSV UTF-8 BOM), `POST /api/audit/feedback-timeout`
  - หน้า UI "ประวัติการใช้งาน (Audit Log)" สำหรับ `admin` และ `site_admin` (กรองตามสิทธิ์โรง) ผ่านระบบ `V2.registerView('audit', ...)`
- [x] **2.2 Control Guardrails (ความปลอดภัยตอนสั่งงาน PLC)**
  - ตั้งค่าต่อรายการ (`sw`, `btn`, `inp`): `confirmMode` (`'none'` | `'confirm'` | `'pin'`) และ `fbTimeoutSec` (ตรวจ `stateTopic` ตอบกลับภายใน X วินาที แจ้งเตือนบนจอ + บันทึก `feedback_timeout` ลง `audit_log`)
  - ตรวจ PIN ฝั่ง Server ใน `/api/publish` (เก็บแบบ `scrypt` hash ใน `settings` `controlPins` / `sitePins`, Rate limit 5 ครั้ง/นาที, ปฏิเสธ 403 พร้อม `needPin: true`, ยกเว้นจังหวะปล่อยปุ่ม `momentary` เพื่อความปลอดภัย)
  - API & UI ตั้งรหัส PIN กลาง/รายโรงในหน้าตั้งค่า (`GET /api/pin/status`, `POST /api/settings/pin`) และ PIN ส่วนตัวในหน้าต่างบัญชีของฉัน (`POST /api/me/pin`)
- [x] **2.3 Alarm Maintenance / Snooze Mode**
  - ตาราง `alarm_mutes` ใน `src/alarms.js` รองรับพักแจ้งเตือนชั่วคราวตาม **ทั้งโรง (`site`)** หรือ **รายกฎ (`rule`)** พร้อมระยะเวลา (30 นาที / 1 ชม. / 2 ชม. / 4 ชม. / กำหนดเอง) และหมายเหตุผู้สั่งพัก
  - ระหว่างพัก: งดส่ง Telegram (ทั้งเปิดใหม่/แจ้งซ้ำ/ค้างนาน/กลับปกติ) และงดเสียงเตือนบนเบราว์เซอร์ พร้อมป้าย "🛠 โหมดซ่อมบำรุง · เหลืออีก XX นาที" และคืนสถานะอัตโนมัติเมื่อครบเวลา (`cleanupMutes()`)
  - API: `GET/POST/DELETE /api/alarms/mutes` + UI ใน `public/assets/js/ext-mutes.js`

> **หมายเหตุ Phase 2 (สำหรับแชทถัดไป):**
> - ไฟล์ที่เพิ่มใหม่: `src/audit.js`, `public/assets/js/ext-audit.js`, `public/assets/js/ext-guard.js`, `public/assets/js/ext-mutes.js`
> - ไฟล์ที่แก้ไข: `src/alarms.js`, `server.js`, `public/assets/js/app.js`, `public/index.html`
> - Hook ใหม่บน `window.V2` ที่พร้อมให้ Phase 3–4 ใช้ต่อได้ทันที: `V2.registerView(name, { title, roles, render })`, `V2.guardCommand`, `V2.cfg`, `V2.live`, `V2.canEdit`, `V2.canCtl`, `V2.siteOfW`, `V2.itemName`, `V2.durTxt`, `V2.loadAlarms`, `V2.renderAlarm`, `V2.closeModal` และ events `v2:alarms-rendered`, `v2:password-modal`

**เกณฑ์ผ่าน Phase 2:**
- สั่งงาน/แก้การตั้งค่าแล้วขึ้นในหน้า Audit Log และ Export CSV เปิดภาษาไทยใน Excel ได้
- ปุ่มที่ตั้ง Confirm/PIN ต้องยืนยันก่อนถึงจะยิง MQTT, ใส่ PIN ผิดถูกปฏิเสธจาก Server (403)
- กด Maintenance Mode แล้ว Telegram ไม่เด้ง และหมดเวลาแล้วกลับมาแจ้งเตือนเอง

---

## Phase 3: MQTT Explorer, Telegram 2 ทาง, รายงานอัตโนมัติ และ Manual Scene — ✅ เสร็จสิ้น

- [x] **3.1 MQTT Topic Explorer / Live Sniffer (`src/explorer.js`, `public/assets/js/ext-explorer.js`)**
  - เฉพาะ `admin`: เปิด session Subscribe `#` (หรือ prefix เช่น `factory/#`) บน Broker ที่เลือกแบบชั่วคราวผ่าน connection แยก (จำกัดเวลา 3/5/10 นาที สูงสุด 600 วินาที, จำกัด 500 topics, สูงสุด 3 sessions พร้อมกัน ป้องกัน RAM เต็ม และหยุดอัตโนมัติเมื่อออกจากหน้าหรือปิดแท็บ)
  - แสดงรายการ Topic สดผ่าน SSE (`/api/explorer/stream/:id`), เวลารับล่าสุด, อัตราความถี่ (ข้อความ/นาที), นับจำนวน, และตัวแตก JSON Key (`flattenJson` แบบ dot-path รองรับ nested object/array)
  - ปุ่ม **"นำไปใช้ในการ์ด"** (คัดลอก Topic/Key หรือเปิดฟอร์มสร้าง/เพิ่มรายการในการ์ดพร้อมกรอก Broker + Topic + Format + Key อัตโนมัติผ่าน `V2.openCardWithItem`)
- [x] **3.2 Telegram Bot 2 ทาง (`src/telegram.js` + `src/tg-commands.js`)**
  - รองรับคำสั่งแชทจาก `chat_id` ที่ลงทะเบียนเป็นผู้รับไว้แล้วและเปิดใช้งานเท่านั้น (เช็กสิทธิ์โรง `sites` ของผู้รับ, รองรับรูปแบบ `/cmd@BotName`):
    - `/help` — แสดงรายการคำสั่ง
    - `/status [ชื่อโรง/การ์ด]` — สรุปค่าปัจจุบันของโรง การ์ด และ Virtual Tags ที่ระบุ
    - `/alarms` — แสดง Alarm ที่ค้างอยู่ทั้งหมด (พร้อมระดับ, ระยะเวลา, สถานะ ACK และโหมดซ่อมบำรุง)
    - `/sites` — รายชื่อโรง จำนวนการ์ด และสถานะการเชื่อมต่อ Broker
- [x] **3.3 Scheduled Summary Report ส่งเข้า Telegram (`src/reports.js`, `public/assets/js/ext-reports.js`)**
  - ตาราง `report_schedules` ตั้งเวลาส่งสรุปรายวัน/รายสัปดาห์ (เวลา HH:MM ตาม `Asia/Bangkok`, เลือกวันในสัปดาห์, เลือกโรง, เลือกรายการที่ต้องการสรุป, เลือกช่วงย้อนหลัง)
  - คำนวณสรุปจาก `logs` + `alarm_events` ในช่วงย้อนหลัง (Min / Max / Avg / Latest / Delta และจำนวน Alarm) แล้วส่งเข้า Telegram อัตโนมัติ พร้อมปุ่ม **"👁 ตัวอย่าง"** และ **"📤 ทดสอบส่งทันที"**
  - API (`admin` / `site_admin`): `GET/POST /api/reports`, `DELETE /api/reports/:id`, `POST /api/reports/:id/preview`, `POST /api/reports/:id/send`
- [x] **3.4 ปุ่ม Manual Scene / Macro บนหน้า Dashboard**
  - เพิ่ม item type ใหม่ `'scene'` (`ปุ่ม Scene / Macro`) ใน `public/assets/js/ext-widgets.js` และรองรับ `manualOnly` ใน Scene เพื่อให้ `operator` ขึ้นไปกดรันชุดคำสั่งจากหน้า Dashboard ได้โดยตรง (รองรับ Confirm / PIN จาก Phase 2 ผ่าน `POST /api/publish` และบันทึก `scene_manual` ใน Audit Log + Scene Log)

> **หมายเหตุ Phase 3:**
> - ไฟล์ที่เพิ่มใหม่: `src/explorer.js`, `src/tg-commands.js`, `src/reports.js`, `public/assets/js/ext-explorer.js`, `public/assets/js/ext-reports.js`
> - ไฟล์ที่แก้ไข: `src/telegram.js`, `src/scenes.js`, `server.js`, `public/assets/js/app.js`, `public/assets/js/ext-guard.js`, `public/assets/js/ext-audit.js`, `public/index.html`

**เกณฑ์ผ่าน Phase 3:**
- เปิด MQTT Explorer เห็น Topic สดและ JSON key จาก Broker จริงได้ และปิดการ subscribe `#` อัตโนมัติเมื่อออกหรือครบเวลา
- พิมพ์ `/alarms` และ `/status` ใน Telegram ที่ลงทะเบียนไว้แล้วบอทตอบกลับถูกต้อง
- ทดสอบส่ง Scheduled Report เข้า Telegram ได้ และกดปุ่ม Manual Scene บน Dashboard รันลำดับคำสั่งได้จริง

---

## Phase 4: SCADA ครบเครื่อง & Branding (Virtual Tags, Widgets, PWA) — ✅ เสร็จสิ้น

- [x] **4.1 Virtual / Calculated Tags & Operating Hours (`src/calc.js`, `public/assets/js/ext-calc.js`)**
  - **Runtime / Operating Hours:** ตาราง `virtual_tags` + `runtime_state` ผูกกับรายการ ON/OFF หรือเงื่อนไข `>` สะสมชั่วโมงการทำงานลง DB (นับต่อเนื่องไม่หายหลังรีสตาร์ท), รีเซ็ต PM (`POST /api/calc/tags/:id/reset` พร้อมบันทึก Audit Log), ส่งค่าผ่าน internal virtual broker `__virtual__` (`virtual/<tagId>`) เพื่อแสดงบนการ์ด, เก็บ Data Log, และตั้ง Alarm/Scene แจ้งเตือนครบชั่วโมง PM ได้ทันที
  - **Calculated Tags (Safe Formula Parser — ไม่ใช้ `eval` / `Function`):** Tokenizer + Recursive-descent parser รองรับ `+ - * / ( )`, unary `+/-`, `min`, `max`, `abs`, `round` อ้างอิงตัวแปรจากรายการอื่นหรือ Virtual Tag อื่น + ป้องกันหาร 0 และ injection ทุกชนิด พร้อม API ทดสอบสูตร (`POST /api/calc/test`)
  - **Daily Totalizer / Delta:** ตาราง `totalizer_state` คำนวณค่าปัจจุบัน − ค่าเริ่มต้นตอน 00:00 เวลาไทย (`Asia/Bangkok`) พร้อมรองรับกรณีมิเตอร์รีเซ็ตระหว่างวัน
- [x] **4.2 Widget สายอุตสาหกรรมเพิ่มเติม (`public/assets/js/ext-widgets.js`)**
  - เชื่อมผ่าน Plugin Hook `V2.registerItemType(type, def)` บน `app.js` และรองรับ Subscribe/Log/Alarm/Scene ใน `src/mqttman.js` และ `src/vals.js`:
  - **Gauge** (`gauge`) — เกจ์ SVG ครึ่งวงกลม (180°) / วงกลม (270°) พร้อมโซนสี ปกติ/เตือน/วิกฤต และเข็มแสดงค่าสด
  - **Tank / Level Bar** (`tank`) — กราฟิกถังแนวตั้งพร้อม Animation คลื่นของเหลว หรือแถบแนวนอน พร้อมเกณฑ์ High/Low และการเปลี่ยนสีเตือน
  - **LED Status Bank** (`led`) — ชุดไฟสถานะหลายจุด (Run / Auto / Trip / Fault) ในการ์ดเดียว รองรับไฟกระพริบ (Blink) และหลายสี
  - **Floor Plan / P&ID Overlay** (`floorplan`) — อัปโหลดรูปแปลน/ตู้คอนโทรล (`POST /api/uploads/floorplan`) แล้วลากวางป้ายค่าเซนเซอร์และไฟสถานะทับตำแหน่งจริงเป็นพิกัด `%` รองรับทั้งจอ Desktop และ Mobile อัปเดตสดผ่าน SSE
- [x] **4.3 PWA & White-label Branding (`src/uploads.js`, `public/manifest.json`, `public/sw.js`, `public/assets/js/ext-branding.js`)**
  - เพิ่ม Dynamic `/manifest.json`, static `public/manifest.json`, ไอคอนแอป (`public/assets/icons/icon-192.png`, `icon-512.png`, `icon.svg`), และ Service Worker แบบเบา (`public/sw.js` แคชเฉพาะ shell ไม่แคช `/api/*` หรือ `/uploads/*`) รองรับ *Add to Home Screen* บน iOS/Android
  - รองรับอัปโหลด/ลบโลโก้บริษัทลูกค้าเองในหน้า Settings (`POST/DELETE /api/settings/logo`) เก็บไฟล์ปลอดภัยใน `data/uploads/` ตรวจ magic bytes, จำกัดขนาด, ล้าง XSS ใน SVG + `CSP: sandbox` และเสิร์ฟผ่าน `GET /uploads/:file` แสดงผลทั้งหน้า Login และ Dashboard

> **หมายเหตุ Phase 4:**
> - ไฟล์ที่เพิ่มใหม่: `src/calc.js`, `src/uploads.js`, `public/assets/js/ext-calc.js`, `public/assets/js/ext-widgets.js`, `public/assets/js/ext-branding.js`, `public/manifest.json`, `public/sw.js`, `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, `public/assets/icons/icon.svg`
> - ไฟล์ที่แก้ไข: `src/vals.js`, `src/mqttman.js`, `server.js`, `public/assets/js/app.js`, `public/index.html`, `public/login.html`
> - Hook ใหม่บน `window.V2`: `V2.registerItemType`, `V2.openCardWithItem`, `V2.nid`, `V2.L`, `V2.brokerOfI`, `V2.paint`, `V2.reload`, `V2.W`, `V2.IT`, `V2.command` และ events `v2:view-change`, `v2:state-loaded`, `v2:brand-update`

**เกณฑ์ผ่าน Phase 4:**
- Runtime counter นับเวลาถูกต้องและไม่หายหลังรีสตาร์ท, สูตรคำนวณปลอดภัยไม่ใช้ `eval`
- Widget ใหม่ (Gauge, Tank, LED, Floor Plan) แสดงค่าสดผ่าน SSE ได้ลื่นทั้งจอ Desktop และ Mobile
- ติดตั้งเป็น PWA บนมือถือได้ และเปลี่ยนโลโก้ในหน้า Settings แล้วแสดงทั้งหน้า Login และ Dashboard

---

## วิธีสั่งงานในแชทใหม่ (Copy ไปวางได้เลย)

- เริ่ม Phase 1:
  > อ่าน `ROADMAP.md` แล้วเริ่มทำ **Phase 1** ให้ครบทุกข้อ พร้อมทดสอบและอัปเดตสถานะใน `ROADMAP.md`
- เริ่ม Phase ถัดไป (เปิดแชทใหม่ทุกครั้งเพื่อประหยัด Token):
  > อ่าน `ROADMAP.md` แล้วเริ่มทำ **Phase 2** ให้ครบทุกข้อ พร้อมทดสอบและอัปเดตสถานะใน `ROADMAP.md`
