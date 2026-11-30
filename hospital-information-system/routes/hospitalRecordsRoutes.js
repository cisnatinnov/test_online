const express = require('express');
const authenticateToken = require('../middlewares/authenticate');
const authorize = require('../middlewares/authorize');
const { Op } = require('sequelize');
const { Identity, User } = require('../models');
const { apiResponse } = require('../middlewares/apiResponse');
const { resources, readScope, addAvailableStock } = require('../services/hospitalRecords');
const { workflows, mutate } = require('../services/hospitalWorkflows');
const { audit } = require('../services/recordAudit');
const menu = require('../config/hospitalAccess.json');

const router = express.Router();
const roles = new Map(Object.entries(Object.assign({}, ...Object.values(menu))));
const audited = { patients: 'patients', patient_accounts: 'patients', encounters: 'encounters', billable_encounters: 'encounters' };
router.use(authenticateToken);

router.get('/:resource', async (req, res, next) => {
  const { resource } = req.params;
  if (!roles.has(resource)) return apiResponse(res, { error: 'Record type not found', status: 404 });

  try {
    if (!roles.get(resource).includes(req.user.role)) {
      if (Object.hasOwn(audited, resource)) await audit(audited[resource], 'read', [null], {}, 'denied');
      return apiResponse(res, { error: 'Access denied.', status: 403 });
    }
    const page = Number(req.query.page ?? 1);
    const pageSize = 25;
    if (!Number.isInteger(page) || page < 1 || page > Math.floor(2147483647 / pageSize)) {
      return apiResponse(res, { error: 'Invalid page number', status: 400 });
    }
    const { model, key = 'id', fields, include } = resources[resource];
    const { projection, ...scope } = await readScope(resource, req.user);
    const columns = projection || fields || Object.keys(model.getAttributes()).filter(field => field !== 'updatedAt');
    const { count, rows } = await model.findAndCountAll({
      attributes: columns,
      include,
      ...scope,
      order: [['createdAt', 'DESC'], [key, 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    if (resource === 'patient_accounts') await audit('patients', 'read', rows.map(row => row.id));
    if (resource === 'users') await audit('patients', 'read', rows.filter(row => row.role === 'user').map(row => row.id));
    const workflow = workflows[resource];
    const actions = ['create', 'update'].filter(action => workflow?.[action]?.includes(req.user.role));
    const stockView = resource === 'medications' && req.user.role === 'doctor';
    const responseFields = stockView ? [...columns, 'available_stock'] : resource === 'staff_profiles' ? [...columns, 'role']
      : resource === 'my_appointments' ? [...columns.filter(column => column !== 'doctor_id'), 'doctor', 'specialization'] : columns;
    const entries = rows.map(row => {
      const entry = row.get({ plain: true });
      if (resource === 'staff_profiles') return { ...entry, role: entry.User.role };
      if (resource === 'my_appointments') {
        const { doctor, doctor_id, ...appointment } = entry;
        return { ...appointment, doctor: doctor?.Identity?.name || doctor?.username,
          specialization: doctor?.Identity?.specialization };
      }
      return entry;
    });
    res.set('Cache-Control', 'no-store');
    return apiResponse(res, { data: { fields: responseFields,
      rows: stockView ? await addAvailableStock(entries) : entries, count, pageSize, actions, key } });
  } catch (error) {
    return next(error);
  }
});

router.get('/booking/doctors', authorize('user'), async (req, res, next) => {
  const specialization = req.query.specialization;
  if (specialization !== undefined && (typeof specialization !== 'string' || specialization.length > 150)) {
    return apiResponse(res, { error: 'Invalid specialization.', status: 400 });
  }
  try {
    const rows = await Identity.findAll({
      attributes: specialization ? ['user_id', 'name', 'specialization'] : ['specialization'],
      where: { specialization: specialization || { [Op.notIn]: [''] } },
      include: [{ model: User, attributes: [], required: true, where: { role: 'doctor' } }],
      ...(specialization ? { order: [['name', 'ASC'], ['user_id', 'ASC']] } : {
        raw: true, group: ['Identity.specialization'], order: [['specialization', 'ASC']],
      }),
    });
    res.set('Cache-Control', 'no-store');
    const data = specialization
      ? rows.map(row => ({ id: row.user_id, name: row.name }))
      : rows.map(row => row.specialization);
    return apiResponse(res, { data });
  } catch (error) {
    return next(error);
  }
});

function write(action) {
  return async (req, res, next) => {
    if (!roles.has(req.params.resource)) return apiResponse(res, { error: 'Record type not found', status: 404 });
    try {
      await mutate(req.params.resource, action, req);
      return apiResponse(res, { status: action === 'create' ? 201 : 200 });
    } catch (error) {
      const validation = ['SequelizeValidationError', 'SequelizeUniqueConstraintError', 'SequelizeForeignKeyConstraintError'];
      if (validation.includes(error.name)) return apiResponse(res, { error: 'Invalid or conflicting record data.', status: 400 });
      if (error.status) return apiResponse(res, { error: error.message, status: error.status });
      return next(error);
    }
  };
}

router.post('/:resource', write('create'));
router.patch('/:resource/:id', write('update'));
module.exports = router;
