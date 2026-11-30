const { User } = require('../models');
const { apiResponse } = require('../middlewares/apiResponse');
const { audit } = require('../services/recordAudit');
const { parsePagination, paginateResponse } = require('../utils/pagination');

exports.getAllUsers = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const { count, rows } = await User.findAndCountAll({
      attributes: ['id', 'username', 'email', 'phone', 'role', 'createdAt'],
      where: { role: 'user' },
      order: [['id', 'ASC']],
      limit,
      offset,
    });
    await audit('patients', 'read', rows.map(row => row.id));
    return apiResponse(res, { data: paginateResponse({ total: count, page, limit, items: rows, itemName: 'users' }) });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};
