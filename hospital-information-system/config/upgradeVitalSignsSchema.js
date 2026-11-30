module.exports = function upgradeVitalSignsSchema(sequelize) {
  return sequelize.query(`
    ALTER TABLE "vital_signs"
      ADD COLUMN IF NOT EXISTS "recorded_by" UUID
      REFERENCES "users" ("id") ON UPDATE CASCADE ON DELETE RESTRICT;
  `);
};
