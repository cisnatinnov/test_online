const path = require('node:path');
const { readFile } = require('node:fs/promises');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const sequelize = require('../config/database');
const upgradeUuidSchema = require('../config/upgradeUuidSchema');

async function main(args) {
  if (args.length === 0) {
    const { conflicts, availableOwners } = await upgradeUuidSchema.inspectOwnership(sequelize);
    console.log(`${conflicts.length} conflicting legacy identities`);
    if (conflicts.length) {
      console.table(conflicts);
      console.log('Users without an identity');
      console.table(availableOwners);
    }
    return;
  }

  if (args.length !== 2 || args[0] !== '--apply') {
    throw new Error('Usage: npm run db:uuid -- --apply <ownership.json>');
  }
  const assignments = JSON.parse(await readFile(args[1], 'utf8'));
  if (!Array.isArray(assignments) || !assignments.length) {
    throw new Error('Ownership JSON must contain a nonempty array of identity_id and user_id assignments.');
  }
  await upgradeUuidSchema(sequelize, assignments);
  console.log('Ownership assignments and UUID conversion committed. Start the API to finish schema setup.');
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.original ? (error.original.code || error.name) : error.message);
  process.exitCode = 1;
}).finally(() => sequelize.close());
