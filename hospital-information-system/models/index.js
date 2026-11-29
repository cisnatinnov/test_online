const sequelize = require('../config/database');
const User = require('./User');
const TwoFactorCode = require('./TwoFactorCode');
const Identity = require('./Identity');
const BMI = require('./BMI');
const BloodSugar = require('./BloodSugar');
const VitalSigns = require('./VitalSigns');
const HealthTraffic = require('./HealthTraffic');

User.hasMany(TwoFactorCode, { foreignKey: 'user_id' });
TwoFactorCode.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(Identity, { foreignKey: 'id_user' });
Identity.belongsTo(User, { foreignKey: 'id_user' });

Identity.hasMany(BMI, { foreignKey: 'id_identity' });
BMI.belongsTo(Identity, { foreignKey: 'id_identity' });

Identity.hasMany(BloodSugar, { foreignKey: 'id_identity' });
BloodSugar.belongsTo(Identity, { foreignKey: 'id_identity' });

Identity.hasMany(VitalSigns, { foreignKey: 'id_identity' });
VitalSigns.belongsTo(Identity, { foreignKey: 'id_identity' });

module.exports = { sequelize, User, TwoFactorCode, Identity, BMI, BloodSugar, VitalSigns, HealthTraffic };
