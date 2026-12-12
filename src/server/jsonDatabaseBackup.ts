import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function isSchoolDatabase(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return ['users', 'students', 'grades', 'classes', 'subjects']
    .every(field => Array.isArray(record[field]));
}

function parseSchoolDatabase(contents: Buffer, source: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents.toString('utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON backup at ${source}.`, { cause: error });
  }
  if (!isSchoolDatabase(parsed)) {
    throw new Error(`Backup at ${source} is missing required school data arrays.`);
  }
}

export function createTimestampedJsonBackup(databaseFile: string, dataDirectory: string): string {
  if (!fs.existsSync(databaseFile)) {
    throw new Error(`Cannot back up missing database file: ${databaseFile}`);
  }
  const backupDirectory = path.join(dataDirectory, 'backups');
  fs.mkdirSync(backupDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(
    backupDirectory,
    `${path.basename(databaseFile)}.${timestamp}.${crypto.randomUUID().slice(0, 8)}.bak`
  );
  fs.copyFileSync(databaseFile, backupPath, fs.constants.COPYFILE_EXCL);
  return backupPath;
}

export function restoreSchoolDatabaseBackup(
  backupFile: string,
  databaseFile: string,
  dataDirectory: string
): string | null {
  const source = path.resolve(backupFile);
  const target = path.resolve(databaseFile);
  if (source === target) throw new Error('Backup and target database paths must be different.');

  const backupContents = fs.readFileSync(source);
  parseSchoolDatabase(backupContents, source);
  fs.mkdirSync(dataDirectory, { recursive: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });

  const currentBackupPath = fs.existsSync(target)
    ? createTimestampedJsonBackup(target, dataDirectory)
    : null;
  const temporaryPath = path.join(
    path.dirname(target),
    `${path.basename(target)}.restore-${process.pid}-${crypto.randomUUID()}.tmp`
  );
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(temporaryPath, 'wx');
    fs.writeFileSync(descriptor, backupContents);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;

    const stagedContents = fs.readFileSync(temporaryPath);
    parseSchoolDatabase(stagedContents, temporaryPath);
    if (!stagedContents.equals(backupContents)) {
      throw new Error('Staged restore contents do not match the selected backup.');
    }
    fs.renameSync(temporaryPath, target);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    throw error;
  }
  return currentBackupPath;
}
