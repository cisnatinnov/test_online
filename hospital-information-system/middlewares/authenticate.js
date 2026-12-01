const jwt = require('jsonwebtoken');
const { User } = require('../models');
const { auditContext } = require('../services/recordAudit');
const { touchSession } = require('../services/authSessions');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) { console.error('FATAL: JWT_SECRET is not set'); process.exit(1); }

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Akses ditolak, token diperlukan' });

  jwt.verify(token, JWT_SECRET, async (err, user) => {
    if (err) {
      const status = err.name === 'TokenExpiredError' ? 401 : 403;
      const message = err.name === 'TokenExpiredError' ? 'Token kedaluwarsa' : 'Token tidak valid';
      return res.status(status).json({ error: message });
    }
    if (typeof user.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user.id)) {
      return res.status(403).json({ error: 'Token tidak valid' });
    }
    try {
      const account = await User.findByPk(user.id, { attributes: ['id', 'role'] });
      if (!account) return res.status(401).json({ error: 'Token tidak valid' });
      if (!await touchSession(user)) return res.status(401).json({ error: 'Token kedaluwarsa' });
      req.user = { ...user, role: account.role };
      return auditContext(req, res, next);
    } catch (error) {
      return next(error);
    }
  });
}

module.exports = authenticateToken;
