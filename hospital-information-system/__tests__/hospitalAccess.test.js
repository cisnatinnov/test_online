jest.mock('../config/database', () => {
  const { Sequelize } = require('sequelize');
  return new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
});

process.env.JWT_SECRET = 'hospital-permission-test';
const jwt = require('jsonwebtoken');
const m = require('../models');
const { issueSession } = require('../services/authSessions');
const router = require('../routes/hospitalRecordsRoutes');

async function request(user, method, resource, { id, body, query = {}, tokenRole = user.role } = {}) {
  const session = jwt.decode(await issueSession(user));
  const token = jwt.sign({ ...session, role: tokenRole }, process.env.JWT_SECRET);
  const req = { headers: { authorization: 'Bearer ' + token }, params: { resource, id }, query, body };
  return new Promise((resolve, reject) => {
    const auth = router.stack[0].handle;
    const path = ['booking/doctors', 'identity/options'].includes(resource) ? '/' + resource
      : method === 'patch' ? '/:resource/:id' : '/:resource';
    const handlers = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack;
    function next(error) {
      if (error) return reject(error);
      handlers[index++].handle(req, res, next);
    }
    let index = 0;
    const res = {
      set() {},
      status(status) { this.code = status; return this; },
      json(result) { resolve({ status: this.code, ...result }); },
    };
    auth(req, res, next);
  });
}

let doctor, otherDoctor, patient, otherPatient, nurse, receptionist, pharmacist, admin;
let appointment, encounter, otherEncounter, lab, medication, batch, service, order, item;
beforeAll(async () => {
  await m.sequelize.sync({ force: true });
  const roles = ['doctor', 'doctor', 'user', 'user', 'nurse', 'receptionist', 'pharmacist', 'admin'];
  [doctor, otherDoctor, patient, otherPatient, nurse, receptionist, pharmacist, admin] =
    await m.User.bulkCreate(roles.map((role, i) => ({ username: 'user' + i, email: i + '@example.test', role, password: 'unused' })));
  await m.Identity.create({ user_id: patient.id, name: 'Patient', legacy_allergy_notes: 'private note' });
  await m.Identity.create({ user_id: otherPatient.id, name: 'Other Patient' });
  const booked = (doctor, patient) => m.Appointment.create({
    doctor_id: doctor.id, patient_id: patient.id, scheduled_at: new Date(),
    visit_type: 'scheduled', status: 'booked', reason_for_visit: 'private reason',
  });
  appointment = await booked(doctor, patient);
  const other = await booked(otherDoctor, otherPatient);
  const visit = (appt) => m.Encounter.create({
    appointment_id: appt.id, encounter_date: new Date(), visit_summary: 'private clinical note',
  });
  encounter = await visit(appointment);
  otherEncounter = await visit(other);
  lab = await m.LabOrder.create({ encounter_id: encounter.id, test_name: 'Example', result_summary: 'private result' });
  medication = await m.Medication.create({ sku: 'M1', generic_name: 'Example', dosage_form: 'tablet', strength: '1 mg', price: '9.00' });
  batch = await m.MedicationBatch.create({ medication_id: medication.id, batch_number: 'B1', quantity_on_hand: 10,
    expiry_date: '2099-12-31', cost_price: '5.00' });
  service = await m.ServiceCatalog.create({ service_code: 'S1', name: 'Consultation', category: 'consultation', unit_price: '50.25' });
  order = await m.Prescription.create({ encounter_id: encounter.id });
  item = await m.PrescriptionItem.create({
    prescription_id: order.id, medication_id: medication.id, dosage_instruction: 'Example', duration_days: 1, quantity_prescribed: 1,
  });
});

afterAll(() => m.sequelize.close());

