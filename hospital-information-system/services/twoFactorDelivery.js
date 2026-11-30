const phoneGateways = {
  sms: ['SMS_API_URL', 'SMS_API_KEY'],
  whatsapp: ['WHATSAPP_API_URL', 'WHATSAPP_API_KEY'],
};

function availableChannels(user) {
  const channels = [];
  if (user.email && process.env.EMAIL_HOST?.trim()) channels.push('email');
  if (/^\+[1-9]\d{6,14}$/.test(user.phone || '')) {
    for (const [channel, [url]] of Object.entries(phoneGateways)) {
      if (process.env[url]?.trim()) channels.push(channel);
    }
  }
  return channels;
}

async function sendPhoneCode(channel, phone, code, lang) {
  const [url, key] = phoneGateways[channel];
  const message = lang?.startsWith('id')
    ? `Kode verifikasi 2FA Anda: ${code}. Berlaku 5 menit.`
    : `Your verification code is ${code}. It expires in 5 minutes.`;
  const headers = { 'Content-Type': 'application/json' };
  if (process.env[key]) headers.Authorization = `Bearer ${process.env[key]}`;
  const response = await fetch(process.env[url].trim(), {
    method: 'POST', headers, body: JSON.stringify({ phone, message }),
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Phone gateway rejected the message');
}

module.exports = { availableChannels, sendPhoneCode };
