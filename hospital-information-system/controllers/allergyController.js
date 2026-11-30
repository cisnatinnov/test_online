const { Allergy, Identity } = require('../models');
const { apiResponse } = require('../middlewares/apiResponse');
const { audit } = require('../services/recordAudit');

const severities = ['mild', 'moderate', 'severe'];
const isUuid = value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

function accessibleIdentity(action) {
  return async (req, res, next) => {
    try {
      const { identityId } = req.params;
      const allowed = req.user.id === identityId;
      if (!allowed) await audit('patients', req.method === 'GET' ? 'read' : 'update', [isUuid(identityId) ? identityId : null], {}, 'denied');
      if (!allowed || !isUuid(identityId) || !await Identity.findByPk(identityId)) {
        return apiResponse(res, { status: 404, error: 'Identity not found' });
      }
      return await action(req, res, identityId);
    } catch (error) {
      return next(error);
    }
  };
}

exports.list = accessibleIdentity(async (req, res, identityId) => {
  const allergies = await Allergy.findAll({ where: { identity_id: identityId }, order: [['createdAt', 'ASC']] });
  return apiResponse(res, { data: allergies });
});

function readFields(body) {
  const { allergen_name, severity, reaction_notes } = body;
  if (typeof allergen_name !== 'string' || !allergen_name.trim() || allergen_name.trim().length > 255 ||
      !severities.includes(severity) || (reaction_notes != null && typeof reaction_notes !== 'string')) return null;
  return { allergen_name: allergen_name.trim(), severity, reaction_notes: reaction_notes?.trim() || null };
}

exports.create = accessibleIdentity(async (req, res, identityId) => {
  const fields = readFields(req.body);
  if (!fields) return apiResponse(res, { status: 400, error: 'A valid allergen name and severity are required' });
  const allergy = await Allergy.create({ ...fields, identity_id: identityId });
  return apiResponse(res, { status: 201, data: allergy });
});

exports.update = accessibleIdentity(async (req, res, identityId) => {
  const { allergyId } = req.params;
  const allergy = isUuid(allergyId) && await Allergy.findOne({ where: { id: allergyId, identity_id: identityId } });
  if (!allergy) return apiResponse(res, { status: 404, error: 'Allergy not found' });
  const fields = readFields(req.body);
  if (!fields) return apiResponse(res, { status: 400, error: 'A valid allergen name and severity are required' });
  await allergy.update(fields);
  return apiResponse(res, { data: allergy });
});

exports.remove = accessibleIdentity(async (req, res, identityId) => {
  const { allergyId } = req.params;
  const deleted = isUuid(allergyId) && await Allergy.destroy({ where: { id: allergyId, identity_id: identityId } });
  if (!deleted) return apiResponse(res, { status: 404, error: 'Allergy not found' });
  return apiResponse(res, { data: { id: allergyId } });
});
