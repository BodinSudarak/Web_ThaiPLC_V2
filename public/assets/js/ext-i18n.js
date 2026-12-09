// Thai <-> English (TH / EN) Full-Site i18n Engine — แยกโมดูลจาก app.js
// ใช้คลังศัพท์ SCADA / PLC มาตรฐานอุตสาหกรรม + Pattern Translator + MutationObserver (รองรับสลับไปมา TH <-> EN โดยไม่เสียข้อความต้นฉบับ)
(() => {
  const STORAGE_KEY = 'v2-lang';
  let lang = 'th';
  try { lang = localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'th'; } catch {}

  // เก็บข้อความต้นฉบับภาษาไทยของทุก Text Node และ Attribute เพื่อสลับกลับ TH ได้ 100%
  const origText = new WeakMap();
  const origAttr = new WeakMap();
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  // ==================== คลังคำศัพท์มาตรฐาน SCADA / Industrial IoT (TH -> EN) ====================
  const DICT = {
    // Login & Auth
    'เข้าสู่ระบบ': 'Sign In',
    'ชื่อผู้ใช้': 'Username',
    'รหัสผ่าน': 'Password',
    'เข้าดูแบบไม่ใช้รหัส': 'Guest View (No Password)',
    '👀 เข้าดูแบบไม่ใช้รหัส': '👀 Guest View',
    'ออกจากระบบ': 'Sign Out',
    'ออกจากระบบ?': 'Sign out?',
    'กรุณาเข้าสู่ระบบ': 'Please sign in',
    'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง': 'Invalid username or password',
    'เปลี่ยนรหัสผ่านของฉัน': 'Change My Password',
    'รหัสผ่านเดิม': 'Current Password',
    'รหัสผ่านปัจจุบัน': 'Current Password',
    'รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)': 'New Password (min 6 chars)',
    'ยืนยันรหัสผ่านใหม่': 'Confirm New Password',
    'เปลี่ยนรหัสผ่านแล้ว': 'Password changed',
    'รหัสผ่านใหม่ 2 ช่องไม่ตรงกัน': 'New passwords do not match',

    // Navigation & Sidebar
    'ระบบ': 'SYSTEM',
    'เมนู': 'Menu',
    'เมนูทั้งหมด': 'All Menus',
    'Scene / สั่งงานอัตโนมัติ': 'Scenes / Automation',
    'Scene · สั่งงานอัตโนมัติ': 'Scenes · Automation',
    'Virtual Tags / ชั่วโมง': 'Virtual Tags / Runtime',
    'Virtual Tags · ชั่วโมงการทำงาน & สูตรคำนวณ': 'Virtual Tags · Runtime & Formulas',
    'รายงานอัตโนมัติ': 'Scheduled Reports',
    'รายงานสรุปอัตโนมัติ (Scheduled Reports)': 'Scheduled Summary Reports',
    'แจ้งเตือน': 'Alarms',
    'ผู้ใช้ & สิทธิ์': 'Users & Roles',
    'ประวัติการใช้งาน': 'Audit Log',
    'ประวัติการใช้งาน (Audit Log)': 'Audit Log',
    'ตั้งค่า': 'Settings',

    // Roles
    'ผู้ดูแลระบบ': 'Administrator',
    'ผู้ดูแลโรง': 'Site Admin',
    'ผู้ใช้ (สั่งงานได้)': 'Operator',
    'ผู้ชม (ดูอย่างเดียว)': 'Viewer',
    'ผู้เยี่ยมชม': 'Guest',
    'ฉัน': 'Me',

    // Hero & Mode & Status
    '📊 โหมด Monitor': '📊 Monitor Mode',
    '🎛 โหมดสั่งงาน': '🎛 Control Mode',
    '✎ แก้ไข Dashboard': '✎ Edit Dashboard',
    '✓ เสร็จสิ้น (บันทึก)': '✓ Done (Save)',
    'กำลังบันทึก …': 'Saving …',
    '🔊 เสียงเตือน': '🔊 Alarm Sound',
    '🔇 ปิดเสียง': '🔇 Muted',
    'MQTT ไม่ได้เชื่อมต่อ': 'MQTT Disconnected',
    '↶ Undo': '↶ Undo',
    '↷ Redo': '↷ Redo',
    '✕ ยกเลิกการแก้ไข': '✕ Cancel Edit',
    'โหมด Monitor: กดค่าในการ์ดเพื่อดูกราฟย้อนหลัง': 'Monitor Mode: Tap a value to view history chart',
    'โหมดสั่งงาน: สั่งปุ่ม / ป้อนค่าได้': 'Control Mode: Buttons and setpoints enabled',

    // Dashboard / Sites / Groups / Cards
    '+ เพิ่มโรง': '+ Add Site',
    'เพิ่มโรง': 'Add Site',
    'แก้ไขโรง': 'Edit Site',
    'ชื่อโรง': 'Site Name',
    'สถานที่ / คำอธิบาย': 'Location / Note',
    '+ เพิ่มกลุ่ม (พื้นที่) ในโรงนี้': '+ Add Group (Area) in this Site',
    'เพิ่มกลุ่ม (พื้นที่)': 'Add Group (Area)',
    'แก้ไขกลุ่ม': 'Edit Group',
    'ชื่อกลุ่ม': 'Group Name',
    'สีประจำกลุ่ม': 'Group Color',
    '+ เพิ่มการ์ด': '+ Add Card',
    'เพิ่มการ์ด': 'Add Card',
    'แก้ไขการ์ด': 'Edit Card',
    '+ ข้อความ': '+ Text',
    'เพิ่มข้อความ': 'Add Text',
    'แก้ไขข้อความ': 'Edit Text',
    '✎ แก้กลุ่ม': '✎ Edit Group',
    '● ออนไลน์': '● Online',
    'ไม่อัปเดต': 'Stale',
    'รอข้อมูล': 'Waiting',
    'ยังไม่มีข้อมูล': 'No data yet',
    '🔒 ดูอย่างเดียว': '🔒 Read Only',
    'ส่งค่า': 'Send',
    'กำลังส่ง …': 'Sending …',
    'ส่งแล้ว · รอสถานะตอบกลับ': 'Sent · Waiting feedback',
    'เปิด': 'ON',
    'ปิด': 'OFF',
    'กำลังทำงาน': 'Running',
    'หยุดการทำงาน': 'Stopped',
    'บันทึก': 'Save',
    'บันทึกแล้ว': 'Saved',
    'ยกเลิก': 'Cancel',
    'ลบ': 'Delete',
    'ลบแล้ว': 'Deleted',
    'แก้ไข': 'Edit',
    '✎ แก้ไข': '✎ Edit',
    'คัดลอก': 'Duplicate',
    '⧉ คัดลอก': '⧉ Duplicate',
    '⧉ คัดลอกการ์ด': '⧉ Duplicate Card',
    'ลบการ์ด': 'Delete Card',
    'ปิด': 'Close',
    '✕ ปิด': '✕ Close',
    'กำลังโหลด …': 'Loading …',
    'กำลังโหลด…': 'Loading…',
    'ค้นหา': 'Search',
    '🔍 ค้นหา': '🔍 Search',
    'รีเฟรช': 'Refresh',
    '⟳ รีเฟรช': '⟳ Refresh',
    '↻ รีเฟรชสถานะ': '↻ Refresh Status',
    'ก่อนหน้า': 'Previous',
    '◀ ก่อนหน้า': '◀ Prev',
    'ถัดไป': 'Next',
    'ถัดไป ▶': 'Next ▶',
    'ล่าสุด': 'Latest',
    'จาก': 'From',
    'ถึง': 'To',
    'แสดง': 'Show',
    'ใช้ช่วงนี้': 'Apply Range',
    'ทั้งหมด': 'All',
    'สำเร็จ': 'Success',
    'ล้มเหลว': 'Failed',
    'ปกติ': 'Normal',
    'วิกฤต': 'Critical',
    'เปิดใช้งาน': 'Enabled',
    'ปิดอยู่': 'Disabled',
    'ยังไม่ได้ตั้งค่า': 'Not configured',
    'ยังไม่ตั้ง': 'Not set',
    'ตั้งไว้แล้ว ✓': 'Configured ✓',
    'ค่าเริ่มต้น': 'Default',
    'คืนค่าเริ่มต้น': 'Reset Defaults',
    'ขนาดการ์ด': 'Card Size',
    'กว้าง': 'Width',
    'สูง': 'Height',
    'เนื้อหา': 'Scale',
    'ตั้งขนาดนี้เป็น 100%': 'Set current size as 100%',
    'ใช้ความกว้างจอนี้ (ตอนซูม 100%)': 'Use current screen width (at 100% zoom)',

    // Card Item Types & Fields
    'ชื่อการ์ด': 'Card Name',
    'อยู่ในโรง / กลุ่ม': 'Site / Group',
    'รายการในการ์ด': 'Card Items',
    '+ เพิ่มในการ์ด:': '+ Add to card:',
    'แสดงค่า': 'Value',
    'ข้อความตามค่า': 'Value Map',
    'ปุ่มกด': 'Button',
    'ปุ่ม ON / OFF คู่': 'ON / OFF Switch',
    'ป้อนค่า': 'Setpoint Input',
    'กราฟ': 'Chart',
    'ข้อความ': 'Text',
    'ปุ่ม Scene / Macro': 'Scene / Macro Button',
    'เกจ์ (Gauge)': 'Gauge',
    'ระดับถัง (Tank)': 'Tank / Level',
    'ไฟสถานะ (LED Bank)': 'LED Status Bank',
    'แผนผัง (Floor Plan)': 'Floor Plan / P&ID',
    '+ แสดงค่า': '+ Value',
    '+ ข้อความตามค่า': '+ Value Map',
    '+ ปุ่มกด': '+ Button',
    '+ ปุ่ม ON / OFF คู่': '+ ON/OFF Switch',
    '+ ป้อนค่า': '+ Setpoint',
    '+ กราฟ': '+ Chart',
    '+ ข้อความ': '+ Text',
    '+ ปุ่ม Scene / Macro': '+ Scene Button',
    '+ เกจ์ (Gauge)': '+ Gauge',
    '+ ระดับถัง (Tank)': '+ Tank / Level',
    '+ ไฟสถานะ (LED Bank)': '+ LED Bank',
    '+ แผนผัง (Floor Plan)': '+ Floor Plan',
    'หัวข้อ (ว่าง = ไม่แสดง)': 'Label (empty = hide)',
    'ขนาด (px)': 'Size (px)',
    'สี': 'Color',
    'ตัวหนา': 'Bold',
    'หนา': 'Bold',
    'บาง': 'Light',
    'สีการ์ด (ไล่ระดับสี)': 'Card Gradient Color',
    'เปลี่ยนสี ▾': 'Change Color ▾',
    'ซ่อน ▴': 'Hide ▴',
    'สีเริ่มต้น': 'Start Color',
    'สีปลายทาง': 'End Color',
    'รูปแบบ Payload': 'Payload Format',
    'JSON (เลือกคีย์)': 'JSON (Key)',
    'ค่าล้วน': 'Raw Value',
    'คีย์ใน JSON': 'JSON Key',
    'หน่วย': 'Unit',
    'ทศนิยม': 'Decimals',
    'ไม่ Scale': 'No Scale',
    'ช่วงค่า Raw → ค่าจริง': 'Raw Range → Eng. Range',
    'คูณ / บวก': 'Multiply / Offset',
    'ค่าต่ำสุด': 'Min Value',
    'ค่าสูงสุด': 'Max Value',
    'ปุ่ม + / − เพิ่มทีละ': 'Step (+/-)',
    'ข้อความปุ่มส่ง': 'Send Button Text',
    'ข้อความปุ่มเปิด': 'ON Button Text',
    'ข้อความปุ่มปิด': 'OFF Button Text',
    'ข้อความบนปุ่ม': 'Button Text',
    'ความกว้าง': 'Width',
    'เต็มแถว': 'Full Width',
    'พอดีข้อความ': 'Fit Text',
    'รูปแบบการกด': 'Button Mode',
    'กดครั้งเดียว (Push)': 'Push (Single)',
    'กดค้าง (Momentary)': 'Momentary (Hold)',
    'สลับ (Toggle)': 'Toggle',
    'Topic คำสั่ง': 'Command Topic',
    'Topic ที่จะส่งไป': 'Command Topic',
    'Topic สถานะ (อ่านกลับ)': 'Status Topic (Feedback)',
    'Topic สถานะ (ไม่บังคับ)': 'Status Topic (Optional)',
    'Topic ค่าปัจจุบัน (ไม่บังคับ)': 'Current Value Topic (Optional)',
    'ไม่ Retain (ปกติ)': 'No Retain (Default)',
    'Retain (ค้างค่าที่ Broker)': 'Retain (Persist on Broker)',
    'QoS 0 (ส่งเร็ว · ปกติ)': 'QoS 0 (Fast · Default)',
    'QoS 1 (ยืนยันส่งถึง Broker)': 'QoS 1 (Acknowledged)',
    'ไม่ต้องยืนยัน (ปกติ)': 'No Confirmation (Default)',
    'ไม่ต้องยืนยัน': 'No Confirmation',
    'ถามยืนยันก่อนสั่ง': 'Ask Confirmation',
    'ต้องใส่รหัส PIN (ตรวจฝั่ง Server)': 'Require PIN (Server-verified)',
    'ต้องใส่รหัส PIN': 'Require PIN',
    'ไม่บันทึก': 'Do not log',
    'ทุกครั้งที่ค่าเปลี่ยน / ทุกครั้งที่กด': 'On change / every press',
    'ครึ่งวงกลม (180°)': 'Semi-circle (180°)',
    'วงกลม (270°)': 'Circular (270°)',
    'ถังแนวตั้ง': 'Vertical Tank',
    'แถบแนวนอน': 'Horizontal Bar',
    'สีของเหลวปกติ': 'Normal Liquid Color',
    'เกณฑ์ต่ำ (Low)': 'Low Threshold',
    'เกณฑ์สูง (High)': 'High Threshold',
    'โซนเตือน สีเหลือง (Warn)': 'Warning Zone (Yellow)',
    'โซนวิกฤต สีแดง (Crit)': 'Critical Zone (Red)',
    'ค่าต่ำสุด (Min)': 'Min',
    'ค่าสูงสุด (Max)': 'Max',
    'ระดับต่ำสุด (0%)': 'Min Level (0%)',
    'ระดับสูงสุด (100%)': 'Max Level (100%)',
    '＋ เพิ่มไฟ LED': '+ Add LED',
    'กระพริบตอนติด': 'Blink when ON',
    'สีไฟ': 'LED Color',
    'เขียว': 'Green',
    'แดง': 'Red',
    'เหลือง/ส้ม': 'Amber',
    'ส้ม': 'Amber',
    'ฟ้า': 'Blue',
    'เขียวอมฟ้า': 'Cyan',
    'รูปภาพแปลน / P&ID / ตู้คอนโทรล': 'Floor Plan / P&ID / Cabinet Image',
    'หรือระบุ URL รูปภาพ': 'Or enter Image URL',
    '＋ เพิ่มจุด': '+ Add Pin',
    'ป้ายตัวเลข': 'Value Badge',
    'ไฟสถานะ': 'Status LED',
    '✓ เสร็จสิ้น': '✓ Done',
    '🧮 Virtual Tag (ค่าคำนวณในระบบ)': '🧮 Virtual Tag (Computed)',

    // Control Guardrails (Confirm / PIN)
    '🛡 ยืนยันการสั่งงาน': '🛡 Confirm Command',
    'อุปกรณ์': 'Device',
    'คำสั่งที่จะส่ง': 'Command to Send',
    '✓ ยืนยันสั่งงาน': '✓ Confirm & Send',
    '🔐 ใส่รหัส PIN ก่อนสั่งงาน': '🔐 Enter Control PIN',
    'รหัส PIN (4–6 หลัก)': 'PIN Code (4–6 digits)',
    'ยืนยันและส่งคำสั่ง': 'Verify & Send',
    'ยกเลิกการสั่งงาน': 'Command cancelled',
    'รหัส PIN สั่งงานอุปกรณ์ (Control PIN)': 'Device Control PIN',
    'PIN กลางของระบบ (ใช้ได้ทุกโรง)': 'Global Control PIN (All Sites)',
    'บันทึก PIN กลาง': 'Save Global PIN',
    'ลบ PIN กลาง': 'Remove Global PIN',
    '🔐 รหัส PIN สั่งงานของฉัน (4–6 หลัก)': '🔐 My Personal Control PIN (4–6 digits)',
    'บันทึก PIN': 'Save PIN',
    'ลบ PIN': 'Remove PIN',

    // Alarms & Maintenance Mode
    'กำลังแจ้งเตือน': 'Active Alarms',
    'กฎแจ้งเตือน': 'Alarm Rules',
    'ประวัติ': 'History',
    '+ เพิ่มกฎแจ้งเตือน': '+ Add Alarm Rule',
    'เพิ่มกฎแจ้งเตือน': 'Add Alarm Rule',
    'แก้ไขกฎแจ้งเตือน': 'Edit Alarm Rule',
    'ลบกฎ': 'Delete Rule',
    '✅ รับทราบ': '✅ Acknowledge',
    '✅ รับทราบทั้งหมด': '✅ Acknowledge All',
    'ดูทั้งหมด': 'View All',
    'รับทราบแล้ว': 'Acknowledged',
    'สูง / ต่ำ': 'High / Low',
    'เท่ากับค่า': 'Equals Value',
    'ไม่มีข้อมูล': 'Offline / No Data',
    '🔔 ตั้งค่าการแจ้งเตือน': '🔔 Alarm Settings',
    'ส่ง Telegram เมื่อกลับมาปกติ': 'Send Telegram on Recovery',
    '🛠 โหมดซ่อมบำรุง / พักแจ้งเตือน (Snooze)': '🛠 Maintenance / Alarm Snooze Mode',
    '🛠 โหมดซ่อมบำรุง / พักแจ้งเตือนชั่วคราว': '🛠 Maintenance / Temporary Snooze',
    '⏸ พักแจ้งเตือนทั้งโรง': '⏸ Snooze Entire Site',
    '⏸ พักกฎนี้': '⏸ Snooze Rule',
    '⏸ พัก': '⏸ Snooze',
    '⏸ เริ่มพักแจ้งเตือน': '⏸ Start Snooze',
    'ยกเลิกพัก': 'Resume Alarms',
    'ระยะเวลาพักแจ้งเตือน': 'Snooze Duration',
    'หมายเหตุ / เหตุผล (ไม่บังคับ)': 'Reason / Note (Optional)',
    '30 นาที': '30 min',
    '1 ชม.': '1 hr',
    '2 ชม.': '2 hrs',
    '4 ชม.': '4 hrs',
    '6 ชม.': '6 hrs',
    '24 ชม.': '24 hrs',
    '7 วัน': '7 days',
    '30 วัน': '30 days',
    '90 วัน': '90 days',

    // Scenes
    '＋ สร้าง Scene': '+ Create Scene',
    'สร้าง Scene': 'Create Scene',
    'แก้ไข Scene': 'Edit Scene',
    'ลบ Scene': 'Delete Scene',
    '📜 ประวัติการทำงาน': '📜 Run History',
    '▶ ทดสอบ': '▶ Test',
    'เปิดใช้งาน Scene นี้': 'Enable this Scene',
    '⚡ โหมดปุ่มกดล้วน (Manual / Macro · ไม่ต้องตั้งเงื่อนไขอัตโนมัติ)': '⚡ Manual / Macro Only (No auto trigger required)',
    '⚡ Manual / Macro': '⚡ Manual / Macro',
    '● เงื่อนไขเป็นจริง': '● Active',
    '○ รอเงื่อนไข': '○ Standby',
    '＋ เพิ่มเงื่อนไข': '+ Add Condition',
    '＋ เพิ่มคำสั่ง': '+ Add Action',
    'บันทึก Scene แล้ว': 'Scene saved',

    // Audit Log
    'รายการประวัติการใช้งาน (Audit Log)': 'Audit Log Entries',
    'ทุกโรงที่มีสิทธิ์': 'All Permitted Sites',
    'ทุกหมวดหมู่': 'All Categories',
    'ทุกสถานะ': 'All Statuses',
    '✔ สำเร็จ': '✔ Success',
    '✕ ล้มเหลว': '✕ Failed',
    '⬇ Export Excel (CSV)': '⬇ Export CSV (Excel)',
    'วันที่ เวลา': 'Date & Time',
    'ผู้ใช้งาน': 'User',
    'โรง': 'Site',
    'หมวด': 'Category',
    'การกระทำ': 'Action',
    'เป้าหมาย': 'Target',
    'รายละเอียด': 'Details',
    'สถานะ': 'Status',
    'สั่งงานอุปกรณ์': 'Device Control',
    'เข้าสู่ระบบ / บัญชี': 'Auth / Account',
    'Scene อัตโนมัติ': 'Automation Scene',
    'ตั้งค่าระบบ': 'System Settings',
    'สั่งงาน PLC/MQTT': 'PLC/MQTT Control',
    'ใส่รหัส PIN ผิด': 'Invalid PIN',
    'PLC ไม่ตอบกลับ': 'PLC Feedback Timeout',
    'รัน Manual Scene': 'Manual Scene Run',
    'เปิด MQTT Explorer': 'Start MQTT Explorer',
    'ปิด MQTT Explorer': 'Stop MQTT Explorer',
    'บันทึกรายงานอัตโนมัติ': 'Save Report Schedule',
    'ลบรายงานอัตโนมัติ': 'Delete Report Schedule',
    'ส่งรายงาน Telegram': 'Send Telegram Report',
    'บันทึก Virtual Tag': 'Save Virtual Tag',
    'ลบ Virtual Tag': 'Delete Virtual Tag',
    'รีเซ็ตชั่วโมง PM': 'Reset PM Hours',
    'อัปโหลดโลโก้บริษัท': 'Upload Company Logo',
    'ลบโลโก้บริษัท': 'Delete Company Logo',
    'อัปโหลดรูปแปลน': 'Upload Floor Plan',
    'ยังไม่มีประวัติในช่วงนี้': 'No audit entries in this period',

    // MQTT Broker & Explorer
    'การเชื่อมต่อ MQTT': 'MQTT Connections',
    '+ เพิ่ม Broker': '+ Add Broker',
    'เพิ่ม Broker': 'Add Broker',
    'แก้ไข Broker': 'Edit Broker',
    '● เชื่อมต่อแล้ว': '● Connected',
    'ไม่ได้เชื่อมต่อ': 'Disconnected',
    'Topic ที่ Subscribe': 'Subscribed Topics',
    'ใช้กับการ์ด': 'Used by Cards',
    'ทดสอบการเชื่อมต่อ': 'Test Connection',
    'บันทึกและเชื่อมต่อ': 'Save & Connect',
    'ข้อความ MQTT ล่าสุด': 'Recent MQTT Messages',
    'MQTT Topic Explorer (Live Sniffer)': 'MQTT Topic Explorer (Live Sniffer)',
    '▶ เริ่มดักฟังสด': '▶ Start Sniffer',
    '■ หยุดดักฟัง': '■ Stop Sniffer',
    'ล้างรายการ': 'Clear',
    'จำกัดเวลา (นาที)': 'Time Limit',
    '3 นาที': '3 min',
    '5 นาที': '5 min',
    '10 นาที': '10 min',
    'ยังไม่เริ่มดักฟัง': 'Idle',
    '● กำลังดักฟังสด': '● Live Sniffing',
    'กำลังเชื่อมต่อ …': 'Connecting …',
    'รายการ Topic ที่พบ': 'Discovered Topics',
    'Payload ล่าสุด': 'Last Payload',
    'ความถี่': 'Rate',
    'นับ': 'Count',
    'นำไปใช้': 'Use',
    'นำไปใช้ในการ์ด': 'Use in Card',
    '📌 นำไปใช้ในการ์ด (Raw)': '📌 Use in Card (Raw)',
    '📌 นำ Topic ไปใช้ในการ์ด': '📌 Use Topic in Card',
    '📋 คัดลอก Topic': '📋 Copy Topic',
    'เปิดฟอร์มการ์ด →': 'Open Card Editor →',
    '📦 Payload ดิบ': '📦 Raw Payload',
    'คลิกเลือก Topic ด้านซ้ายเพื่อดู Payload เต็ม และแตกคีย์ JSON อัตโนมัติ': 'Select a topic on the left to inspect full payload and parsed JSON keys',

    // Scheduled Reports
    '＋ สร้างรายงานอัตโนมัติ': '+ Create Report Schedule',
    '＋ สร้างตารางรายงานอัตโนมัติ': '+ Create Report Schedule',
    'แก้ไขตารางรายงาน': 'Edit Report Schedule',
    'ชื่อรายงาน': 'Report Name',
    'ตารางเวลา (เวลาไทย)': 'Schedule (Bangkok Time)',
    'ช่วงข้อมูล': 'Lookback Window',
    'ส่งล่าสุด': 'Last Sent',
    'ยังไม่เคยส่ง': 'Never sent',
    'ความถี่': 'Frequency',
    'รายวัน': 'Daily',
    'รายสัปดาห์': 'Weekly',
    'ทุกวัน': 'Every day',
    'เวลาส่ง (เวลาไทย)': 'Send Time (Bangkok)',
    'สรุปย้อนหลัง (ชั่วโมง)': 'Lookback (hours)',
    'รวมสรุปจำนวน Alarm': 'Include Alarm Summary',
    'เปิดใช้งานตารางนี้': 'Enable this Schedule',
    '👁 ตัวอย่าง': '👁 Preview',
    '📤 ทดสอบส่งทันที': '📤 Send Now',
    'กำลังส่ง …': 'Sending …',
    'ทุกรายการที่เปิด Data Log': 'All logged items',

    // Virtual Tags / Calc
    '＋ สร้าง Virtual Tag': '+ Create Virtual Tag',
    '＋ สร้าง Virtual Tag ใหม่': '+ Create Virtual Tag',
    'แก้ไข Virtual Tag': 'Edit Virtual Tag',
    'ชื่อ Virtual Tag': 'Virtual Tag Name',
    'ชื่อ / Topic เสมือน': 'Name / Virtual Topic',
    'ประเภท': 'Type',
    'ค่าปัจจุบัน': 'Current Value',
    'รายละเอียด / PM': 'Details / PM',
    '⏱ ชั่วโมงการทำงาน (Runtime)': '⏱ Operating Hours (Runtime)',
    '🧮 สูตรคำนวณ (Calculated)': '🧮 Calculated Formula',
    '📊 ยอดสะสมรายวัน (Daily Delta)': '📊 Daily Totalizer (Delta)',
    '● กำลังนับเวลา': '● Running',
    'หยุดนับ': 'Stopped',
    '📌 ใช้ในการ์ด': '📌 Use in Card',
    '🔧 รีเซ็ต PM': '🔧 Reset PM',
    '🔧 รีเซ็ตชั่วโมงการทำงาน (PM Reset)': '🔧 Reset Operating Hours (PM)',
    'ยืนยันรีเซ็ตเป็น 0': 'Confirm Reset to 0',
    'สูตรคำนวณ': 'Formula',
    '＋ เพิ่มตัวแปร': '+ Add Variable',
    '🧪 ทดสอบสูตร (ใส่ค่าสมมติ a=10, b=4...)': '🧪 Test Formula (sample a=10, b=4...)',
    '📌 นำ Virtual Tag ไปแสดงในการ์ด': '📌 Add Virtual Tag to Card',

    // Telegram
    '🤖 บอท Telegram': '🤖 Telegram Bot',
    '👥 ผู้รับแจ้งเตือน': '👥 Notification Recipients',
    '+ เพิ่มผู้รับ': '+ Add Recipient',
    'ชื่อ': 'Name',
    'รับแจ้งเตือน': 'Alert Level',
    'ทุกระดับ': 'All Levels',
    'เฉพาะวิกฤต': 'Critical Only',
    'ส่งทดสอบ': 'Test Send',
    'บันทึกการตั้งค่า Telegram': 'Save Telegram Settings',

    // Users
    'ผู้ใช้ทั้งหมด': 'All Users',
    'ผู้ใช้ในโรงของฉัน': 'Site Users',
    '+ เพิ่มผู้ใช้': '+ Add User',
    'เพิ่มผู้ใช้': 'Add User',
    'แก้ไขผู้ใช้': 'Edit User',
    'ลบผู้ใช้': 'Delete User',
    'บทบาท': 'Role',
    'โรงที่เข้าได้': 'Permitted Sites',
    'สิทธิ์': 'Permissions',
    'ทุกโรง': 'All Sites',

    // Settings, Health, Backup, Branding
    'พื้นหลัง': 'Background',
    'พื้นหลังของทุกหน้า': 'Page background style',
    'สีพื้นเรียบ (เลือกสีเอง)': 'Solid Color',
    'กระจกใส': 'Clear Glass',
    'กระจกฝ้า (แบบเดิม)': 'Frosted Glass',
    'การ์ดกระจก': 'Glass Cards',
    'สีไล่ระดับ (Gradient)': 'Gradient Theme',
    'สีหลักของระบบ': 'Primary accent colors',
    'ทั่วไป': 'General',
    'ชื่อระบบ ลิงก์ และการเก็บข้อมูล': 'System name, URL & data retention',
    'ชื่อระบบ (มุมซ้ายบน)': 'System Name (Top-left)',
    'ลิงก์ Dashboard (ใช้แนบใน Telegram)': 'Dashboard URL (for Telegram links)',
    'เก็บ Data Log ย้อนหลัง (วัน) · 0 = ไม่ลบ': 'Data Log Retention (days · 0 = keep all)',
    'โลโก้บริษัท & PWA (White-label Branding)': 'Company Logo & PWA (White-label)',
    'อัปโหลดโลโก้ลูกค้า · ติดตั้งเป็นแอปบนมือถือ (Add to Home Screen)': 'Custom company logo & mobile PWA install',
    '⬆ อัปโหลดโลโก้': '⬆ Upload Logo',
    '🗑 ลบโลโก้ (กลับค่าเริ่มต้น)': '🗑 Remove Logo (Default)',
    '📱 แอปมือถือ (PWA · Add to Home Screen)': '📱 Mobile App (PWA · Add to Home Screen)',
    '📲 ติดตั้งแอปบนเครื่องนี้': '📲 Install App',
    'สำรอง / ย้ายการตั้งค่า (Export / Import)': 'Backup / Transfer Settings (Export / Import)',
    'ดาวน์โหลดไฟล์ตั้งค่า': 'Download Settings JSON',
    'นำเข้าการตั้งค่า': 'Import Settings',
    'บัญชีผู้ดูแล': 'Admin Account',
    'เปลี่ยนชื่อผู้ใช้และรหัสผ่าน': 'Change username & password',
    'บันทึกบัญชี': 'Save Account',
    'ตัวอย่างสด': 'Live Preview',
    'ตัวอย่างการ์ดไล่สี': 'Gradient Card Preview',
    'อุณหภูมิ': 'Temperature',
    'ความชื้น': 'Humidity',
    'ปุ่มหลัก': 'Primary Button',
    'บันทึกธีม': 'Save Theme',
    'สถานะระบบ & สำรองฐานข้อมูลอัตโนมัติ': 'System Health & Auto Database Backup',
    'RAM · ขนาด DB · อัตรา MQTT · สำรองไฟล์ SQLite รายวัน': 'RAM · DB size · MQTT rate · Daily SQLite backup',
    'หน่วยความจำ (RAM)': 'Memory (RAM)',
    'ขนาดฐานข้อมูลรวม': 'Total DB Size',
    'หน้าเว็บที่ออนไลน์': 'Active Web Clients',
    'ข้อมูลในระบบ': 'Stored Data',
    'สำรองฐานข้อมูล SQLite อัตโนมัติ (VACUUM INTO)': 'Auto SQLite Backup (VACUUM INTO)',
    '💾 สำรองฐานข้อมูลทันที': '💾 Backup Now',
    'เปิดสำรองอัตโนมัติรายวัน': 'Enable Daily Auto Backup',
    'เวลาสำรอง (เวลาไทย)': 'Backup Time (Bangkok)',
    'เก็บไฟล์ย้อนหลัง (วัน · 0 = ไม่ลบ)': 'Keep Backups (days · 0 = forever)',
    'บันทึกตารางสำรอง': 'Save Backup Schedule',
    'ชื่อไฟล์สำรอง': 'Backup File',
    'ขนาด': 'Size',
    'วันที่สร้าง': 'Created At',
    '⬇ ดาวน์โหลด': '⬇ Download',
    'ป้องกันการกดสั่งงาน PLC ผิดพลาด · เก็บแบบเข้ารหัส Hash': 'Protect critical PLC controls · Stored as scrypt hash'
  };

  // Pattern สำหรับข้อความไดนามิก (ตัวเลข/เวลา/สถานะ)
  const PATTERNS = [
    [/^(\d+)\s*วิ\.ที่แล้ว$/, '$1s ago'],
    [/^(\d+)\s*นาทีที่แล้ว$/, '$1m ago'],
    [/^(\d+)\s*ชม\.\s*(\d+)\s*นาทีที่แล้ว$/, '$1h $2m ago'],
    [/^(\d+)\s*ชม\.ที่แล้ว$/, '$1h ago'],
    [/^(\d+)\s*วัน\s*(\d+)\s*ชม\.ที่แล้ว$/, '$1d $2h ago'],
    [/^(\d+)\s*วันที่แล้ว$/, '$1d ago'],
    [/^(\d+)\s*การ์ด$/, '$1 cards'],
    [/^(\d+)\s*รายการ$/, '$1 items'],
    [/^(\d+)\s*จุด$/, '$1 pins'],
    [/^(\d+)\s*ดวง$/, '$1 LEDs'],
    [/^(\d+)\s*เส้น$/, '$1 lines'],
    [/^(\d+)\s*ชม\.$/, '$1 hrs'],
    [/^(\d+)\s*เครื่อง$/, '$1 clients'],
    [/^([\d,]+)\s*แถว$/, '$1 rows'],
    [/^(\d+)\/นาที$/, '$1/min'],
    [/^ช่วงที่ส่งได้\s+(.+)$/, 'Allowed range $1'],
    [/^ย้อนหลัง\s+(\d+)\s*ชม\.$/, 'Last $1h'],
    [/^แสดง\s+([\d,]+)–([\d,]+)\s+จากทั้งหมด\s+([\d,]+)\s+รายการ$/, 'Showing $1–$2 of $3 entries'],
    [/^🛠\s*เหลืออีก\s+(.+)$/, '🛠 $1 left'],
    [/^🛠\s*โหมดซ่อมบำรุง\s*·\s*เหลืออีก\s+(.+)$/, '🛠 Maintenance · $1 left'],
    [/^กำลังแจ้งเตือน\s*\((\d+)\)$/, 'Active Alarms ($1)'],
    [/^🤖\s*Scene ทั้งหมด\s*\((\d+)\)$/, '🤖 All Scenes ($1)'],
    [/^จุดไฟสถานะ\s*\((\d+)\s*จุด\)$/, 'LED Points ($1)'],
    [/^ป้ายค่าบนแปลน\s*\((\d+)\s*จุด\)$/, 'Floor Plan Pins ($1)'],
    [/^📍\s*จัดวางจุดบนรูป\s*\((\d+)\)$/, '📍 Place Pins ($1)'],
    [/^ส่งแล้ว:\s*(.+)$/, 'Sent: $1'],
    [/^กำลังส่ง\s+(.+)\s+…$/, 'Sending $1 …'],
    [/^ต่ำกว่า\s+(.+)$/, 'Below $1'],
    [/^สูงกว่า\s+(.+)$/, 'Above $1'],
    [/^ไม่มีข้อมูลเกิน\s+(\d+)\s*นาที$/, 'Offline > $1 min'],
    [/^ทุก\s+(\d+)\s*วินาที$/, 'Every $1s'],
    [/^ทุก\s+(\d+)\s*นาที$/, 'Every $1m'],
    [/^ทุก\s+(\d+)\s*ชั่วโมง$/, 'Every $1h'],
    [/^(\d+)\s*วัน\s*(\d+)\s*ชม\.\s*(\d+)\s*นาที$/, '$1d $2h $3m'],
    [/^(\d+)\s*ชม\.\s*(\d+)\s*นาที$/, '$1h $2m'],
    [/^(\d+)\s*นาที\s*(\d+)\s*วิ\.$/, '$1m $2s'],
    [/^(\d+)\s*วินาที$/, '$1s'],
    [/^(\d+)\s*นาที$/, '$1 min'],
    [/^(\d+)\s*คอลัมน์$/, '$1 cols'],
    [/^อัปเดต\s+(.+)$/, 'Updated $1']
  ];

  // คำย่อยสำหรับแปลข้อความผสม (เรียงจากยาวไปสั้น)
  const SUB_PHRASES = [
    ['เปิด - ปิด', 'ON/OFF'],
    ['เปิด-ปิด', 'ON/OFF'],
    ['ปั๊มน้ำ', 'Water Pump'],
    ['โรงงาน', 'Factory'],
    ['พื้นที่', 'Area'],
    ['โซน', 'Zone '],
    ['ห้องผลิต', 'Production Room'],
    ['พัดลม', 'Fan'],
    ['มอเตอร์', 'Motor'],
    ['วาล์ว', 'Valve'],
    ['แรงดัน', 'Pressure'],
    ['กระแสไฟฟ้า', 'Current'],
    ['กำลังไฟฟ้า', 'Power'],
    ['ความถี่', 'Frequency'],
    ['ระดับน้ำ', 'Water Level'],
    ['ระดับถัง', 'Tank Level'],
    ['อุณหภูมิ', 'Temp'],
    ['ความชื้น', 'Humidity'],
    ['สถานะ', 'Status'],
    ['การ์ด', 'Card'],
    ['กลุ่ม', 'Group'],
    ['โรง', 'Site'],
    ['ชั่วโมง', 'hrs'],
    ['นาที', 'min'],
    ['วินาที', 'sec'],
    ['วิ.', 's']
  ];

  // แคชคำแปลจาก Server (/api/i18n/translate · ใช้ Gemini AI หรือ Google Translate + SQLite Cache)
  const CACHE_KEY = 'v2-i18n-cache';
  let remoteCache = {};
  try { remoteCache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { remoteCache = {}; }
  const saveRemoteCache = () => {
    try {
      const ks = Object.keys(remoteCache);
      if (ks.length > 1500) {
        const trimmed = {};
        for (const k of ks.slice(-1000)) trimmed[k] = remoteCache[k];
        remoteCache = trimmed;
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify(remoteCache));
    } catch {}
  };

  const pendingRemote = new Set();
  const inFlight = new Set();
  let flushTimer = null;

  function queueRemote(thaiText) {
    const key = String(thaiText || '').trim();
    if (!key || key.length > 400 || !/[\u0E00-\u0E7F]/.test(key)) return;
    if (Object.prototype.hasOwnProperty.call(remoteCache, key) || inFlight.has(key)) return;
    pendingRemote.add(key);
    if (!flushTimer) {
      flushTimer = setTimeout(flushRemote, 80);
    }
  }

  async function flushRemote() {
    flushTimer = null;
    if (lang !== 'en' || !pendingRemote.size) { pendingRemote.clear(); return; }
    const batch = [...pendingRemote].slice(0, 50);
    batch.forEach((k) => { pendingRemote.delete(k); inFlight.add(k); });
    try {
      const r = await fetch('/api/i18n/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ texts: batch })
      });
      if (r.ok) {
        const j = await r.json().catch(() => ({}));
        if (j && j.map) {
          let changed = false;
          for (const [k, v] of Object.entries(j.map)) {
            if (v && v !== k) { remoteCache[k] = v; changed = true; }
          }
          if (changed) {
            saveRemoteCache();
            if (lang === 'en') translateTree(document.body);
          }
        }
      }
    } catch {}
    batch.forEach((k) => inFlight.delete(k));
    if (pendingRemote.size && lang === 'en') flushTimer = setTimeout(flushRemote, 150);
  }

  function translateText(raw) {
    if (lang !== 'en' || !raw) return raw;
    const s = String(raw);
    const trimmed = s.trim();
    if (!trimmed) return s;
    if (!/[\u0E00-\u0E7F]/.test(trimmed)) return s;

    const lead = s.match(/^\s*/)[0];
    const trail = s.match(/\s*$/)[0];

    if (Object.prototype.hasOwnProperty.call(DICT, trimmed)) {
      return lead + DICT[trimmed] + trail;
    }
    if (Object.prototype.hasOwnProperty.call(remoteCache, trimmed)) {
      return lead + remoteCache[trimmed] + trail;
    }

    for (const [re, rep] of PATTERNS) {
      if (re.test(trimmed)) {
        const res = trimmed.replace(re, rep);
        if (/[\u0E00-\u0E7F]/.test(res)) queueRemote(trimmed);
        return lead + res + trail;
      }
    }

    // แปลข้อความที่มีตัวคั่น · ทีละส่วน (เช่น "โรงงาน 1 · สมุทรสาคร")
    if (trimmed.includes(' · ')) {
      const parts = trimmed.split(' · ').map((p) => translateText(p));
      return lead + parts.join(' · ') + trail;
    }

    // ลองแทนคำย่อยก่อน และถ้ายังมีภาษาไทยหลงเหลืออยู่ ให้ส่งไปแปลที่ Server (AI / Google Translate + SQLite Cache)
    let out = trimmed;
    for (const [th, en] of SUB_PHRASES) {
      if (out.includes(th)) out = out.split(th).join(en);
    }
    if (/[\u0E00-\u0E7F]/.test(out)) {
      // ส่งต้นฉบับ (trimmed) ไปแปลทั้งประโยคเพื่อความสละสลวยและแม่นยำสูงสุด
      queueRemote(trimmed);
    }
    return lead + out + trail;
  }

  let applying = false;

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    const p = node.parentElement;
    if (!p) return;
    const tag = p.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'CODE' || tag === 'PRE') return;
    if (p.closest && p.closest('.lang-sw, .console')) return;

    const cur = node.nodeValue || '';
    if (lang === 'en') {
      // บันทึกต้นฉบับภาษาไทยไว้ครั้งแรก (หรือเมื่อข้อความถูกเปลี่ยนใหม่เป็นภาษาไทยจาก JS)
      if (!origText.has(node) || /[\u0E00-\u0E7F]/.test(cur)) {
        origText.set(node, cur);
      }
      const src = origText.get(node);
      const tr = translateText(src);
      if (tr !== cur) node.nodeValue = tr;
    } else {
      if (origText.has(node)) {
        const src = origText.get(node);
        if (src !== cur) node.nodeValue = src;
      }
    }
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.closest && el.closest('.lang-sw')) return;
    let map = origAttr.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a) || '';
      if (lang === 'en') {
        if (!map) { map = {}; origAttr.set(el, map); }
        if (!(a in map) || /[\u0E00-\u0E7F]/.test(cur)) map[a] = cur;
        const tr = translateText(map[a]);
        if (tr !== cur) el.setAttribute(a, tr);
      } else if (map && a in map) {
        if (map[a] !== cur) el.setAttribute(a, map[a]);
      }
    }
  }

  function translateTree(root) {
    if (!root || applying) return;
    applying = true;
    try {
      if (root.nodeType === 3) {
        processTextNode(root);
      } else if (root.nodeType === 1) {
        processElementAttrs(root);
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        let n;
        while ((n = tw.nextNode())) {
          if (n.nodeType === 3) processTextNode(n);
          else processElementAttrs(n);
        }
      }
      if (root === document.body) {
        // อัปเดตวันที่ใน Hero (#now) ตามภาษาที่เลือก (แก้เฉพาะเมื่อข้อความเปลี่ยนจริง)
        const nowEl = document.getElementById('now');
        if (nowEl) {
          const nextNow = new Date().toLocaleString(lang === 'en' ? 'en-US' : 'th-TH', { dateStyle: 'full', timeStyle: 'short' });
          if (nowEl.textContent !== nextNow) nowEl.textContent = nextNow;
        }
        // อัปเดตตัวอักษรย่อบน Avatar (#avatar) ตามชื่อที่แปลแล้ว (เช่น ผู้ดูแลระบบ -> A)
        const avEl = document.getElementById('avatar'), unEl = document.getElementById('uname');
        if (avEl && unEl && unEl.textContent.trim()) {
          const nextAv = unEl.textContent.trim().slice(0, 1).toUpperCase();
          if (avEl.textContent !== nextAv) avEl.textContent = nextAv;
        }
        // อัปเดต document.title
        if (lang === 'en' && /[\u0E00-\u0E7F]/.test(document.title)) {
          const nextTitle = translateText(document.title);
          if (document.title !== nextTitle) document.title = nextTitle;
        }
      }
    } finally {
      // ล้าง mutation record ที่เกิดจากการแปลของเราเองทิ้งก่อนปลดล็อก เพื่อไม่ให้เกิดลูปไม่สิ้นสุด
      try { observer.takeRecords(); } catch {}
      applying = false;
    }
  }

  function updateButtons() {
    document.querySelectorAll('.lang-sw button[data-lang]').forEach((b) => {
      b.classList.toggle('on', b.dataset.lang === lang);
    });
    document.documentElement.lang = lang;
  }

  function setLang(next) {
    lang = next === 'en' ? 'en' : 'th';
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    updateButtons();
    translateTree(document.body);
    window.dispatchEvent(new CustomEvent('v2:lang-change', { detail: { lang } }));
  }

  function makeSwitcher() {
    const sw = document.createElement('div');
    sw.className = 'lang-sw';
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', 'Language switcher');
    sw.innerHTML = `<button type="button" data-lang="th" class="${lang === 'th' ? 'on' : ''}">TH</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button>`;
    sw.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-lang]');
      if (b) setLang(b.dataset.lang);
    });
    return sw;
  }

  function mountSwitcher() {
    // หน้า Dashboard: วางใน .brand (ข้างชื่อ/ปุ่มเมนู) เพื่อให้เห็นและกดเปลี่ยนได้ทุกหน้าทั้งคอมและมือถือ
    const brand = document.querySelector('.brand');
    if (brand && !brand.querySelector('.lang-sw')) {
      const sw = makeSwitcher();
      sw.style.marginLeft = 'auto';
      const menuBtn = brand.querySelector('#menu-btn');
      if (menuBtn) {
        sw.style.marginRight = '6px';
        brand.insertBefore(sw, menuBtn);
      } else {
        brand.appendChild(sw);
      }
    }
    // หน้า Login: วางมุมขวาบนของกล่อง .login .top
    const loginTop = document.querySelector('.login .top');
    if (loginTop && !loginTop.querySelector('.lang-sw')) {
      loginTop.style.position = 'relative';
      const sw = makeSwitcher();
      sw.style.cssText = 'position:absolute;top:14px;right:14px';
      loginTop.appendChild(sw);
    }
  }

  // ดัก Toast / Confirm / Alert เพื่อแปลข้อความแจ้งเตือนอัตโนมัติ
  function hookPopups() {
    if (window.V2 && typeof window.V2.toast === 'function' && !window.V2.toast._i18n) {
      const origToast = window.V2.toast;
      window.V2.toast = function (msg, err) {
        return origToast.call(this, lang === 'en' ? translateText(msg) : msg, err);
      };
      window.V2.toast._i18n = true;
    }
    const origConfirm = window.confirm;
    window.confirm = (msg) => origConfirm(lang === 'en' ? translateText(msg) : msg);
    const origAlert = window.alert;
    window.alert = (msg) => origAlert(lang === 'en' ? translateText(msg) : msg);
  }

  // MutationObserver: แปลทุกอย่างที่ถูกเรนเดอร์ใหม่ (Modal, View, Table, SSE Live) อัตโนมัติ
  let moTimer = null;
  const pendingNodes = new Set();
  const observer = new MutationObserver((mutations) => {
    if (applying || lang !== 'en') return;
    for (const m of mutations) {
      const t = m.target;
      const el = t && t.nodeType === 1 ? t : (t && t.parentElement);
      if (el && el.closest && el.closest('.console, #log, .lang-sw, #now, #avatar')) continue;
      if (m.type === 'characterData') pendingNodes.add(t);
      else if (m.type === 'childList') m.addedNodes.forEach((n) => pendingNodes.add(n));
    }
    if (!pendingNodes.size) return;
    if (!moTimer) {
      moTimer = requestAnimationFrame(() => {
        moTimer = null;
        const list = [...pendingNodes];
        pendingNodes.clear();
        for (const n of list) translateTree(n);
      });
    }
  });

  function init() {
    mountSwitcher();
    hookPopups();
    updateButtons();
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    if (lang === 'en') translateTree(document.body);
    // รักษาฟอร์แมตวันที่ #now เมื่อนาฬิกาอัปเดตทุก 30 วิ
    setInterval(() => {
      if (lang === 'en') {
        const nowEl = document.getElementById('now');
        if (nowEl) nowEl.textContent = new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' });
      }
    }, 30000);
  }

  // ตั้งค่า AI Translation (Gemini API Key + แคช) ในหน้า "ตั้งค่า" (Admin)
  window.addEventListener('v2:settings-rendered', async (e) => {
    const stack = e.detail && e.detail.stack;
    if (!stack || !window.V2 || !window.V2.isAdmin() || document.getElementById('v2-i18n-acc')) return;
    const det = document.createElement('details');
    det.id = 'v2-i18n-acc';
    det.className = 'card acc';
    det.dataset.acc = 'i18n';
    det.innerHTML = `<summary><div><h2>แปลภาษาอัตโนมัติ (AI Translation · TH/EN)</h2><div class="small muted acc-sub">แปลทุกคำรวมถึงชื่อโรง/การ์ดที่ตั้งเอง · แคชถาวรใน SQLite · รองรับ Gemini AI</div></div><span class="acc-arrow" aria-hidden="true"></span></summary><div class="acc-body stack" id="v2-i18n-body"><div class="small muted">กำลังโหลด …</div></div>`;
    stack.appendChild(det);

    const loadCfg = async () => {
      const body = det.querySelector('#v2-i18n-body');
      if (!body) return;
      try {
        const st = await window.V2.api('GET', '/api/settings/i18n');
        body.innerHTML = `
          <div class="small muted">ค่าเริ่มต้นระบบใช้คลังศัพท์ SCADA + Google Translate อัตโนมัติ (ฟรี ไม่ต้องใส่ Key) และเก็บแคชไว้ในฐานข้อมูลแล้ว <b>${st.cacheCount}</b> คำ · หากต้องการความแม่นยำสูงสุดระดับ AI สำหรับคำเฉพาะทาง สามารถใส่ <b>Gemini API Key</b> ด้านล่างได้</div>
          <div class="grid" style="--min:220px;gap:12px">
            <label class="label">Gemini API Key (ไม่บังคับ)<input class="input" id="i18n-key" type="password" placeholder="${st.hasGeminiKey ? 'ตั้งไว้แล้ว ' + window.V2.esc(st.keyHint) : 'AIza...'}"></label>
            <label class="label">Gemini Model<input class="input" id="i18n-model" value="${window.V2.esc(st.model || 'gemini-2.5-flash')}"></label>
          </div>
          <div class="inline" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="btn s primary" id="i18n-save">บันทึกการตั้งค่าแปลภาษา</button>
            ${st.hasGeminiKey ? '<button type="button" class="btn s danger" id="i18n-clrkey">ลบ Gemini Key</button>' : ''}
            <button type="button" class="btn s" id="i18n-clrcache">ล้างแคชคำแปล (${st.cacheCount})</button>
          </div>`;
        body.querySelector('#i18n-save').onclick = async () => {
          try {
            await window.V2.api('POST', '/api/settings/i18n', { geminiKey: body.querySelector('#i18n-key').value.trim(), model: body.querySelector('#i18n-model').value.trim() });
            window.V2.toast('บันทึกการตั้งค่าแปลภาษาแล้ว');
            loadCfg();
          } catch (err) { window.V2.toast(err.message, true); }
        };
        const ck = body.querySelector('#i18n-clrkey');
        if (ck) ck.onclick = async () => {
          try { await window.V2.api('POST', '/api/settings/i18n', { clearKey: true }); window.V2.toast('ลบ Gemini Key แล้ว'); loadCfg(); } catch (err) { window.V2.toast(err.message, true); }
        };
        body.querySelector('#i18n-clrcache').onclick = async () => {
          try {
            await window.V2.api('POST', '/api/settings/i18n', { clearCache: true });
            remoteCache = {};
            try { localStorage.removeItem(CACHE_KEY); } catch {}
            window.V2.toast('ล้างแคชคำแปลแล้ว');
            loadCfg();
          } catch (err) { window.V2.toast(err.message, true); }
        };
      } catch (err) { body.innerHTML = `<div class="small muted">⚠ ${window.V2.esc(err.message)}</div>`; }
    };
    loadCfg();
  });

  window.V2I18N = {
    getLang: () => lang,
    setLang,
    t: translateText,
    addDict: (extra) => Object.assign(DICT, extra || {})
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
