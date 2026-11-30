const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Icd10Code', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  code: { type: DataTypes.STRING(16), allowNull: false, unique: true },
  description: { type: DataTypes.TEXT, allowNull: false },
}, { tableName: 'icd10_codes' });