test('doctor lists are assignment-scoped, receptionist responses omit clinical data, and audit records the actor', async () => {
  expect((await request(doctor, 'get', 'encounters')).data.rows.map(row => row.id)).toEqual([encounter.id]);
  expect((await request(otherDoctor, 'get', 'encounters')).data.rows.map(row => row.id)).toEqual([otherEncounter.id]);
  expect((await request(otherDoctor, 'get', 'prescription_items')).data.rows).toEqual([]);
  expect((await request(doctor, 'get', 'prescription_items')).data.rows.map(row => row.id)).toEqual([item.id]);
  expect((await request(receptionist, 'get', 'encounters', { tokenRole: 'doctor' })).status).toBe(403);
  expect((await request(admin, 'get', 'encounter_diagnoses')).status).toBe(200);
  expect((await request(receptionist, 'get', 'appointments')).data.rows[0]).not.toHaveProperty('reason_for_visit');
  expect((await request(receptionist, 'get', 'billable_encounters')).data.rows[0]).not.toHaveProperty('visit_summary');
  expect((await request(receptionist, 'get', 'patients')).data.rows[0]).not.toHaveProperty('legacy_allergy_notes');
  const { data } = await request(admin, 'get', 'audit_events');
  expect(data.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ user_id: doctor.id, record_id: encounter.id, action: 'read', resource: 'encounters', outcome: 'allowed' }),
    expect.objectContaining({ user_id: receptionist.id, action: 'read', resource: 'encounters', outcome: 'denied' }),
    expect.objectContaining({ user_id: receptionist.id, action: 'read', resource: 'patients', outcome: 'allowed' }),
  ]));
});

test('nurse can check in, collect and record readings but cannot issue clinical or financial records', async () => {
  expect((await request(nurse, 'patch', 'appointments', { id: appointment.id, body: { status: 'completed' } })).status).toBe(409);
  expect((await request(nurse, 'patch', 'appointments', { id: appointment.id, body: { status: 'checked_in', queue_number: 99 } })).status).toBe(200);
  expect((await appointment.reload()).queue_number).toBeNull();
  expect((await request(nurse, 'patch', 'lab_orders', { id: lab.id, body: { status: 'sample_collected', result_summary: 'altered' } })).status).toBe(200);
  expect((await lab.reload()).result_summary).toBe('private result');
  expect((await request(nurse, 'post', 'vital_signs', { body: { identity_id: patient.id, heart_rate: 72 } })).status).toBe(201);
  expect((await request(nurse, 'post', 'patient_allergies', {
    body: { identity_id: patient.id, allergen_name: 'Example allergen', severity: 'mild' },
  })).status).toBe(201);
  expect((await request(nurse, 'post', 'prescriptions')).status).toBe(403);
  expect((await request(nurse, 'post', 'invoices')).status).toBe(403);
});

test('invoice prices come from the catalog and payment updates are bounded by the outstanding balance', async () => {
  expect((await request(receptionist, 'post', 'invoices', { body: {
    encounter_id: encounter.id, patient_id: otherPatient.id,
    items: [{ item_type: 'service', service_id: service.id, quantity: 2, unit_price: 0 }],
  } })).status).toBe(201);
  const invoice = await m.Invoice.findOne();
  expect(invoice.patient_id).toBe(patient.id);
  expect(Number(invoice.total_amount)).toBe(100.5);
  const pay = amount_paid => request(receptionist, 'post', 'payments', { body: {
    invoice_id: invoice.id, amount_paid, payment_method: 'cash',
  } });
  expect((await pay('101.00')).status).toBe(400);
  expect((await pay('40.00')).status).toBe(201);
  expect((await invoice.reload()).status).toBe('partially_paid');
  expect((await pay('60.50')).status).toBe(201);
  expect((await invoice.reload()).status).toBe('paid');
});

test('dispensing consumes stock and removes the fulfilled prescription from the incoming queue', async () => {
  await m.Allergy.create({ identity_id: otherPatient.id, allergen_name: 'Other allergen', severity: 'mild' });
  expect((await request(pharmacist, 'get', 'dispensing_allergies')).data.rows.map(row => row.identity_id)).toEqual([patient.id]);
  expect((await request(pharmacist, 'post', 'dispensing_logs', { body: {
    prescription_item_id: item.id, batch_id: batch.id, quantity_dispensed: 1,
  } })).status).toBe(201);
  expect((await batch.reload()).quantity_on_hand).toBe(9);
  expect((await request(pharmacist, 'get', 'prescriptions')).data.rows).toEqual([]);
  expect((await request(pharmacist, 'get', 'dispensing_allergies')).data.rows).toEqual([]);
});

