const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const id = () => ({ type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true });
const reference = (allowNull = false) => ({ type: DataTypes.UUID, allowNull });
const money = () => ({ type: DataTypes.DECIMAL(16, 2), allowNull: false, validate: { min: 0 } });

const ServiceCatalog = sequelize.define('ServiceCatalog', {
  id: id(),
  service_code: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(255), allowNull: false, unique: true },
  category: { type: DataTypes.ENUM('consultation', 'procedure', 'lab'), allowNull: false },
  unit_price: money(),
}, { tableName: 'service_catalog' });

const Invoice = sequelize.define('Invoice', {
  id: id(),
  encounter_id: reference(),
  patient_id: reference(),
  subtotal_amount: { ...money(), defaultValue: 0 },
  discount_amount: { ...money(), defaultValue: 0 },
  tax_amount: { ...money(), defaultValue: 0 },
  total_amount: { ...money(), defaultValue: 0 },
  status: {
    type: DataTypes.ENUM('draft', 'unpaid', 'partially_paid', 'paid', 'void'),
    allowNull: false,
    defaultValue: 'draft',
  },
  issued_at: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'invoices', indexes: [{ fields: ['encounter_id'] }, { fields: ['patient_id'] }] });

const InvoiceItem = sequelize.define('InvoiceItem', {
  id: id(),
  invoice_id: reference(),
  item_type: { type: DataTypes.ENUM('service', 'medication'), allowNull: false },
  service_id: reference(true),
  medication_id: reference(true),
  description: { type: DataTypes.TEXT, allowNull: false },
  quantity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  unit_price: { ...money(), comment: 'Price snapshot at billing time' },
  line_total: money(),
}, { tableName: 'invoice_items', indexes: [{ fields: ['invoice_id'] }] });

const Payment = sequelize.define('Payment', {
  id: id(),
  invoice_id: reference(),
  amount_paid: { ...money(), validate: { min: 0.01 } },
  payment_method: { type: DataTypes.ENUM('cash', 'card', 'bank_transfer', 'insurance'), allowNull: false },
  reference_number: { type: DataTypes.STRING(255), allowNull: true },
  paid_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: 'payments', indexes: [{ fields: ['invoice_id'] }] });

module.exports = { ServiceCatalog, Invoice, InvoiceItem, Payment };
