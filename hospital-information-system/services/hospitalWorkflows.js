const m = require('../models');
const bcrypt = require('bcryptjs');
const { patientFields, staffRoles, readScope } = require('./hospitalRecords');
const dispenseMedication = require('./dispenseMedication');
const { audit } = require('./recordAudit');

const fields = text => text.split(' ');
const allow = (body, keys) => Object.fromEntries(keys.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function requireUuid(id) {
  if (typeof id !== 'string' || !uuid.test(id)) fail('A valid record ID is required.');
  return id;
}

async function account(id, roles, transaction) {
  const user = await m.User.findOne({ where: { id: requireUuid(id), role: roles }, transaction, lock: transaction.LOCK.SHARE });
  if (!user) fail('Account not found for this role.', 404);
  return user;
}

async function profile(body, id, transaction, staff = false) {
  const target = id || body.user_id;
  await account(target, staff ? staffRoles : ['user'], transaction);
  const keys = staff ? ['name', 'specialization', 'license_number'] : patientFields.filter(key => key !== 'user_id');
  const values = allow(body, keys);
  if (!id && !String(values.name ?? '').trim()) fail('Name is required.');
  if (!id) return m.Identity.create({ ...values, user_id: target }, { transaction });
  const row = await m.Identity.findByPk(target, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) fail('Profile not found.', 404);
  return row.update(values, { transaction, fields: keys });
}

async function staffProfile({ body, id, transaction }) {
  if (id || body.user_id) return profile(body, id, transaction, true);

  if (!staffRoles.includes(body.role)) fail('Choose a staff role.');
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 255) fail('Enter a staff member name.');
  const specialization = typeof body.specialization === 'string' ? body.specialization.trim() : '';
  if (body.role === 'doctor' && !specialization) fail('Enter a specialization for the doctor.');
  if (specialization.length > 150 || (body.license_number != null &&
      (typeof body.license_number !== 'string' || body.license_number.length > 100))) fail('Invalid staff profile details.');
  const user = await createAccount(body, transaction);
  return profile({ ...body, name: body.name.trim(), specialization: specialization || null, user_id: user.id }, undefined, transaction, true);
}

function accountDetails(body) {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const phone = body.phone || null;
  if (!username || username.length > 50 || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Provide a username and valid email address.');
  }
  if (phone !== null && (typeof phone !== 'string' || !/^\+[1-9]\d{1,14}$/.test(phone))) {
    fail('Enter the phone number with its country code.');
  }
  return { username, email, phone };
}

async function createAccount(body, transaction) {
  const { role, password } = body;
  const details = accountDetails(body);
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72 ||
      !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
    fail('Use a password of at least 8 characters with uppercase, lowercase, a number and a symbol, up to 72 bytes.');
  }
  return m.User.create({ ...details, role, password: await bcrypt.hash(password, 10) }, { transaction });
}

async function manageUser({ body, id, transaction }) {
  if (!id) {
    if (!['user', 'lab_technician'].includes(body.role)) fail('Choose Patient or Lab Technician. Use Staff Profiles for other staff.');
    const row = await createAccount(body, transaction);
    if (row.role === 'user') await audit('patients', 'create', [row.id], { transaction });
    return;
  }
  const row = await m.User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) fail('Account not found.', 404);
  const values = accountDetails({ ...row.get(), ...allow(body, ['username', 'email', 'phone']) });
  await row.update(values, { transaction });
  if (row.role === 'user') await audit('patients', 'update', [row.id], { transaction });
}

async function bookAppointment({ body, user, transaction }) {
  const doctorId = requireUuid(body.doctor_id);
  const scheduledAt = new Date(body.scheduled_at);
  if (typeof body.scheduled_at !== 'string' || !Number.isFinite(scheduledAt.getTime()) || scheduledAt <= new Date()) {
    fail('Choose a future appointment date and time.');
  }
  const doctor = await m.User.findOne({
    attributes: ['id'], where: { id: doctorId, role: 'doctor' }, transaction, lock: transaction.LOCK.UPDATE,
  });
  const profile = doctor && await m.Identity.findByPk(doctorId, {
    attributes: ['user_id', 'specialization'], transaction, lock: transaction.LOCK.SHARE,
  });
  if (!profile?.specialization?.trim()) fail('Doctor is unavailable for patient booking.', 404);
  const conflict = await m.Appointment.findOne({
    attributes: ['id'],
    where: { doctor_id: doctorId, scheduled_at: scheduledAt, status: ['booked', 'checked_in', 'in_consultation'] },
    transaction,
  });
  if (conflict) fail('That doctor already has an appointment at this time.', 409);
  await m.Appointment.create({
    patient_id: user.id, doctor_id: doctorId, scheduled_at: scheduledAt, visit_type: 'scheduled', status: 'booked',
  }, { transaction });
}

