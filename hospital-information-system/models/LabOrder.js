const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('LabOrder', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  encounter_id: { type: DataTypes.UUID, allowNull: false },
  test_name: { type: DataTypes.STRING(255), allowNull: false },
  status: { type: DataTypes.ENUM('ordered', 'sample_collected', 'completed'), allowNull: false, defaultValue: 'ordered' },
  result_summary: { type: DataTypes.TEXT, allowNull: true },
  result_file_url: { type: DataTypes.TEXT, allowNull: true },
  ordered_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  completed_at: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'lab_orders', indexes: [{ fields: ['encounter_id'] }] });
