const readings = ['bmi', 'bloodsugar', 'vital_signs'];
const tables = ['users', 'identity', 'two_factor_codes', 'health_traffic', ...readings];
const uuid = (namespace, column) => `md5('${namespace}:' || "${column}"::text)::uuid`;

const conflictQuery = `
  SELECT i.id AS identity_id, i.id_user AS current_user_id,
    CASE WHEN u.id IS NULL THEN 'missing owner' ELSE 'shared owner' END AS issue
  FROM "identity" i
  LEFT JOIN "users" u ON u.id = i.id_user
  WHERE u.id IS NULL OR EXISTS (
    SELECT 1 FROM "identity" other WHERE other.id_user = i.id_user AND other.id <> i.id
  )
  ORDER BY i.id;
`;

async function legacyColumns(run) {
  const [columns] = await run(`
    SELECT column_name, data_type FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'identity';
  `);
  return columns;
}

async function inspectOwnership(sequelize) {
  return sequelize.transaction(async transaction => {
    const run = sql => sequelize.query(sql, { transaction });
    await run("SELECT pg_advisory_xact_lock(hashtext('his-uuid-schema'))");
    const columns = await legacyColumns(run);
    if (!columns.some(column => column.column_name === 'id' && column.data_type === 'integer')) {
      return { conflicts: [], availableOwners: [] };
    }
    const [conflicts] = await run(conflictQuery);
    const [availableOwners] = await run(`
      SELECT u.id AS user_id FROM "users" u
      WHERE NOT EXISTS (SELECT 1 FROM "identity" i WHERE i.id_user = u.id)
      ORDER BY u.id;
    `);
    return { conflicts, availableOwners };
  });
}

