const sequelize = require('../config/database');
const User = require('./User');
const TwoFactorCode = require('./TwoFactorCode');
const Identity = require('./Identity');
const BMI = require('./BMI');
const BloodSugar = require('./BloodSugar');
const VitalSigns = require('./VitalSigns');
const HealthTraffic = require('./HealthTraffic');

const Allergy = require('./Allergy');
const Appointment = require('./Appointment');
const Encounter = require('./Encounter');
const Icd10Code = require('./Icd10Code');
const EncounterProblem = require('./EncounterProblem');

const LabOrder = require('./LabOrder');
const Medication = require('./Medication');
const MedicationBatch = require('./MedicationBatch');
const Prescription = require('./Prescription');
const PrescriptionItem = require('./PrescriptionItem');
const DispensingLog = require('./DispensingLog');
const { ServiceCatalog, Invoice, InvoiceItem, Payment } = require('./billing');
const AuditEvent = require('./AuditEvent');
const ClinicalTemplate = require('./ClinicalTemplate');
const AuthSession = require('./AuthSession');
const { auditModel } = require('../services/recordAudit');

User.hasMany(TwoFactorCode, { foreignKey: 'user_id' });
TwoFactorCode.belongsTo(User, { foreignKey: 'user_id' });

User.hasOne(Identity, { foreignKey: 'user_id' });
Identity.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });

Identity.hasMany(BMI, { foreignKey: 'id_identity' });
BMI.belongsTo(Identity, { foreignKey: 'id_identity' });

Identity.hasMany(BloodSugar, { foreignKey: 'id_identity' });
BloodSugar.belongsTo(Identity, { foreignKey: 'id_identity' });

Identity.hasMany(VitalSigns, { foreignKey: 'id_identity' });
VitalSigns.belongsTo(Identity, { foreignKey: 'id_identity' });

Identity.hasMany(Allergy, { as: 'allergies', foreignKey: 'identity_id' });
Allergy.belongsTo(Identity, { foreignKey: 'identity_id', onDelete: 'CASCADE' });

Appointment.belongsTo(User, { as: 'patient', foreignKey: 'patient_id', onDelete: 'RESTRICT' });
Appointment.belongsTo(User, { as: 'doctor', foreignKey: 'doctor_id', onDelete: 'RESTRICT' });
Appointment.hasMany(Encounter, { foreignKey: 'appointment_id' });
Encounter.belongsTo(Appointment, { foreignKey: 'appointment_id', onDelete: 'RESTRICT' });
Encounter.hasMany(EncounterProblem, { foreignKey: 'encounter_id' });
EncounterProblem.belongsTo(Encounter, { foreignKey: 'encounter_id', onDelete: 'RESTRICT' });
EncounterProblem.belongsTo(Icd10Code, { as: 'diagnosis', foreignKey: 'icd10_code', targetKey: 'code', onDelete: 'RESTRICT' });

VitalSigns.belongsTo(User, { as: 'recorder', foreignKey: 'recorded_by', onDelete: 'RESTRICT' });

Encounter.hasMany(LabOrder, { foreignKey: 'encounter_id' });
LabOrder.belongsTo(Encounter, { foreignKey: 'encounter_id', onDelete: 'RESTRICT' });

Medication.hasMany(MedicationBatch, { foreignKey: 'medication_id' });
MedicationBatch.belongsTo(Medication, { foreignKey: 'medication_id', onDelete: 'RESTRICT' });

Encounter.hasMany(Prescription, { foreignKey: 'encounter_id' });
Prescription.belongsTo(Encounter, { foreignKey: 'encounter_id', onDelete: 'RESTRICT' });
Prescription.hasMany(PrescriptionItem, { foreignKey: 'prescription_id' });
PrescriptionItem.belongsTo(Prescription, { foreignKey: 'prescription_id', onDelete: 'RESTRICT' });
PrescriptionItem.belongsTo(Medication, { foreignKey: 'medication_id', onDelete: 'RESTRICT' });

PrescriptionItem.hasMany(DispensingLog, { foreignKey: 'prescription_item_id' });
DispensingLog.belongsTo(PrescriptionItem, { foreignKey: 'prescription_item_id', onDelete: 'RESTRICT' });
DispensingLog.belongsTo(MedicationBatch, { as: 'batch', foreignKey: 'batch_id', onDelete: 'RESTRICT' });
DispensingLog.belongsTo(User, { as: 'pharmacist', foreignKey: 'dispensed_by', onDelete: 'RESTRICT' });

Invoice.belongsTo(Encounter, { foreignKey: 'encounter_id', onDelete: 'RESTRICT' });
Invoice.belongsTo(User, { as: 'patient', foreignKey: 'patient_id', onDelete: 'RESTRICT' });
Invoice.hasMany(InvoiceItem, { foreignKey: 'invoice_id' });
Invoice.hasMany(Payment, { foreignKey: 'invoice_id' });
InvoiceItem.belongsTo(Invoice, { foreignKey: 'invoice_id', onDelete: 'RESTRICT' });
InvoiceItem.belongsTo(ServiceCatalog, { foreignKey: 'service_id', onDelete: 'RESTRICT' });
InvoiceItem.belongsTo(Medication, { foreignKey: 'medication_id', onDelete: 'RESTRICT' });
Payment.belongsTo(Invoice, { foreignKey: 'invoice_id', onDelete: 'RESTRICT' });

auditModel(Identity, 'patients', 'user_id');
auditModel(Encounter, 'encounters', 'id');
AuthSession.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });

module.exports = { sequelize, User, TwoFactorCode, Identity, BMI, BloodSugar, VitalSigns, HealthTraffic, Allergy, Appointment, Encounter, Icd10Code, Medication, EncounterProblem, LabOrder, MedicationBatch, Prescription, PrescriptionItem, DispensingLog, ServiceCatalog, Invoice, InvoiceItem, Payment, AuditEvent, ClinicalTemplate, AuthSession };
