process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const { encryptField, decryptField, blindIndex, extractIdLast4 } = require('../src/utils/cryptoField');
const {
  normalizeEthiopianPhone,
  isValidEthiopianTin,
  isValidLooseLicence
} = require('../src/utils/ethiopianPhone');
const {
  isEthiopianLeapYear,
  ethiopianToGregorian,
  gregorianToEthiopian,
  parseEthiopianDateString
} = require('../src/utils/ethiopianCalendar');
const { loadConfig } = require('../src/config/env');

test('CRYPTO: AES-256-GCM encrypts and decrypts sensitive fields with unique IVs', () => {
  const key = 'a-very-strong-test-encryption-key-32-bytes!';
  const plain = '0012345678';
  const c1 = encryptField(plain, key);
  const c2 = encryptField(plain, key);

  assert.ok(c1.startsWith('v1:'));
  assert.notEqual(c1, c2);
  assert.equal(decryptField(c1, key), plain);
  assert.equal(decryptField(c2, key), plain);

  const tampered = c1.slice(0, -2) + 'AA';
  assert.throws(() => decryptField(tampered, key));
  assert.equal(extractIdLast4('FAN-1234-5678-9012'), '9012');

  // Blind index is deterministic for normalized equivalent inputs and differs from ciphertext
  const bi1 = blindIndex(' tl-amh-2026-1042 ', key);
  const bi2 = blindIndex('TL-AMH-2026-1042', key);
  assert.equal(bi1, bi2);
  assert.equal(bi1.length, 64);
  assert.notEqual(bi1, blindIndex('TL-AMH-2026-9999', key));
});

test('ETHIOPIAN VALIDATORS: normalizes +251 9xx/7xx phones, 10-digit TIN, and loose licences', () => {
  assert.equal(normalizeEthiopianPhone('0908720092'), '+251908720092');
  assert.equal(normalizeEthiopianPhone('+251 90 872 0092'), '+251908720092');
  assert.equal(normalizeEthiopianPhone('251711223344'), '+251711223344');
  assert.equal(normalizeEthiopianPhone('0711-223-344'), '+251711223344');
  assert.equal(normalizeEthiopianPhone('0811223344'), null);
  assert.equal(normalizeEthiopianPhone('12345'), null);

  assert.equal(isValidEthiopianTin('0012345678'), true);
  assert.equal(isValidEthiopianTin('12345'), false);

  assert.equal(isValidLooseLicence('AMH/BD/2026-1042'), true);
  assert.equal(isValidLooseLicence('TL 8841'), true);
  assert.equal(isValidLooseLicence('AB'), false);
});

test('ETHIOPIAN CALENDAR: converts between Ethiopian and Gregorian dates accurately', () => {
  // Anchor 1: Meskerem 1, 2016 E.C. = 2023-09-12 Gregorian (following 2015 E.C. leap year)
  assert.equal(ethiopianToGregorian(2016, 1, 1).toISOString().slice(0, 10), '2023-09-12');
  assert.equal(gregorianToEthiopian('2023-09-12').formatted, '2016-01-01');

  // Anchor 2: Meskerem 1, 2018 E.C. = 2025-09-11 Gregorian
  const g = ethiopianToGregorian(2018, 1, 1);
  assert.equal(g.toISOString().slice(0, 10), '2025-09-11');

  const ec = gregorianToEthiopian(g);
  assert.equal(ec.formatted, '2018-01-01');

  // Pagume 6 valid in leap year 2015 E.C., invalid in 2016 E.C.
  assert.equal(isEthiopianLeapYear(2015), true);
  assert.equal(isEthiopianLeapYear(2016), false);
  assert.equal(ethiopianToGregorian(2015, 13, 6).toISOString().slice(0, 10), '2023-09-11');
  assert.throws(() => ethiopianToGregorian(2016, 13, 6));

  const parsed = parseEthiopianDateString('15/11/2018');
  assert.equal(parsed.formatted, '2018-11-15');
  assert.equal(gregorianToEthiopian(parsed.gregorianDate).formatted, '2018-11-15');
});

test('HOSTING GUARD: refuses production startup without IN_COUNTRY_HOSTING=true or with Neon/Upstash', () => {
  const baseProdEnv = {
    NODE_ENV: 'production',
    JWT_SECRET: 'prod-jwt-secret-key-at-least-32-characters-long',
    DATA_ENCRYPTION_KEY: 'prod-aes-encryption-key-at-least-32-chars!',
    OTP_PEPPER: 'prod-otp-pepper-key-at-least-32-characters-long',
    TELEGRAM_WEBHOOK_SECRET: 'prod-telegram-webhook-secret-at-least-32-chars!',
    DATABASE_URL: 'postgresql://lttms:pass@db.ethiopia.local:5432/lttms',
    STORAGE_DRIVER: 'local',
    IN_COUNTRY_HOSTING: 'true'
  };

  assert.doesNotThrow(() => loadConfig(baseProdEnv, true));
  assert.throws(() => loadConfig({ ...baseProdEnv, IN_COUNTRY_HOSTING: 'false' }, true), /IN_COUNTRY_HOSTING/);
  assert.throws(
    () => loadConfig({ ...baseProdEnv, STORAGE_DRIVER: 'upstash', UPSTASH_BLOB_TOKEN: 'tok' }, true),
    /in-country/i
  );
  assert.throws(
    () => loadConfig({ ...baseProdEnv, DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/db' }, true),
    /in-country/i
  );
});
