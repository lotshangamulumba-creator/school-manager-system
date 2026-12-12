export type SchoolLevel = 'Primaire' | 'Collège' | 'Lycée';

export type Specialty = 'Sciences' | 'Littérature' | 'EPS';

export type UserRole = 'ADMIN' | 'ACCOUNTANT' | 'DIRECTOR' | 'SECRETARY' | 'TEACHER' | 'PARENT' | 'STUDENT';

export type PaymentMethod = 'cash' | 'mobile_money' | 'bank' | 'cheque';

export interface Currency {
  code: string;
  symbol: string;
  decimals: number;
}

export interface FinanceSettings {
  blockReportCardOnArrears: boolean;
  receiptPrefix: string;
  paymentMethods: PaymentMethod[];
}

export interface SchoolProfile {
  schoolName: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  motto: string;
  principalName: string;
  directorOfStudiesName: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  logoDataUrl: string | null;
  currency: Currency;
  financeSettings: FinanceSettings;
}

export interface FeeItem {
  id: string;
  name: string;
  kind: 'inscription' | 'scolarite' | 'annexe';
  amount: number;
  dueDates?: string[];
  mandatory: boolean;
}

export interface FeeStructure {
  id: string;
  schoolId: string;
  academicYearId: string;
  level?: SchoolLevel;
  classId?: string;
  items: FeeItem[];
  installments: Array<{ label: string; dueDate: string; percent: number }>;
}

export interface StudentDiscount {
  label: string;
  type: 'percent' | 'fixed';
  value: number;
  reason: string;
  approvedBy: string;
}

export interface StudentAccount {
  id: string;
  schoolId: string;
  studentId: string;
  academicYearId: string;
  discounts: StudentDiscount[];
}

export interface InvoiceLine {
  label: string;
  amount: number;
  feeItemId?: string;
}

export interface Invoice {
  id: string;
  schoolId: string;
  academicYearId: string;
  studentAccountId: string;
  number: string;
  lines: InvoiceLine[];
  totalDue: number;
  issuedAt: string;
  dueDate: string;
}

export interface Payment {
  id: string;
  schoolId: string;
  academicYearId: string;
  receiptNumber: string;
  studentAccountId: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  receivedBy: string;
  receivedAt: string;
  status: 'valid' | 'reversed';
  reversalOf?: string;
  reversalReason?: string;
  idempotencyKey: string;
}

export interface TeacherContract {
  id: string;
  schoolId: string;
  academicYearId: string;
  teacherId: string;
  type: 'permanent' | 'vacataire';
  monthlySalary?: number;
  hourlyRate?: number;
  startDate: string;
  endDate?: string;
}

export interface PayrollRun {
  id: string;
  schoolId: string;
  academicYearId: string;
  month: string;
  status: 'draft' | 'validated' | 'paid';
  validatedBy?: string;
  paidAt?: string;
}

export interface PayslipLine {
  label: string;
  kind: 'bonus' | 'deduction' | 'advance';
  amount: number;
}

export interface Payslip {
  id: string;
  schoolId: string;
  academicYearId: string;
  payrollRunId: string;
  teacherId: string;
  baseAmount: number;
  hours?: number;
  lines: PayslipLine[];
  net: number;
  status: 'draft' | 'validated' | 'paid';
}

export interface Subject {
  id: string;
  name: string;
  coeff: number;
  specialty: Specialty;
  level?: SchoolLevel;
}

export interface Student {
  id: string;
  classId?: string;
  firstName: string;
  lastName: string;
  dob: string; // DD/MM/YYYY
  gender: 'M' | 'F';
  parentPhone: string;
  className: string;
  // Aliases francophones & champs étendus
  matricule?: string;
  nom?: string;
  prenom?: string;
  sexe?: 'M' | 'F';
  dateNaissance?: string;
  lieuNaissance?: string;
  telephoneParent?: string;
}

export interface StudentGrades {
  evaluations: number; // Notes Evaluations (/20)
  dev1: number;        // Notes Devoir 1 (/20)
  dev2: number;        // Notes Devoir 2 (/20)
  composition: number; // Notes COMPOSITION par trimestre (/20)
  observation?: string;
  // Rétrocompatibilité
  eval1?: number;
  eval2?: number;
  dev3?: number;
}

export interface SubjectResult {
  subjectName: string;
  coeff: number;
  specialty: Specialty;
  evalAvg: number;
  dev1: number;
  dev2: number;
  devAvg: number;
  composition: number;
  subjectAvg: number;
  points: number;
  rank: number;
  rankedStudentCount: number;
  appreciation: string;
}

export interface ClassSpecialtyStat {
  level: SchoolLevel;
  className: string;
  studentCount: number;
  sciencesAvg: number | null;
  sciencesStudentCount: number;
  literatureAvg: number | null;
  literatureStudentCount: number;
  epsAvg: number | null;
  epsStudentCount: number;
  generalAvg: number;
  bestStudentName: string;
  bestStudentAvg: number;
}

export interface LevelSpecialtyStat {
  level: SchoolLevel;
  totalStudents: number;
  classesCount: number;
  sciencesAvg: number | null;
  sciencesStudentCount: number;
  literatureAvg: number | null;
  literatureStudentCount: number;
  epsAvg: number | null;
  epsStudentCount: number;
  generalAvg: number;
  classes: ClassSpecialtyStat[];
}

export interface EstablishmentSpecialtyStat {
  trimester: string;
  totalStudents: number;
  totalClasses: number;
  sciencesAvg: number | null;
  sciencesStudentCount: number;
  literatureAvg: number | null;
  literatureStudentCount: number;
  epsAvg: number | null;
  epsStudentCount: number;
  generalAvg: number;
  levels: LevelSpecialtyStat[];
}

export interface StudentTrimesterResult {
  student: Student;
  subjectResults: SubjectResult[];
  totalPoints: number;
  totalCoeff: number;
  generalAvg: number;
  generalRank: number;
  sciencesAvg: number | null;
  sciencesRank: number | null;
  sciencesStudentCount: number;
  literatureAvg: number | null;
  literatureRank: number | null;
  literatureStudentCount: number;
  epsAvg: number | null;
  epsRank: number | null;
  epsStudentCount: number;
  mention: string;
}
