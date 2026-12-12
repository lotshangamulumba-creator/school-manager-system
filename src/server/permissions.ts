import { UserRole } from '../types.js';

export type FinancePermission =
  | 'finance:read'
  | 'finance:write'
  | 'finance:payroll'
  | 'finance:close'
  | 'finance:self'
  | 'finance:balance';

export type PayrollAction = 'validate' | 'process' | 'pay';

const ALL_FINANCE_PERMISSIONS: readonly FinancePermission[] = [
  'finance:read',
  'finance:write',
  'finance:payroll',
  'finance:close',
  'finance:self',
  'finance:balance',
];

export const FINANCE_PERMISSIONS: Readonly<Record<UserRole, readonly FinancePermission[]>> = {
  ADMIN: ALL_FINANCE_PERMISSIONS,
  ACCOUNTANT: ALL_FINANCE_PERMISSIONS,
  DIRECTOR: ['finance:read', 'finance:payroll', 'finance:balance'],
  SECRETARY: ['finance:read', 'finance:balance'],
  TEACHER: ['finance:self'],
  PARENT: ['finance:balance'],
  STUDENT: ['finance:balance'],
};

export function hasFinancePermission(role: UserRole, permission: FinancePermission): boolean {
  return FINANCE_PERMISSIONS[role].includes(permission);
}

export function canReadStudentBalance(
  role: UserRole,
  studentId: string,
  linkedStudentIds: readonly string[] = []
): boolean {
  if (!hasFinancePermission(role, 'finance:balance')) return false;
  if (role === 'ADMIN' || role === 'ACCOUNTANT' || role === 'DIRECTOR' || role === 'SECRETARY') return true;
  return linkedStudentIds.includes(studentId);
}

export function canReadPayslip(
  role: UserRole,
  payslipTeacherId: string,
  requestingTeacherId?: string
): boolean {
  if (role === 'ADMIN' || role === 'ACCOUNTANT' || role === 'DIRECTOR') return true;
  return role === 'TEACHER' &&
    hasFinancePermission(role, 'finance:self') &&
    requestingTeacherId === payslipTeacherId;
}

export function canPerformPayrollAction(role: UserRole, action: PayrollAction): boolean {
  if (!hasFinancePermission(role, 'finance:payroll')) return false;
  if (role === 'ADMIN' || role === 'ACCOUNTANT') return true;
  return role === 'DIRECTOR' && action === 'validate';
}
