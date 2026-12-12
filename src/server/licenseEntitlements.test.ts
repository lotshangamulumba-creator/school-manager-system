import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  countActiveStudents,
  getLicenseEntitlement,
  getStudentLimitViolation,
  LICENSE_ENTITLEMENTS,
} from './licenseEntitlements.js';

test('defines the Trial, Standard, and Premium student offers', () => {
  assert.deepEqual(LICENSE_ENTITLEMENTS, {
    trial: { tier: 'trial', maxActiveStudents: 100 },
    standard: { tier: 'standard', maxActiveStudents: 500 },
    premium: { tier: 'premium', maxActiveStudents: null },
  });
  assert.equal(getLicenseEntitlement(undefined).tier, 'premium');
});

test('counts only students whose status is exactly true', () => {
  assert.equal(countActiveStudents([
    { statut: true },
    { statut: false },
    { statut: 'true' },
    {},
  ]), 1);
});

test('enforces quota boundaries and keeps Premium unlimited', () => {
  assert.equal(getStudentLimitViolation('trial', 99, 100), null);
  assert.deepEqual(getStudentLimitViolation('trial', 100, 101), {
    code: 'STUDENT_LIMIT_REACHED',
    maximum: 100,
    activeStudents: 100,
    requestedActiveStudents: 101,
    error: 'Le quota de 100 élèves actifs est atteint. Désactivez un élève ou changez d’offre pour continuer.',
  });
  assert.equal(getStudentLimitViolation('standard', 500, 501)?.maximum, 500);
  assert.equal(getStudentLimitViolation('premium', 5000, 5001), null);
  assert.equal(getStudentLimitViolation(undefined, 5000, 5001), null);
});

test('license issuer signs the requested commercial tier', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-license-issuer-'));
  const privateKeyPath = path.join(directory, 'license-private.pem');
  const outputPath = path.join(directory, 'trial-license.json');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  fs.writeFileSync(privateKeyPath, privateKey, { flag: 'wx', mode: 0o600 });

  try {
    const result = spawnSync(process.execPath, [
      'scripts/issue-school-license.cjs',
      '--school-id', 'school-trial-test',
      '--school-name', 'École Trial',
      '--plan', 'annual',
      '--tier', 'trial',
      '--modules', 'finance',
      '--starts-at', '2026-01-01',
      '--private-key', privateKeyPath,
      '--out', outputPath,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const license = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    assert.equal(license.payload.entitlement, 'trial');
    assert.equal(license.payload.plan, 'annual');
    assert.deepEqual(license.payload.modules, ['finance']);
    assert.equal(
      crypto.verify(
        null,
        Buffer.from(JSON.stringify(license.payload)),
        publicKey,
        Buffer.from(license.signature, 'base64')
      ),
      true
    );

    const missingTier = spawnSync(process.execPath, [
      'scripts/issue-school-license.cjs',
      '--school-id', 'school-trial-test',
      '--school-name', 'École Trial',
      '--plan', 'annual',
      '--starts-at', '2026-01-01',
      '--private-key', privateKeyPath,
      '--out', path.join(directory, 'missing-tier.json'),
    ], { encoding: 'utf8' });
    assert.notEqual(missingTier.status, 0);
    assert.match(missingTier.stderr, /--tier/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
