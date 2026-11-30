const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Allergy', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  identity_id: { type: DataTypes.UUID, allowNull: false },
  allergen_name: { type: DataTypes.STRING(255), allowNull: false },
  severity: { type: DataTypes.ENUM('mild', 'moderate', 'severe'), allowNull: false },
  reaction_notes: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'allergies' });
