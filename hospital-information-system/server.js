const express = require('express');
const cors = require('cors');
const { createCorsOptions } = require('./config/cors');
const enforceAppointmentRoles = require('./config/enforceAppointmentRoles');
const enforceBillingConstraints = require('./config/enforceBillingConstraints');
const upgradeUuidSchema = require('./config/upgradeUuidSchema');
const upgradeVitalSignsSchema = require('./config/upgradeVitalSignsSchema');
const upgradeIdentitySchema = require('./config/upgradeIdentitySchema');
const helmet = require('helmet');
const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const bcrypt = require('bcryptjs');
const { sequelize, User } = require('./models');
const { errorHandler } = require('./middlewares/apiResponse');
const { apiLimiter, authLimiter } = require('./middlewares/rateLimiter');
const authenticateToken = require('./middlewares/authenticate');
const bmiController = require('./controllers/bmiController');
const bloodSugarController = require('./controllers/bloodSugarController');
const vitalSignsController = require('./controllers/vitalSignsController');

const authRoutes = require('./routes/authRoutes');
const bmiRoutes = require('./routes/bmiRoutes');
const bloodSugarRoutes = require('./routes/bloodSugarRoutes');
const identityRoutes = require('./routes/identityRoutes');
const reportRoutes = require('./routes/reportRoutes');
const adminRoutes = require('./routes/adminRoutes');
const healthRoutes = require('./routes/healthRoutes');
const patientHealthRoutes = require('./routes/patientHealthRoutes');
const vitalSignsRoutes = require('./routes/vitalSignsRoutes');
const healthTrafficRoutes = require('./routes/healthTrafficRoutes');
const hospitalRecordsRoutes = require('./routes/hospitalRecordsRoutes');
const healthTrafficMiddleware = require('./middlewares/healthTraffic');

const app = express();
app.use(helmet());
const corsOptions = createCorsOptions(process.env.CORS_ORIGIN);
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
const clientDist = path.join(__dirname, 'client', 'dist');

const REQUIRED_ENV = ['JWT_SECRET', 'JWT_TEMP_SECRET', 'DB_NAME', 'DB_USER', 'DB_PASS', 'ADMIN_USERNAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (require.main === module && missing.length) {
  console.error(`FATAL: Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}
app.use('/assets', express.static(path.join(clientDist, 'assets'), {
  immutable: true,
  maxAge: '1y',
  index: false,
  redirect: false,
}));
app.use('/assets', (req, res) => {
  res.set('Cache-Control', 'no-store').status(404).type('text').send('Asset not found');
});
app.use(express.static(clientDist, { maxAge: 0 }));

app.use('/api', healthTrafficMiddleware);
app.use('/api/auth', authLimiter, authRoutes);
app.post('/api/session/activity', apiLimiter, authenticateToken, (_req, res) => res.status(204).end());
app.use('/api/bmi', apiLimiter, bmiRoutes);
app.use('/api/bloodsugar', apiLimiter, bloodSugarRoutes);
app.use('/api/identities', apiLimiter, identityRoutes);
app.use('/api/export', apiLimiter, reportRoutes);
app.use('/api/admin', apiLimiter, adminRoutes);
app.use('/api/health', apiLimiter, healthRoutes);
app.use('/api/patient-health', apiLimiter, patientHealthRoutes);
app.use('/api/health-traffic', apiLimiter, healthTrafficRoutes);
app.use('/api/vital-signs', apiLimiter, vitalSignsRoutes);
app.use('/api/hospital-records', apiLimiter, hospitalRecordsRoutes);

app.get('/api/history/:identityId/bmi', authenticateToken, bmiController.getHistoryBMI);
app.get('/api/history/:identityId/bloodsugar', authenticateToken, bloodSugarController.getHistoryBloodSugar);
app.get('/api/history/:identityId/vitalsigns', authenticateToken, vitalSignsController.getHistoryVitalSigns);

app.get('*', (req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/') || path.extname(req.path) || !req.accepts('html')) {
    return next();
  }
  if (fs.existsSync(clientDist)) {
    return res.sendFile(path.join(clientDist, 'index.html'));
  }
  return res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 3001;

function start() {
  return upgradeUuidSchema(sequelize)
    .then(() => sequelize.sync())
    .then(() => upgradeIdentitySchema(sequelize))
    .then(() => upgradeVitalSignsSchema(sequelize))
    .then(() => enforceAppointmentRoles(sequelize))
    .then(() => enforceBillingConstraints(sequelize))
    .then(async () => {
      console.log('Database synced successfully!');

      const adminUsername = process.env.ADMIN_USERNAME;
      const adminEmail = process.env.ADMIN_EMAIL;
      const adminPassword = process.env.ADMIN_PASSWORD;

      const existingAdmin = await User.findOne({ where: { role: 'admin' } });
      if (!existingAdmin) {
        const hashedPassword = await bcrypt.hash(adminPassword, 10);
        await User.create({
          username: adminUsername,
          email: adminEmail,
          password: hashedPassword,
          role: 'admin',
        });
        console.log(`Admin account created: ${adminUsername}`);
      }

      app.listen(PORT, () => {
        console.log(`Hospital Information System running at http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Error initializing database:', err);
      process.exitCode = 1;
    });
}

if (require.main === module) start();

module.exports = { app };
