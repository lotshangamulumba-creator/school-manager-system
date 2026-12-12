import { z } from 'zod';
import {
  FeeItem,
  FeeStructure,
  Invoice,
  InvoiceLine,
  Payment,
  PayrollRun,
  Payslip,
  StudentAccount,
  TeacherContract,
} from '../types.js';

export const safeAmountSchema = z.number().int().safe().nonnegative();

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'La date doit être une date calendaire valide au format YYYY-MM-DD.');

const dateTimeSchema = z.string().datetime({ offset: true });

export const feeItemSchema: z.ZodType<FeeItem> = z.object({
  id: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(160),
  kind: z.enum(['inscription', 'scolarite', 'annexe']),
  amount: safeAmountSchema,
  dueDates: z.array(dateSchema).optional(),
  mandatory: z.boolean(),
});

export const feeStructureSchema: z.ZodType<FeeStructure> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  level: z.enum(['Primaire', 'Collège', 'Lycée']).optional(),
  classId: z.string().min(1).max(128).optional(),
  items: z.array(feeItemSchema),
  installments: z.array(z.object({
    label: z.string().trim().min(1).max(100),
    dueDate: dateSchema,
    percent: z.number().positive().max(100),
  })).refine(
    installments => installments.length === 0 || installments.reduce((sum, item) => sum + item.percent, 0) === 100,
    'Le total des échéances doit représenter 100 %.'
  ),
}).refine(
  structure => Boolean(structure.level) !== Boolean(structure.classId),
  'Une structure doit cibler un niveau ou une classe, mais pas les deux.'
);

export const studentAccountSchema: z.ZodType<StudentAccount> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  studentId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  discounts: z.array(z.object({
    label: z.string().trim().min(1).max(160),
    type: z.enum(['percent', 'fixed']),
    value: z.number().nonnegative().finite(),
    reason: z.string().trim().min(1).max(500),
    approvedBy: z.string().min(1).max(128),
  }).superRefine((discount, context) => {
    if (discount.type === 'percent' && discount.value > 100) {
      context.addIssue({ code: 'custom', message: 'La remise en pourcentage ne peut pas dépasser 100 %.' });
    }
    if (discount.type === 'fixed' && !Number.isSafeInteger(discount.value)) {
      context.addIssue({ code: 'custom', message: 'Une remise fixe doit être un montant entier sûr.' });
    }
  })),
});

export const invoiceLineSchema: z.ZodType<InvoiceLine> = z.object({
  label: z.string().trim().min(1).max(160),
  amount: safeAmountSchema,
  feeItemId: z.string().min(1).max(128).optional(),
});

export const invoiceSchema: z.ZodType<Invoice> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  studentAccountId: z.string().min(1).max(128),
  number: z.string().min(1).max(128),
  lines: z.array(invoiceLineSchema).min(1),
  totalDue: safeAmountSchema,
  issuedAt: dateTimeSchema,
  dueDate: dateSchema,
}).refine(invoice => {
  const total = invoice.lines.reduce((sum, line) => sum + line.amount, 0);
  return Number.isSafeInteger(total) && total === invoice.totalDue;
}, 'Le total de la facture doit être égal à la somme de ses lignes.');

const paymentInputShape = {
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  studentAccountId: z.string().min(1).max(128),
  amount: safeAmountSchema,
  method: z.enum(['cash', 'mobile_money', 'bank', 'cheque']),
  reference: z.string().max(200),
  receivedBy: z.string().min(1).max(128),
  receivedAt: dateTimeSchema,
  status: z.enum(['valid', 'reversed']),
  reversalOf: z.string().min(1).max(128).optional(),
  reversalReason: z.string().trim().min(1).max(500).optional(),
  idempotencyKey: z.string().min(1).max(200),
};

function validatePaymentReversal(
  payment: Pick<Payment, 'status' | 'reversalOf' | 'reversalReason'>,
  context: z.RefinementCtx
): void {
  if (payment.status === 'reversed' && (!payment.reversalOf || !payment.reversalReason)) {
    context.addIssue({
      code: 'custom',
      message: 'Une annulation doit référencer le paiement original et contenir un motif.',
      path: ['reversalReason'],
    });
  }
  if (payment.status === 'valid' && (payment.reversalOf || payment.reversalReason)) {
    context.addIssue({
      code: 'custom',
      message: 'Les champs d’annulation ne sont autorisés que pour une écriture inversée.',
      path: ['status'],
    });
  }
}

export const paymentInputSchema = z.object(paymentInputShape).superRefine(validatePaymentReversal);

export const paymentSchema: z.ZodType<Payment> = z.object({
  id: z.string().min(1).max(128),
  receiptNumber: z.string().min(1).max(128),
  ...paymentInputShape,
}).superRefine(validatePaymentReversal);

export const teacherContractSchema: z.ZodType<TeacherContract> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  teacherId: z.string().min(1).max(128),
  type: z.enum(['permanent', 'vacataire']),
  monthlySalary: safeAmountSchema.optional(),
  hourlyRate: safeAmountSchema.optional(),
  startDate: dateSchema,
  endDate: dateSchema.optional(),
}).refine(contract => {
  if (contract.endDate && contract.endDate < contract.startDate) return false;
  return contract.type === 'permanent'
    ? contract.monthlySalary !== undefined
    : contract.hourlyRate !== undefined;
}, 'Le contrat doit avoir une rémunération valide et des dates cohérentes.');

export const payrollRunSchema: z.ZodType<PayrollRun> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  status: z.enum(['draft', 'validated', 'paid']),
  validatedBy: z.string().min(1).max(128).optional(),
  paidAt: dateTimeSchema.optional(),
}).superRefine((run, context) => {
  if (run.status !== 'draft' && !run.validatedBy) {
    context.addIssue({ code: 'custom', message: 'Un validateur est requis pour la paie validée.' });
  }
  if (run.status === 'paid' && !run.paidAt) {
    context.addIssue({ code: 'custom', message: 'La date de paiement est requise pour une paie réglée.' });
  }
});

export const payslipSchema: z.ZodType<Payslip> = z.object({
  id: z.string().min(1).max(128),
  schoolId: z.string().min(1).max(128),
  academicYearId: z.string().min(1).max(128),
  payrollRunId: z.string().min(1).max(128),
  teacherId: z.string().min(1).max(128),
  baseAmount: safeAmountSchema,
  hours: z.number().positive().finite().optional(),
  lines: z.array(z.object({
    label: z.string().trim().min(1).max(160),
    kind: z.enum(['bonus', 'deduction', 'advance']),
    amount: safeAmountSchema,
  })),
  net: safeAmountSchema,
  status: z.enum(['draft', 'validated', 'paid']),
}).refine(payslip => {
  const net = payslip.lines.reduce(
    (sum, line) => sum + (line.kind === 'bonus' ? line.amount : -line.amount),
    payslip.baseAmount
  );
  return Number.isSafeInteger(net) && net >= 0 && net === payslip.net;
}, 'Le net doit correspondre au montant de base et aux lignes de paie.');
