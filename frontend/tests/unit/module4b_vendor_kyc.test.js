const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const frontendRoot = path.resolve(__dirname, '../..');

function importTs(relPath) {
  return import(pathToFileURL(path.join(frontendRoot, relPath)).href);
}

describe('Module 4b Vendor KYC & Privacy Unit Tests', () => {
  it('PHONE NORMALIZATION: accepts 09/07/+251/251 and normalizes live to +251', async () => {
    const { normalizeEthiopianPhoneInput } = await importTs('src/lib/vendor/kycHelpers.ts');

    assert.deepEqual(normalizeEthiopianPhoneInput('0912345678'), {
      display: '0912345678',
      normalized: '+251912345678',
      isValid: true
    });
    assert.deepEqual(normalizeEthiopianPhoneInput('0712 345 678'), {
      display: '0712 345 678',
      normalized: '+251712345678',
      isValid: true
    });
    assert.equal(normalizeEthiopianPhoneInput('+251908720092').isValid, true);
    assert.equal(normalizeEthiopianPhoneInput('251908720092').normalized, '+251908720092');
    assert.equal(normalizeEthiopianPhoneInput('0812345678').isValid, false);
  });

  it('ENUMERATION-SAFE OTP MESSAGE: send and lockout messages never reveal account existence', async () => {
    const { getEnumerationSafeOtpMessage } = await importTs('src/lib/vendor/kycHelpers.ts');
    const msgs = {
      genericSent: 'If this phone number is eligible, a verification code has been sent.',
      rateLimited: 'Too many attempts. Please wait before requesting another verification code.',
      invalidOrExpired: 'Verification code is invalid or expired.'
    };

    assert.equal(getEnumerationSafeOtpMessage(200, undefined, msgs), msgs.genericSent);
    assert.equal(getEnumerationSafeOtpMessage(429, 'OTP_DAILY_CAP_EXCEEDED', msgs), msgs.rateLimited);
    assert.equal(getEnumerationSafeOtpMessage(400, 'INVALID_OTP', msgs), msgs.invalidOrExpired);
  });

  it('UPLOAD STATE MACHINE: maps server + queue state to one clear UI state', async () => {
    const { resolveDocumentUiState } = await importTs('src/lib/vendor/kycHelpers.ts');

    assert.equal(resolveDocumentUiState(null, null), 'not_uploaded');
    assert.equal(resolveDocumentUiState(null, { status: 'queued' }), 'queued');
    assert.equal(resolveDocumentUiState(null, { status: 'failed' }), 'queued');
    assert.equal(resolveDocumentUiState(null, { status: 'uploading' }), 'uploading');
    assert.equal(resolveDocumentUiState({ status: 'submitted' }, null), 'uploaded');
    assert.equal(resolveDocumentUiState({ status: 'rejected', rejectionReason: 'Blurry' }, null), 'needs_reupload');
    assert.equal(resolveDocumentUiState({ status: 'needs_info' }, null), 'needs_reupload');
  });

  it('NO SENSITIVE FIELDS IN TELEMETRY OR URLS: strips TIN, licence, ID, OTP', async () => {
    const { sanitizeTelemetryPayload, stripSensitiveQueryParams } = await importTs('src/lib/vendor/kycHelpers.ts');

    const safe = sanitizeTelemetryPayload({
      step: 'profile',
      tin: '1234567890',
      documentNumber: 'TL-123',
      ownerIdNumber: '9988',
      otp: '123456'
    });
    assert.deepEqual(safe, { step: 'profile' });

    const cleanUrl = stripSensitiveQueryParams('/vendor/onboarding?step=documents&tin=1234567890&licenceNumber=TL-1');
    assert.equal(cleanUrl, '/vendor/onboarding?step=documents');
  });

  it('NO DANGEROUSLY SET INNER HTML: 4b components render admin reasons as plain text only', () => {
    const files = [
      'src/features/vendors/components/VendorRegisterKycFlow.tsx',
      'src/features/vendors/components/VendorKycOnboardingWizard.tsx',
      'src/features/vendors/components/VendorPrivacyPanel.tsx'
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(frontendRoot, f), 'utf8');
      assert.equal(src.includes('dangerouslySetInnerHTML'), false, `${f} must not use dangerouslySetInnerHTML`);
    }
  });

  it('AMHARIC & ENGLISH PARITY: all 4b kyc keys exist in en.json and am.json', () => {
    const en = JSON.parse(fs.readFileSync(path.join(frontendRoot, 'src/locales/en.json'), 'utf8'));
    const am = JSON.parse(fs.readFileSync(path.join(frontendRoot, 'src/locales/am.json'), 'utf8'));
    assert.deepEqual(Object.keys(en.kyc).sort(), Object.keys(am.kyc).sort());
  });
});
