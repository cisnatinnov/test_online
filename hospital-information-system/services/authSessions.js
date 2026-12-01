const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { AuthSession } = require('../models');

const IDLE_TIMEOUT = 15 * 60 * 1000;
const MAX_DURATION = 8 * 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function issueSession(user, { transaction } = {}) {
  const now = new Date();
  const expiresAt = new Date(Math.floor((now.getTime() + MAX_DURATION) / 1000) * 1000);
  await AuthSession.destroy({ where: { expires_at: { [Op.lte]: now } }, transaction });
  const session = await AuthSession.create({
    user_id: user.id, last_active_at: now, expires_at: expiresAt,
  }, { transaction });
  return jwt.sign({
    id: user.id, username: user.username, email: user.email, role: user.role,
    sid: session.id, iat: Math.floor(now.getTime() / 1000), exp: expiresAt.getTime() / 1000,
  }, process.env.JWT_SECRET);
}

async function touchSession({ id, sid }) {
  if (typeof sid !== 'string' || !uuid.test(sid)) return false;
  const now = new Date();
  const [active] = await AuthSession.update({ last_active_at: now }, {
    where: { id: sid, user_id: id, expires_at: { [Op.gt]: now },
      last_active_at: { [Op.gt]: new Date(now.getTime() - IDLE_TIMEOUT), [Op.lte]: now } },
  });
  if (active) return true;
  // Another request may have advanced the same session while this request was waiting.
  return Boolean(await AuthSession.count({
    where: { id: sid, user_id: id, expires_at: { [Op.gt]: now }, last_active_at: { [Op.gt]: now } },
  }));
}

module.exports = { issueSession, touchSession };