async function appointment({ body, id, user, transaction }) {
  const row = id && await m.Appointment.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (id && !row) fail('Appointment not found.', 404);
  if (user.role === 'nurse') {
    if (body.status !== 'checked_in' || row.status !== 'booked') fail('Only booked appointments can be checked in.', 409);
    await row.update({ status: 'checked_in' }, { transaction });
    return;
  }
  const values = allow(body, fields('patient_id doctor_id scheduled_at queue_number visit_type status'));
  if (!row || values.patient_id !== undefined) await account(values.patient_id, ['user'], transaction);
  if (!row || values.doctor_id !== undefined) await account(values.doctor_id, ['doctor'], transaction);
  if (values.queue_number != null && (!Number.isSafeInteger(Number(values.queue_number)) || Number(values.queue_number) < 1)) {
    fail('Queue number must be a positive integer.');
  }
  if (row) {
    const reassigned = ['patient_id', 'doctor_id'].some(key => values[key] !== undefined && values[key] !== row[key]);
    if (reassigned && await m.Encounter.count({ where: { appointment_id: row.id }, transaction })) {
      fail('An appointment with an encounter cannot be reassigned.', 409);
    }
    await row.update(values, { transaction });
  }
  else await m.Appointment.create({ status: 'booked', ...values }, { transaction });
}

async function patientReading({ body, user, transaction }, type) {
  const identityId = requireUuid(body.identity_id);
  await account(identityId, ['user'], transaction);
  const identity = await m.Identity.findByPk(identityId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!identity) fail('Patient profile not found.', 404);
  if (type === 'allergy') {
    if (!String(body.allergen_name ?? '').trim()) fail('Allergen name is required.');
    await m.Allergy.create({ ...allow(body, fields('allergen_name severity reaction_notes')), identity_id: identityId }, { transaction });
    return;
  }
  const readings = allow(body, fields('systolic diastolic heart_rate temperature spo2 respiratory_rate'));
  if (!Object.keys(readings).length || Object.values(readings).some(value =>
    value === null || value === '' || !Number.isFinite(Number(value)) || Number(value) <= 0)) fail('Provide valid vital signs.');
  await m.VitalSigns.update({ status: 'past' }, { where: { id_identity: identityId, status: 'current' }, transaction });
  await m.VitalSigns.create({ ...readings, id_identity: identityId, recorded_by: user.id }, { transaction });
}

async function collectSpecimen({ body, id, transaction }) {
  if (body.status !== 'sample_collected') fail('The status must be sample_collected.');
  const [count] = await m.LabOrder.update({ status: 'sample_collected' }, {
    where: { id, status: 'ordered' }, transaction,
  });
  if (!count) fail('Only an ordered specimen can be collected.', 409);
}

const cents = value => {
  const text = String(value);
  if (!/^\d{1,14}(\.\d{1,2})?$/.test(text)) fail('Invalid monetary amount.');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};
const amount = value => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;

async function issueInvoice({ body, transaction }) {
  const encounter = await m.Encounter.findByPk(requireUuid(body.encounter_id), {
    attributes: ['id', 'appointment_id'], transaction,
  });
  if (!encounter) fail('Encounter not found.', 404);
  const appointment = await m.Appointment.findByPk(encounter.appointment_id, { transaction, lock: transaction.LOCK.SHARE });
  if (!appointment) fail('Appointment not found.', 404);
  const inputs = Array.isArray(body.items) ? body.items : [];
  if (!inputs.length || inputs.length > 100) fail('Provide 1 to 100 invoice items.');
  let total = 0n;
  const items = [];
  for (const input of inputs) {
    if (!input || !['service', 'medication'].includes(input.item_type)) fail('Invalid invoice item.');
    const isService = input.item_type === 'service';
    const key = isService ? 'service_id' : 'medication_id';
    const model = isService ? m.ServiceCatalog : m.Medication;
    const item = await model.findByPk(requireUuid(input[key]), { transaction });
    const quantity = Number(input.quantity);
    if (!item || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647) fail('Invalid item or quantity.');
    const price = cents(isService ? item.unit_price : item.price);
    const line = price * BigInt(quantity);
    total += line;
    items.push({ [key]: item.id, item_type: input.item_type, description: isService ? item.name : item.generic_name,
      quantity, unit_price: amount(price), line_total: amount(line) });
  }
  if (total > 9999999999999999n) fail('Invoice amount exceeds the supported limit.');
  const invoice = await m.Invoice.create({ encounter_id: encounter.id, patient_id: appointment.patient_id,
    subtotal_amount: amount(total), total_amount: amount(total), status: total === 0n ? 'paid' : 'unpaid',
    issued_at: new Date() }, { transaction });
  await m.InvoiceItem.bulkCreate(items.map(item => ({ ...item, invoice_id: invoice.id })), { transaction, validate: true });
}

