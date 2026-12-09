// Auto-Translation Engine (TH -> EN) พร้อมแคชถาวรใน SQLite
// ลำดับการแปล: 1) SQLite Cache -> 2) Gemini API (ถ้าตั้ง Key ไว้) -> 3) Google Translate (ฟรี ไม่ต้องใช้ Key)
const GEMINI_MODEL = 'gemini-2.5-flash';

class Translator {
  constructor(store) {
    this.store = store;
    store.db.exec(`CREATE TABLE IF NOT EXISTS i18n_cache (
      src TEXT PRIMARY KEY,
      en TEXT NOT NULL,
      provider TEXT DEFAULT '',
      updated INTEGER NOT NULL
    );`);
    this._get = store.db.prepare('SELECT en FROM i18n_cache WHERE src = ?');
    this._put = store.db.prepare('INSERT INTO i18n_cache (src, en, provider, updated) VALUES (?,?,?,?) ON CONFLICT(src) DO UPDATE SET en=excluded.en, provider=excluded.provider, updated=excluded.updated');
  }

  cfg() {
    return { geminiKey: '', model: GEMINI_MODEL, ...this.store.getSetting('i18n', {}) };
  }

  stats() {
    return { count: Number(this.store.db.prepare('SELECT COUNT(*) n FROM i18n_cache').get().n || 0) };
  }

  clearCache() {
    return Number(this.store.db.prepare('DELETE FROM i18n_cache').run().changes || 0);
  }

  async _translateGemini(texts, apiKey, model) {
    const prompt = [
      'You are an expert Industrial Automation / PLC / SCADA translator (Thai to concise, natural English).',
      'Translate every string in the input JSON array to English.',
      'Rules:',
      '- Keep numbers, units, symbols, emojis, and already-English technical terms intact.',
      '- Transliterate Thai proper nouns/provinces accurately (e.g. สมุทรสาคร -> Samut Sakhon, ระยอง -> Rayong).',
      '- Use standard SCADA/PLC terms (e.g. ป้อนค่า -> Setpoint, ปั๊มน้ำ -> Water Pump, เปิด - ปิด -> ON/OFF).',
      '- Return ONLY a valid JSON array of strings with the exact same length and order as the input.',
      'Input JSON:',
      JSON.stringify(texts)
    ].join('\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr) || arr.length !== texts.length) throw new Error('Gemini output mismatch');
    return arr.map((x, i) => String(x || texts[i]).trim());
  }

  async _translateGoogleSingle(text) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=th&tl=en&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`Translate HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) return text;
    const out = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
    return out || text;
  }

  async translateBatch(rawList) {
    const list = [...new Set((Array.isArray(rawList) ? rawList : [])
      .map((x) => String(x || '').trim())
      .filter((s) => s && s.length <= 400 && /[\u0E00-\u0E7F]/.test(s))
    )].slice(0, 50);

    const out = {};
    const missing = [];
    for (const s of list) {
      const hit = this._get.get(s);
      if (hit && hit.en) out[s] = hit.en;
      else missing.push(s);
    }
    if (!missing.length) return out;

    const c = this.cfg();
    const now = Date.now();

    // 1) ลอง Gemini API ก่อนถ้าผู้ใช้ตั้ง Key ไว้
    if (c.geminiKey) {
      try {
        const res = await this._translateGemini(missing, c.geminiKey, c.model);
        for (let i = 0; i < missing.length; i++) {
          const en = res[i] || missing[i];
          out[missing[i]] = en;
          this._put.run(missing[i], en, 'gemini', now);
        }
        return out;
      } catch (e) {
        console.error('[i18n gemini]', e.message);
      }
    }

    // 2) Fallback: Google Translate (ฟรี ไม่ต้องใช้ Key · เก็บลง SQLite Cache ทันที)
    const concurrency = 5;
    for (let i = 0; i < missing.length; i += concurrency) {
      const chunk = missing.slice(i, i + concurrency);
      await Promise.all(chunk.map(async (src) => {
        try {
          const en = await this._translateGoogleSingle(src);
          out[src] = en;
          if (en && en !== src) this._put.run(src, en, 'google', now);
        } catch (e) {
          out[src] = src;
        }
      }));
    }
    return out;
  }
}

module.exports = { Translator };
