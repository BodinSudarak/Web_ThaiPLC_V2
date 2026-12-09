// Telegram: ส่งข้อความแจ้งเตือน + รับการกดปุ่ม "รับทราบ" และจำแชทที่คุยกับบอท (long polling)
class Telegram {
  constructor(store) {
    this.store = store; this.pollToken = null; this.offset = 0; this.onAck = null; this.onMessage = null; this.seen = new Map();   // chat_id -> { title, type, ts }
    setTimeout(() => this.restart(), 2000);
  }
  cfg() { return { token: '', enabled: true, ackButton: true, publicUrl: '', ...this.store.getSetting('telegram', {}) }; }
  async api(method, body, token) {
    token = token || this.cfg().token;
    if (!token) throw new Error('ยังไม่ได้ใส่ Bot Token');
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(method === 'getUpdates' ? 70000 : 20000) });
    const j = await res.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || `HTTP ${res.status}`);
    return j.result;
  }
  async send(chatId, text, buttons) {
    const body = { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true };
    if (buttons && buttons.length) body.reply_markup = { inline_keyboard: [buttons] };
    try { await this.api('sendMessage', body); return { ok: true }; }
    catch (e) {
      if (/parse entities|can't parse/i.test(e.message)) { try { await this.api('sendMessage', { ...body, parse_mode: undefined, text: text.replace(/<[^>]+>/g, '') }); return { ok: true }; } catch (e2) { e = e2; } }
      console.error('[telegram]', chatId, e.message); return { ok: false, error: e.message };
    }
  }
  // ส่งถึงผู้รับที่ตรงเงื่อนไข (ระดับ + โรง)
  async broadcast(text, { priority = 'normal', site = '', buttons } = {}) {
    const c = this.cfg(); if (!c.token || c.enabled === false) return [];
    const out = [];
    for (const r of this.store.getSetting('tgRecipients', [])) {
      if (r.enabled === false) continue;
      if (r.level === 'critical' && priority !== 'critical') continue;
      if (Array.isArray(r.sites) && r.sites.length && site && !r.sites.includes(site)) continue;
      out.push(await this.send(r.chat_id, text, buttons));
    }
    return out;
  }
  async poll(token) {
    while (this.pollToken === token) {
      try {
        const ups = await this.api('getUpdates', { offset: this.offset, timeout: 50, allowed_updates: ['message', 'callback_query', 'my_chat_member'] }, token);
        for (const u of ups) {
          this.offset = u.update_id + 1;
          const chat = (u.message && u.message.chat) || (u.callback_query && u.callback_query.message && u.callback_query.message.chat) || (u.my_chat_member && u.my_chat_member.chat);
          if (chat) this.seen.set(String(chat.id), { title: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '', type: chat.type, ts: Date.now() });
          if (u.message && u.message.text && typeof this.onMessage === 'function') {
            Promise.resolve(this.onMessage(u.message)).catch((err) => console.error('[telegram cmd]', err.message));
          }
          const cq = u.callback_query;
          if (cq && cq.data && cq.data.startsWith('ack:')) {
            const who = [cq.from && cq.from.first_name, cq.from && cq.from.last_name].filter(Boolean).join(' ') || (cq.from && cq.from.username) || 'Telegram';
            let msg = 'รับทราบแล้ว'; try { if (this.onAck) msg = this.onAck(Number(cq.data.slice(4)), who + ' (Telegram)') || msg; } catch (e) { msg = e.message; }
            this.api('answerCallbackQuery', { callback_query_id: cq.id, text: msg }, token).catch(() => {});
            if (cq.message) {
              const keep = ((cq.message.reply_markup && cq.message.reply_markup.inline_keyboard) || []).flat().filter((b) => b.url);
              this.api('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [[{ text: `👍 ${who} รับทราบแล้ว`, callback_data: 'noop' }, ...keep]] } }, token).catch(() => {});
            }
          }
        }
      } catch (e) { if (this.pollToken !== token) break; await new Promise((r) => setTimeout(r, 10000)); }
    }
  }
  restart() {
    const t = this.cfg().token || null;
    if (t === this.pollToken) return;
    this.pollToken = t; this.offset = 0;
    if (t) this.api('deleteWebhook', {}, t).catch(() => {}).finally(() => this.poll(t));
  }
}
module.exports = { Telegram };