test('reception can register an existing patient account and only admins can edit staff credentials', async () => {
  const account = await m.User.create({ username: 'new-patient', email: 'new@example.test', role: 'user', password: 'unused' });
  expect((await request(receptionist, 'post', 'patients', { body: {
    user_id: account.id, name: 'New Patient', legacy_allergy_notes: 'not accepted',
  } })).status).toBe(201);
  expect((await request(receptionist, 'patch', 'patients', {
    id: account.id, body: { user_id: admin.id, address: 'Updated address' },
  })).status).toBe(200);
  expect((await m.Identity.findByPk(account.id)).get({ plain: true })).toMatchObject({
    address: 'Updated address', legacy_allergy_notes: null,
  });
  expect((await request(receptionist, 'post', 'staff_profiles', {
    body: { user_id: doctor.id, name: 'Doctor' },
  })).status).toBe(403);
  expect((await request(admin, 'post', 'staff_profiles', {
    body: { user_id: doctor.id, name: 'Doctor', license_number: 'Example license' },
  })).status).toBe(201);
  const audit = await m.AuditEvent.findAll({ where: { record_id: account.id, resource: 'patients' } });
  expect(audit.map(event => event.action)).toEqual(expect.arrayContaining(['create', 'update']));
});

test('admin creates a sign-in account and linked staff profile without exposing the password', async () => {
  const body = { role: 'doctor', username: 'booking-doctor', email: 'booking@example.test',
    password: 'InitialPass!9', name: 'Booking Doctor', specialization: 'Cardiology' };
  expect((await request(receptionist, 'post', 'staff_profiles', { body })).status).toBe(403);
  expect((await request(admin, 'post', 'staff_profiles', { body: { ...body, role: 'admin' } })).status).toBe(400);
  expect((await request(admin, 'post', 'staff_profiles', { body })).status).toBe(201);
  const account = await m.User.findOne({ where: { username: body.username } });
  expect(account.role).toBe('doctor');
  expect(await require('bcryptjs').compare(body.password, account.password)).toBe(true);
  expect((await m.Identity.findByPk(account.id)).specialization).toBe('Cardiology');
  expect((await request(admin, 'get', 'staff_profiles')).data.rows.find(row => row.user_id === account.id))
    .not.toHaveProperty('password');
});

test('patient filters doctors by specialization and books only in their own name', async () => {
  await m.Identity.create({ user_id: otherDoctor.id, name: 'Other Doctor', specialization: 'Neurology' });
  expect((await request(nurse, 'get', 'booking/doctors')).status).toBe(403);
  expect((await request(patient, 'get', 'booking/doctors')).data).toEqual(['Cardiology', 'Neurology']);
  const results = await request(patient, 'get', 'booking/doctors', { query: { specialization: 'Cardiology' } });
  expect(results.data).toEqual([{ id: expect.any(String), name: 'Booking Doctor' }]);
  const body = { doctor_id: results.data[0].id, scheduled_at: new Date(Date.now() + 86_400_000).toISOString(),
    patient_id: otherPatient.id, status: 'completed' };
  expect((await request(patient, 'post', 'my_appointments', { body })).status).toBe(201);
  expect((await request(otherPatient, 'post', 'my_appointments', { body })).status).toBe(409);
  expect((await request(patient, 'post', 'my_appointments', { body: { ...body, doctor_id: nurse.id } })).status).toBe(404);
  const booking = await m.Appointment.findOne({ where: { doctor_id: body.doctor_id } });
  expect(booking.patient_id).toBe(patient.id);
  expect(booking.status).toBe('booked');
  expect((await request(patient, 'get', 'my_appointments')).data.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: booking.id, doctor: 'Booking Doctor', specialization: 'Cardiology' }),
  ]));
  expect((await request(otherPatient, 'get', 'my_appointments')).data.rows.map(row => row.id)).not.toContain(booking.id);
});

