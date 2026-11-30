jest.mock('../config/database', () => {
  const { Sequelize } = require('sequelize');
  return new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
});

process.env.JWT_SECRET = '2fa-test-session-secret';
process.env.JWT_TEMP_SECRET = '2fa-test-temporary-secret';
const bcrypt = require('bcryptjs');
const { sequelize, User, TwoFactorCode } = require('../models');
const auth = require('../controllers/authController');

function call(handler, body) {
  return new Promise((resolve, reject) => {
    const response = {
      status(code) { this.code = code; return this; },
      json(payload) { resolve({ status: this.code, ...payload }); },
    };
    handler({ body }, response).catch(reject);
  });
}

const credentials = { username: 'phone-test', password: 'InitialPass!9' };
const phone = '+6281234567890';
let originalEnv;
let originalFetch;

beforeAll(async () => {
  originalEnv = { ...process.env };
  originalFetch = global.fetch;
  Object.assign(process.env, {
    EMAIL_HOST: 'smtp.example.test',
    SMS_API_URL: 'https://sms.example.test/send',
    SMS_API_KEY: 'fixture-key',
    WHATSAPP_API_URL: 'https://wa.example.test/send',
  });
  await sequelize.sync();
  await User.create({ username: credentials.username, password: await bcrypt.hash(credentials.password, 4),
    email: 'phone@example.test', phone });
});

afterAll(async () => {
  process.env = originalEnv;
  global.fetch = originalFetch;
  await sequelize.close();
});

test('offers and delivers verification by either configured phone channel', async () => {
  const { data } = await call(auth.login, credentials);
  expect(data.channels).toEqual(['email', 'sms', 'whatsapp']);
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  for (const channel of ['sms', 'whatsapp']) {
    const sent = await call(auth.send2FA, { tempToken: data.tempToken, channel, phone: '+19999999999' });
    expect(sent.data).toEqual({ sentTo: phone, channel });
    const [url, request] = global.fetch.mock.calls.at(-1);
    expect(url).toBe(channel === 'sms' ? process.env.SMS_API_URL : process.env.WHATSAPP_API_URL);
    if (channel === 'sms') expect(request.headers.Authorization).toBe('Bearer fixture-key');
    const payload = JSON.parse(request.body);
    expect(payload.phone).toBe(phone);
    const code = payload.message.match(/\b\d{6}\b/)[0];
    expect((await call(auth.verify2FA, { tempToken: data.tempToken, code })).data.token).toBeTruthy();
    expect((await call(auth.verify2FA, { tempToken: data.tempToken, code })).status).toBe(401);
  }
});

test('rejects unsupported and unconfigured channels and saves no code on delivery failure', async () => {
  delete process.env.SMS_API_URL;
  const { data } = await call(auth.login, credentials);
  expect(data.channels).toEqual(['email', 'whatsapp']);
  const before = await TwoFactorCode.count();
  global.fetch = jest.fn().mockResolvedValue({ ok: false });
  for (const channel of ['push', 'sms']) {
    expect((await call(auth.send2FA, { tempToken: data.tempToken, channel })).status).toBe(400);
  }
  expect(global.fetch).not.toHaveBeenCalled();
  expect((await call(auth.send2FA, { tempToken: data.tempToken, channel: 'whatsapp' })).status).toBe(502);
  expect(await TwoFactorCode.count()).toBe(before);
});
