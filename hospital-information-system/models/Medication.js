const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Medication', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  sku: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  generic_name: { type: DataTypes.STRING(255), allowNull: false },
  brand_name: { type: DataTypes.STRING(255), allowNull: true },
  dosage_form: { type: DataTypes.STRING(100), allowNull: false },
  strength: { type: DataTypes.STRING(100), allowNull: false },
  price: { type: DataTypes.DECIMAL(16, 2), allowNull: false, validate: { min: 0 } },
}, { tableName: 'medications' });
