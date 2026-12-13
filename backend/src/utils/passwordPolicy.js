const COMMON_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  '12341234',
  'password',
  'password1',
  'password123',
  'passw0rd',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'administrator',
  'welcome1',
  'welcome123',
  'letmein1',
  'iloveyou',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'dragon12',
  'monkey12',
  'trustno1',
  'abc12345',
  'abcd1234',
  'ethiopia',
  'ethiopia1',
  'ethiopia123',
  'bahirdar',
  'laketana',
  'laketana123',
  'changeme',
  'test1234',
  'user1234',
  'guest123'
]);

function isCommonPassword(password) {
  if (typeof password !== 'string') return false;
  return COMMON_PASSWORDS.has(password.trim().toLowerCase());
}

function validatePasswordPolicy(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters' };
  }
  if (isCommonPassword(password)) {
    return { valid: false, message: 'Please choose a less common password' };
  }
  return { valid: true };
}

module.exports = {
  COMMON_PASSWORDS,
  isCommonPassword,
  validatePasswordPolicy
};
