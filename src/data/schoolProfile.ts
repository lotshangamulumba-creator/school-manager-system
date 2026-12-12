import { SchoolProfile } from '../types';

export const DEFAULT_SCHOOL_PROFILE: SchoolProfile = {
  schoolName: 'Complexe Scolaire Privé CEMINACE',
  city: 'Brazzaville, République du Congo',
  address: '',
  phone: '',
  email: '',
  motto: 'Unité - Travail - Progrès',
  principalName: 'Le Directeur Général',
  directorOfStudiesName: 'Le Directeur des Études',
  primaryColor: '#1E3A5F',
  secondaryColor: '#152942',
  accentColor: '#38BDF8',
  logoDataUrl: null,
  currency: {
    code: 'XAF',
    symbol: 'FCFA',
    decimals: 0,
  },
  financeSettings: {
    blockReportCardOnArrears: false,
    receiptPrefix: 'REC',
    paymentMethods: ['cash', 'mobile_money', 'bank', 'cheque'],
  },
};
