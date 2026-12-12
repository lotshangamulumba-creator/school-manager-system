import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `monpilot-quota-${crypto.randomUUID()}.json`);
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
process.env.DATABASE_FILE = databaseFile;
process.env.JWT_SECRET = 'student-quota-test-secret-with-at-least-32-characters';
process.env.LICENSE_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();
process.env.SEED_ADMIN_EMAIL = 'quota-admin@example.test';
process.env.SEED_ADMIN_PASSWORD = 'QuotaTestPassword42';
process.env.SEED_DEMO_DATA = 'false';

const [{ db }, { apiRouter }, { generateToken }] = await Promise.all([
  import('./db.js'),
  import('./routes.js'),
  import('./auth.js'),
]);

const app = express();
app.use(express.json());
app.use('/api', apiRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port.');
const baseUrl = `http://127.0.0.1:${address.port}/api`;
const admin = db.getData().users.find(user => user.role === 'ADMIN');
if (!admin) throw new Error('Test database is missing its seeded administrator.');
const token = generateToken(admin);

function installLicense(entitlement: 'trial' | 'standard' | 'premium') {
  const now = new Date();
  const startsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const expiresAt = new Date(startsAt);
  expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1);
  const payload = {
    schemaVersion: 1 as const,
    licenseId: crypto.randomUUID(),
    schoolId: db.getData().schoolId,
    schoolName: db.getData().establishmentName,
    plan: 'monthly' as const,
    entitlement,
    modules: [],
    startsAt: startsAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    issuedAt: now.toISOString(),
  };
  db.getData().license = {
    payload,
    signature: crypto.sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString('base64'),
  };
}

function makeStudents(activeCount: number, inactiveCount = 0) {
  const schoolClass = db.getData().classes[0];
  if (!schoolClass) throw new Error('Test database is missing a class.');
  const makeStudent = (index: number, statut: boolean) => ({
    id: `quota-student-${index}`,
    matricule: `Q-${index}`,
    nom: `TEST${index}`,
    prenom: 'Élève',
    sexe: 'M' as const,
    dateNaissance: '01/01/2010',
    statut,
    classId: schoolClass.id,
    className: schoolClass.nom,
    academicYearId: schoolClass.academicYearId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return [
    ...Array.from({ length: activeCount }, (_, index) => makeStudent(index, true)),
    ...Array.from({ length: inactiveCount }, (_, index) => makeStudent(activeCount + index, false)),
  ];
}

async function requestApi(route: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data };
}

installLicense('trial');
db.persist();

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
  fs.rmSync(databaseFile, { force: true });
});

