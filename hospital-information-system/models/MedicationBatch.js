const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('MedicationBatch', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  medication_id: { type: DataTypes.UUID, allowNull: false },
  batch_number: { type: DataTypes.STRING(100), allowNull: false },
  quantity_on_hand: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
  expiry_date: { type: DataTypes.DATEONLY, allowNull: false },
  cost_price: { type: DataTypes.DECIMAL(16, 2), allowNull: false, validate: { min: 0 } },
  received_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: 'medication_batches', indexes: [{ unique: true, fields: ['medication_id', 'batch_number'] }] });
