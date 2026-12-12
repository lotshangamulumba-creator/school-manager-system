import assert from 'node:assert/strict';
import test from 'node:test';
import {
  feeStructureSchema,
  invoiceSchema,
  paymentSchema,
  payslipSchema,
} from './financeSchemas.js';

test('rejects fractional and unsafe finance amounts', () => {
  const validInvoice = {
    id: 'inv-1',
    schoolId: 'school-1',
    academicYearId: 'year-1',
    studentAccountId: 'account-1',
    number: 'INV-1',
    lines: [{ label: 'Scolarité', amount: 125000 }],
    totalDue: 125000,
    issuedAt: '2026-01-15T12:00:00.000Z',
    dueDate: '2026-02-01',
  };
  assert.equal(invoiceSchema.safeParse(validInvoice).success, true);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, totalDue: 125000.5 }).success, false);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, lines: [{ label: 'Scolarité', amount: Number.MAX_SAFE_INTEGER + 1 }] }).success, false);
});

test('requires a valid fee structure target and complete installments', () => {
  const structure = {
    id: 'fee-1',
    schoolId: 'school-1',
    academicYearId: 'year-1',
    level: 'Collège',
    items: [{ id: 'item-1', name: 'Scolarité', kind: 'scolarite', amount: 50000, mandatory: true }],
    installments: [{ label: 'Tranche unique', dueDate: '2026-02-01', percent: 100 }],
  };
  assert.equal(feeStructureSchema.safeParse(structure).success, true);
  assert.equal(feeStructureSchema.safeParse({ ...structure, classId: 'class-1' }).success, false);
  assert.equal(feeStructureSchema.safeParse({
    ...structure,
    installments: [{ label: 'Première tranche', dueDate: '2026-02-01', percent: 60 }],
  }).success, false);
});

test('requires reversal metadata and validates payroll net totals', () => {
  const payment = {
    id: 'pay-1',
    schoolId: 'school-1',
    academicYearId: 'year-1',
    receiptNumber: 'REC/2025-2026/000001',
    studentAccountId: 'account-1',
    amount: 1000,
    method: 'cash',
    reference: '',
    receivedBy: 'user-1',
    receivedAt: '2026-01-15T12:00:00.000Z',
    status: 'reversed',
    idempotencyKey: 'key-1',
  };
  assert.equal(paymentSchema.safeParse(payment).success, false);
  assert.equal(paymentSchema.safeParse({
    ...payment,
    reversalOf: 'pay-0',
    reversalReason: 'Saisie erronée',
  }).success, true);

  const payslip = {
    id: 'slip-1',
    schoolId: 'school-1',
    academicYearId: 'year-1',
    payrollRunId: 'run-1',
    teacherId: 'teacher-1',
    baseAmount: 100000,
    lines: [
      { label: 'Prime', kind: 'bonus', amount: 10000 },
      { label: 'Avance', kind: 'advance', amount: 5000 },
    ],
    net: 105000,
    status: 'draft',
  };
  assert.equal(payslipSchema.safeParse(payslip).success, true);
  assert.equal(payslipSchema.safeParse({ ...payslip, net: 100000 }).success, false);
});
