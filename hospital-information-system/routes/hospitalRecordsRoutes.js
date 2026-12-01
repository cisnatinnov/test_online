const express = require('express');
const authenticateToken = require('../middlewares/authenticate');
const authorize = require('../middlewares/authorize');
const { Op, col, fn, where } = require('sequelize');
const { Identity, User } = require('../models');
const { apiResponse } = require('../middlewares/apiResponse');
const { resources, readScope, addAvailableStock } = require('../services/hospitalRecords');
const { workflows, mutate } = require('../services/hospitalWorkflows');
const { audit } = require('../services/recordAudit');
const emrRecords = require('../services/emrRecords');
const menu = require('../config/hospitalAccess.json');

const router = express.Router();
const roles = new Map(Object.entries(Object.assign({}, ...Object.values(menu))));
const audited = { patients: 'patients', patient_accounts: 'patients', encounters: 'encounters', billable_encounters: 'encounters' };
const identityColumns = ['identity_id', 'id_identity', 'patient_id'];
router.use(authenticateToken);

router.get('/identity/options', authorize('receptionist', 'nurse'), async (req, res, next) => {
  const resource = req.query.resource;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  const registration = resource === 'patients' && req.user.role === 'receptionist';
  if (!registration && !(req.user.role === 'nurse' && ['vital_signs', 'patient_allergies'].includes(resource)) &&
      !(req.user.role === 'receptionist' && resource === 'appointments')) {
    return apiResponse(res, { error: 'Access denied.', status: 403 });
  }
  try {
    const pattern = '%' + search.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%';
    const rows = await User.findAll({
      attributes: ['id', 'username'],
      where: {
        role: 'user',
        ...(search ? { [Op.or]: [
          where(fn('LOWER', col('User.username')), { [Op.like]: pattern }),
          where(fn('LOWER', col('Identity.name')), { [Op.like]: pattern }),
        ] } : {}),
      },
      include: [{ model: Identity, attributes: ['name'], required: !registration }],
      subQuery: false,
      order: [['username', 'ASC']],
      limit: 50,
    });
    await audit('patients', 'read', rows.map(row => row.id));
    res.set('Cache-Control', 'no-store');
    return apiResponse(res, { data: rows.map(row => ({ id: row.id, name: row.Identity?.name || row.username, username: row.username })) });
  } catch (error) {
    return next(error);
  }
});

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
    const isEmr = Object.hasOwn(menu.emr, resource);
    const patientId = req.query.patient_id;
    if (patientId !== undefined && (!isEmr || typeof patientId !== 'string' ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(patientId))) {
      return apiResponse(res, { error: 'Invalid patient filter.', status: 400 });
    }
    const emr = isEmr ? emrRecords(resource, model, req.user, scope.where, patientId) : null;
    const { count, rows } = await model.findAndCountAll({
      attributes: emr ? [...columns, emr.patientAttribute] : columns,
      include,
      ...scope,
      ...(emr ? { where: emr.where } : {}),
      order: emr?.order || [['createdAt', 'DESC'], [key, 'DESC']],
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
    const identityField = emr ? 'emr_patient_id' : identityColumns.find(field => responseFields.includes(field));
    if (identityField) {
      const ids = [...new Set(entries.map(row => row[identityField]).filter(Boolean))];
      const accounts = await User.findAll({
        attributes: ['id', 'username'], where: { id: ids },
        include: [{ model: Identity, attributes: ['name'] }],
      });
      await audit('patients', 'read', accounts.map(account => account.id));
      const names = new Map(accounts.map(account => [account.id, account.Identity?.name || account.username]));
      for (const row of entries) row.patient_name = names.get(row[identityField]) ?? null;
    }
    res.set('Cache-Control', 'no-store');
    return apiResponse(res, { data: { fields: identityField ? [...responseFields, 'patient_name'] : responseFields,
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
