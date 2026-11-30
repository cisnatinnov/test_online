const { AsyncLocalStorage } = require('node:async_hooks');
const AuditEvent = require('../models/AuditEvent');

const actor = new AsyncLocalStorage();

function auditContext(req, res, next) {
  actor.run(req.user.id, next);
}

async function audit(resource, action, ids, options = {}, outcome = 'allowed') {
  const userId = actor.getStore();
  if (!userId || !ids.length) return;
  await AuditEvent.bulkCreate([...new Set(ids)].map(id => ({
    user_id: userId, resource, action, record_id: id, outcome,
  })), { transaction: options.transaction });
}

function auditModel(model, resource, key) {
  model.addHook('afterFind', async (result, options) => {
    const rows = Array.isArray(result) ? result : [result];
    await audit(resource, 'read', rows.map(row => row?.[key]).filter(Boolean), options);
  });
  for (const action of ['create', 'update', 'destroy']) {
    model.addHook('after' + action[0].toUpperCase() + action.slice(1), async (row, options) => {
      await audit(resource, action, [row[key]], options);
    });
  }
}

module.exports = { auditContext, audit, auditModel };
