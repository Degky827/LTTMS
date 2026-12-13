const { describe, it } = require('node:test')
const assert = require('node:assert')
const {
  validateEmail,
  validatePassword,
  validateOptionalPhone,
  getPasswordStrength,
} = require('../../src/lib/validation/authValidation')

describe('LTTMS Auth Form Validation Tests', () => {
  it('Validates email required and format rules', () => {
    assert.strictEqual(validateEmail(''), 'emailRequired')
    assert.strictEqual(validateEmail('   '), 'emailRequired')
    assert.strictEqual(validateEmail('not-an-email'), 'emailInvalid')
    assert.strictEqual(validateEmail('user@laketana.et'), null)
  })

  it('Validates password required and minimum length (6 and 8)', () => {
    assert.strictEqual(validatePassword(''), 'passwordRequired')
    assert.strictEqual(validatePassword('12345', 6), 'passwordMin6')
    assert.strictEqual(validatePassword('123456', 6), null)
    assert.strictEqual(validatePassword('1234567', 8), 'passwordMin8')
    assert.strictEqual(validatePassword('12345678', 8), 'passwordCommon')
    assert.strictEqual(validatePassword('TanaLake!9', 8), null)
  })

  it('Validates optional phone numbers', () => {
    assert.strictEqual(validateOptionalPhone(''), null)
    assert.strictEqual(validateOptionalPhone('abc'), 'phoneInvalid')
    assert.strictEqual(validateOptionalPhone('+251 911 223344'), null)
  })

  it('Computes password strength levels accurately', () => {
    assert.strictEqual(getPasswordStrength('abc').key, 'strengthWeak')
    assert.strictEqual(getPasswordStrength('abcdef').key, 'strengthWeak')
    assert.strictEqual(getPasswordStrength('Abcdef').key, 'strengthFair')
    assert.strictEqual(getPasswordStrength('Abcdef12').key, 'strengthGood')
    assert.strictEqual(getPasswordStrength('Abcdef1234!').key, 'strengthStrong')
  })
})
