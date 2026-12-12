import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canPerformPayrollAction,
  canReadPayslip,
  canReadStudentBalance,
  hasFinancePermission,
} from './permissions.js';

test('grants full finance access to administrators and accountants', () => {
  for (const role of ['ADMIN', 'ACCOUNTANT'] as const) {
    for (const permission of ['finance:read', 'finance:write', 'finance:payroll', 'finance:close'] as const) {
      assert.equal(hasFinancePermission(role, permission), true);
    }
    assert.equal(canPerformPayrollAction(role, 'pay'), true);
  }
});

test('limits director payroll privileges to validation and secretary access to balances', () => {
  assert.equal(hasFinancePermission('DIRECTOR', 'finance:read'), true);
  assert.equal(canPerformPayrollAction('DIRECTOR', 'validate'), true);
  assert.equal(canPerformPayrollAction('DIRECTOR', 'pay'), false);
  assert.equal(canReadStudentBalance('SECRETARY', 'student-1'), true);
  assert.equal(hasFinancePermission('SECRETARY', 'finance:write'), false);
});

test('scopes teachers to their own payslips and parents/students to linked balances', () => {
  assert.equal(canReadPayslip('TEACHER', 'teacher-1', 'teacher-1'), true);
  assert.equal(canReadPayslip('TEACHER', 'teacher-2', 'teacher-1'), false);
  for (const role of ['PARENT', 'STUDENT'] as const) {
    assert.equal(canReadStudentBalance(role, 'student-1', ['student-1']), true);
    assert.equal(canReadStudentBalance(role, 'student-2', ['student-1']), false);
  }
});
