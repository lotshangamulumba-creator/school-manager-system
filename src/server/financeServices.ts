import { Invoice, Payment, PayslipLine, StudentAccount, TeacherContract } from '../types.js';

export interface AccountBalanceInput {
  account: StudentAccount;
  invoices: readonly Invoice[];
  payments: readonly Payment[];
}

export interface AccountBalance {
  totalInvoiced: number;
  totalDiscount: number;
  netDue: number;
  totalPaid: number;
  balanceDue: number;
  creditBalance: number;
}

export interface PayrollAdjustment {
  label: string;
  amount: number;
}

export interface ComputePayslipInput {
  contract: Pick<TeacherContract, 'type' | 'monthlySalary' | 'hourlyRate'>;
  hours?: number;
  bonuses?: readonly PayrollAdjustment[];
  deductions?: readonly PayrollAdjustment[];
  advanceBalanceBefore?: number;
  advanceIssued?: number;
  advanceRepayment?: number;
}

export interface PayslipCalculation {
  baseAmount: number;
  lines: PayslipLine[];
  net: number;
  advanceBalance: number;
}

function assertMinorUnits(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a nonnegative safe integer amount.`);
  }
}

function safeSum(values: readonly number[], label: string): number {
  const total = values.reduce((sum, value) => {
    assertMinorUnits(value, label);
    const next = sum + value;
    if (!Number.isSafeInteger(next)) throw new RangeError(`${label} exceeds the safe integer range.`);
    return next;
  }, 0);
  return total;
}

function decimalFraction(value: number, label: string): [bigint, bigint] {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be finite and nonnegative.`);
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(value.toString());
  if (!match) throw new RangeError(`${label} has an unsupported decimal representation.`);

  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? 0);
  let numerator = BigInt(`${match[1]}${fraction}`);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    numerator *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return [numerator, 10n ** BigInt(scale)];
}

function roundRatio(numerator: bigint, denominator: bigint, label: string): number {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const rounded = quotient + (remainder * 2n >= denominator ? 1n : 0n);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${label} exceeds the safe integer range.`);
  }
  return Number(rounded);
}

function percentageOf(amount: number, percent: number): number {
  if (percent > 100) throw new RangeError('Discount percentage must not exceed 100.');
  const [numerator, denominator] = decimalFraction(percent, 'Discount percentage');
  return roundRatio(BigInt(amount) * numerator, denominator * 100n, 'Discount amount');
}

function multiplyRate(rate: number, quantity: number): number {
  assertMinorUnits(rate, 'Hourly rate');
  const [numerator, denominator] = decimalFraction(quantity, 'Hours');
  return roundRatio(BigInt(rate) * numerator, denominator, 'Base amount');
}

export function computeAccountBalance(input: AccountBalanceInput): AccountBalance {
  const { account, invoices, payments } = input;
  const invoiceTotal = safeSum(invoices.map(invoice => {
    if (
      invoice.schoolId !== account.schoolId ||
      invoice.academicYearId !== account.academicYearId ||
      invoice.studentAccountId !== account.id
    ) {
      throw new RangeError('Invoice does not belong to the supplied student account.');
    }
    return invoice.totalDue;
  }), 'Invoice total');

  let netDue = invoiceTotal;
  for (const discount of account.discounts) {
    const discountAmount = discount.type === 'percent'
      ? percentageOf(netDue, discount.value)
      : Math.min(netDue, discount.value);
    assertMinorUnits(discountAmount, 'Discount amount');
    netDue -= discountAmount;
  }

  const paymentsById = new Map<string, Payment>();
  const reversedPaymentIds = new Set<string>();
  for (const payment of payments) {
    if (
      payment.schoolId !== account.schoolId ||
      payment.academicYearId !== account.academicYearId ||
      payment.studentAccountId !== account.id
    ) {
      throw new RangeError('Payment does not belong to the supplied student account.');
    }
    if (paymentsById.has(payment.id)) throw new RangeError('Payment identifiers must be unique.');
    paymentsById.set(payment.id, payment);
    if (payment.status === 'reversed') {
      if (!payment.reversalOf) throw new RangeError('A reversed payment must identify its original payment.');
      reversedPaymentIds.add(payment.reversalOf);
    }
  }
  for (const paymentId of reversedPaymentIds) {
    const original = paymentsById.get(paymentId);
    if (!original || original.status !== 'valid') {
      throw new RangeError('A reversal must reference a valid payment in the supplied account.');
    }
  }

  const paid = safeSum(
    payments
      .filter(payment => payment.status === 'valid' && !reversedPaymentIds.has(payment.id))
      .map(payment => payment.amount),
    'Paid total'
  );
  const totalDiscount = invoiceTotal - netDue;
  return {
    totalInvoiced: invoiceTotal,
    totalDiscount,
    netDue,
    totalPaid: paid,
    balanceDue: Math.max(0, netDue - paid),
    creditBalance: Math.max(0, paid - netDue),
  };
}

function normalizeAdjustments(adjustments: readonly PayrollAdjustment[], kind: PayslipLine['kind']): PayslipLine[] {
  return adjustments.map(adjustment => {
    if (!adjustment.label.trim()) throw new RangeError('Payroll line labels must not be empty.');
    assertMinorUnits(adjustment.amount, 'Payroll line amount');
    return { label: adjustment.label.trim(), kind, amount: adjustment.amount };
  });
}

export function computePayslip(input: ComputePayslipInput): PayslipCalculation {
  const { contract } = input;
  let baseAmount: number;
  if (contract.type === 'permanent') {
    if (contract.monthlySalary === undefined) throw new RangeError('A permanent contract requires a monthly salary.');
    assertMinorUnits(contract.monthlySalary, 'Monthly salary');
    baseAmount = contract.monthlySalary;
  } else {
    if (contract.hourlyRate === undefined || input.hours === undefined || input.hours <= 0) {
      throw new RangeError('A casual contract requires an hourly rate and positive hours.');
    }
    baseAmount = multiplyRate(contract.hourlyRate, input.hours);
  }

  const bonuses = normalizeAdjustments(input.bonuses ?? [], 'bonus');
  const deductions = normalizeAdjustments(input.deductions ?? [], 'deduction');
  const advanceBalanceBefore = input.advanceBalanceBefore ?? 0;
  const advanceIssued = input.advanceIssued ?? 0;
  const advanceRepayment = input.advanceRepayment ?? 0;
  assertMinorUnits(advanceBalanceBefore, 'Previous advance balance');
  assertMinorUnits(advanceIssued, 'Advance issued');
  assertMinorUnits(advanceRepayment, 'Advance repayment');
  if (advanceRepayment > advanceBalanceBefore) {
    throw new RangeError('Advance repayment cannot exceed the outstanding advance balance.');
  }

  const deductionsTotal = safeSum(deductions.map(line => line.amount), 'Deductions');
  const bonusTotal = safeSum(bonuses.map(line => line.amount), 'Bonuses');
  const gross = safeSum([baseAmount, bonusTotal], 'Gross pay');
  const netDeductions = safeSum([deductionsTotal, advanceRepayment], 'Net deductions');
  if (netDeductions > gross) throw new RangeError('Payroll deductions cannot exceed gross pay.');

  const lines: PayslipLine[] = [...bonuses, ...deductions];
  if (advanceRepayment > 0) {
    lines.push({ label: 'Remboursement d’avance', kind: 'advance', amount: advanceRepayment });
  }
  return {
    baseAmount,
    lines,
    net: gross - netDeductions,
    advanceBalance: safeSum([advanceBalanceBefore - advanceRepayment, advanceIssued], 'Advance balance'),
  };
}
