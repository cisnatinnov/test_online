const { Op, fn, col } = require('sequelize');
const m = require('../models');
const { audit } = require('./recordAudit');

const patientFields = ['user_id', 'name', 'nik', 'gender', 'birthplace', 'birthdate', 'address', 'height', 'blood_type', 'medical_record_number', 'emergency_contact'];
const staffRoles = ['doctor', 'nurse', 'receptionist', 'pharmacist'];
const incoming = ['pending', 'partially_dispensed'];
const patientAccount = { model: m.User, attributes: [], required: true, where: { role: 'user' } };

const resources = {
  users: { model: m.User, fields: ['id', 'username', 'email', 'phone', 'role'] },
  clinical_templates: { model: m.ClinicalTemplate },
  patient_accounts: { model: m.User, fields: ['id', 'username', 'email', 'phone'] },
  doctor_directory: { model: m.User, fields: ['id', 'username'] },
  patients: { model: m.Identity, key: 'user_id', fields: patientFields, include: [patientAccount] },
  staff_profiles: {
    model: m.Identity, key: 'user_id',
    fields: ['user_id', 'name', 'specialization', 'license_number'],
    include: [{ model: m.User, attributes: ['role'], required: true, where: { role: staffRoles } }],
  },
  audit_events: { model: m.AuditEvent },
  appointments: { model: m.Appointment, fields: ['id', 'patient_id', 'doctor_id', 'scheduled_at', 'queue_number', 'visit_type', 'status'] },
  my_appointments: {
    model: m.Appointment, fields: ['id', 'doctor_id', 'scheduled_at', 'queue_number', 'status'],
    include: [{ model: m.User, as: 'doctor', attributes: ['id', 'username'],
      include: [{ model: m.Identity, attributes: ['name', 'specialization'] }] }],
  },
  encounters: { model: m.Encounter },
  encounter_diagnoses: { model: m.EncounterProblem },
  vital_signs: { model: m.VitalSigns },
  patient_allergies: { model: m.Allergy },
  dispensing_allergies: { model: m.Allergy },
  lab_orders: { model: m.LabOrder },
  bmi: { model: m.BMI },
  medications: { model: m.Medication },
  medication_batches: { model: m.MedicationBatch },
  prescriptions: { model: m.Prescription },
  prescription_items: { model: m.PrescriptionItem },
  dispensing_logs: { model: m.DispensingLog },
  service_catalog: { model: m.ServiceCatalog },
  icd10_catalog: { model: m.Icd10Code },
  billable_encounters: { model: m.Encounter, fields: ['id', 'appointment_id', 'encounter_date'] },
  billable_services: { model: m.ServiceCatalog, fields: ['id', 'service_code', 'name', 'unit_price'] },
  billable_medications: { model: m.Medication, fields: ['id', 'sku', 'generic_name', 'price'] },
  invoices: { model: m.Invoice },
  invoice_items: { model: m.InvoiceItem },
  payments: { model: m.Payment },
};

const appointmentScope = user => ({
  model: m.Appointment, attributes: [], required: true, where: { doctor_id: user.id },
});
const encounterScope = user => ({
  model: m.Encounter, attributes: [], required: true, include: [appointmentScope(user)],
});

async function readScope(resource, user) {
  if (resource === 'my_appointments') return { where: { patient_id: user.id } };
  if (resource === 'patient_accounts') return { where: { role: 'user' } };
  if (resource === 'doctor_directory') return { where: { role: 'doctor' } };
  if (user.role === 'doctor') {
    switch (resource) {
      case 'appointments': return { where: { doctor_id: user.id } };
      case 'medications': return { projection: ['id', 'sku', 'generic_name', 'brand_name', 'dosage_form', 'strength'] };
      case 'encounters': return { include: [appointmentScope(user)] };
      case 'encounter_diagnoses':
      case 'lab_orders':
      case 'prescriptions': return { include: [encounterScope(user)] };
      case 'prescription_items':
        return { include: [{ model: m.Prescription, attributes: [], required: true, include: [encounterScope(user)] }] };
      case 'bmi':
      case 'vital_signs': {
        const assigned = await m.Appointment.findAll({
          attributes: ['patient_id'], where: { doctor_id: user.id }, group: ['patient_id'],
        });
        return { where: { id_identity: assigned.map(row => row.patient_id) } };
      }
    }
  }
  if (user.role === 'pharmacist') {
    if (resource === 'prescriptions') return { where: { status: incoming } };
    if (resource === 'prescription_items') {
      return { include: [{ model: m.Prescription, attributes: [], required: true, where: { status: incoming } }] };
    }
    if (resource === 'dispensing_allergies') {
      const orders = await m.Prescription.findAll({
        attributes: ['id'], where: { status: incoming },
        include: [{ model: m.Encounter, attributes: ['id'], required: true,
          include: [{ model: m.Appointment, attributes: ['patient_id'], required: true }] }],
      });
      await audit('encounters', 'read', orders.map(order => order.Encounter.id));
      return { where: { identity_id: [...new Set(orders.map(order => order.Encounter.Appointment.patient_id))] } };
    }
  }
  if (user.role === 'nurse' && resource === 'lab_orders') {
    return { projection: ['id', 'encounter_id', 'test_name', 'status', 'ordered_at'] };
  }
  if (resource === 'invoice_items') {
    return { projection: ['id', 'invoice_id', 'item_type', 'service_id', 'medication_id', 'quantity', 'unit_price', 'line_total'] };
  }
  return {};
}

async function addAvailableStock(entries) {
  const stock = await m.MedicationBatch.findAll({
    attributes: ['medication_id', [fn('SUM', col('quantity_on_hand')), 'available_stock']],
    where: { medication_id: entries.map(entry => entry.id), expiry_date: { [Op.gte]: new Date().toISOString().slice(0, 10) } },
    group: ['medication_id'],
    raw: true,
  });
  const quantities = new Map(stock.map(row => [row.medication_id, Number(row.available_stock)]));
  return entries.map(entry => ({ ...entry, available_stock: quantities.get(entry.id) ?? 0 }));
}

module.exports = { resources, patientFields, staffRoles, readScope, addAvailableStock };
