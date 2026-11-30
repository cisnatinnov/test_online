const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Encounter', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  appointment_id: { type: DataTypes.UUID, allowNull: false },
  complaint: { type: DataTypes.TEXT, allowNull: true },
  visit_summary: { type: DataTypes.TEXT, allowNull: true },
  encounter_date: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'encounters' });
