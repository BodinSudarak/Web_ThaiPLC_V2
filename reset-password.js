// รีเซ็ตรหัสผ่านผู้ดูแลระบบ (ใช้เมื่อเข้าระบบไม่ได้)
// วิธีใช้: ดับเบิลคลิก reset-password.bat  หรือพิมพ์  node reset-password.js
// ผลลัพธ์: ผู้ใช้ชื่อตาม config.json (admin) กลับมาเป็นผู้ดูแลระบบ และรหัสผ่านตาม config.json
//          (ถ้าไม่มีผู้ใช้นี้จะสร้างให้ใหม่)  ผู้ใช้อื่นไม่ถูกแตะต้อง
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const dir = __dirname;
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
const dbFile = path.resolve(dir, cfg.dbFile || 'data/thaiplc-v2.db');
if (!fs.existsSync(dbFile)) { console.log('ยังไม่มีฐานข้อมูล (ยังไม่เคยเปิดโปรแกรม) เข้าด้วย ' + cfg.admin.username + ' / ' + cfg.admin.password + ' ได้เลย'); process.exit(0); }
const salt = crypto.randomBytes(16).toString('hex');
const hash = `${salt}:${crypto.scryptSync(String(cfg.admin.password), salt, 32).toString('hex')}`;
const db = new DatabaseSync(dbFile);
db.exec('PRAGMA busy_timeout = 5000');
const u = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(cfg.admin.username);
if (u) db.prepare("UPDATE users SET pw = ?, role = 'admin', sites = '[]' WHERE id = ?").run(hash, u.id);
else db.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?)").run('u-' + crypto.randomBytes(5).toString('hex'), 'ผู้ดูแลระบบ', cfg.admin.username, hash, 'admin', '[]', Date.now());
db.close();
console.log('');
console.log('รีเซ็ตเรียบร้อย  ตอนนี้เข้าระบบด้วย:');
console.log('   ชื่อผู้ใช้ : ' + cfg.admin.username);
console.log('   รหัสผ่าน  : ' + cfg.admin.password);
console.log('');
console.log('เข้าได้แล้วให้เปลี่ยนรหัสผ่านใหม่ทันที (กดที่ชื่อผู้ใช้มุมขวาบน)');
