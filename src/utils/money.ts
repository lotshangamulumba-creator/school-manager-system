import { Currency } from '../types';

const GROUP_SEPARATOR = '\u00A0';

export function parseAmount(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError('Le montant doit être un entier positif sûr.');
    }
    return value;
  }
  if (typeof value !== 'string') {
    throw new TypeError('Le montant doit être un entier ou une chaîne numérique.');
  }

  const trimmed = value.trim();
  const groups = trimmed.split(/[ \u00A0\u202F]/);
  const isUngroupedInteger = groups.length === 1 && /^\d+$/.test(groups[0]);
  const isGroupedInteger = groups.length > 1 &&
    /^\d{1,3}$/.test(groups[0]) &&
    groups.slice(1).every(group => /^\d{3}$/.test(group));
  if (!isUngroupedInteger && !isGroupedInteger) {
    throw new RangeError('Le montant doit être un entier non négatif sans décimales.');
  }

  const amount = Number(groups.join(''));
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('Le montant dépasse la précision entière autorisée.');
  }
  return amount;
}

export function formatAmount(amount: number, currency: Currency): string {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('Le montant doit être un entier positif sûr.');
  }
  if (
    !currency ||
    typeof currency.symbol !== 'string' ||
    !currency.symbol.trim() ||
    !Number.isInteger(currency.decimals) ||
    currency.decimals < 0 ||
    currency.decimals > 6
  ) {
    throw new TypeError('La devise est invalide.');
  }

  const scale = 10n ** BigInt(currency.decimals);
  const minorUnits = BigInt(amount);
  const major = (minorUnits / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  const fraction = currency.decimals
    ? `,${(minorUnits % scale).toString().padStart(currency.decimals, '0')}`
    : '';
  return `${major}${fraction} ${currency.symbol.trim()}`;
}
