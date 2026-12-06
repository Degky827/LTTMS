const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_REGEX = /^\+?[0-9\s-]{7,20}$/

/**
 * Validate an email address and return an error key or null.
 * @param {string} email
 * @returns {'emailRequired' | 'emailInvalid' | null}
 */
function validateEmail(email) {
  const trimmed = (email || '').trim()
  if (!trimmed) return 'emailRequired'
  if (!EMAIL_REGEX.test(trimmed)) return 'emailInvalid'
  return null
}

/**
 * Validate a password and return an error key or null.
 * @param {string} password
 * @param {number} [minLength=6]
 * @returns {'passwordRequired' | 'passwordMin6' | 'passwordMin8' | null}
 */
function validatePassword(password, minLength = 6) {
  if (!password) return 'passwordRequired'
  if (password.length < minLength) {
    return minLength >= 8 ? 'passwordMin8' : 'passwordMin6'
  }
  return null
}

/**
 * Validate optional phone number.
 * @param {string} phone
 * @returns {'phoneInvalid' | null}
 */
function validateOptionalPhone(phone) {
  const trimmed = (phone || '').trim()
  if (trimmed && !PHONE_REGEX.test(trimmed)) return 'phoneInvalid'
  return null
}

/**
 * Compute password strength level and percentage width.
 * @param {string} pw
 * @returns {{ key: 'strengthWeak' | 'strengthFair' | 'strengthGood' | 'strengthStrong', level: number, width: string }}
 */
function getPasswordStrength(pw) {
  const value = pw || ''
  let score = 0
  if (value.length >= 6) score++
  if (value.length >= 10) score++
  if (/[A-Z]/.test(value)) score++
  if (/[0-9]/.test(value)) score++
  if (/[^A-Za-z0-9]/.test(value)) score++

  if (score <= 1) return { key: 'strengthWeak', level: 1, width: '25%' }
  if (score === 2) return { key: 'strengthFair', level: 2, width: '50%' }
  if (score === 3 || score === 4) return { key: 'strengthGood', level: 3, width: '75%' }
  return { key: 'strengthStrong', level: 4, width: '100%' }
}

module.exports = {
  validateEmail,
  validatePassword,
  validateOptionalPhone,
  getPasswordStrength,
}
