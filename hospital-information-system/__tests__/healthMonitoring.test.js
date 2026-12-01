// Real routes, controllers, middleware, models, and transactions; disposable database.
jest.mock('../config/database', () => {
  const { Sequelize } = require('sequelize');
  return new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
});
process.env.JWT_SECRET = 'isolated-feature-test-secret';
process.env.JWT_TEMP_SECRET = 'isolated-temporary-test-secret';
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { issueSession } = require('../services/authSessions');
const models = require('../models');
const { sequelize, User, Identity, BMI, VitalSigns, BloodSugar } = models;
const { app } = require('../server');
let token, otherToken, identity;
const call = (method, path, body, auth = token) => {
  const req = request(app)[method](`/api${path}`).set('Authorization', `Bearer ${auth}`);
  return body === undefined ? req : req.send(body);
};
beforeAll(async () => {
  await sequelize.sync({ force: true });
  const users = await User.bulkCreate([
    { username: 'flow-user', email: 'flow@example.test', password: 'unused', role: 'user' },
    { username: 'other-user', email: 'other@example.test', password: 'unused', role: 'user' },
  ]);
  [token, otherToken] = await Promise.all(users.map(user => issueSession(user)));
  identity = await Identity.create({ user_id: users[0].id, name: 'Test patient', height: 170, birthdate: '1995-05-15', gender: 'male' });
});

test('server expires idle sessions and enforces the eight-hour limit despite recent activity', async () => {
  const activeToken = await issueSession(await User.findByPk(identity.user_id));
  const { sid, iat, exp } = jwt.decode(activeToken);
  expect(exp - iat).toBe(8 * 60 * 60);
  expect((await call('post', '/session/activity', undefined, activeToken)).status).toBe(204);
  await models.AuthSession.update({ last_active_at: new Date(Date.now() - 15 * 60 * 1000) }, { where: { id: sid } });
  expect((await call('post', '/session/activity', undefined, activeToken)).status).toBe(401);
  await models.AuthSession.update({ last_active_at: new Date(), expires_at: new Date(Date.now() - 1) }, { where: { id: sid } });
  expect((await call('get', '/identities', undefined, activeToken)).status).toBe(401);
});
afterAll(() => sequelize.close());

test('health recording keeps only the latest BMI and vitals current and isolates patients', async () => {
  for (const weight of [65, 68]) expect((await call('post', '/bmi', { identity_id: identity.user_id, weight })).status).toBe(200);
  expect(await BMI.count({ where: { id_identity: identity.user_id, status: 'current' } })).toBe(1);
  expect(await BMI.count({ where: { id_identity: identity.user_id, status: 'past' } })).toBe(1);
  expect((await call('post', '/bmi', { identity_id: identity.user_id, weight: 70 }, otherToken)).status).toBe(404);
  for (const heart_rate of [70, 72]) expect((await call('post', '/vital-signs', { identity_id: identity.user_id, heart_rate, systolic: 120, diastolic: 80, temperature: 36.8, spo2: 98, respiratory_rate: 16 })).status).toBe(200);
  expect(await VitalSigns.count({ where: { id_identity: identity.user_id, status: 'current' } })).toBe(1);
  for (const sugar of [90, 95]) expect((await call('post', '/bloodsugar', { identity_id: identity.user_id, sugar })).status).toBe(200);
  expect(await BloodSugar.count({ where: { id_identity: identity.user_id, status: 'current' } })).toBe(1);
});