async function recordPayment({ body, transaction }) {
  const invoice = await m.Invoice.findByPk(requireUuid(body.invoice_id), { transaction, lock: transaction.LOCK.UPDATE });
  if (!invoice || !['unpaid', 'partially_paid'].includes(invoice.status)) fail('Invoice is unavailable for payment.', 409);
  const paid = await m.Payment.findAll({ attributes: ['amount_paid'], where: { invoice_id: invoice.id }, transaction });
  const previous = paid.reduce((sum, entry) => sum + cents(entry.amount_paid), 0n);
  const payment = cents(body.amount_paid);
  const total = cents(invoice.total_amount);
  if (payment <= 0n || previous + payment > total) fail('Payment must be positive and within the outstanding balance.');
  await m.Payment.create({ invoice_id: invoice.id, amount_paid: amount(payment),
    ...allow(body, fields('payment_method reference_number')) }, { transaction });
  await invoice.update({ status: previous + payment === total ? 'paid' : 'partially_paid' }, { transaction });
}

function catalog(model, names, defaults = {}) {
  const keys = fields(names);
  return async ({ body, id, transaction }) => {
    const values = allow(body, keys);
    if (!id) return model.create(values, { transaction });
    const row = await model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) fail('Record not found.', 404);
    if (defaults.restock && values.quantity_on_hand !== undefined) {
      const adjustment = Number(values.quantity_on_hand);
      if (!Number.isSafeInteger(adjustment) || adjustment < 1 || row.quantity_on_hand + adjustment > 2147483647) {
        fail('Restock quantity must be a positive integer within the stock limit.');
      }
      values.quantity_on_hand = row.quantity_on_hand + adjustment;
    }
    if (defaults.restock) {
      delete values.medication_id;
      delete values.batch_number;
    }
    return row.update(values, { transaction });
  };
}

async function clinicalRecord(resource, model, { body, id, user, transaction }) {
  const { include } = await readScope(resource, user);
  const row = id && await model.findOne({
    where: { id }, include, transaction, lock: { level: transaction.LOCK.UPDATE, of: model },
  });
  if (id && !row) fail('Assigned record not found.', 404);

  if (resource === 'encounters') {
    const values = allow(body, fields('complaint visit_summary encounter_date'));
    if (row) return row.update(values, { transaction });
    const appointment = await m.Appointment.findOne({
      where: { id: requireUuid(body.appointment_id), doctor_id: user.id },
      transaction, lock: transaction.LOCK.UPDATE,
    });
    if (!appointment) fail('Assigned appointment not found.', 404);
    return model.create({ encounter_date: new Date(), ...values, appointment_id: appointment.id }, { transaction });
  }

  let encounterId = row?.encounter_id;
  if (!row) {
    const scope = await readScope('encounters', user);
    const encounter = await m.Encounter.findOne({
      where: { id: requireUuid(body.encounter_id) }, include: scope.include, transaction,
    });
    if (!encounter) fail('Assigned encounter not found.', 404);
    encounterId = encounter.id;
  }

  if (resource === 'prescriptions') {
    if (row && row.status !== 'pending') fail('Only pending prescriptions can be edited.', 409);
    if (body.status !== undefined && body.status !== 'pending' && (!row || body.status !== 'cancelled')) {
      fail('Invalid prescription status.');
    }
    if (body.status === 'cancelled') return row.update({ status: 'cancelled' }, { transaction });
    if (row && body.items === undefined) return;
    const lines = await prescriptionLines(body.items, transaction);
    const prescription = row || await model.create({ encounter_id: encounterId }, { transaction });
    if (row) await m.PrescriptionItem.destroy({ where: { prescription_id: row.id }, transaction });
    return m.PrescriptionItem.bulkCreate(lines.map(line => ({ ...line, prescription_id: prescription.id })), { transaction, validate: true });
  }

  const diagnosis = resource === 'encounter_diagnoses';
  const values = diagnosis
    ? allow(body, fields('icd10_code clinical_findings care_plan problem_status'))
    : allow(body, fields('test_name status result_summary result_file_url'));
  if (diagnosis) {
    if (values.problem_status !== undefined && !['active', 'improving', 'resolved', 'chronic'].includes(values.problem_status)) fail('Invalid diagnosis status.');
    if (values.icd10_code && !await m.Icd10Code.findOne({ where: { code: values.icd10_code }, transaction })) fail('ICD-10 code not found.');
  } else {
    if (values.test_name !== undefined && (typeof values.test_name !== 'string' || !values.test_name.trim())) fail('A test name is required.');
    if (values.status !== undefined && !['ordered', 'sample_collected', 'completed'].includes(values.status)) fail('Invalid lab status.');
    if (values.status !== undefined) {
      values.completed_at = values.status === 'completed' ? row?.completed_at || new Date() : null;
    }
  }
  if (row) return row.update(values, { transaction });
  return model.create({ ...(diagnosis ? { problem_status: 'active' } : {}), ...values, encounter_id: encounterId }, { transaction });
}

