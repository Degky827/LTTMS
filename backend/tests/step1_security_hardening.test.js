const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { setKycStorageOverride, createLocalStorageDriver } = require('../src/storage');
const {
  detectFileTypeByMagicBytes,
  scanBufferForViruses,
  KYC_UPLOAD_DIR
} = require('../src/utils/fileUploadSecurity');
const authController = require('../src/controllers/authController');

function signTestAccessToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char', {
    expiresIn: '15m'
  });
}

test('UPLOAD SECURITY: magic bytes detect real PDF/JPG/PNG and reject spoofed files', async () => {
  const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const fakeBuf = Buffer.from('<html><script>alert(1)</script></html>');

  assert.equal(detectFileTypeByMagicBytes(pdfBuf)?.mime, 'application/pdf');
  assert.equal(detectFileTypeByMagicBytes(jpgBuf)?.mime, 'image/jpeg');
  assert.equal(detectFileTypeByMagicBytes(pngBuf)?.mime, 'image/png');
  assert.equal(detectFileTypeByMagicBytes(fakeBuf), null);

  const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
  const avRes = await scanBufferForViruses(eicar, 'test.pdf');
  assert.equal(avRes.clean, false);
});

test('UPLOAD SECURITY: /uploads/kyc rejects spoofed MIME and stores valid PDF outside web root', async () => {
  setKycStorageOverride(createLocalStorageDriver());
  const origFindUnique = prisma.user.findUnique;
  prisma.user.findUnique = async () => ({
    id: 'user_vendor_1',
    role: 'vendor',
    isActive: true,
    isSuspended: false,
    isVerified: true
  });

  const token = signTestAccessToken({ id: 'user_vendor_1', role: 'vendor' });

  try {
    // Spoofed file claiming to be image/png
    const spoofRes = await request(app)
      .post('/api/v1/uploads/kyc')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .attach('document', Buffer.from('not-actually-a-png-file-content'), {
        filename: 'fake.png',
        contentType: 'image/png'
      });
    assert.equal(spoofRes.statusCode, 400);

    // Valid PDF magic bytes
    const validPdf = Buffer.from('%PDF-1.4\n%LakeTanaTest\n1 0 obj\n<<>>\nendobj\n');
    const okRes = await request(app)
      .post('/api/v1/uploads/kyc')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .attach('document', validPdf, {
        filename: 'trade-license.pdf',
        contentType: 'application/pdf'
      });
    assert.equal(okRes.statusCode, 201);
    assert.ok(okRes.body.data.url.startsWith('kyc://'));

    const storedFilename = okRes.body.data.filename;
    const storedPath = path.join(KYC_UPLOAD_DIR, storedFilename);
    assert.equal(fs.existsSync(storedPath), true);

    // Confirm it is NOT publicly served via /uploads/<filename>
    const publicAttempt = await request(app).get(`/uploads/${storedFilename}`);
    assert.equal(publicAttempt.statusCode, 404);

    // Cleanup test file
    if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
  } finally {
    setKycStorageOverride(null);
    prisma.user.findUnique = origFindUnique;
  }
});

test('KYC ACCESS CONTROL: owner vendor & admin can download; other vendor & tourist get 403', async () => {
  setKycStorageOverride(createLocalStorageDriver());
  const origUserFindUnique = prisma.user.findUnique;
  const origDocFindUnique = prisma.vendorDocument.findUnique;

  const testFilename = 'test-kyc-access.pdf';
  const testFilePath = path.join(KYC_UPLOAD_DIR, testFilename);
  fs.writeFileSync(testFilePath, Buffer.from('%PDF-1.4\n%TestKYC\n'));

  const usersById = {
    owner_vendor_user: { id: 'owner_vendor_user', role: 'vendor', isActive: true, isSuspended: false, isVerified: true },
    other_vendor_user: { id: 'other_vendor_user', role: 'vendor', isActive: true, isSuspended: false, isVerified: true },
    tourist_user: { id: 'tourist_user', role: 'tourist', isActive: true, isSuspended: false, isVerified: true },
    admin_user: { id: 'admin_user', role: 'admin', isActive: true, isSuspended: false, isVerified: true }
  };

  prisma.user.findUnique = async ({ where }) => usersById[where.id] || null;
  prisma.vendorDocument.findUnique = async () => ({
    id: 'doc_1',
    fileUrl: `kyc://${testFilename}`,
    originalFilename: 'license.pdf',
    mimeType: 'application/pdf',
    vendor: { id: 'vnd_1', userId: 'owner_vendor_user' }
  });

  try {
    // 1. Other vendor -> 403
    const otherRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_1/download')
      .set('Cookie', [`accessToken=${signTestAccessToken({ id: 'other_vendor_user', role: 'vendor' })}`]);
    assert.equal(otherRes.statusCode, 403);

    // 2. Tourist -> 403
    const touristRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_1/download')
      .set('Cookie', [`accessToken=${signTestAccessToken({ id: 'tourist_user', role: 'tourist' })}`]);
    assert.equal(touristRes.statusCode, 403);

    // 3. Owning vendor -> 200
    const ownerRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_1/download')
      .set('Cookie', [`accessToken=${signTestAccessToken({ id: 'owner_vendor_user', role: 'vendor' })}`]);
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.headers['x-content-type-options'], 'nosniff');

    // 4. Admin -> 200
    const adminRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_1/download')
      .set('Cookie', [`accessToken=${signTestAccessToken({ id: 'admin_user', role: 'admin' })}`]);
    assert.equal(adminRes.statusCode, 200);
  } finally {
    setKycStorageOverride(null);
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendorDocument.findUnique = origDocFindUnique;
    if (fs.existsSync(testFilePath)) fs.unlinkSync(testFilePath);
  }
});

test('COOKIE-ONLY AUTH: browser login omits tokens from JSON, sets httpOnly cookies (15m access), and enforces CSRF origin', async () => {
  const password = 'SecurePassword123';
  const hashedPassword = await bcrypt.hash(password, 10);
  const mockUser = {
    id: 'cookie_user_1',
    _id: 'cookie_user_1',
    name: 'Cookie User',
    email: 'cookie@example.com',
    role: 'tourist',
    password: hashedPassword,
    isActive: true,
    isSuspended: false,
    isVerified: true,
    loginAttempts: 0,
    lockUntil: null
  };

  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;
  prisma.user.findUnique = async () => mockUser;
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    const cookies = {};
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
      cookie(name, val, opts) { cookies[name] = { val, opts }; return this; }
    };

    await authController.login({
      body: { email: 'cookie@example.com', password, rememberMe: true },
      ip: '127.0.0.1',
      headers: { origin: 'http://localhost:3000', 'x-cookie-auth': 'true', 'user-agent': 'Mozilla/5.0' }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.token, undefined);
    assert.equal(res.body.refreshToken, undefined);
    assert.equal(res.body.data.accessToken, undefined);
    assert.ok(cookies.accessToken.opts.httpOnly);
    assert.equal(cookies.accessToken.opts.maxAge, 15 * 60 * 1000);
    assert.equal(cookies.refreshToken.opts.maxAge, 90 * 24 * 60 * 60 * 1000);

    // CSRF Origin check on cookie-authenticated POST
    const csrfRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil-attacker.example.com')
      .set('Cookie', [`accessToken=${cookies.accessToken.val}`]);
    assert.equal(csrfRes.statusCode, 403);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});
