// แปลง Payload → ค่า (ใช้ร่วมกันฝั่ง server: Data Log)
const num = (x, d) => (x === '' || x === null || x === undefined || !isFinite(+x)) ? d : +x;
function pick(payload, format, key) {
  const txt = String(payload).trim();
  if (format !== 'json') return txt;
  let o = JSON.parse(txt);
  if (!key) return o;
  for (const part of String(key).split('.')) { if (o == null) break; o = Array.isArray(o) && /^\d+$/.test(part) ? o[+part] : o[part]; }
  if (o === undefined) throw new Error('no key');
  return o;
}
function scl(it, v) {
  if (!it.sc || v === '' || v === null || typeof v === 'boolean' || typeof v === 'object' || !isFinite(+v)) return v;
  const x = +v; let y = x;
  if (it.sc === 'range') { const a = num(it.rmin, 0), b = num(it.rmax, 1), c = num(it.emin, 0), d = num(it.emax, 1); y = b === a ? x : c + (x - a) * (d - c) / (b - a); }
  else if (it.sc === 'lin') y = x * num(it.mul, 1) + num(it.add, 0);
  return Math.round(y * 1e9) / 1e9;
}
// รายการไหนเก็บ Data Log ได้ และอ่านค่าจาก Topic ไหน
const LOGGABLE = { val: 'topic', map: 'topic', gauge: 'topic', tank: 'topic', inp: 'stateTopic', sw: 'stateTopic', btn: 'stateTopic' };
function itemSrc(it) {
  const f = LOGGABLE[it.t]; if (!f) return null;
  const topic = String(it[f] || '').trim();
  return topic ? { topic, format: f === 'topic' ? it.format : it.stateFormat, key: f === 'topic' ? it.key : it.stateKey } : null;
}
// ค่าที่จะบันทึก: ตัวเลข (หลัง Scale) · ON/OFF = 1/0 · อื่นๆ เก็บเป็นข้อความ
function logValue(it, payload) {
  const s = itemSrc(it); if (!s) return null;
  let v = pick(payload, s.format, s.key);
  if (it.t === 'sw' || it.t === 'btn') return String(v) === String(it.stateOn) ? 1 : (it.t === 'sw' ? (String(v) === String(it.stateOff) ? 0 : null) : 0);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (it.t === 'val' || it.t === 'map' || it.t === 'inp' || it.t === 'gauge' || it.t === 'tank') v = scl(it, v);
  return v;
}
// เส้นของรายการ "กราฟ" ที่ใส่ Topic เอง → มองเป็นรายการ "แสดงค่า" เสมือน (id = กราฟ~เส้น) เพื่อ Subscribe / บันทึก Data Log
function chartLines(it) {
  if (!it || it.t !== 'chart' || !Array.isArray(it.src)) return [];
  return it.src.filter((l) => l && l.id).map((l) => ({ ...l, id: it.id + '~' + l.id, t: 'val', lab: { t: l.name || 'เส้น' }, decimals: l.decimals, _chart: it.id }));
}
// รายการทั้งหมดของการ์ด รวมเส้นกราฟเสมือน
const allItems = (w) => (w.items || []).flatMap((it) => (it.t === 'chart' ? [it, ...chartLines(it)] : [it]));
module.exports = { pick, scl, itemSrc, logValue, LOGGABLE, chartLines, allItems };
