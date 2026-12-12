import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  FeeStructure,
  Invoice,
  Payment,
  PayrollRun,
  Payslip,
  SchoolProfile,
  StudentAccount,
  TeacherContract,
} from '../types.js';
import {
  feeStructureSchema,
  invoiceSchema,
  paymentInputSchema,
  paymentSchema,
  payrollRunSchema,
  payslipSchema,
  studentAccountSchema,
  teacherContractSchema,
} from './financeSchemas.js';
import { computeAccountBalance } from './financeServices.js';

export interface FinanceReferenceData {
  schoolId: string;
  academicYears: Array<{ id: string; name: string }>;
  classes: Array<{ id: string; academicYearId: string }>;
  students: Array<{ id: string; classId: string }>;
  teachers: Array<{ id: string }>;
  users: Array<{ id: string }>;
  schoolProfile: SchoolProfile;
}

interface StoredPayload {
  payload: string;
}

export class FinanceStoreError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_REFERENCE'
      | 'IDEMPOTENCY_KEY_REUSED'
      | 'PAYMENT_ALREADY_REVERSED'
      | 'INVALID_REVERSAL'
      | 'OVERPAYMENT_NOT_ALLOWED'
      | 'PAYROLL_STATE_CONFLICT',
    message: string
  ) {
    super(message);
    this.name = 'FinanceStoreError';
  }
}

export class FinanceStore {
  private readonly database: Database.Database;

  constructor(
    filename: string,
    private readonly getReferenceData: () => FinanceReferenceData
  ) {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.database = new Database(filename);
    this.database.pragma('foreign_keys = ON');
    this.database.pragma('busy_timeout = 30000');
    this.database.pragma('journal_mode = WAL');
    this.database.pragma('synchronous = FULL');
    this.migrate();
    this.registerSchoolScope();
  }

  private migrate(): void {
    const migrate = this.database.transaction(() => {
      this.database.exec(`
        CREATE TABLE IF NOT EXISTS finance_schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS finance_schools (
          school_id TEXT PRIMARY KEY
        );
        CREATE TABLE IF NOT EXISTS finance_school_years (
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          PRIMARY KEY (school_id, academic_year_id),
          FOREIGN KEY (school_id) REFERENCES finance_schools(school_id)
        );
        CREATE TABLE IF NOT EXISTS finance_fee_structures (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          level TEXT,
          class_id TEXT,
          payload TEXT NOT NULL,
          CHECK ((level IS NOT NULL) != (class_id IS NOT NULL)),
          UNIQUE (id, school_id, academic_year_id),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_student_accounts (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          UNIQUE (id, school_id, academic_year_id),
          UNIQUE (school_id, academic_year_id, student_id),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_invoices (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          student_account_id TEXT NOT NULL,
          number TEXT NOT NULL,
          payload TEXT NOT NULL,
          UNIQUE (school_id, academic_year_id, number),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id),
          FOREIGN KEY (student_account_id, school_id, academic_year_id)
            REFERENCES finance_student_accounts(id, school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_receipt_counters (
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          last_sequence INTEGER NOT NULL CHECK (last_sequence >= 0),
          PRIMARY KEY (school_id, academic_year_id),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_payments (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          receipt_number TEXT NOT NULL,
          student_account_id TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount >= 0),
          method TEXT NOT NULL CHECK (method IN ('cash', 'mobile_money', 'bank', 'cheque')),
          reference TEXT NOT NULL,
          received_by TEXT NOT NULL,
          received_at TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('valid', 'reversed')),
          reversal_of TEXT,
          reversal_reason TEXT,
          idempotency_key TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          payload TEXT NOT NULL,
          UNIQUE (school_id, academic_year_id, receipt_number),
          UNIQUE (school_id, idempotency_key),
          UNIQUE (school_id, reversal_of),
          UNIQUE (id, school_id, academic_year_id, student_account_id, amount),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id),
          FOREIGN KEY (student_account_id, school_id, academic_year_id)
            REFERENCES finance_student_accounts(id, school_id, academic_year_id),
          FOREIGN KEY (reversal_of, school_id, academic_year_id, student_account_id, amount)
            REFERENCES finance_payments(id, school_id, academic_year_id, student_account_id, amount),
          CHECK (
            (status = 'valid' AND reversal_of IS NULL AND reversal_reason IS NULL) OR
            (status = 'reversed' AND reversal_of IS NOT NULL AND reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0)
          )
        );
        CREATE TRIGGER IF NOT EXISTS finance_payments_no_update
        BEFORE UPDATE ON finance_payments
        BEGIN
          SELECT RAISE(ABORT, 'finance payments are append-only');
        END;
        CREATE TRIGGER IF NOT EXISTS finance_payments_no_delete
        BEFORE DELETE ON finance_payments
        BEGIN
          SELECT RAISE(ABORT, 'finance payments are append-only');
        END;
        CREATE TABLE IF NOT EXISTS finance_teacher_contracts (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          teacher_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_payroll_runs (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          month TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('draft', 'validated', 'paid')),
          payload TEXT NOT NULL,
          UNIQUE (school_id, academic_year_id, month),
          UNIQUE (id, school_id, academic_year_id),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id)
        );
        CREATE TABLE IF NOT EXISTS finance_payslips (
          id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          academic_year_id TEXT NOT NULL,
          payroll_run_id TEXT NOT NULL,
          teacher_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          UNIQUE (school_id, academic_year_id, payroll_run_id, teacher_id),
          FOREIGN KEY (school_id, academic_year_id)
            REFERENCES finance_school_years(school_id, academic_year_id),
          FOREIGN KEY (payroll_run_id, school_id, academic_year_id)
            REFERENCES finance_payroll_runs(id, school_id, academic_year_id)
        );
      `);
      this.database.prepare(`
        INSERT OR IGNORE INTO finance_schema_migrations (version, applied_at)
        VALUES (?, ?)
      `).run(1, new Date().toISOString());
    });
    migrate.immediate();
  }

