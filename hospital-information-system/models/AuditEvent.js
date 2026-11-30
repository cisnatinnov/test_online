const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('AuditEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  resource: { type: DataTypes.STRING(32), allowNull: false },
  record_id: { type: DataTypes.UUID, allowNull: true },
  action: { type: DataTypes.STRING(16), allowNull: false },
  outcome: { type: DataTypes.ENUM('allowed', 'denied'), allowNull: false },
}, { tableName: 'audit_events', updatedAt: false, indexes: [{ fields: ['createdAt'] }] });
