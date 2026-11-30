const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('DispensingLog', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  prescription_item_id: { type: DataTypes.UUID, allowNull: false },
  batch_id: { type: DataTypes.UUID, allowNull: false },
  dispensed_by: { type: DataTypes.UUID, allowNull: false },
  quantity_dispensed: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  dispensed_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: 'dispensing_logs', indexes: [{ fields: ['prescription_item_id'] }, { fields: ['batch_id'] }] });
