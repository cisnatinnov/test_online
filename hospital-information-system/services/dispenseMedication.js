const { sequelize, User, Prescription, PrescriptionItem, MedicationBatch, DispensingLog } = require('../models');

function dispensingError(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

async function dispenseMedication({ prescriptionItemId, batchId, pharmacistId, quantity }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw dispensingError('Quantity to dispense must be a positive integer.', 400);
  }

  return sequelize.transaction(async transaction => {
    const pharmacist = await User.findByPk(pharmacistId, { transaction, lock: transaction.LOCK.SHARE });
    if (pharmacist?.role !== 'pharmacist') throw dispensingError('Only a pharmacist can dispense medication.', 403);

    const item = await PrescriptionItem.findByPk(prescriptionItemId, { transaction });
    if (!item) throw dispensingError('Prescription item not found.', 404);

    // Serialize fulfillment of different items on the same prescription as well.
    const prescription = await Prescription.findByPk(item.prescription_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!prescription || !['pending', 'partially_dispensed'].includes(prescription.status)) {
      throw dispensingError('Prescription is unavailable for dispensing.');
    }

    const batch = await MedicationBatch.findByPk(batchId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!batch || batch.medication_id !== item.medication_id) {
      throw dispensingError('Batch does not match the prescribed medication.');
    }

    const dispensedAt = new Date();
    const dispensingDate = dispensedAt.toISOString().slice(0, 10);
    if (batch.expiry_date < dispensingDate) throw dispensingError('Batch has expired.');
    if (batch.quantity_on_hand < quantity) throw dispensingError('Batch has insufficient stock.');

    const previouslyDispensed = await DispensingLog.sum('quantity_dispensed', {
      where: { prescription_item_id: item.id }, transaction,
    }) || 0;
    if (previouslyDispensed + quantity > item.quantity_prescribed) {
      throw dispensingError('Quantity exceeds the remaining prescription.');
    }

    await batch.update({ quantity_on_hand: batch.quantity_on_hand - quantity }, { transaction });
    const log = await DispensingLog.create({
      prescription_item_id: item.id,
      batch_id: batch.id,
      dispensed_by: pharmacist.id,
      quantity_dispensed: quantity,
      dispensed_at: dispensedAt,
    }, { transaction });

    const items = await PrescriptionItem.findAll({
      where: { prescription_id: prescription.id },
      include: [{ model: DispensingLog, attributes: ['quantity_dispensed'] }],
      transaction,
    });
    const complete = items.every(line =>
      line.DispensingLogs.reduce((total, entry) => total + entry.quantity_dispensed, 0) >= line.quantity_prescribed
    );
    await prescription.update({ status: complete ? 'dispensed' : 'partially_dispensed' }, { transaction });
    return log;
  });
}

module.exports = dispenseMedication;
