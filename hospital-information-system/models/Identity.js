const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Identity = sequelize.define('Identity', {
  user_id: { type: DataTypes.UUID, primaryKey: true },
  legacy_allergy_notes: { type: DataTypes.TEXT },
  nik: {
    type: DataTypes.STRING(20),
  },
  name: {
    type: DataTypes.STRING(255),
  },
  height: {
    type: DataTypes.DECIMAL,
  },
  gender: {
    type: DataTypes.STRING(10),
  },
  birthplace: {
    type: DataTypes.STRING(255),
  },
  birthdate: {
    type: DataTypes.DATEONLY,
  },
  address: {
    type: DataTypes.STRING(255),
  },
  blood_type: {
    type: DataTypes.STRING(3),
    allowNull: true,
  },
  medical_record_number: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  emergency_contact: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  specialization: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  license_number: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
}, {
  tableName: 'identity',
  timestamps: true,
});

// Preserve the existing API's identity ID and owner fields.
Identity.prototype.toJSON = function toJSON() {
  const data = this.get({ plain: true });
  return { ...data, id: data.user_id, id_user: data.user_id };
};

module.exports = Identity;
