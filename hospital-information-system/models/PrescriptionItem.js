const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('PrescriptionItem', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  prescription_id: { type: DataTypes.UUID, allowNull: false },
  medication_id: { type: DataTypes.UUID, allowNull: false },
  dosage_instruction: { type: DataTypes.TEXT, allowNull: false },
  duration_days: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  quantity_prescribed: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
}, { tableName: 'prescription_items', indexes: [{ fields: ['prescription_id'] }] });
