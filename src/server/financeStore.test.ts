import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_SCHOOL_PROFILE } from '../data/schoolProfile.js';
import { FinanceReferenceData, FinanceStore, FinanceStoreError } from './financeStore.js';

function referenceData(): FinanceReferenceData {
  return {
    schoolId: 'school-1',
    academicYears: [
      { id: 'year-1', name: '2025-2026' },
      { id: 'year-2', name: '2026-2027' },
    ],
    classes: [
      { id: 'class-1', academicYearId: 'year-1' },
      { id: 'class-2', academicYearId: 'year-2' },
    ],
    students: [
      { id: 'student-1', classId: 'class-1' },
      { id: 'student-2', classId: 'class-2' },
    ],
    teachers: [{ id: 'teacher-1' }],
    users: [{ id: 'admin-1' }],
    schoolProfile: DEFAULT_SCHOOL_PROFILE,
  };
}

function createStore(directory: string, data = referenceData()): FinanceStore {
  return new FinanceStore(path.join(directory, 'finance.sqlite'), () => data);
}

function saveAccount(store: FinanceStore, id = 'account-1', studentId = 'student-1', yearId = 'year-1') {
  return store.saveStudentAccount({
    id,
    schoolId: 'school-1',
    studentId,
    academicYearId: yearId,
    discounts: [],
  });
}

function saveInvoice(store: FinanceStore, totalDue = 125000, id = 'invoice-1') {
  return store.saveInvoice({
    id,
    schoolId: 'school-1',
    academicYearId: 'year-1',
    studentAccountId: 'account-1',
    number: id,
    lines: [{ label: 'Frais scolaires', amount: totalDue }],
    totalDue,
    issuedAt: '2026-01-01T00:00:00.000Z',
    dueDate: '2026-02-01',
  });
}

function paymentInput(overrides: Record<string, unknown> = {}) {
  return {
    schoolId: 'school-1',
    academicYearId: 'year-1',
    studentAccountId: 'account-1',
    amount: 125000,
    method: 'cash' as const,
    reference: '',
    receivedBy: 'admin-1',
    receivedAt: '2026-01-15T12:00:00.000Z',
    status: 'valid' as const,
    idempotencyKey: 'payment-click-1',
    ...overrides,
  };
}

test('assigns sequential receipts and returns the first payment on an idempotent retry', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-idempotency-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);
  saveInvoice(store, 250000);

  const first = store.createPayment(paymentInput());
  const retry = store.createPayment(paymentInput());
  const second = store.createPayment(paymentInput({ idempotencyKey: 'payment-click-2' }));

  assert.equal(retry.id, first.id);
  assert.equal(retry.receiptNumber, first.receiptNumber);
  assert.equal(first.receiptNumber, 'REC/2025-2026/000001');
  assert.equal(second.receiptNumber, 'REC/2025-2026/000002');
  assert.equal(store.listPayments('school-1', 'year-1').length, 2);
  assert.throws(
    () => store.createPayment(paymentInput({ amount: 125001 })),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'IDEMPOTENCY_KEY_REUSED'
  );
});

test('records reversals as new immutable entries with a required reason', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-reversal-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);
  saveInvoice(store);

  const original = store.createPayment(paymentInput());
  const reversal = store.createPayment(paymentInput({
    idempotencyKey: 'reversal-click-1',
    status: 'reversed',
    reversalOf: original.id,
    reversalReason: 'Erreur de saisie',
  }));
  const payments = store.listPayments('school-1', 'year-1');

  assert.equal(original.status, 'valid');
  assert.equal(payments[0].status, 'valid');
  assert.equal(reversal.status, 'reversed');
  assert.equal(reversal.reversalOf, original.id);
  assert.equal(reversal.receiptNumber, 'REC/2025-2026/000002');
  assert.throws(
    () => store.createPayment(paymentInput({
      idempotencyKey: 'reversal-click-2',
      status: 'reversed',
      reversalOf: original.id,
      reversalReason: 'Double annulation',
    })),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'PAYMENT_ALREADY_REVERSED'
  );
});

test('rejects direct SQL UPDATE then DELETE of payment rows', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-immutable-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);
  saveInvoice(store);
  const original = store.createPayment(paymentInput());
  const directDatabase = new Database(path.join(directory, 'finance.sqlite'));
  try {
    assert.throws(
      () => directDatabase.prepare('UPDATE finance_payments SET amount = 0 WHERE id = ?').run(original.id),
      /append-only/
    );
    assert.throws(
      () => directDatabase.prepare('DELETE FROM finance_payments WHERE id = ?').run(original.id),
      /append-only/
    );
  } finally {
    directDatabase.close();
  }
});

