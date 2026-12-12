import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { restoreSchoolDatabaseBackup } from './jsonDatabaseBackup.js';

function initializeSchoolDatabase(databasePath: string, schoolName?: string) {
  const source = `
    const { db } = await import('./src/server/db.ts');
    if (process.env.TEST_SCHOOL_NAME) {
      db.getData().schoolProfile.schoolName = process.env.TEST_SCHOOL_NAME;
      db.getData().establishmentName = process.env.TEST_SCHOOL_NAME;
      db.persist();
    }
    console.log(JSON.stringify({
      schoolId: db.getData().schoolId,
      schoolName: db.getData().schoolProfile.schoolName,
      students: db.getData().students.length,
      teachers: db.getData().teachers.length,
      users: db.getData().users.length
    }));
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_FILE: databasePath,
      DATA_DIR: path.dirname(databasePath),
      JWT_SECRET: 'isolated-database-test-secret',
      NODE_ENV: 'test',
      SEED_ADMIN_EMAIL: 'admin@school.test',
      SEED_ADMIN_PASSWORD: 'SchoolAdminTest-2026!',
      SEED_DEMO_DATA: 'false',
      TEST_SCHOOL_NAME: schoolName || '',
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim()) as {
    schoolId: string;
    schoolName: string;
    students: number;
    teachers: number;
    users: number;
  };
}

test('new DATABASE_FILE installations receive independent, non-demo school data', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-school-db-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const schoolA = initializeSchoolDatabase(path.join(directory, 'school-a.json'), 'School A');
  const schoolB = initializeSchoolDatabase(path.join(directory, 'school-b.json'));

  assert.notEqual(schoolA.schoolId, schoolB.schoolId);
  assert.equal(schoolA.schoolName, 'School A');
  assert.equal(schoolB.schoolName, 'Complexe Scolaire Privé CEMINACE');
  assert.equal(schoolA.students, 0);
  assert.equal(schoolA.teachers, 0);
  assert.equal(schoolA.users, 1);
  assert.equal(schoolB.students, 0);
});

test('legacy databases receive server-backed subjects for levels missing them', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-subject-migration-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const databasePath = path.join(directory, 'school.json');
  const initial = initializeSchoolDatabase(databasePath);

  const legacyData = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
  legacyData.version = 1;
  legacyData.subjects = legacyData.subjects.filter((subject: { niveau: string }) => subject.niveau === 'Collège');
  const legacyClass = legacyData.classes[0];
  const legacySubject = legacyData.subjects[0];
  legacyData.students.push({
    id: 'legacy-student-1',
    matricule: 'LEG-001',
    nom: 'NDZABA',
    prenom: 'Alice',
    sexe: 'F',
    dateNaissance: '01/01/2010',
    statut: true,
    classId: legacyClass.id,
    className: legacyClass.nom,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  });
  legacyData.grades.push({
    id: 'legacy-grade-1',
    studentId: 'legacy-student-1',
    subjectId: legacySubject.id,
    subjectName: legacySubject.nom,
    classId: legacyClass.id,
    className: legacyClass.nom,
    academicYearId: legacyClass.academicYearId,
    term: '1er Trimestre',
    evaluations: 12,
    dev1: 13,
    dev2: 14,
    composition: 15,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  });
  delete legacyData.schoolProfile.currency;
  delete legacyData.schoolProfile.financeSettings;
  const legacyRaw = JSON.stringify(legacyData);
  fs.writeFileSync(databasePath, legacyRaw, 'utf8');

  const source = `
    const { db } = await import('./src/server/db.ts');
    const data = db.getData();
    console.log(JSON.stringify({
      version: data.version,
      lycee: data.subjects.filter(subject => subject.niveau === 'Lycée' && subject.statut),
      primaire: data.subjects.filter(subject => subject.niveau === 'Primaire' && subject.statut),
      studentIds: data.students.map(student => student.id),
      gradeIds: data.grades.map(grade => grade.id)
    }));
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_FILE: databasePath,
      DATA_DIR: directory,
      JWT_SECRET: 'subject-migration-test-secret',
      NODE_ENV: 'test',
      SEED_ADMIN_EMAIL: 'admin@school.test',
      SEED_ADMIN_PASSWORD: 'SchoolAdminTest-2026!',
      SEED_DEMO_DATA: 'false',
    },
  });

  assert.equal(result.status, 0, result.stderr);
  const migrated = JSON.parse(result.stdout.trim()) as {
    version: number;
    lycee: Array<{ id: string }>;
    primaire: Array<{ id: string }>;
    studentIds: string[];
    gradeIds: string[];
  };
  assert.equal(migrated.version, 3);
  assert.ok(migrated.lycee.length > 0);
  assert.ok(migrated.primaire.length > 0);
  assert.ok(migrated.lycee.every((subject) => subject.id !== 'l1'));
  assert.deepEqual(migrated.studentIds, ['legacy-student-1']);
  assert.deepEqual(migrated.gradeIds, ['legacy-grade-1']);
  const reloaded = initializeSchoolDatabase(databasePath);
  assert.equal(reloaded.schoolId, initial.schoolId);
  assert.equal(reloaded.students, 1);

  const backupDirectory = path.join(directory, 'backups');
  const backups = fs.readdirSync(backupDirectory);
  assert.equal(backups.length, 1);
  const backupPath = path.join(backupDirectory, backups[0]);
  assert.equal(fs.readFileSync(backupPath, 'utf8'), legacyRaw);

  const rollbackPath = path.join(directory, 'rollback.json');
  const currentContents = fs.readFileSync(databasePath);
  fs.copyFileSync(databasePath, rollbackPath);
  const restoreDataDirectory = path.join(directory, 'restore-data');
  const currentBackupPath = restoreSchoolDatabaseBackup(backupPath, rollbackPath, restoreDataDirectory);
  assert.ok(currentBackupPath);
  assert.equal(fs.readFileSync(currentBackupPath).equals(currentContents), true);
  assert.equal(fs.readFileSync(rollbackPath, 'utf8'), legacyRaw);
  assert.equal(JSON.parse(fs.readFileSync(rollbackPath, 'utf8')).version, 1);

  const invalidBackupPath = path.join(directory, 'invalid-backup.json');
  fs.writeFileSync(invalidBackupPath, '{invalid', 'utf8');
  assert.throws(() => restoreSchoolDatabaseBackup(invalidBackupPath, rollbackPath, restoreDataDirectory));
  assert.equal(fs.readFileSync(rollbackPath, 'utf8'), legacyRaw);
});

