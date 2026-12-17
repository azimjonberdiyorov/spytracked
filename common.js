const { createClient } = require('@supabase/supabase-js');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID);
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cut = (s, n = 1500) => (s && s.length > n ? s.slice(0, n) + '…' : s);
const fmt = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Tashkent', hour12: false });

async function tg(method, params = {}) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const j = await r.json();
    if (!j.ok) console.error('TG error', method, j.description);
    return j;
  } catch (e) {
    console.error('TG fail', method, e.message);
    return { ok: false };
  }
}

const MEDIA = {
  photo: ['sendPhoto', 'photo'], video: ['sendVideo', 'video'], voice: ['sendVoice', 'voice'],
  video_note: ['sendVideoNote', 'video_note'], document: ['sendDocument', 'document'],
  audio: ['sendAudio', 'audio'], animation: ['sendAnimation', 'animation'], sticker: ['sendSticker', 'sticker'],
};

// Media yuklab olinmaydi: faqat file_id orqali qayta yuboriladi
async function sendMedia(chatId, type, fileId) {
  const m = MEDIA[type];
  if (!m || !fileId) return { ok: false };
  return tg(m[0], { chat_id: chatId, [m[1]]: fileId });
}

module.exports = { supabase, BOT_TOKEN, ADMIN_ID, esc, cut, fmt, tg, sendMedia };
