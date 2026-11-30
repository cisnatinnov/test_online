const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('EncounterProblem', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  encounter_id: { type: DataTypes.UUID, allowNull: false },
  icd10_code: { type: DataTypes.STRING(16), allowNull: true },
  clinical_findings: { type: DataTypes.TEXT, allowNull: true },
  care_plan: { type: DataTypes.TEXT, allowNull: true },
  problem_status: { type: DataTypes.ENUM('active', 'improving', 'resolved', 'chronic'), allowNull: false },
}, { tableName: 'encounter_problems' });
