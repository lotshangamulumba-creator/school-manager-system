import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { Request, Response } from 'express';
import { requireModule } from './licenseMiddleware.js';
import { getLicenseStatus, SignedSchoolLicense } from './licensing.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const now = new Date('2026-01-15T12:00:00.000Z');

function invokeMiddleware(license: SignedSchoolLicense, at = now) {
  const status = getLicenseStatus(license, 'school-1', 'École', publicKeyPem, at);
  let responseStatus = 200;
  let responseBody: unknown;
  let nextCalled = false;
  const response = {
    status(code: number) {
      responseStatus = code;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as unknown as Response;
  const next = (() => { nextCalled = true; }) as () => void;
  requireModule('finance', () => status)({} as Request, response, next);
  return { responseStatus, responseBody, nextCalled };
}

function signedLicense(modules?: string[]): SignedSchoolLicense {
  const payload: SignedSchoolLicense['payload'] = {
    schemaVersion: 1,
    licenseId: 'lic-1',
    schoolId: 'school-1',
    schoolName: 'École',
    plan: 'monthly',
    startsAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2026-02-01T00:00:00.000Z',
    issuedAt: '2025-12-01T00:00:00.000Z',
  };
  if (modules !== undefined) payload.modules = modules;
  return {
    payload,
    signature: crypto.sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString('base64'),
  };
}

test('allows the finance module only when an active license includes it', () => {
  assert.equal(invokeMiddleware(signedLicense(['finance'])).nextCalled, true);
});

test('rejects legacy licenses without modules with HTTP 402', () => {
  const blocked = invokeMiddleware(signedLicense());
  assert.equal(blocked.responseStatus, 402);
  assert.deepEqual(blocked.responseBody, {
    code: 'LICENSE_MODULE_REQUIRED',
    module: 'finance',
    error: 'Une licence active incluant le module finance est nécessaire.',
  });
});

test('rejects expired licenses even when they list finance', () => {
  const expired = invokeMiddleware(signedLicense(['finance']), new Date('2026-03-01T00:00:00.000Z'));
  assert.equal(expired.responseStatus, 402);
  assert.equal(expired.nextCalled, false);
});