test('enforces licensed quotas on student writes and preserves allowed ERP operations', async () => {
  const data = db.getData();
  const schoolClass = data.classes[0];
  const subject = data.subjects[0];
  assert.ok(schoolClass);
  assert.ok(subject);

  data.students = makeStudents(100);
  db.persist();
  const licenseStatus = await requestApi('/license/status');
  assert.equal(licenseStatus.status, 200);
  assert.equal(licenseStatus.data.entitlement.tier, 'trial');
  assert.equal(licenseStatus.data.activeStudentCount, 100);
  const createAtLimit = await requestApi('/students', 'POST', {
    nom: 'NOUVEAU',
    prenom: 'Élève',
    dateNaissance: '01/01/2010',
    classId: schoolClass.id,
    className: schoolClass.nom,
  });
  assert.equal(createAtLimit.status, 409);
  assert.equal(createAtLimit.data.code, 'STUDENT_LIMIT_REACHED');
  assert.equal(createAtLimit.data.maximum, 100);
  assert.equal(createAtLimit.data.activeStudents, 100);
  assert.equal(data.students.length, 100);

  data.students = makeStudents(99);
  db.persist();
  const batchOverLimit = await requestApi('/students/batch-import', 'POST', {
    targetClassId: schoolClass.id,
    targetClassName: schoolClass.nom,
    students: [
      { nom: 'IMPORT1', prenom: 'Élève' },
      { nom: 'IMPORT2', prenom: 'Élève' },
    ],
  });
  assert.equal(batchOverLimit.status, 409);
  assert.equal(batchOverLimit.data.requestedActiveStudents, 101);
  assert.equal(data.students.length, 99);

  data.students = makeStudents(100, 1);
  db.persist();
  const inactive = data.students[100];
  const reactivateAtLimit = await requestApi(`/students/${inactive.id}`, 'PUT', {
    statut: true,
    nom: 'NE DOIT PAS CHANGER',
  });
  assert.equal(reactivateAtLimit.status, 409);
  assert.equal(inactive.statut, false);
  assert.equal(inactive.nom, 'TEST100');

  const deactivateAtLimit = await requestApi('/students/quota-student-0', 'PUT', { statut: false });
  assert.equal(deactivateAtLimit.status, 200);
  assert.equal(data.students.filter(student => student.statut === true).length, 99);
  const reactivateWithinLimit = await requestApi('/students/quota-student-100', 'PUT', { statut: true });
  assert.equal(reactivateWithinLimit.status, 200);
  assert.equal(data.students.filter(student => student.statut === true).length, 100);

  const gradeWrite = await requestApi('/grades/batch', 'POST', {
    classId: schoolClass.id,
    className: schoolClass.nom,
    term: '1er Trimestre',
    grades: [{
      studentId: data.students[1].id,
      subjectId: subject.id,
      evaluations: 12,
      dev1: 13,
      dev2: 14,
      composition: 15,
    }],
  });
  assert.equal(gradeWrite.status, 200);
  const gradeUpdate = await requestApi('/grades/batch', 'POST', {
    classId: schoolClass.id,
    className: schoolClass.nom,
    term: '1er Trimestre',
    grades: [{
      studentId: data.students[1].id,
      subjectId: subject.id,
      evaluations: 12,
      dev1: 13,
      dev2: 14,
      composition: 15,
    }],
  });
  assert.equal(gradeUpdate.status, 200);

  const studentRead = await requestApi('/students');
  assert.equal(studentRead.status, 200);
  assert.equal(studentRead.data.length, 100);
  const bulletinDataRead = await requestApi(`/results/class/${schoolClass.id}`);
  assert.equal(bulletinDataRead.status, 200);

  const exportAtLimit = await requestApi('/backup/export');
  assert.equal(exportAtLimit.status, 200);
  assert.equal((exportAtLimit.data as { students: unknown[] }).students.length, 101);

  const backupBase = {
    users: data.users,
    classes: data.classes,
    subjects: data.subjects,
    grades: data.grades,
    teachers: data.teachers,
  };
  const restoreOverLimit = await requestApi('/backup/restore', 'POST', {
    backupData: { ...backupBase, students: makeStudents(101) },
  });
  assert.equal(restoreOverLimit.status, 409);
  assert.equal(restoreOverLimit.data.code, 'STUDENT_LIMIT_REACHED');
  assert.equal(data.students.filter(student => student.statut === true).length, 100);

  const malformedRestore = await requestApi('/backup/restore', 'POST', {
    backupData: { ...backupBase, students: [{ ...makeStudents(1)[0], statut: 'true' }] },
  });
  assert.equal(malformedRestore.status, 400);

  const restoreAtLimit = await requestApi('/backup/restore', 'POST', {
    backupData: { ...backupBase, students: makeStudents(100, 1) },
  });
  assert.equal(restoreAtLimit.status, 200);
  assert.equal(data.students.filter(student => student.statut === true).length, 100);

  data.students = makeStudents(500);
  installLicense('standard');
  db.persist();
  const standardLimit = await requestApi('/students', 'POST', {
    nom: 'STANDARD',
    prenom: 'Élève',
    dateNaissance: '01/01/2010',
    classId: schoolClass.id,
    className: schoolClass.nom,
  });
  assert.equal(standardLimit.status, 409);
  assert.equal(standardLimit.data.maximum, 500);

  data.students = makeStudents(501);
  installLicense('premium');
  db.persist();
  const premiumCreation = await requestApi('/students', 'POST', {
    nom: 'PREMIUM',
    prenom: 'Élève',
    dateNaissance: '01/01/2010',
    classId: schoolClass.id,
    className: schoolClass.nom,
  });
  assert.equal(premiumCreation.status, 201);
  assert.equal(data.students.filter(student => student.statut === true).length, 502);
});
