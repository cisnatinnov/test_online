// Add optional fields to existing PostgreSQL installations without rewriting patient rows.
module.exports = function upgradeIdentitySchema(sequelize) {
  return sequelize.query(`
    ALTER TABLE "identity"
      ADD COLUMN IF NOT EXISTS "blood_type" VARCHAR(3),
      ADD COLUMN IF NOT EXISTS "medical_record_number" VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "emergency_contact" VARCHAR(255),
      ADD COLUMN IF NOT EXISTS "specialization" VARCHAR(150),
      ADD COLUMN IF NOT EXISTS "license_number" VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "legacy_allergy_notes" TEXT;
  `);
};