  private registerSchoolScope(): void {
    const data = this.getReferenceData();
    const register = this.database.transaction(() => {
      this.database.prepare('INSERT OR IGNORE INTO finance_schools (school_id) VALUES (?)')
        .run(data.schoolId);
      const addYear = this.database.prepare(`
        INSERT OR IGNORE INTO finance_school_years (school_id, academic_year_id)
        VALUES (?, ?)
      `);
      for (const year of data.academicYears) addYear.run(data.schoolId, year.id);
    });
    register.immediate();
  }

  private assertScope(schoolId: string, academicYearId: string): FinanceReferenceData {
    const data = this.getReferenceData();
    if (
      schoolId !== data.schoolId ||
      !data.academicYears.some(year => year.id === academicYearId)
    ) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'L’école ou l’année scolaire est invalide.');
    }
    this.database.prepare(`
      INSERT OR IGNORE INTO finance_school_years (school_id, academic_year_id)
      VALUES (?, ?)
    `).run(schoolId, academicYearId);
    return data;
  }

  private assertStudent(data: FinanceReferenceData, studentId: string, academicYearId: string): void {
    const student = data.students.find(candidate => candidate.id === studentId);
    if (!student || !data.classes.some(cls => cls.id === student.classId && cls.academicYearId === academicYearId)) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'L’élève ne relève pas de cette école et année scolaire.');
    }
  }

  private assertTeacher(data: FinanceReferenceData, teacherId: string): void {
    if (!data.teachers.some(teacher => teacher.id === teacherId)) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'L’enseignant ne relève pas de cette école.');
    }
  }

  private assertUser(data: FinanceReferenceData, userId: string): void {
    if (!data.users.some(user => user.id === userId)) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'L’utilisateur n’existe pas dans cette école.');
    }
  }

  private insertUnique(statement: Database.Statement, values: unknown[], entity: string): void {
    try {
      statement.run(...values);
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
        throw new FinanceStoreError('INVALID_REFERENCE', `${entity} existe déjà.`);
      }
      throw error;
    }
  }

  saveFeeStructure(input: FeeStructure): FeeStructure {
    const structure = feeStructureSchema.parse(input);
    const data = this.assertScope(structure.schoolId, structure.academicYearId);
    if (
      structure.classId &&
      !data.classes.some(cls => cls.id === structure.classId && cls.academicYearId === structure.academicYearId)
    ) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'La classe ne relève pas de cette école et année scolaire.');
    }
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_fee_structures (id, school_id, academic_year_id, level, class_id, payload)
        VALUES (?, ?, ?, ?, ?, ?)
      `),
      [
        structure.id,
        structure.schoolId,
        structure.academicYearId,
        structure.level ?? null,
        structure.classId ?? null,
        JSON.stringify(structure),
      ],
      'La structure tarifaire'
    );
    return structure;
  }

  saveStudentAccount(input: StudentAccount): StudentAccount {
    const account = studentAccountSchema.parse(input);
    const data = this.assertScope(account.schoolId, account.academicYearId);
    this.assertStudent(data, account.studentId, account.academicYearId);
    for (const discount of account.discounts) this.assertUser(data, discount.approvedBy);
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_student_accounts (id, school_id, academic_year_id, student_id, payload)
        VALUES (?, ?, ?, ?, ?)
      `),
      [account.id, account.schoolId, account.academicYearId, account.studentId, JSON.stringify(account)],
      'Le compte élève'
    );
    return account;
  }

  saveInvoice(input: Invoice): Invoice {
    const invoice = invoiceSchema.parse(input);
    this.assertScope(invoice.schoolId, invoice.academicYearId);
    for (const line of invoice.lines) {
      if (line.feeItemId) {
        const structure = this.database.prepare(`
          SELECT payload FROM finance_fee_structures
          WHERE school_id = ? AND academic_year_id = ?
        `).all(invoice.schoolId, invoice.academicYearId) as StoredPayload[];
        const itemExists = structure.some(row => {
          const parsed = JSON.parse(row.payload) as FeeStructure;
          return parsed.items.some(item => item.id === line.feeItemId);
        });
        if (!itemExists) {
          throw new FinanceStoreError('INVALID_REFERENCE', 'La ligne de facture référence un tarif inexistant.');
        }
      }
    }
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_invoices (id, school_id, academic_year_id, student_account_id, number, payload)
        VALUES (?, ?, ?, ?, ?, ?)
      `),
      [
        invoice.id,
        invoice.schoolId,
        invoice.academicYearId,
        invoice.studentAccountId,
        invoice.number,
        JSON.stringify(invoice),
      ],
      'La facture'
    );
    return invoice;
  }

  saveTeacherContract(input: TeacherContract): TeacherContract {
    const contract = teacherContractSchema.parse(input);
    const data = this.assertScope(contract.schoolId, contract.academicYearId);
    this.assertTeacher(data, contract.teacherId);
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_teacher_contracts (id, school_id, academic_year_id, teacher_id, payload)
        VALUES (?, ?, ?, ?, ?)
      `),
      [
        contract.id,
        contract.schoolId,
        contract.academicYearId,
        contract.teacherId,
        JSON.stringify(contract),
      ],
      'Le contrat enseignant'
    );
    return contract;
  }

  savePayrollRun(input: PayrollRun): PayrollRun {
    const run = payrollRunSchema.parse(input);
    this.assertScope(run.schoolId, run.academicYearId);
    const existing = this.database.prepare(`
      SELECT id, status FROM finance_payroll_runs
      WHERE school_id = ? AND academic_year_id = ? AND month = ?
    `).get(run.schoolId, run.academicYearId, run.month) as
      | { id: string; status: PayrollRun['status'] }
      | undefined;
    if (existing) {
      if (existing.id !== run.id) {
        throw new FinanceStoreError('PAYROLL_STATE_CONFLICT', 'Une paie existe déjà pour ce mois scolaire.');
      }
      const allowedTransition =
        (existing.status === 'draft' && (run.status === 'draft' || run.status === 'validated')) ||
        (existing.status === 'validated' && (run.status === 'validated' || run.status === 'paid')) ||
        (existing.status === 'paid' && run.status === 'paid');
      if (!allowedTransition) {
        throw new FinanceStoreError('PAYROLL_STATE_CONFLICT', 'La paie ne peut pas revenir à un état antérieur.');
      }
      const update = this.database.transaction(() => {
        this.database.prepare(`
          UPDATE finance_payroll_runs SET status = ?, payload = ? WHERE id = ?
        `).run(run.status, JSON.stringify(run), run.id);
        const slips = this.database.prepare(`
          SELECT id, payload FROM finance_payslips
          WHERE school_id = ? AND academic_year_id = ? AND payroll_run_id = ?
        `).all(run.schoolId, run.academicYearId, run.id) as Array<{ id: string; payload: string }>;
        const updateSlip = this.database.prepare('UPDATE finance_payslips SET payload = ? WHERE id = ?');
        for (const slip of slips) {
          const payslip = payslipSchema.parse(JSON.parse(slip.payload));
          updateSlip.run(JSON.stringify({ ...payslip, status: run.status }), slip.id);
        }
      });
      update.immediate();
      return run;
    }
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_payroll_runs (id, school_id, academic_year_id, month, status, payload)
        VALUES (?, ?, ?, ?, ?, ?)
      `),
      [run.id, run.schoolId, run.academicYearId, run.month, run.status, JSON.stringify(run)],
      'La paie'
    );
    return run;
  }

  savePayslip(input: Payslip): Payslip {
    const payslip = payslipSchema.parse(input);
    const data = this.assertScope(payslip.schoolId, payslip.academicYearId);
    this.assertTeacher(data, payslip.teacherId);
    const run = this.database.prepare(`
      SELECT status FROM finance_payroll_runs
      WHERE id = ? AND school_id = ? AND academic_year_id = ?
    `).get(payslip.payrollRunId, payslip.schoolId, payslip.academicYearId) as { status: Payslip['status'] } | undefined;
    if (!run || run.status !== payslip.status) {
      throw new FinanceStoreError('INVALID_REFERENCE', 'La fiche de paie doit correspondre à une paie du même état.');
    }
    this.insertUnique(
      this.database.prepare(`
        INSERT INTO finance_payslips (id, school_id, academic_year_id, payroll_run_id, teacher_id, payload)
        VALUES (?, ?, ?, ?, ?, ?)
      `),
      [
        payslip.id,
        payslip.schoolId,
        payslip.academicYearId,
        payslip.payrollRunId,
        payslip.teacherId,
        JSON.stringify(payslip),
      ],
      'La fiche de paie'
    );
    return payslip;
  }

  createPayment(
    input: Omit<Payment, 'id' | 'receiptNumber'>,
    options: { allowOverpayment?: boolean } = {}
  ): Payment {
    const paymentInput = paymentInputSchema.parse(input);
    const data = this.assertScope(paymentInput.schoolId, paymentInput.academicYearId);
    this.assertUser(data, paymentInput.receivedBy);
    const digest = crypto.createHash('sha256').update(JSON.stringify(paymentInput)).digest('hex');
    const makePayment = this.database.transaction(() => {
      const existing = this.database.prepare(`
        SELECT payload_hash AS payloadHash, payload FROM finance_payments
        WHERE school_id = ? AND idempotency_key = ?
      `).get(paymentInput.schoolId, paymentInput.idempotencyKey) as
        | { payloadHash: string; payload: string }
        | undefined;
      if (existing) {
        if (existing.payloadHash !== digest) {
          throw new FinanceStoreError(
            'IDEMPOTENCY_KEY_REUSED',
            'La clé d’idempotence a déjà été utilisée avec des données différentes.'
          );
        }
        return JSON.parse(existing.payload) as Payment;
      }

      const account = this.database.prepare(`
        SELECT payload FROM finance_student_accounts
        WHERE id = ? AND school_id = ? AND academic_year_id = ?
      `).get(paymentInput.studentAccountId, paymentInput.schoolId, paymentInput.academicYearId) as
        | StoredPayload
        | undefined;
      if (!account) {
        throw new FinanceStoreError('INVALID_REFERENCE', 'Le compte élève ne relève pas de cette école et année scolaire.');
      }
      if (paymentInput.status === 'reversed') {
        const original = this.database.prepare(`
          SELECT id, amount, school_id AS schoolId, academic_year_id AS academicYearId,
            student_account_id AS studentAccountId, status
          FROM finance_payments WHERE id = ?
        `).get(paymentInput.reversalOf) as
          | Pick<Payment, 'id' | 'amount' | 'schoolId' | 'academicYearId' | 'studentAccountId' | 'status'>
          | undefined;
        if (
          !original ||
          original.schoolId !== paymentInput.schoolId ||
          original.academicYearId !== paymentInput.academicYearId ||
          original.studentAccountId !== paymentInput.studentAccountId ||
          original.amount !== paymentInput.amount ||
          original.status !== 'valid'
        ) {
          throw new FinanceStoreError('INVALID_REVERSAL', 'L’annulation doit correspondre à un paiement valide de même montant.');
        }
        const priorReversal = this.database.prepare(`
          SELECT id FROM finance_payments WHERE school_id = ? AND reversal_of = ?
        `).get(paymentInput.schoolId, original.id);
        if (priorReversal) {
          throw new FinanceStoreError('PAYMENT_ALREADY_REVERSED', 'Ce paiement a déjà été annulé.');
        }
      }

      if (paymentInput.status === 'valid' && options.allowOverpayment !== true) {
        const studentAccount = studentAccountSchema.parse(JSON.parse(account.payload));
        const invoices = (this.database.prepare(`
          SELECT payload FROM finance_invoices
          WHERE school_id = ? AND academic_year_id = ? AND student_account_id = ?
        `).all(paymentInput.schoolId, paymentInput.academicYearId, paymentInput.studentAccountId) as StoredPayload[])
          .map(row => invoiceSchema.parse(JSON.parse(row.payload)));
        const payments = (this.database.prepare(`
          SELECT payload FROM finance_payments
          WHERE school_id = ? AND academic_year_id = ? AND student_account_id = ?
        `).all(paymentInput.schoolId, paymentInput.academicYearId, paymentInput.studentAccountId) as StoredPayload[])
          .map(row => paymentSchema.parse(JSON.parse(row.payload)));
        const balance = computeAccountBalance({ account: studentAccount, invoices, payments });
        if (paymentInput.amount > balance.balanceDue) {
          throw new FinanceStoreError(
            'OVERPAYMENT_NOT_ALLOWED',
            'Le paiement dépasse le solde dû; autorisez explicitement le surpaiement pour continuer.'
          );
        }
      }

      const counter = this.database.prepare(`
        SELECT last_sequence AS lastSequence FROM finance_receipt_counters
        WHERE school_id = ? AND academic_year_id = ?
      `).get(paymentInput.schoolId, paymentInput.academicYearId) as { lastSequence: number } | undefined;
      const sequence = (counter?.lastSequence ?? 0) + 1;
      if (!Number.isSafeInteger(sequence)) {
        throw new RangeError('Le numéro séquentiel des reçus a dépassé sa limite.');
      }
      this.database.prepare(`
        INSERT INTO finance_receipt_counters (school_id, academic_year_id, last_sequence)
        VALUES (?, ?, ?)
        ON CONFLICT (school_id, academic_year_id)
        DO UPDATE SET last_sequence = excluded.last_sequence
      `).run(paymentInput.schoolId, paymentInput.academicYearId, sequence);

      const yearName = data.academicYears.find(year => year.id === paymentInput.academicYearId)?.name;
      const receiptPrefix = data.schoolProfile.financeSettings.receiptPrefix;
      if (!yearName || !/^[A-Za-z0-9_-]{1,12}$/.test(receiptPrefix)) {
        throw new FinanceStoreError('INVALID_REFERENCE', 'Le préfixe de reçu ou l’année scolaire est invalide.');
      }
      const payment: Payment = {
        ...paymentInput,
        id: crypto.randomUUID(),
        receiptNumber: `${receiptPrefix}/${yearName}/${String(sequence).padStart(6, '0')}`,
      };
      paymentSchema.parse(payment);
      this.database.prepare(`
        INSERT INTO finance_payments (
          id, school_id, academic_year_id, receipt_number, student_account_id,
          amount, method, reference, received_by, received_at, status, reversal_of,
          reversal_reason, idempotency_key, payload_hash, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        payment.id,
        payment.schoolId,
        payment.academicYearId,
        payment.receiptNumber,
        payment.studentAccountId,
        payment.amount,
        payment.method,
        payment.reference,
        payment.receivedBy,
        payment.receivedAt,
        payment.status,
        payment.reversalOf ?? null,
        payment.reversalReason ?? null,
        payment.idempotencyKey,
        digest,
        JSON.stringify(payment)
      );
      return payment;
    });
    return makePayment.immediate();
  }

  listPayments(schoolId: string, academicYearId: string, studentAccountId?: string): Payment[] {
    this.assertScope(schoolId, academicYearId);
    const rows = studentAccountId
      ? this.database.prepare(`
          SELECT payload FROM finance_payments
          WHERE school_id = ? AND academic_year_id = ? AND student_account_id = ?
          ORDER BY rowid
        `).all(schoolId, academicYearId, studentAccountId)
      : this.database.prepare(`
          SELECT payload FROM finance_payments
          WHERE school_id = ? AND academic_year_id = ?
          ORDER BY rowid
        `).all(schoolId, academicYearId);
    return (rows as StoredPayload[]).map(row => paymentSchema.parse(JSON.parse(row.payload)));
  }

  close(): void {
    this.database.close();
  }
}
