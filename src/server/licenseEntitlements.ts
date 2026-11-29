export type LicenseTier = 'trial' | 'standard' | 'premium';

export interface LicenseEntitlement {
  tier: LicenseTier;
  maxActiveStudents: number | null;
}

export const LICENSE_ENTITLEMENTS: Record<LicenseTier, LicenseEntitlement> = {
  trial: { tier: 'trial', maxActiveStudents: 100 },
  standard: { tier: 'standard', maxActiveStudents: 500 },
  premium: { tier: 'premium', maxActiveStudents: null },
};

export function getLicenseEntitlement(tier: unknown): LicenseEntitlement {
  // Licenses issued before tiers existed retain their previous unlimited behavior.
  const resolvedTier: LicenseTier =
    tier === 'trial' || tier === 'standard' || tier === 'premium' ? tier : 'premium';
  return LICENSE_ENTITLEMENTS[resolvedTier];
}

export function countActiveStudents(students: readonly { statut?: unknown }[]): number {
  return students.filter(student => student.statut === true).length;
}

export interface StudentLimitViolation {
  code: 'STUDENT_LIMIT_REACHED';
  maximum: number;
  activeStudents: number;
  requestedActiveStudents: number;
  error: string;
}

export function getStudentLimitViolation(
  tier: unknown,
  activeStudents: number,
  requestedActiveStudents: number
): StudentLimitViolation | null {
  const { maxActiveStudents } = getLicenseEntitlement(tier);
  if (maxActiveStudents === null || requestedActiveStudents <= maxActiveStudents) return null;

  return {
    code: 'STUDENT_LIMIT_REACHED',
    maximum: maxActiveStudents,
    activeStudents,
    requestedActiveStudents,
    error: `Le quota de ${maxActiveStudents} élèves actifs est atteint. Désactivez un élève ou changez d’offre pour continuer.`,
  };
}
