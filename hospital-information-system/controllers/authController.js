const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { sequelize, User, TwoFactorCode, Identity, AuditEvent } = require('../models');
const { getMailTransporter } = require('../middlewares/mailTransporter');
const { apiResponse } = require('../middlewares/apiResponse');
const { randomInt } = require('node:crypto');
const { availableChannels, sendPhoneCode } = require('../services/twoFactorDelivery');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_TEMP_SECRET = process.env.JWT_TEMP_SECRET;
const SALT_ROUNDS = 10;

const userSafeFields = ['id', 'username', 'email', 'phone', 'role'];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MAX_USERNAME_LENGTH = 50;
const MAX_EMAIL_LENGTH = 255;
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 100;

exports.register = async (req, res) => {
  const { username, email, password, phone, nik, name, gender, birthplace, birthdate, height, address } = req.body;
  try {
    if (!username || !email || !password) {
      return apiResponse(res, { error: 'Username, email, dan password harus diisi', status: 400 });
    }
    if (username.length > MAX_USERNAME_LENGTH) {
      return apiResponse(res, { error: `Username maksimal ${MAX_USERNAME_LENGTH} karakter`, status: 400 });
    }
    if (email.length > MAX_EMAIL_LENGTH) {
      return apiResponse(res, { error: `Email maksimal ${MAX_EMAIL_LENGTH} karakter`, status: 400 });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return apiResponse(res, { error: `Password maksimal ${MAX_PASSWORD_LENGTH} karakter`, status: 400 });
    }
    if (!EMAIL_REGEX.test(email)) {
      return apiResponse(res, { error: 'Format email tidak valid', status: 400 });
    }
    if (phone != null && phone !== '' && (typeof phone !== 'string' || !/^\+[1-9]\d{6,14}$/.test(phone))) {
      return apiResponse(res, { error: 'Phone number must include a country code, for example +6281234567890', status: 400 });
    }
    if (password.length < 8) {
      return apiResponse(res, { error: 'Password minimal 8 karakter', status: 400 });
    }
    if (!/[A-Z]/.test(password)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 huruf kapital', status: 400 });
    }
    if (!/[a-z]/.test(password)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 huruf kecil', status: 400 });
    }
    if (!/[0-9]/.test(password)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 angka', status: 400 });
    }
    if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 simbol', status: 400 });
    }

    const existing = await User.findOne({
      where: { [Op.or]: [{ username }, { email }] },
    });
    if (existing) {
      return apiResponse(res, { error: 'Registrasi gagal', status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await sequelize.transaction(async transaction => {
      const account = await User.create({ username, email, password: hashedPassword, phone: phone || null, role: 'user' }, { transaction });
      if (name) {
        await Identity.create({
          user_id: account.id,
          nik: nik || null,
          name,
          height: height ? Number(height) : null,
          gender: gender || null,
          birthplace: birthplace || null,
          birthdate: birthdate || null,
          address: address || null,
        }, { transaction });
      }
      await AuditEvent.create({ user_id: account.id, resource: 'patients', record_id: account.id,
        action: 'create', outcome: 'allowed' }, { transaction });
      return account;
    });

    const token = jwt.sign({ id: user.id, username: user.username, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    const userData = {};
    userSafeFields.forEach((f) => { userData[f] = user[f]; });
    return apiResponse(res, { data: { token, user: userData } });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};

exports.login = async (req, res) => {
  const { username, password } = req.body;
  try {
    if (!username || !password) {
      return apiResponse(res, { error: 'Username dan password harus diisi', status: 400 });
    }

    const user = await User.findOne({
      where: { [Op.or]: [{ username }, { email: username }] },
    });
    if (!user) {
      return apiResponse(res, { error: 'Username/email atau password salah', status: 401 });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return apiResponse(res, { error: 'Username/email atau password salah', status: 401 });
    }

    const tempToken = jwt.sign(
      { id: user.id, username: user.username, email: user.email, phone: user.phone, role: user.role },
      JWT_TEMP_SECRET,
      { expiresIn: '15m' }
    );

    const channels = availableChannels(user);
    if (!channels.length) return apiResponse(res, { error: 'No verification delivery method is available for this account.', status: 503 });

    return apiResponse(res, { data: { require2fa: true, tempToken, channels } });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};

function get2FAMailContent(code, lang) {
  const l = (lang || 'en-GB').startsWith('id') ? 'id' : 'en';
  if (l === 'id') {
    return {
      subject: 'Kode Verifikasi 2FA - Hospital Information System',
      html: `<h2>Kode Verifikasi 2FA</h2><p>Gunakan kode berikut untuk masuk:</p><h1 style="letter-spacing:5px;font-size:32px;">${code}</h1><p>Kode berlaku 5 menit.</p>`,
    };
  }
  return {
    subject: '2FA Verification Code - Hospital Information System',
    html: `<h2>2FA Verification Code</h2><p>Use the following code to log in:</p><h1 style="letter-spacing:5px;font-size:32px;">${code}</h1><p>This code expires in 5 minutes.</p>`,
  };
}

exports.send2FA = async (req, res) => {
  const { tempToken, channel = 'email', lang } = req.body;
  if (!['email', 'sms', 'whatsapp'].includes(channel)) {
    return apiResponse(res, { error: 'Invalid verification delivery method.', status: 400 });
  }
  try {
    const decoded = jwt.verify(tempToken, JWT_TEMP_SECRET);
    const user = await User.findByPk(decoded.id, { attributes: ['id', 'email', 'phone'] });
    if (!user || !availableChannels(user).includes(channel)) {
      return apiResponse(res, { error: 'Verification delivery method is unavailable.', status: 400 });
    }
    const code = String(randomInt(100000, 1000000));
    const language = typeof lang === 'string' ? lang : undefined;
    const destination = channel === 'email' ? user.email : user.phone;

    try {
      if (channel === 'email') {
        const mt = await getMailTransporter();
        if (!mt) throw new Error('SMTP unavailable');
        const mailContent = get2FAMailContent(code, language);
        await mt.sendMail({
          from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
          to: destination,
          subject: mailContent.subject,
          html: mailContent.html,
        });
      } else {
        await sendPhoneCode(channel, destination, code, language);
      }
    } catch {
      console.error('[2FA] Code delivery failed for channel:', channel);
      return apiResponse(res, { error: 'Could not send verification code. Try again or choose another method.', status: 502 });
    }

    await TwoFactorCode.create({
      user_id: decoded.id,
      code,
      expires_at: new Date(Date.now() + 5 * 60 * 1000),
      channel,
    });

    return apiResponse(res, { data: { sentTo: destination, channel } });
  } catch (err) {
    console.error('[2FA send-2fa] Error:', err.message);
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return apiResponse(res, { error: 'Token tidak valid', status: 400 });
    }
    return apiResponse(res, { error: 'Gagal mengirim kode', status: 500 });
  }
};

exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  try {
    if (!currentPassword || !newPassword) {
      return apiResponse(res, { error: 'Current password and new password are required', status: 400 });
    }
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return apiResponse(res, { error: `Password maksimal ${MAX_PASSWORD_LENGTH} karakter`, status: 400 });
    }
    if (newPassword.length < 8) {
      return apiResponse(res, { error: 'Password minimal 8 karakter', status: 400 });
    }
    if (!/[A-Z]/.test(newPassword)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 huruf kapital', status: 400 });
    }
    if (!/[a-z]/.test(newPassword)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 huruf kecil', status: 400 });
    }
    if (!/[0-9]/.test(newPassword)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 angka', status: 400 });
    }
    if (!/[!@#$%^&*(),.?":{}|<>]/.test(newPassword)) {
      return apiResponse(res, { error: 'Password harus memiliki minimal 1 simbol', status: 400 });
    }

    const user = await User.findByPk(req.user.id);
    if (!user) {
      return apiResponse(res, { error: 'User tidak ditemukan', status: 404 });
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return apiResponse(res, { error: 'Current password is incorrect', status: 401 });
    }

    const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await user.update({ password: hashedPassword });

    return apiResponse(res, { data: { message: 'Password changed successfully' } });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};

exports.verify2FA = async (req, res) => {
  const { tempToken, code } = req.body;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return apiResponse(res, { error: 'Kode 2FA tidak valid atau sudah kadaluarsa', status: 401 });
  }
  try {
    const decoded = jwt.verify(tempToken, JWT_TEMP_SECRET);

    const codeRecord = await TwoFactorCode.findOne({
      where: {
        user_id: decoded.id,
        code,
        used: false,
        expires_at: { [Op.gt]: new Date() },
      },
      order: [['createdAt', 'DESC']],
    });

    if (!codeRecord) {
      return apiResponse(res, { error: 'Kode 2FA tidak valid atau sudah kadaluarsa', status: 401 });
    }

    const [consumed] = await TwoFactorCode.update({ used: true }, {
      where: { id: codeRecord.id, used: false, expires_at: { [Op.gt]: new Date() } },
    });
    if (!consumed) return apiResponse(res, { error: 'Kode 2FA tidak valid atau sudah kadaluarsa', status: 401 });

    const user = await User.findByPk(decoded.id, {
      attributes: userSafeFields,
    });
    if (!user) {
      return apiResponse(res, { error: 'User tidak ditemukan', status: 401 });
    }
    const token = jwt.sign({ id: user.id, username: user.username, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    const userData = {};
    userSafeFields.forEach((f) => { userData[f] = user[f]; });
    return apiResponse(res, { data: { token, user: userData } });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};
