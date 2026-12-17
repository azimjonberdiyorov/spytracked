const crypto = require('crypto');
const { supabase, BOT_TOKEN, ADMIN_ID, sendMedia } = require('../lib/common');

function verifyInitData(initData) {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dcs = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  const a = Buffer.from(calc, 'hex'), b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;
  try { return JSON.parse(params.get('user')); } catch { return null; }
}

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    body = body || {};

    const user = verifyInitData(req.headers['x-init-data'] || body.initData);
    if (!user || user.id !== ADMIN_ID) return res.status(403).json({ error: 'Forbidden' });

    if (body.action === 'chats') {
      const { data, error } = await supabase.rpc('get_chats');
      if (error) throw error;
      return res.status(200).json({ chats: data || [] });
    }

    if (body.action === 'messages') {
      const chatId = Number(body.chat_id);
      if (!chatId) return res.status(400).json({ error: 'chat_id kerak' });
      let q = supabase.from('messages').select('*').eq('chat_id', chatId)
        .order('sent_at', { ascending: false }).limit(200);
      if (body.before) q = q.lt('sent_at', body.before);
      const { data, error } = await q;
      if (error) throw error;
      return res.status(200).json({ messages: (data || []).reverse(), hasMore: (data || []).length === 200 });
    }

    if (body.action === 'resend') {
      const { data, error } = await supabase.from('messages').select('media_type,file_id')
        .eq('chat_id', Number(body.chat_id)).eq('message_id', Number(body.message_id)).maybeSingle();
      if (error) throw error;
      if (!data || !data.file_id) return res.status(404).json({ error: 'Media topilmadi' });
      const r = await sendMedia(ADMIN_ID, data.media_type, data.file_id);
      return res.status(200).json({ ok: !!r.ok });
    }

    return res.status(400).json({ error: 'Noma\'lum action' });
  } catch (e) {
    console.error('messages api error', e);
    return res.status(500).json({ error: 'Server xatosi' });
  }
};
