const { Op, literal } = require('sequelize');
const { sequelize } = require('../models');

// Only fixed table/column identifiers below enter the ranking query.
const layouts = {
  encounters: { links: 'JOIN appointments a ON a.id = r.appointment_id', patient: 'a.patient_id', date: 'encounter_date' },
  encounter_diagnoses: { child: true },
  lab_orders: { child: true },
  vital_signs: { patient: 'r.id_identity' },
  bmi: { patient: 'r.id_identity' },
  patient_allergies: { patient: 'r.identity_id' },
};

function emrRecords(resource, model, user, scopedWhere, patientId) {
  const layout = layouts[resource];
  const patient = layout.child ? 'a.patient_id' : layout.patient;
  const links = layout.child
    ? 'JOIN encounters e ON e.id = r.encounter_id JOIN appointments a ON a.id = e.appointment_id'
    : layout.links || '';
  const table = model.getTableName();
  const primary = sequelize.getQueryInterface().quoteIdentifier(model.name);
  const day = layout.date || 'createdAt';
  const patientColumn = literal(`(SELECT ${patient} FROM "${table}" r ${links} WHERE r.id = ${primary}.id)`);
  const condition = patientId
    ? sequelize.where(patientColumn, patientId)
    : latestCondition();

  function latestCondition() {
    // Rank within the same assignment boundary used by the outer list.
    const assigned = links && user.role === 'doctor' ? `WHERE a.doctor_id = ${sequelize.escape(user.id)}` : '';
    return { id: { [Op.in]: literal(`(
      SELECT ranked.id FROM (
        SELECT r.id, ROW_NUMBER() OVER (PARTITION BY ${patient} ORDER BY r."${day}" DESC, r."createdAt" DESC, r.id DESC) AS rank
        FROM "${table}" r ${links} ${assigned}
      ) ranked WHERE ranked.rank = 1
    )`) } };
  }

  return {
    where: { [Op.and]: [scopedWhere || {}, condition] },
    patientAttribute: [patientColumn, 'emr_patient_id'],
    order: [[day, 'DESC'], ['id', 'DESC']],
  };
}

module.exports = emrRecords;