test('aborts JSON migration without changing data if the timestamped copy fails', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-backup-failure-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const databasePath = path.join(directory, 'school.json');
  const financeDatabasePath = path.join(directory, 'finance.sqlite');
  const legacyRaw = JSON.stringify({
    version: 1,
    users: [],
    students: [],
    grades: [],
    classes: [],
    subjects: [],
  });
  fs.writeFileSync(databasePath, legacyRaw, 'utf8');

  const source = `
    import fs from 'node:fs';
    fs.copyFileSync = () => { throw new Error('simulated backup copy failure'); };
    try {
      await import('./src/server/db.ts');
      console.error('Migration unexpectedly started without a backup.');
      process.exitCode = 2;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'simulated backup copy failure') throw error;
      console.log('MIGRATION_ABORTED_AFTER_BACKUP_FAILURE');
    }
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_FILE: databasePath,
      DATA_DIR: directory,
      FINANCE_DATABASE_FILE: financeDatabasePath,
      JWT_SECRET: 'backup-failure-test-secret',
      NODE_ENV: 'test',
      SEED_ADMIN_PASSWORD: 'BackupFailureTestPassword',
    },
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /MIGRATION_ABORTED_AFTER_BACKUP_FAILURE/);
  assert.equal(fs.readFileSync(databasePath, 'utf8'), legacyRaw);
  assert.equal(fs.existsSync(financeDatabasePath), false);
});