async function repairUserReferences(run) {
  const [columns] = await run(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'integer'
      AND column_name = 'user_id'
      AND table_name IN ('identity', 'two_factor_codes', 'health_traffic')
      AND EXISTS (
        SELECT 1 FROM information_schema.columns u
        WHERE u.table_schema = current_schema() AND u.table_name = 'users'
          AND u.column_name = 'id' AND u.data_type = 'uuid'
      );
  `);
  for (const { table_name: table } of columns) {
    await run(`LOCK TABLE "users", "${table}" IN ACCESS EXCLUSIVE MODE`);
    if (table !== 'health_traffic') {
      const [unmapped] = await run(`
        SELECT 1 FROM "${table}" legacy WHERE legacy."user_id" IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM "users" WHERE "id" = md5('users:' || legacy."user_id"::text)::uuid
          ) LIMIT 1;
      `);
      if (unmapped.length) {
        throw new Error(`Cannot upgrade ${table}.user_id: a legacy user ID has no matching migrated account.`);
      }
    }
    await run(`ALTER TABLE "${table}" ALTER COLUMN "user_id" DROP DEFAULT,
      ALTER COLUMN "user_id" TYPE UUID USING ${uuid('users', 'user_id')}`);
  }
}

function upgradeUuidSchema(sequelize, ownerAssignments = []) {
  return sequelize.transaction(async (transaction) => {
    const run = (sql) => sequelize.query(sql, { transaction });
    await run("SELECT pg_advisory_xact_lock(hashtext('his-uuid-schema'))");
    const columns = await legacyColumns(run);
    const oldKey = columns.find(column => column.column_name === 'id');
    const notes = columns.some(column => column.column_name === 'allergies');
    if (!oldKey) {
      if (ownerAssignments.length) throw new Error('No legacy identity table to update.');
      await repairUserReferences(run);
      if (notes) await run('ALTER TABLE "identity" RENAME COLUMN "allergies" TO "legacy_allergy_notes"');
      return;
    }
    if (oldKey.data_type !== 'integer') throw new Error('Unsupported legacy identity schema');

    await run(`LOCK TABLE ${tables.map(table => `"${table}"`).join(', ')} IN ACCESS EXCLUSIVE MODE`);
    const [originalConflicts] = await run(conflictQuery);
    const conflictingIds = new Set(originalConflicts.map(row => row.identity_id));
    const assignedIds = new Set();
    for (const assignment of ownerAssignments) {
      const { identity_id: identityId, user_id: userId } = assignment ?? {};
      if (!Number.isSafeInteger(identityId) || !Number.isSafeInteger(userId) ||
          !conflictingIds.has(identityId) || assignedIds.has(identityId)) {
        throw new Error('Each assignment must specify a different conflicting legacy identity_id and an existing legacy user_id.');
      }
      assignedIds.add(identityId);
      const [updated] = await sequelize.query(`
        UPDATE "identity" SET "id_user" = $userId
        WHERE "id" = $identityId AND EXISTS (SELECT 1 FROM "users" WHERE "id" = $userId)
        RETURNING "id";
      `, { transaction, bind: { identityId, userId } });
      if (updated.length !== 1) throw new Error(`Target user ${userId} does not exist.`);
    }
    const [conflicts] = assignedIds.size ? await run(conflictQuery) : [originalConflicts];
    if (conflicts.length) {
      throw new Error(`UUID upgrade rolled back: ${conflicts.length} identities have missing or shared owners. Run npm run db:uuid to list the affected IDs and see the README for assigning owners.`);
    }

    const [foreignKeys] = await run(`
      SELECT conrelid::regclass::text AS relation, conname, pg_get_constraintdef(c.oid) AS definition,
             confrelid = 'identity'::regclass AS references_identity,
             conrelid = 'identity'::regclass AS on_identity,
             CASE WHEN confrelid = 'users'::regclass AND cardinality(conkey) = 1
               AND confkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'users'::regclass AND attname = 'id')]
               AND a.atttypid = 'integer'::regtype
               THEN a.attname END AS legacy_user_column
      FROM pg_constraint c
      LEFT JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE contype = 'f' AND confrelid IN ('users'::regclass, 'identity'::regclass);
    `);
    const quote = sequelize.getQueryInterface().quoteIdentifier.bind(sequelize.getQueryInterface());
    for (const key of foreignKeys) {
      await run(`ALTER TABLE ${key.relation} DROP CONSTRAINT ${quote(key.conname)}`);
    }

    for (const table of readings) {
      await run(`
        UPDATE "${table}" AS reading SET "id_identity" = identity."id_user"
        FROM "identity" AS identity WHERE reading."id_identity" = identity."id";
        ALTER TABLE "${table}" ALTER COLUMN "id_identity" TYPE UUID USING ${uuid('users', 'id_identity')};
      `);
    }
    for (const table of tables.filter(table => table !== 'identity')) {
      await run(`
        ALTER TABLE "${table}" ALTER COLUMN "id" DROP DEFAULT,
          ALTER COLUMN "id" TYPE UUID USING ${uuid(table, 'id')};
      `);
    }
    for (const table of ['two_factor_codes', 'health_traffic']) {
      await run(`ALTER TABLE "${table}" ALTER COLUMN "user_id" TYPE UUID USING ${uuid('users', 'user_id')}`);
    }
    await run(`
      ALTER TABLE "identity" DROP COLUMN "id";
      ALTER TABLE "identity" RENAME COLUMN "id_user" TO "user_id";
      ALTER TABLE "identity" ALTER COLUMN "user_id" TYPE UUID USING ${uuid('users', 'user_id')},
        ADD PRIMARY KEY ("user_id");
    `);
    if (notes) await run('ALTER TABLE "identity" RENAME COLUMN "allergies" TO "legacy_allergy_notes"');

    // Other existing tables may also reference users.id. Keep their original constraints.
    const converted = new Set();
    for (const key of foreignKeys) {
      if (!key.legacy_user_column || (key.on_identity && key.legacy_user_column === 'id_user')) continue;
      const column = key.legacy_user_column;
      if (column === 'user_id' && ['two_factor_codes', 'health_traffic'].includes(key.relation)) continue;
      const qualifiedColumn = `${key.relation}.${quote(column)}`;
      if (converted.has(qualifiedColumn)) continue;
      converted.add(qualifiedColumn);
      await run(`ALTER TABLE ${key.relation} ALTER COLUMN ${quote(column)} DROP DEFAULT,
        ALTER COLUMN ${quote(column)} TYPE UUID USING md5('users:' || ${quote(column)}::text)::uuid`);
    }

    let identityOwnerConstraint = false;
    for (const key of foreignKeys) {
      const ownerKey = key.on_identity && key.definition.startsWith('FOREIGN KEY (id_user)');
      identityOwnerConstraint ||= ownerKey;
      const definition = (ownerKey
        ? 'FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON UPDATE CASCADE ON DELETE CASCADE'
        : key.definition)
        .replace(/(REFERENCES (?:"?\w+"?\.)?"?identity"?\()"?id"?\)/, '$1user_id)');
      await run(`ALTER TABLE ${key.relation} ADD CONSTRAINT ${quote(key.conname)} ${definition}`);
    }
    if (!identityOwnerConstraint) {
      await run('ALTER TABLE "identity" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE');
    }
  });
}

module.exports = upgradeUuidSchema;
module.exports.inspectOwnership = inspectOwnership;
