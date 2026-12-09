# คู่มือ Deploy ThaiPLC IoT V2 ขึ้น Cloud (Railway / Render) + Turso (ฟรี 5 GB)

> โค้ดชุดเดียวกันรองรับ **2 โหมดอัตโนมัติ** ไม่ต้องแก้โค้ด:
> - **โหมด Cloud (Turso):** เมื่อใส่ `TURSO_DATABASE_URL` และ `TURSO_AUTH_TOKEN` ระบบจะซิงก์ข้อมูลทั้งหมดขึ้น Turso Cloud อัตโนมัติ (รีสตาร์ทหรือย้ายเครื่องข้อมูลไม่หาย) และอ่านจากแคช SQLite ในเครื่องด้วยความเร็ว 0 ms เพื่อประหยัดโควตา Row Read
> - **โหมดเครื่อง Server ตัวเอง (Local SQLite):** แค่ไม่ใส่ตัวแปร `TURSO_*` ระบบจะรัน SQLite `data/thaiplc-v2.db` บนเครื่องเหมือนเดิม 100%

---

## ขั้นที่ 1: สมัคร Turso และสร้างฐานข้อมูล (ฟรี 5 GB)

1. เข้าเว็บไซต์ https://turso.tech แล้วกด **Sign Up** (ล็อกอินด้วย GitHub หรือ Google ได้เลย — ไม่ต้องผูกบัตรเครดิต)
2. ในหน้า Dashboard ของ Turso กด **Create Database**
   - ตั้งชื่อ เช่น `thaiplc-v2`
   - เลือก Region ที่ใกล้ไทยที่สุด เช่น **Singapore (`sin`)**
3. เมื่อสร้างเสร็จ กดเข้าไปที่ Database `thaiplc-v2` แล้วกดปุ่ม **Create Token** (เลือก Read & Write, อายุ `Never` หรือ `No expiration`)
4. เก็บค่า 2 ตัวนี้ไว้:
   - **`TURSO_DATABASE_URL`** — รูปแบบ `libsql://thaiplc-v2-xxxxx.turso.io`
   - **`TURSO_AUTH_TOKEN`** — ข้อความยาวๆ `eyJhbGci...`

---

## ขั้นที่ 2: นำโค้ดขึ้น GitHub

> ตรวจสอบให้แน่ใจว่า `.gitignore` มี `data/` และ `.env` อยู่แล้ว (เพื่อไม่ให้อัปโหลดรหัสผ่านหรือไฟล์ฐานข้อมูลขึ้น GitHub)

1. Push โฟลเดอร์ `D:\Web_ThaiPLC_V2` ขึ้น GitHub Repository (แนะนำตั้งเป็น **Private**)

---

## ขั้นที่ 3: Deploy ขึ้น Cloud Hosting (เลือกอย่างใดอย่างหนึ่ง)

### ตัวเลือก A: Railway (แนะนำ — เสถียร ไม่หลับ รองรับ MQTT TCP 24 ชม.)
1. เข้า https://railway.app แล้วล็อกอินด้วย GitHub
2. กด **New Project** → **Deploy from GitHub repo** → เลือก Repo `Web_ThaiPLC_V2`
   *(โปรเจกต์มีไฟล์ `Dockerfile` และ `railway.json` พร้อมแล้ว Railway จะ Build ให้อัตโนมัติ)*
3. ไปที่แท็บ **Variables** แล้วเพิ่มตัวแปร 2 ตัว:
   - `TURSO_DATABASE_URL` = ค่าจากขั้นที่ 1
   - `TURSO_AUTH_TOKEN` = ค่าจากขั้นที่ 1
4. ไปที่แท็บ **Settings → Networking → Generate Domain** จะได้ลิงก์ HTTPS ถาวร เช่น `https://thaiplc-iot-v2.up.railway.app`
5. เปิดลิงก์บนมือถือ/คอมแล้ว Login ได้เลย!

### ตัวเลือก B: Render (มีแพ็กเกจฟรี 100%)
1. เข้า https://render.com แล้วล็อกอินด้วย GitHub
2. กด **New +** → **Blueprint** (หรือ **Web Service**) → เลือก Repo `Web_ThaiPLC_V2`
   *(โปรเจกต์มีไฟล์ `render.yaml` และ `Dockerfile` พร้อมแล้ว)*
3. ใส่ Environment Variables:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
4. กด **Deploy** → รอประมาณ 2 นาทีจะได้ลิงก์ `https://thaiplc-iot-v2.onrender.com`
   *(หมายเหตุ: แพ็กเกจ Free ของ Render จะพักเครื่องถ้าไม่มีคนเข้า 15 นาที — ถ้าต้องการให้เก็บ Data Log / Alarm / Scene ตลอด 24 ชม. โดยไม่หลับ แนะนำ Railway หรือ Render Starter)*

---

## ขั้นที่ 4: ย้ายข้อมูลเดิมจากคอมเครื่องนี้ขึ้น Turso (ถ้าต้องการ)

- **วิธีที่ 1 (ง่ายสุด):** หน้าเว็บเดิมบนเครื่อง → **ตั้งค่า → สำรอง / ย้ายการตั้งค่า → Export (.json)** → แล้วไปกด **Import** บนเว็บ Cloud ตัวใหม่ได้เลย
- **วิธีที่ 2 (ซิงก์ทั้งไฟล์ DB):** รัน `server.js` บนเครื่องนี้ 1 ครั้งโดยใส่ `TURSO_DATABASE_URL` และ `TURSO_AUTH_TOKEN` — เมื่อ Turso ยังว่างอยู่ ระบบจะอัปโหลดข้อมูลทั้งหมดใน `data/thaiplc-v2.db` ขึ้น Turso ให้อัตโนมัติในไม่กี่วินาที!

---

## การตรวจสอบสถานะ

- เข้าหน้า **ตั้งค่า → สถานะระบบ & สำรองฐานข้อมูลอัตโนมัติ** จะแสดงโหมดฐานข้อมูลจริง:
  - `☁️ Turso Cloud (...)` = เชื่อมต่อและซิงก์กับ Turso Cloud อยู่
  - `💾 Local SQLite` = รันฐานข้อมูลในเครื่องตามปกติ
