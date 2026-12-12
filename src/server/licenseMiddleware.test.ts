import assert from 'node:assert/strict';
import test from 'node:test';
import { Request, Response } from 'express';
import { requireModule } from './licenseMiddleware.js';
import { LicenseStatus, SchoolLicensePayload } from './licensing.js';

function invokeMiddleware(status: LicenseStatus) {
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

function activeStatus(modules: string[]): LicenseStatus {
  const license: SchoolLicensePayload = {
    schemaVersion: 1,
    licenseId: 'lic-1',
    schoolId: 'school-1',
    schoolName: 'École',
    plan: 'monthly',
    modules,
    startsAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2026-02-01T00:00:00.000Z',
    issuedAt: '2025-12-01T00:00:00.000Z',
  };
  return {
    state: 'active',
    schoolId: 'school-1',
    schoolName: 'École',
    license,
    entitlement: null,
  };
}

test('allows the finance module only when an active license includes it', () => {
  assert.equal(invokeMiddleware(activeStatus(['finance'])).nextCalled, true);

  const blocked = invokeMiddleware(activeStatus([]));
  assert.equal(blocked.responseStatus, 402);
  assert.deepEqual(blocked.responseBody, {
    code: 'LICENSE_MODULE_REQUIRED',
    module: 'finance',
    error: 'Une licence active incluant le module finance est nécessaire.',
  });
});

test('returns HTTP 402 for inactive licenses even when they list finance', () => {
  const inactive = { ...activeStatus(['finance']), state: 'expired' as const };
  const blocked = invokeMiddleware(inactive);
  assert.equal(blocked.responseStatus, 402);
  assert.equal(blocked.nextCalled, false);
});
