/**
 * Deterministic Ethiopian Calendar (EC) <-> Gregorian Calendar conversion using JDN.
 * Mirrors backend/src/utils/ethiopianCalendar.js so frontend and backend share identical vectors.
 * Ethiopian Epoch JDN = 1724221 (Meskerem 1, 1 E.C.).
 */
const ETHIOPIAN_EPOCH_JDN = 1724221;

export const ETHIOPIAN_MONTHS = [
  { index: 1, en: 'Meskerem', am: 'መስከረም' },
  { index: 2, en: 'Tikimt', am: 'ጥቅምት' },
  { index: 3, en: 'Hidar', am: 'ኅዳር' },
  { index: 4, en: 'Tahsas', am: 'ታኅሣሥ' },
  { index: 5, en: 'Tir', am: 'ጥር' },
  { index: 6, en: 'Yekatit', am: 'የካቲት' },
  { index: 7, en: 'Megabit', am: 'መጋቢት' },
  { index: 8, en: 'Miyazia', am: 'ሚያዝያ' },
  { index: 9, en: 'Ginbot', am: 'ግንቦት' },
  { index: 10, en: 'Sene', am: 'ሰኔ' },
  { index: 11, en: 'Hamle', am: 'ሐምሌ' },
  { index: 12, en: 'Nehase', am: 'ነሐሴ' },
  { index: 13, en: 'Pagume', am: 'ጳጉሜ' }
] as const;

export function isEthiopianLeapYear(etYear: number): boolean {
  return ((etYear % 4) + 4) % 4 === 3;
}

export function getMaxDaysInEthiopianMonth(etYear: number, etMonth: number): number {
  if (etMonth < 1 || etMonth > 13) return 0;
  if (etMonth === 13) return isEthiopianLeapYear(etYear) ? 6 : 5;
  return 30;
}

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);

  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

function ethiopianToJdn(etYear: number, etMonth: number, etDay: number): number {
  return (
    ETHIOPIAN_EPOCH_JDN +
    365 * (etYear - 1) +
    Math.floor(etYear / 4) +
    30 * (etMonth - 1) +
    (etDay - 1)
  );
}

function jdnToEthiopian(jdn: number): { year: number; month: number; day: number; formatted: string } {
  const daysSinceEpoch = jdn - ETHIOPIAN_EPOCH_JDN;
  const year = Math.floor((4 * daysSinceEpoch + 1463) / 1461);
  const yearStartJdn = ethiopianToJdn(year, 1, 1);
  const dayOfYear = jdn - yearStartJdn;
  const month = Math.floor(dayOfYear / 30) + 1;
  const day = (dayOfYear % 30) + 1;
  return {
    year,
    month,
    day,
    formatted: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  };
}

export function ethiopianToGregorian(etYear: number, etMonth: number, etDay: number): Date {
  const y = Number(etYear);
  const m = Number(etMonth);
  const d = Number(etDay);

  if (!Number.isInteger(y) || y < 1900 || y > 2200) {
    throw new Error('Invalid Ethiopian year');
  }
  if (!Number.isInteger(m) || m < 1 || m > 13) {
    throw new Error('Invalid Ethiopian month (must be 1..13)');
  }
  const maxDay = getMaxDaysInEthiopianMonth(y, m);
  if (!Number.isInteger(d) || d < 1 || d > maxDay) {
    throw new Error(`Invalid Ethiopian day for month ${m} (must be 1..${maxDay})`);
  }

  const jdn = ethiopianToJdn(y, m, d);
  const g = jdnToGregorian(jdn);
  return new Date(Date.UTC(g.year, g.month - 1, g.day));
}

export function gregorianToEthiopian(dateInput: Date | string): {
  year: number;
  month: number;
  day: number;
  formatted: string;
} {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid Gregorian date');
  }
  const jdn = gregorianToJdn(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  return jdnToEthiopian(jdn);
}

export function formatGregorianIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