async function prescriptionLines(items, transaction) {
  if (!Array.isArray(items) || !items.length || items.length > 100) fail('Provide 1 to 100 prescription items.');
  const lines = items.map(item => {
    if (!item || typeof item.dosage_instruction !== 'string' || !item.dosage_instruction.trim()) fail('Dosage instructions are required.');
    const duration = Number(item.duration_days);
    const quantity = Number(item.quantity_prescribed);
    if ([duration, quantity].some(value => !Number.isInteger(value) || value < 1 || value > 2147483647)) {
      fail('Duration and quantity must be positive whole numbers.');
    }
    return { medication_id: requireUuid(item.medication_id), dosage_instruction: item.dosage_instruction.trim(),
      duration_days: duration, quantity_prescribed: quantity };
  });
  const medicationIds = [...new Set(lines.map(line => line.medication_id))];
  if (await m.Medication.count({ where: { id: medicationIds }, transaction }) !== medicationIds.length) fail('Medication not found.');
  return lines;
}

function doctorWorkflow(resource, model) {
  return { create: ['doctor'], update: ['doctor'], handler: args => clinicalRecord(resource, model, args) };
}

const workflows = {
  users: { create: ['admin'], update: ['admin'], handler: manageUser },
  clinical_templates: { create: ['admin'], update: ['admin'], handler: catalog(m.ClinicalTemplate, 'name content active') },
  patients: { create: ['receptionist'], update: ['receptionist'], handler: args => profile(args.body, args.id, args.transaction) },
  staff_profiles: { create: ['admin'], update: ['admin'], handler: staffProfile },
  my_appointments: { create: ['user'], handler: bookAppointment },
  appointments: { create: ['receptionist'], update: ['nurse', 'receptionist'], handler: appointment },
  vital_signs: { create: ['nurse'], handler: args => patientReading(args, 'vitals') },
  patient_allergies: { create: ['nurse'], handler: args => patientReading(args, 'allergy') },
  encounters: doctorWorkflow('encounters', m.Encounter),
  encounter_diagnoses: doctorWorkflow('encounter_diagnoses', m.EncounterProblem),
  prescriptions: doctorWorkflow('prescriptions', m.Prescription),
  lab_orders: { create: ['doctor'], update: ['doctor', 'nurse'], handler: args => args.user.role === 'nurse'
    ? collectSpecimen(args) : clinicalRecord('lab_orders', m.LabOrder, args) },
  service_catalog: { create: ['admin'], update: ['admin'], handler: catalog(m.ServiceCatalog, 'service_code name category unit_price') },
  icd10_catalog: { create: ['admin'], update: ['admin'], handler: catalog(m.Icd10Code, 'code description') },
  medications: { create: ['pharmacist'], update: ['pharmacist'], handler: catalog(m.Medication, 'sku generic_name brand_name dosage_form strength price') },
  medication_batches: { create: ['pharmacist'], update: ['pharmacist'], handler: catalog(m.MedicationBatch, 'medication_id batch_number quantity_on_hand expiry_date cost_price', { restock: true }) },
  invoices: { create: ['receptionist'], handler: issueInvoice },
  payments: { create: ['receptionist'], handler: recordPayment },
  dispensing_logs: { create: ['pharmacist'], handler: ({ body, user }) => dispenseMedication({
    prescriptionItemId: requireUuid(body.prescription_item_id), batchId: requireUuid(body.batch_id),
    pharmacistId: user.id, quantity: Number(body.quantity_dispensed),
  }) },
};

async function mutate(resource, action, req) {
  const workflow = Object.hasOwn(workflows, resource) && workflows[resource];
  const id = req.params.id ? requireUuid(req.params.id) : undefined;
  if (!workflow?.[action]?.includes(req.user.role)) {
    if (['patients', 'encounters', 'billable_encounters'].includes(resource)) {
      await audit(resource === 'patients' ? 'patients' : 'encounters', action, [id ?? null], {}, 'denied');
    }
    fail('Access denied.', 403);
  }
  const args = { body: req.body || {}, user: req.user, id };
  if (resource === 'dispensing_logs') return workflow.handler(args);
  try {
    return await m.sequelize.transaction(transaction => workflow.handler({ ...args, transaction }));
  } catch (error) {
    if (error.status === 404 && ['encounters', 'encounter_diagnoses', 'lab_orders', 'prescriptions'].includes(resource) && req.user.role === 'doctor') {
      const target = resource === 'encounters' ? id : args.body.encounter_id;
      await audit('encounters', action, [typeof target === 'string' && uuid.test(target) ? target : null], {}, 'denied');
    }
    throw error;
  }
}

module.exports = { workflows, mutate };
