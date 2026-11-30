const { Op: IdentityOp } = require('sequelize');
const { sequelize, Identity, User, Allergy } = require('../models');
const { audit } = require('../services/recordAudit');
const { apiResponse } = require('../middlewares/apiResponse');
const { getMailTransporter } = require('../middlewares/mailTransporter');
const { parsePagination, paginateResponse } = require('../utils/pagination');

const getUserIdFilter = (req) => ({ [IdentityOp.and]: [{ user_id: req.user.id }] });
const asAuditId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;

const optionalFieldLengths = {
  blood_type: 3,
  medical_record_number: 100,
  emergency_contact: 255,
};

function readOptionalFields(body) {
  const fields = {};
  for (const [field, maxLength] of Object.entries(optionalFieldLengths)) {
    const input = body[field];
    if (input === undefined) continue;

    if (input !== null && typeof input !== 'string') {
      return { error: `${field} harus berupa teks` };
    }
    const value = input?.trim() || null;
    if (field === 'blood_type' && value && !/^(A|B|AB|O)[+-]?$/i.test(value)) {
      return { error: 'Golongan darah tidak valid' };
    }
    if (value && value.length > maxLength) {
      return { error: `${field} maksimal ${maxLength} karakter` };
    }
    fields[field] = field === 'blood_type' ? value?.toUpperCase() ?? null : value;
  }
  return { fields };
}

exports.getIdentities = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const where = getUserIdFilter(req);
    const { count, rows } = await Identity.findAndCountAll({
      where,
      include: [{ model: Allergy, as: 'allergies', separate: true, order: [['createdAt', 'ASC']] }],
      order: [['user_id', 'ASC']],
      limit,
      offset,
    });
    return apiResponse(res, { data: paginateResponse({ total: count, page, limit, items: rows, itemName: 'identities' }) });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};

exports.createIdentity = async (req, res) => {
  const { nik, name, height, gender, birthplace, birthdate, address, id_user, user_id } = req.body;
  try {
    if (!name) {
      return apiResponse(res, { error: 'Nama wajib diisi', status: 400 });
    }

    const targetUserId = user_id || id_user || req.user.id;

    if (targetUserId !== req.user.id) {
      await audit('patients', 'create', [asAuditId(targetUserId)], {}, 'denied');
      return apiResponse(res, { error: 'Tidak memiliki akses', status: 403 });
    }
    const targetUser = await User.findByPk(targetUserId);
    if (!targetUser) return apiResponse(res, { error: 'User tidak ditemukan', status: 404 });

    const { error, fields } = readOptionalFields(req.body);
    if (error) return apiResponse(res, { error, status: 400 });

    const identity = await sequelize.transaction(transaction => Identity.create({
      ...fields,
      user_id: targetUserId,
      nik: nik || null,
      name,
      height: height ? Number(height) : null,
      gender: gender || null,
      birthplace: birthplace || null,
      birthdate: birthdate || null,
      address: address || null,
    }, { transaction }));

    const mt = await getMailTransporter();
    if (mt && targetUser.email && targetUser.email.includes('@')) {
      try {
        await mt.sendMail({
          from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
          to: targetUser.email,
          subject: 'Pasien Baru Terdaftar - Hospital Information System',
          html: `
            <h2>Pasien Baru Terdaftar</h2>
            <p>Halo <b>${targetUser.username}</b>,</p>
            <p>Data pasien baru telah ditambahkan ke akun Anda:</p>
            <ul>
              <li><b>Nama:</b> ${name}</li>
              ${nik ? `<li><b>NIK:</b> ${nik}</li>` : ''}
              ${height ? `<li><b>Tinggi:</b> ${height} cm</li>` : ''}
              ${birthdate ? `<li><b>Tanggal Lahir:</b> ${birthdate}</li>` : ''}
            </ul>
            <p>Silakan login untuk melihat detail data pasien.</p>
          `,
        });
        console.log(`[Mail] Patient registration notification sent to ${targetUser.email}`);
      } catch (mailErr) {
        console.error('[Mail] Failed to send notification:', mailErr.message);
      }
    }

    return apiResponse(res, { status: 201, data: identity });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return apiResponse(res, { error: 'User sudah memiliki identitas', status: 409 });
    }
    return apiResponse(res, { error: err.message, status: 500 });
  }
};

exports.updateIdentity = async (req, res) => {
  const { id } = req.params;
  const { nik, name, height, gender, birthplace, birthdate, address } = req.body;
  try {
    if (id !== req.user.id) {
      await audit('patients', 'update', [asAuditId(id)], {}, 'denied');
      return apiResponse(res, { error: 'Data tidak ditemukan', status: 404 });
    }
    if (name !== undefined && !String(name).trim()) {
      return apiResponse(res, { error: 'Nama wajib diisi', status: 400 });
    }
    if (nik && !/^\d{1,20}$/.test(nik)) {
      return apiResponse(res, { error: 'NIK harus berisi 1-20 digit angka', status: 400 });
    }
    if (height !== undefined && height !== null && height !== '') {
      const h = Number(height);
      if (!Number.isFinite(h) || h < 1 || h > 300) {
        return apiResponse(res, { error: 'Tinggi harus antara 1 dan 300 cm', status: 400 });
      }
    }
    if (gender && !['Male', 'Female'].includes(gender)) {
      return apiResponse(res, { error: 'Jenis kelamin tidak valid', status: 400 });
    }
    if (birthdate) {
      const d = new Date(birthdate);
      if (isNaN(d.getTime()) || d > new Date()) {
        return apiResponse(res, { error: 'Tanggal lahir tidak valid', status: 400 });
      }
    }

    const where = { user_id: id, ...getUserIdFilter(req) };
    const identity = await Identity.findOne({ where });
    if (!identity) {
      return apiResponse(res, { error: 'Data tidak ditemukan', status: 404 });
    }

    const { error, fields: updateData } = readOptionalFields(req.body);
    if (error) return apiResponse(res, { error, status: 400 });
    if (nik !== undefined) updateData.nik = nik || null;
    if (name !== undefined) updateData.name = name;
    if (height !== undefined) updateData.height = height ? Number(height) : null;
    if (gender !== undefined) updateData.gender = gender || null;
    if (birthplace !== undefined) updateData.birthplace = birthplace || null;
    if (birthdate !== undefined) updateData.birthdate = birthdate || null;
    if (address !== undefined) updateData.address = address || null;
    await sequelize.transaction(transaction => identity.update(updateData, { transaction }));
    return apiResponse(res, { data: identity });
  } catch (err) {
    return apiResponse(res, { error: err.message, status: 500 });
  }
};
