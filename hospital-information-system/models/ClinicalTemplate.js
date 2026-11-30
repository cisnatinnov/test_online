const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('ClinicalTemplate', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING(150), allowNull: false, unique: true, validate: { notEmpty: true, len: [1, 150] } },
  content: { type: DataTypes.TEXT, allowNull: false, validate: { notEmpty: true } },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, { tableName: 'clinical_templates' });
