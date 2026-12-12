import assert from 'node:assert/strict';
import test from 'node:test';
import { createUserSchema, updateUserSchema, userRoleSchema } from './userSchemas.js';

test('accepts ACCOUNTANT as a user role', () => {
  assert.equal(userRoleSchema.parse('ACCOUNTANT'), 'ACCOUNTANT');
  assert.equal(createUserSchema.parse({
    email: 'accountant@example.test',
    password: 'pass',
    nom: 'MUKENDI',
    prenom: 'Alice',
    role: 'ACCOUNTANT',
  }).role, 'ACCOUNTANT');
});

test('defaults new user roles and rejects invalid role updates', () => {
  assert.equal(createUserSchema.parse({
    email: 'teacher@example.test',
    password: 'pass',
    nom: 'DIALLO',
    prenom: 'Moussa',
  }).role, 'TEACHER');
  assert.equal(updateUserSchema.safeParse({ role: 'SUPERUSER' }).success, false);
  assert.equal(updateUserSchema.safeParse({ password: 'short' }).success, false);
});