test('doctors write assigned clinical records and admins can only read them', async () => {
  expect((await request(doctor, 'post', 'encounters', { body: { appointment_id: appointment.id, complaint: 'New visit' } })).status).toBe(201);
  expect((await request(otherDoctor, 'patch', 'encounters', { id: encounter.id, body: { complaint: 'Denied' } })).status).toBe(404);
  expect((await request(doctor, 'patch', 'encounters', { id: encounter.id, body: { visit_summary: 'Updated summary' } })).status).toBe(200);
  expect((await request(doctor, 'post', 'encounter_diagnoses', { body: { encounter_id: otherEncounter.id } })).status).toBe(404);
  expect((await request(doctor, 'post', 'encounter_diagnoses', { body: { encounter_id: encounter.id, clinical_findings: 'Example' } })).status).toBe(201);
  const created = await m.EncounterProblem.findOne({ where: { encounter_id: encounter.id, clinical_findings: 'Example' } });
  expect((await request(doctor, 'patch', 'encounter_diagnoses', { id: created.id, body: { problem_status: 'resolved' } })).status).toBe(200);
  expect((await request(doctor, 'post', 'lab_orders', { body: { encounter_id: encounter.id, test_name: 'New test' } })).status).toBe(201);
  expect((await request(doctor, 'patch', 'lab_orders', { id: lab.id, body: { status: 'completed', result_summary: 'Reviewed' } })).status).toBe(200);
  const line = { medication_id: medication.id, dosage_instruction: 'Example instructions', duration_days: 2, quantity_prescribed: 4 };
  expect((await request(doctor, 'post', 'prescriptions', { body: { encounter_id: encounter.id, items: [line] } })).status).toBe(201);
  const prescription = await m.Prescription.findOne({ where: { encounter_id: encounter.id, status: 'pending' } });
  expect((await request(doctor, 'patch', 'prescriptions', { id: prescription.id,
    body: { items: [{ ...line, quantity_prescribed: 3 }] } })).status).toBe(200);
  expect((await m.PrescriptionItem.findOne({ where: { prescription_id: prescription.id } })).quantity_prescribed).toBe(3);
  for (const [resource, id] of Object.entries({ encounters: encounter.id, encounter_diagnoses: created.id, lab_orders: lab.id, prescriptions: prescription.id })) {
    const listing = await request(admin, 'get', resource, { query: resource === 'prescriptions' ? {} : { patient_id: patient.id } });
    expect(listing.data.rows.map(row => row.id)).toContain(id);
    expect(listing.data.actions).toEqual([]);
    expect((await request(admin, 'patch', resource, { id, body: {} })).status).toBe(403);
  }
});

test('doctors see usable stock but only administrators manage clinical templates and user details', async () => {
  await m.MedicationBatch.create({ medication_id: medication.id, batch_number: 'EXPIRED', quantity_on_hand: 10,
    expiry_date: '2000-01-01', cost_price: '1.00' });
  const listing = await request(doctor, 'get', 'medications');
  expect(listing.data.rows.find(row => row.id === medication.id).available_stock).toBe((await batch.reload()).quantity_on_hand);
  expect((await request(doctor, 'patch', 'medications', { id: medication.id, body: { price: 1 } })).status).toBe(403);
  expect((await request(admin, 'post', 'clinical_templates', { body: { name: 'Visit template', content: 'History and examination' } })).status).toBe(201);
  expect((await request(doctor, 'post', 'clinical_templates', { body: { name: 'Denied', content: 'Denied' } })).status).toBe(403);
  expect((await request(admin, 'patch', 'users', { id: patient.id, body: { phone: '+628123456789', role: 'admin' } })).status).toBe(200);
  expect((await patient.reload()).role).toBe('user');
  expect((await request(admin, 'get', 'users')).data.rows.find(row => row.id === patient.id)).not.toHaveProperty('password');
});

test('patient references have display names and the identity picker is role scoped', async () => {
  const response = await request(nurse, 'get', 'identity/options', {
    query: { resource: 'vital_signs', search: 'OTHER PATIENT' },
  });
  expect(response.data).toEqual([expect.objectContaining({ id: otherPatient.id, name: 'Other Patient' })]);
  expect((await request(doctor, 'get', 'identity/options', {
    query: { resource: 'vital_signs' },
  })).status).toBe(403);
  const listing = await request(receptionist, 'get', 'appointments');
  expect(listing.data.fields).toContain('patient_name');
  expect(listing.data.rows.find(row => row.id === appointment.id)).toMatchObject({ patient_name: 'Patient' });
});

test('EMR shows one newest row per patient and history respects the assigned doctor', async () => {
  const newest = await m.Encounter.create({
    appointment_id: appointment.id, encounter_date: new Date('2090-01-01'), visit_summary: 'Newest entry',
  });
  const listing = await request(doctor, 'get', 'encounters');
  expect(listing.data.rows).toEqual([expect.objectContaining({
    id: newest.id, patient_name: 'Patient', emr_patient_id: patient.id,
  })]);
  const history = await request(doctor, 'get', 'encounters', { query: { patient_id: patient.id } });
  expect(history.data.rows[0].id).toBe(newest.id);
  expect(history.data.rows.map(row => row.id)).toContain(encounter.id);
  expect((await request(otherDoctor, 'get', 'encounters', { query: { patient_id: patient.id } })).data.rows).toEqual([]);
});
