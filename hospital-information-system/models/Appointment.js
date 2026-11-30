const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Appointment', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  patient_id: { type: DataTypes.UUID, allowNull: false },
  doctor_id: { type: DataTypes.UUID, allowNull: false },
  scheduled_at: { type: DataTypes.DATE, allowNull: false },
  queue_number: { type: DataTypes.INTEGER, allowNull: true },
  visit_type: { type: DataTypes.ENUM('scheduled', 'walk_in', 'follow_up', 'telemedicine'), allowNull: false },
  status: { type: DataTypes.ENUM('booked', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show'), allowNull: false },
  reason_for_visit: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'appointments', indexes: [{ fields: ['patient_id'] }, { fields: ['doctor_id', 'scheduled_at'] }] });
