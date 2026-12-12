import path from 'node:path';
import { restoreSchoolDatabaseBackup } from '../src/server/jsonDatabaseBackup.js';

const backupPath = process.argv[2];
const dataDirectory = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'database');
const databaseFile = path.resolve(
  process.cwd(),
  process.env.DATABASE_FILE || path.join(dataDirectory, 'ceminace_data.json')
);

if (!backupPath) {
  console.error('Usage: node --import tsx scripts/restore-school-database.ts <backup-file>');
  process.exitCode = 1;
} else {
  try {
    const previousBackup = restoreSchoolDatabaseBackup(backupPath, databaseFile, dataDirectory);
    console.log(`Restored JSON database from ${path.resolve(backupPath)}.`);
    if (previousBackup) console.log(`Pre-restore copy: ${previousBackup}`);
  } catch (error) {
    console.error(`JSON database restore failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