test('rolls back receipt counter and payment when an insert fails mid-transaction', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-rollback-'));
  const store = createStore(directory);
  const directDatabase = new Database(path.join(directory, 'finance.sqlite'));
  context.after(() => {
    directDatabase.close();
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);
  saveInvoice(store);
  directDatabase.exec(`
    CREATE TRIGGER simulate_payment_insert_failure
    BEFORE INSERT ON finance_payments
    BEGIN
      SELECT RAISE(ABORT, 'simulated payment insertion failure');
    END;
  `);

  assert.throws(() => store.createPayment(paymentInput()), /simulated payment insertion failure/);
  assert.deepEqual(store.listPayments('school-1', 'year-1'), []);
  assert.equal(directDatabase.prepare(`
    SELECT last_sequence FROM finance_receipt_counters
    WHERE school_id = 'school-1' AND academic_year_id = 'year-1'
  `).get(), undefined);

  directDatabase.exec('DROP TRIGGER simulate_payment_insert_failure');
  const payment = store.createPayment(paymentInput());
  assert.equal(payment.receiptNumber, 'REC/2025-2026/000001');
  assert.equal(store.listPayments('school-1', 'year-1').length, 1);
});

test('rejects overpayment unless explicitly allowed', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-overpayment-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);
  saveInvoice(store, 1000);
  store.createPayment(paymentInput({ amount: 700 }));

  assert.throws(
    () => store.createPayment(paymentInput({ amount: 301, idempotencyKey: 'overpay-1' })),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'OVERPAYMENT_NOT_ALLOWED'
  );
  assert.equal(store.listPayments('school-1', 'year-1').length, 1);

  const allowed = store.createPayment(
    paymentInput({ amount: 301, idempotencyKey: 'overpay-1' }),
    { allowOverpayment: true }
  );
  assert.equal(allowed.receiptNumber, 'REC/2025-2026/000002');
  assert.equal(store.listPayments('school-1', 'year-1').length, 2);
});

test('rejects references that cross school or academic-year boundaries', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-tenant-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  saveAccount(store);

  assert.throws(
    () => store.createPayment(paymentInput({ academicYearId: 'year-2' })),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'INVALID_REFERENCE'
  );
  assert.throws(
    () => store.createPayment(paymentInput({ schoolId: 'school-2' })),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'INVALID_REFERENCE'
  );
  assert.throws(
    () => store.saveStudentAccount({
      id: 'wrong-year-account',
      schoolId: 'school-1',
      studentId: 'student-1',
      academicYearId: 'year-2',
      discounts: [],
    }),
    (error: unknown) => error instanceof FinanceStoreError && error.code === 'INVALID_REFERENCE'
  );
});

test('serializes receipt allocation across simultaneous SQLite connections', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-finance-concurrent-'));
  const databaseFile = path.join(directory, 'finance.sqlite');
  const refsFile = path.join(directory, 'references.json');
  const initialStore = new FinanceStore(databaseFile, referenceData);
  saveAccount(initialStore);
  saveInvoice(initialStore, 1000);
  initialStore.close();
  fs.writeFileSync(refsFile, JSON.stringify(referenceData()), 'utf8');

  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const source = `
    import fs from 'node:fs';
    import { FinanceStore } from './src/server/financeStore.ts';
    const references = JSON.parse(fs.readFileSync(process.env.TEST_REFERENCE_FILE, 'utf8'));
    const store = new FinanceStore(process.env.TEST_FINANCE_DATABASE_FILE, () => references);
    const payment = store.createPayment({
      schoolId: 'school-1',
      academicYearId: 'year-1',
      studentAccountId: 'account-1',
      amount: 100,
      method: 'cash',
      reference: '',
      receivedBy: 'admin-1',
      receivedAt: '2026-01-15T12:00:00.000Z',
      status: 'valid',
      idempotencyKey: process.env.TEST_IDEMPOTENCY_KEY,
    });
    console.log(JSON.stringify({ id: payment.id, receiptNumber: payment.receiptNumber }));
    store.close();
  `;
  const idempotencyKeys = [
    'parallel-key-0',
    'parallel-key-0',
    'parallel-key-1',
    'parallel-key-2',
    'parallel-key-3',
    'parallel-key-4',
  ];
  const children = Array.from({ length: idempotencyKeys.length }, (_, index) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        TEST_FINANCE_DATABASE_FILE: databaseFile,
        TEST_IDEMPOTENCY_KEY: idempotencyKeys[index],
        TEST_REFERENCE_FILE: refsFile,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    return { child, output: () => ({ stdout, stderr }) };
  });

  const results = await Promise.all(children.map(async ({ child, output }) => {
    const [exitCode] = await once(child, 'exit') as [number | null];
    const result = output();
    assert.equal(exitCode, 0, result.stderr);
    return JSON.parse(result.stdout.trim()) as { id: string; receiptNumber: string };
  }));

  assert.equal(results[0].id, results[1].id);
  assert.equal(results[0].receiptNumber, results[1].receiptNumber);
  assert.equal(new Set(results.map(result => result.id)).size, 5);
  assert.equal(new Set(results.map(result => result.receiptNumber)).size, 5);
  assert.deepEqual(
    [...new Set(results.map(result => result.receiptNumber))].sort(),
    [
      'REC/2025-2026/000001',
      'REC/2025-2026/000002',
      'REC/2025-2026/000003',
      'REC/2025-2026/000004',
      'REC/2025-2026/000005',
    ]
  );
});
