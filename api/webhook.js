const { Telegraf } = require('telegraf');
const { supabase, BOT_TOKEN, ADMIN_ID, esc, cut, fmt, tg, sendMedia } = require('../lib/common');

const WEB_APP_URL = (process.env.WEB_APP_URL || '').trim();
const NOTIFY_OWN_EDITS = process.env.NOTIFY_OWN_EDITS === 'true';
const bot = BOT_TOKEN ? new Telegraf(BOT_TOKEN) : null;
const connCache = new Map();

const openBtn = WEB_APP_URL.startsWith('https://')
  ? { inline_keyboard: [[{ text: 'SpyTracked ni ochish', web_app: { url: WEB_APP_URL } }]] }
  : undefined;

// ---------- yordamchilar ----------
const fullName = (u = {}) =>
  [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.title || "Noma'lum";

const who = (u = {}) =>
  `${esc(fullName(u))}${u.username ? ' (@' + esc(u.username) + ')' : ''} · ID: <code>${u.id ?? '?'}</code>`;

function getMedia(m = {}) {
  if (Array.isArray(m.photo) && m.photo.length) {
    const p = m.photo[m.photo.length - 1];
    return { type: 'photo', id: p.file_id, obj: p };
  }
  if (m.photo && typeof m.photo === 'object' && m.photo.file_id) {
    return { type: 'photo', id: m.photo.file_id, obj: m.photo };
  }
  for (const t of ['video', 'animation', 'voice', 'video_note', 'audio', 'document', 'sticker']) {
    if (m[t] && typeof m[t] === 'object') {
      return { type: t, id: m[t].file_id || null, obj: m[t] };
    }
  }
  return { type: null, id: null, obj: null };
}

function isViewOnceMsg(m = {}, media = {}) {
  const obj = media.obj || {};
  return Boolean(
    m.has_media_spoiler ||
      m.is_view_once ||
      m.view_once ||
      m.self_destruct ||
      m.ttl_seconds ||
      m.self_destruct_period ||
      obj.ttl_seconds ||
      obj.self_destruct_period ||
      obj.has_spoiler ||
      obj.is_view_once ||
      obj.view_once
  );
}

async function getConn(id) {
  if (!id) return null;
  if (connCache.has(id)) return connCache.get(id);
  try {
    const { data } = await supabase
      .from('business_connections')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (data) connCache.set(id, data);
    return data || null;
  } catch (e) {
    console.error('getConn error:', e?.message || e);
    return null;
  }
}

const okConn = (c) => Boolean(c && Number(c.user_id) === Number(ADMIN_ID) && c.is_enabled === true);

const say = (text, extra = {}) =>
  tg('sendMessage', { chat_id: ADMIN_ID, text, parse_mode: 'HTML', ...extra });

// ---------- business_connection ----------
async function onConnection(bc) {
  if (!bc || !bc.id || !bc.user) return;
  const enabled = bc.is_enabled === true;
  const rec = {
    id: bc.id,
    user_id: bc.user.id,
    user_chat_id: bc.user_chat_id ?? null,
    is_enabled: enabled,
    updated_at: new Date().toISOString(),
  };
  connCache.set(bc.id, rec);

  try {
    const { error } = await supabase.from('business_connections').upsert(rec);
    if (error) console.error('conn upsert:', error.message);
  } catch (e) {
    console.error('conn upsert fail:', e?.message || e);
  }

  if (Number(bc.user.id) === Number(ADMIN_ID)) {
    if (enabled) {
      await say("✅ Bot muvaffaqiyatli ulandi\n\nQo'llanma uchun bosing: /guide", {
        ...(openBtn ? { reply_markup: openBtn } : {}),
      });
    } else {
      await say('⚠️ Biznes kuzatuv uzildi.');
    }
  }
}

// ---------- business_message ----------
async function onMessage(msg) {
  if (!msg || !msg.chat) return;
  const conn = await getConn(msg.business_connection_id);
  if (!okConn(conn)) return;

  const media = getMedia(msg);
  const viewOnce = isViewOnceMsg(msg, media);
  const from = msg.from || {};
  const out = Number(from.id) === Number(ADMIN_ID);

  const row = {
    business_connection_id: msg.business_connection_id,
    chat_id: msg.chat.id,
    message_id: msg.message_id,
    chat_title: fullName(msg.chat),
    sender_id: from.id ?? null,
    sender_name: fullName(from),
    sender_username: from.username || null,
    is_outgoing: out,
    text: msg.text ?? msg.caption ?? null,
    media_type: media.type,
    file_id: media.id,
    is_view_once: viewOnce,
    sent_at: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
  };

  try {
    const { error } = await supabase.from('messages').upsert(row, { onConflict: 'chat_id,message_id' });
    if (error) console.error('msg upsert:', error.message);
  } catch (e) {
    console.error('msg upsert fail:', e?.message || e);
  }

  if (!out && viewOnce) {
    const typeLabel = media.type || 'media';
    await say(
      `🔥 <b>Bir martalik ${esc(typeLabel)}</b>\n\n👤 ${who(from)}` +
        (row.text ? `\n📝 ${esc(cut(row.text))}` : '')
    );

    if (media.id && ['photo', 'video', 'voice', 'video_note', 'animation', 'document'].includes(media.type)) {
      const res = await sendMedia(ADMIN_ID, media.type, media.id);
      if (!res?.ok) {
        await say('⚠️ Telegram ushbu bir martalik faylni qayta yuborishga ruxsat bermadi.');
      }
    } else {
      await say('ℹ️ Fayl ID kelmadi (Telegram Bot API bir martalik faylni cheklagan bo‘lishi mumkin).');
    }
  }
}

// ---------- edited_business_message ----------
async function onEdited(msg) {
  if (!msg || !msg.chat) return;
  const conn = await getConn(msg.business_connection_id);
  if (!okConn(conn)) return;

  const chatId = msg.chat.id;
  const from = msg.from || {};
  const newText = msg.text ?? msg.caption ?? null;
  const media = getMedia(msg);
  const editedAt = new Date((msg.edit_date || Date.now() / 1000) * 1000).toISOString();

  let old = null;
  try {
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('chat_id', chatId)
      .eq('message_id', msg.message_id)
      .maybeSingle();
    old = data || null;
  } catch (e) {
    console.error('edit select fail:', e?.message || e);
  }

  const out = old ? Boolean(old.is_outgoing) : Number(from.id) === Number(ADMIN_ID);
  const oldText = old ? old.text : null;

  try {
    if (old) {
      const hist = Array.isArray(old.edit_history) ? old.edit_history.slice() : [];
      hist.push({ text: old.text, at: editedAt });
      const upd = {
        old_text: old.text,
        text: newText,
        is_edited: true,
        edited_at: editedAt,
        edit_history: hist,
      };
      if (media.id) {
        upd.media_type = media.type;
        upd.file_id = media.id;
      }
      const { error } = await supabase.from('messages').update(upd).eq('id', old.id);
      if (error) console.error('edit update:', error.message);
    } else {
      const { error } = await supabase.from('messages').upsert(
        {
          business_connection_id: msg.business_connection_id,
          chat_id: chatId,
          message_id: msg.message_id,
          chat_title: fullName(msg.chat),
          sender_id: from.id ?? null,
          sender_name: fullName(from),
          sender_username: from.username || null,
          is_outgoing: out,
          text: newText,
          media_type: media.type,
          file_id: media.id,
          sent_at: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
          is_edited: true,
          old_text: null,
          edit_history: [],
          edited_at: editedAt,
        },
        { onConflict: 'chat_id,message_id' }
      );
      if (error) console.error('edit insert:', error.message);
    }
  } catch (e) {
    console.error('edit save fail:', e?.message || e);
  }

  if (out && !NOTIFY_OWN_EDITS) return;
  if (old && oldText === newText) return;

  await say(
    `✏️ <b>Xabar tahrirlandi</b>\n\n👤 ${who(from)}\n\n` +
      `<b>Eski matn:</b>\n${oldText ? esc(cut(oldText)) : '<i>bazada topilmadi</i>'}\n\n` +
      `<b>Yangi matn:</b>\n${newText ? esc(cut(newText)) : '<i>(matnsiz)</i>'}`
  );
}

// ---------- deleted_business_messages ----------
async function onDeleted(d) {
  if (!d || !d.chat) return;
  const conn = await getConn(d.business_connection_id);
  if (!okConn(conn)) return;

  const ids = Array.isArray(d.message_ids) ? d.message_ids : [];
  if (!ids.length) return;

  let rows = [];
  try {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('chat_id', d.chat.id)
      .in('message_id', ids);
    if (error) {
      console.error('del select:', error.message);
      return;
    }
    rows = data || [];
  } catch (e) {
    console.error('del select fail:', e?.message || e);
    return;
  }

  if (!rows.length) return;

  try {
    const { error: e2 } = await supabase
      .from('messages')
      .update({ is_deleted: true, deleted_at: new Date().toISOString() })
      .eq('chat_id', d.chat.id)
      .in('message_id', ids);
    if (e2) console.error('del update:', e2.message);
  } catch (e) {
    console.error('del update fail:', e?.message || e);
  }

  for (const r of rows) {
    if (r.is_deleted) continue;
    try {
      await say(
        `🗑 <b>Xabar o'chirildi</b>\n\n💬 Chat: ${who(d.chat)}\n` +
          `✍️ Yuboruvchi: ${r.is_outgoing ? 'siz' : esc(r.sender_name || '')}\n` +
          `🕒 Yuborilgan: ${fmt(r.sent_at)}\n` +
          (r.text ? `\n📝 ${esc(cut(r.text))}` : '') +
          (r.media_type ? `\n📎 Media: ${r.media_type}` : '')
      );
      if (r.file_id && r.media_type) {
        await sendMedia(ADMIN_ID, r.media_type, r.file_id);
      }
    } catch (e) {
      console.error('del notify fail:', e?.message || e);
    }
  }
}

// ---------- Telegraf: /start va /guide ----------
if (bot) {
  bot.start(async (ctx) => {
    if (Number(ctx.from?.id) !== Number(ADMIN_ID)) return;
    await ctx.reply(
      '👋 <b>Salom! SpyTracked ga xush kelibsiz.</b>\n\n' +
        'Imkoniyatlar:\n' +
        '• Barcha shaxsiy chatlardagi xabarlarni saqlash\n' +
        '• Tahrirlangan xabarlarni (eski va yangi matn) bildirish\n' +
        "• O'chirilgan xabarlarni matn va media bilan qaytarish\n" +
        '• Bir martalik foto/video/ovozli xabarlarni saqlash\n' +
        "• Mini App ichida to'liq yozishmalar tarixi\n\n" +
        "Qo'llanma uchun bosing: /guide",
      { parse_mode: 'HTML', ...(openBtn ? { reply_markup: openBtn } : {}) }
    );
  });

  bot.command('guide', async (ctx) => {
    if (Number(ctx.from?.id) !== Number(ADMIN_ID)) return;
    await ctx.reply(
      '📖 <b>Botni ulash</b>\n\n' +
        '1. Telegram → <b>Settings</b> → <b>Telegram Business</b> → <b>Chatbots</b> (Chat automation)\n' +
        "2. Bot username'ini kiriting va tanlang\n" +
        '3. Kerakli chatlarga ruxsat bering va tasdiqlang\n' +
        '4. Bot "✅ Bot muvaffaqiyatli ulandi" deb yozadi\n\n' +
        'Keyin /start ni bosib yoki quyidagi tugma orqali Mini App ni oching.',
      { parse_mode: 'HTML', ...(openBtn ? { reply_markup: openBtn } : {}) }
    );
  });

  bot.catch((e) => console.error('bot error:', e?.message || e));
}

// ---------- Vercel handler ----------
module.exports = async (req, res) => {
  try {
    if (req.method === 'POST') {
      let u = req.body;
      if (Buffer.isBuffer(u)) u = JSON.parse(u.toString('utf8'));
      if (typeof u === 'string') u = JSON.parse(u);

      if (u && typeof u === 'object') {
        try {
          if (u.business_connection) await onConnection(u.business_connection);
          else if (u.business_message) await onMessage(u.business_message);
          else if (u.edited_business_message) await onEdited(u.edited_business_message);
          else if (u.deleted_business_messages) await onDeleted(u.deleted_business_messages);
          else if (bot) await bot.handleUpdate(u);
        } catch (e) {
          console.error('handler error:', e?.message || e);
        }
      }
    }
  } catch (e) {
    console.error('webhook error:', e?.message || e);
  }
  return res.status(200).send('OK');
};
