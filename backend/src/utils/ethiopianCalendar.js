/**
 * Deterministic Ethiopian Calendar (EC) <-> Gregorian Calendar conversion using JDN.
 * Ethiopian Epoch JDN = 1724221 (Meskerem 1, 1 E.C.).
 */
const ETHIOPIAN_EPOCH_JDN = 1724221;

function isEthiopianLeapYear(etYear) {
  return ((etYear % 4) + 4) % 4 === 3;
}

function gregorianToJdn(year, month, day) {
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

function jdnToGregorian(jdn) {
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

function ethiopianToJdn(etYear, etMonth, etDay) {
  return (
    ETHIOPIAN_EPOCH_JDN +
    365 * (etYear - 1) +
    Math.floor(etYear / 4) +
    30 * (etMonth - 1) +
    (etDay - 1)
  );
}

function jdnToEthiopian(jdn) {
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

/**
 * Convert Ethiopian Calendar (year, month 1-13, day) to UTC Date.
 */
function ethiopianToGregorian(etYear, etMonth, etDay) {
  const y = Number(etYear);
  const m = Number(etMonth);
  const d = Number(etDay);

  if (!Number.isInteger(y) || y < 1900 || y > 2200) {
    throw new Error('Invalid Ethiopian year');
  }
  if (!Number.isInteger(m) || m < 1 || m > 13) {
    throw new Error('Invalid Ethiopian month (must be 1..13)');
  }
  const maxDay = m === 13 ? (isEthiopianLeapYear(y) ? 6 : 5) : 30;
  if (!Number.isInteger(d) || d < 1 || d > maxDay) {
    throw new Error(`Invalid Ethiopian day for month ${m} (must be 1..${maxDay})`);
  }

  const jdn = ethiopianToJdn(y, m, d);
  const g = jdnToGregorian(jdn);
  return new Date(Date.UTC(g.year, g.month - 1, g.day));
}

/**
 * Convert a Gregorian Date (or ISO string) to Ethiopian Calendar parts.
 */
function gregorianToEthiopian(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid Gregorian date');
  }
  const jdn = gregorianToJdn(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  return jdnToEthiopian(jdn);
}

/**
 * Parse 'YYYY-MM-DD' or 'DD/MM/YYYY' Ethiopian date string into normalized { year, month, day, formatted, gregorianDate }.
 */
function parseEthiopianDateString(str) {
  const raw = String(str || '').trim();
  let year, month, day;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);

  if (isoMatch) {
    [, year, month, day] = isoMatch.map(Number);
  } else if (slashMatch) {
    [, day, month, year] = slashMatch.map(Number);
  } else {
    throw new Error('Ethiopian date must be YYYY-MM-DD or DD/MM/YYYY');
  }

  const gregorianDate = ethiopianToGregorian(year, month, day);
  return {
    year,
    month,
    day,
    formatted: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    gregorianDate
  };
}

module.exports = {
  isEthiopianLeapYear,
  ethiopianToGregorian,
  gregorianToEthiopian,
  parseEthiopianDateString
};
