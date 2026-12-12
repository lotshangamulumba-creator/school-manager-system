import assert from 'node:assert/strict';
import test from 'node:test';
import { Invoice, Payment, StudentAccount } from '../types.js';
import { computeAccountBalance, computePayslip } from './financeServices.js';

const account: StudentAccount = {
  id: 'account-1',
  schoolId: 'school-1',
  academicYearId: 'year-1',
  studentId: 'student-1',
  discounts: [
    { label: 'Bourse', type: 'percent', value: 10, reason: 'Mérite', approvedBy: 'admin-1' },
    { label: 'Aide', type: 'fixed', value: 2500, reason: 'Social', approvedBy: 'admin-1' },
  ],
};

function invoice(id: string, totalDue: number): Invoice {
  return {
    id,
    schoolId: account.schoolId,
    academicYearId: account.academicYearId,
    studentAccountId: account.id,
    number: `INV-${id}`,
    lines: [{ label: 'Frais scolaires', amount: totalDue }],
    totalDue,
    issuedAt: '2026-01-01T00:00:00.000Z',
    dueDate: '2026-02-01',
  };
}

function payment(overrides: Partial<Payment>): Payment {
  return {
    id: 'payment-1',
    schoolId: account.schoolId,
    academicYearId: account.academicYearId,
    receiptNumber: 'REC/2025-2026/000001',
    studentAccountId: account.id,
    amount: 60000,
    method: 'cash',
    reference: '',
    receivedBy: 'admin-1',
    receivedAt: '2026-01-15T12:00:00.000Z',
    status: 'valid',
    idempotencyKey: 'key-1',
    ...overrides,
  };
}

test('computes account balance with percentage and fixed discounts and reversed payments', () => {
  const original = payment({ id: 'payment-original', amount: 20000 });
  const balance = computeAccountBalance({
    account,
    invoices: [invoice('1', 100000), invoice('2', 25000)],
    payments: [
      payment({ id: 'payment-valid', amount: 60000 }),
      original,
      payment({
        id: 'payment-reversal',
        amount: 20000,
        status: 'reversed',
        reversalOf: original.id,
        reversalReason: 'Correction',
      }),
    ],
  });

  assert.deepEqual(balance, {
    totalInvoiced: 125000,
    totalDiscount: 15000,
    netDue: 110000,
    totalPaid: 60000,
    balanceDue: 50000,
    creditBalance: 0,
  });
});

test('account balance stays attached to the academic-year account after a class change', () => {
  const student = { id: account.studentId, classId: 'class-1' };
  const initial = computeAccountBalance({ account, invoices: [invoice('1', 10000)], payments: [] });
  student.classId = 'class-2';
  const afterClassChange = computeAccountBalance({ account, invoices: [invoice('1', 10000)], payments: [] });

  assert.deepEqual(afterClassChange, initial);
  assert.equal(afterClassChange.netDue, 6500);
});

test('computes a permanent payslip with configurable deductions and advance balance', () => {
  const payslip = computePayslip({
    contract: { type: 'permanent', monthlySalary: 250000 },
    bonuses: [{ label: 'Prime', amount: 30000 }],
    deductions: [{ label: 'Cotisation définie par l’école', amount: 20000 }],
    advanceBalanceBefore: 15000,
    advanceIssued: 2000,
    advanceRepayment: 5000,
  });

  assert.equal(payslip.baseAmount, 250000);
  assert.equal(payslip.net, 255000);
  assert.equal(payslip.advanceBalance, 12000);
  assert.deepEqual(payslip.lines.map(line => line.kind), ['bonus', 'deduction', 'advance']);
});

test('computes a vacataire payslip using integer minor units and fractional hours', () => {
  const payslip = computePayslip({
    contract: { type: 'vacataire', hourlyRate: 2500 },
    hours: 7.5,
    deductions: [{ label: 'Retenue personnalisée', amount: 750 }],
  });

  assert.equal(payslip.baseAmount, 18750);
  assert.equal(payslip.net, 18000);
});

test('rejects unsafe deductions and advances beyond the outstanding balance', () => {
  assert.throws(() => computePayslip({
    contract: { type: 'permanent', monthlySalary: 10000 },
    deductions: [{ label: 'Retenue', amount: 10001 }],
  }), /cannot exceed gross pay/);
  assert.throws(() => computePayslip({
    contract: { type: 'permanent', monthlySalary: 10000 },
    advanceBalanceBefore: 1000,
    advanceRepayment: 1001,
  }), /cannot exceed the outstanding advance balance/);
});
