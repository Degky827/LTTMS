process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';
process.env.DATA_ENCRYPTION_KEY = 'test-aes256-encryption-key-32-chars!!';
process.env.STORAGE_DRIVER = 'local';
process.env.MAX_VENDOR_DOC_COUNT = '3';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { setKycStorageOverride } = require('../src/storage');
const { canTransition, transitionVendorStatus } = require('../src/services/vendorStateMachine');
const { scanBufferForViruses } = require('../src/utils/fileUploadSecurity');

const users = [
  { id: 'u-unverified', role: 'vendor', phoneVerified: false, isActive: true, isSuspended: false },
  { id: 'u-v1', role: 'vendor', phoneVerified: true, isActive: true, isSuspended: false },
  { id: 'u-v2', role: 'vendor', phoneVerified: true, isActive: true, isSuspended: false }
];
const consents = [{ userId: 'u-v1', purpose: 'kyc_processing', granted: true, timestamp: new Date() }];
const vendors = [];
const docs = [];
const historyLog = [];
const auditLogs = [];
const memoryFiles = new Map();

setKycStorageOverride({
  driver: 'local',
  async put(key, buf) {
    memoryFiles.set(key, buf);
    return { key, size: buf.length };
  },
  async getStream(key) {
    const { Readable } = require('stream');
    return Readable.from(memoryFiles.get(key));
  }
});

prisma.user.findUnique = async ({ where }) => users.find((u) => u.id === where.id) || null;
prisma.consent.findFirst = async ({ where }) =>
  consents.filter((c) => c.userId === where.userId).sort((a, b) => b.timestamp - a.timestamp)[0] || null;
prisma.category.findMany = async () => [
  {
    id: 'cat-1',
    slug: 'boat_tour',
    name: 'Boat Tour',
    nameAm: 'የጀልባ ጉዞ',
    documentRequirements: [
      { documentType: 'trade_licence', isRequired: true, requiresExpiry: true, isProvisional: true }
    ]
  }
];
prisma.category.findUnique = async ({ where }) => ({
  id: 'cat-1',
  slug: where.slug,
  documentRequirements: [
    { documentType: 'trade_licence', isRequired: true, requiresExpiry: true, isProvisional: true }
  ]
});
prisma.vendor.findUnique = async ({ where }) => {
  const v = vendors.find((x) => (where.userId ? x.userId === where.userId : x.id === where.id)) || null;
  if (!v) return null;
  return {
    ...v,
    documents: docs.filter((d) => d.vendorId === v.id),
    verificationHistory: historyLog.filter((h) => h.vendorId === v.id)
  };
};
prisma.vendor.findFirst = async ({ where }) => {
  const excludedId = where.id?.not;
  const ors = where.OR || [];
  return (
    vendors.find((v) => {
      if (excludedId && v.id === excludedId) return false;
      return ors.some((cond) => Object.entries(cond).some(([k, val]) => v[k] && v[k] === val));
    }) || null
  );
};
prisma.vendor.create = async ({ data }) => {
  const v = { id: `v-${vendors.length + 1}`, ...data, updatedAt: new Date() };
  vendors.push(v);
  return v;
};
prisma.vendor.update = async ({ where, data }) => {
  const v = vendors.find((x) => x.id === where.id);
  Object.assign(v, data, { updatedAt: new Date() });
  return v;
};
prisma.vendorDocument.findMany = async ({ where }) =>
  docs.filter((d) => d.vendorId === where.vendorId && (where.isCurrent === undefined || d.isCurrent === where.isCurrent));
prisma.vendorDocument.findFirst = async ({ where }) =>
  docs.find((d) => d.vendorId !== where.vendorId?.not && d.documentNumberBlindIndex === where.documentNumberBlindIndex) || null;
prisma.vendorDocument.findUnique = async ({ where }) => {
  const d = docs.find((x) => x.id === where.id);
  if (!d) return null;
  return { ...d, vendor: vendors.find((v) => v.id === d.vendorId) };
};
prisma.vendorDocument.create = async ({ data }) => {
  const d = { id: `doc-${docs.length + 1}`, createdAt: new Date(), ...data };
  docs.push(d);
  return d;
};
prisma.vendorDocument.updateMany = async ({ where, data }) => {
  for (const d of docs) {
    if (d.vendorId === where.vendorId && d.documentType === where.documentType && d.isCurrent === where.isCurrent) {
      Object.assign(d, data);
    }
  }
  return { count: 1 };
};
prisma.vendorDocument.update = async ({ where, data }) => {
  const d = docs.find((x) => x.id === where.id);
  Object.assign(d, data);
  return d;
};
prisma.vendorVerificationHistory.create = async ({ data }) => {
  const h = { id: `hist-${historyLog.length + 1}`, createdAt: new Date(), ...data };
  historyLog.push(h);
  return h;
};
prisma.auditLog.create = async ({ data }) => {
  if (data.action === '__FORCE_AUDIT_FAIL__') throw new Error('Simulated audit failure');
  const a = { id: `audit-${auditLogs.length + 1}`, createdAt: new Date(), ...data };
  auditLogs.push(a);
  return a;
};
prisma.$queryRaw = async () => [];
prisma.$transaction = async (fn) => {
  const snapVendors = JSON.stringify(vendors);
  const snapDocs = JSON.stringify(docs);
  const snapHist = JSON.stringify(historyLog);
  const snapAudit = JSON.stringify(auditLogs);
  try {
    return await fn(prisma);
  } catch (err) {
    vendors.splice(0, vendors.length, ...JSON.parse(snapVendors));
    docs.splice(0, docs.length, ...JSON.parse(snapDocs));
    historyLog.splice(0, historyLog.length, ...JSON.parse(snapHist));
    auditLogs.splice(0, auditLogs.length, ...JSON.parse(snapAudit));
    throw err;
  }
};

function tokenFor(userId) {
  return jwt.sign({ id: userId, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: '15m' });
}

async function buildExifJpeg() {
  return sharp({
    create: { width: 20, height: 20, channels: 3, background: { r: 20, g: 91, b: 70 } }
  })
    .jpeg()
    .withMetadata({ exif: { IFD0: { ImageDescription: 'SecretGPS' } } })
    .toBuffer();
}

function resetStores() {
  vendors.length = 0;
  docs.length = 0;
  historyLog.length = 0;
  auditLogs.length = 0;
  memoryFiles.clear();
  consents.length = 0;
  consents.push({ userId: 'u-v1', purpose: 'kyc_processing', granted: true, timestamp: new Date() });
}

test('STATE MACHINE: allows valid transitions', () => {
  assert.equal(canTransition('draft', 'submitted'), true);
  assert.equal(canTransition('needs_info', 'submitted'), true);
  assert.equal(canTransition('rejected', 'submitted'), true);
  assert.equal(canTransition('suspended', 'under_review'), true);
});

test('STATE MACHINE: rejects invalid transitions', () => {
  assert.equal(canTransition('draft', 'approved'), false);
  assert.equal(canTransition('rejected', 'approved'), false);
  assert.equal(canTransition('approved', 'submitted'), false);
});

test('ATOMICITY: rolls back vendor status, history, and audit log together on failure', async () => {
  resetStores();
  vendors.push({ id: 'v-atomic', userId: 'u-v1', verificationStatus: 'draft', status: 'pending' });
  await assert.rejects(() =>
    transitionVendorStatus({
      vendorId: 'v-atomic',
      targetStatus: 'submitted',
      actorId: 'u-v1',
      action: '__FORCE_AUDIT_FAIL__'
    })
  );
  assert.equal(vendors[0].verificationStatus, 'draft');
  assert.equal(historyLog.length, 0);
  assert.equal(auditLogs.length, 0);
});

test('GATE: blocks draft creation when phoneVerified is false', async () => {
  resetStores();
  const res = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-unverified')}`)
    .send({ businessName: 'Test Boat', location: 'Bahir Dar' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'PHONE_NOT_VERIFIED');
});

test('GATE: blocks draft creation when KYC consent is missing', async () => {
  resetStores();
  const res = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v2')}`)
    .send({ businessName: 'Test Boat 2', location: 'Bahir Dar' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'CONSENT_REQUIRED');
});

test('ENCRYPTION & MINIMIZATION: masks TIN/licence and stores only ownerIdLast4', async () => {
  resetStores();
  const res = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .send({
      businessName: 'Tana Boat',
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      tinNumber: '0012345678',
      tradeLicenseNumber: 'TL-AMH-2026-1042',
      ownerIdType: 'fayda',
      ownerIdNumber: '123456789012'
    });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.tinMasked, '******5678');
  assert.equal(res.body.data.ownerIdLast4, '9012');
  assert.equal(JSON.stringify(res.body).includes('0012345678'), false);
  assert.equal(JSON.stringify(res.body).includes('123456789012'), false);
});

test('BLIND INDEX: ignores own vendor record and returns generic 409 for duplicate TIN', async () => {
  resetStores();
  await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .send({ businessName: 'Tana Boat', businessType: 'boat_tour', location: 'Bahir Dar', tinNumber: '0012345678' });

  const ownUpdate = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .send({ tinNumber: '0012345678', location: 'Zege' });
  assert.equal(ownUpdate.status, 200);

  consents.push({ userId: 'u-v2', purpose: 'kyc_processing', granted: true, timestamp: new Date() });
  const dupRes = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v2')}`)
    .send({ businessName: 'Copy Boat', location: 'Bahir Dar', tinNumber: '0012345678' });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.body.message.includes('Tana Boat'), false);
});

test('UPLOAD SECURITY: strips EXIF/GPS metadata from uploaded images', async () => {
  resetStores();
  vendors.push({ id: 'v-1', userId: 'u-v1', businessType: 'boat_tour', verificationStatus: 'draft', status: 'pending' });
  const imgWithExif = await buildExifJpeg();

  const up = await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .field('expiryDateEt', '2020-05-01')
    .attach('document', imgWithExif, 'licence.jpg');
  assert.equal(up.status, 201);

  const storedKey = docs[0].fileUrl.replace('kyc://', '');
  const meta = await sharp(memoryFiles.get(storedKey)).metadata();
  assert.equal(meta.exif, undefined);
});

test('VERSIONING: re-upload creates version 2 and soft-retires version 1', async () => {
  resetStores();
  vendors.push({ id: 'v-1', userId: 'u-v1', businessType: 'boat_tour', verificationStatus: 'draft', status: 'pending' });
  const img = await buildExifJpeg();

  const up1 = await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .attach('document', img, 'v1.jpg');
  assert.equal(up1.body.data.version, 1);

  const up2 = await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .attach('document', img, 'v2.jpg');
  assert.equal(up2.body.data.version, 2);
  assert.equal(docs[0].isCurrent, false);
  assert.ok(docs[0].retiredAt);
});

test('UPLOAD CAPS: rejects uploads exceeding per-vendor document count cap', async () => {
  resetStores();
  vendors.push({ id: 'v-1', userId: 'u-v1', businessType: 'boat_tour', verificationStatus: 'draft', status: 'pending' });
  const img = await buildExifJpeg();

  for (let i = 0; i < 3; i++) {
    const r = await request(app)
      .post('/api/v1/vendors/me/documents')
      .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
      .field('documentType', 'trade_licence')
      .attach('document', img, `v${i + 1}.jpg`);
    assert.equal(r.status, 201);
  }

  const overCap = await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .attach('document', img, 'v4.jpg');
  assert.equal(overCap.status, 429);
});

test('IDOR & STREAMING: blocks other vendors on GET/DELETE and streams owner with nosniff + AuditLog', async () => {
  resetStores();
  vendors.push({ id: 'v-1', userId: 'u-v1', businessType: 'boat_tour', verificationStatus: 'draft', status: 'pending' });
  const img = await buildExifJpeg();

  const up = await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .attach('document', img, 'doc.jpg');

  const idorGet = await request(app)
    .get(`/api/v1/vendors/me/documents/${up.body.data.id}/access`)
    .set('Authorization', `Bearer ${tokenFor('u-v2')}`);
  assert.equal(idorGet.status, 403);

  const idorDel = await request(app)
    .delete(`/api/v1/vendors/me/documents/${up.body.data.id}`)
    .set('Authorization', `Bearer ${tokenFor('u-v2')}`);
  assert.equal(idorDel.status, 403);

  const ownerGet = await request(app)
    .get(`/api/v1/vendors/me/documents/${up.body.data.id}/access`)
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`);
  assert.equal(ownerGet.status, 200);
  assert.equal(ownerGet.headers['x-content-type-options'], 'nosniff');
  assert.equal(auditLogs.some((a) => a.action === 'vendor.kyc_document.viewed'), true);
});

test('EDIT LOCKS: submitted application is read-only; withdraw unlocks back to draft', async () => {
  resetStores();
  vendors.push({
    id: 'v-1',
    userId: 'u-v1',
    businessType: 'boat_tour',
    verificationStatus: 'draft',
    status: 'pending',
    taxId: '0012345678'
  });
  const img = await buildExifJpeg();

  await request(app)
    .post('/api/v1/vendors/me/documents')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .field('documentType', 'trade_licence')
    .field('expiryDateEt', '2020-05-01')
    .attach('document', img, 'doc.jpg');

  const sub = await request(app)
    .post('/api/v1/vendors/me/submit')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`);
  assert.equal(sub.status, 200);
  assert.equal(sub.body.data.verificationStatus, 'submitted');

  const lockedEdit = await request(app)
    .put('/api/v1/vendors/me/draft')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`)
    .send({ location: 'Locked' });
  assert.equal(lockedEdit.status, 409);

  const withdraw = await request(app)
    .post('/api/v1/vendors/me/withdraw')
    .set('Authorization', `Bearer ${tokenFor('u-v1')}`);
  assert.equal(withdraw.status, 200);
  assert.equal(withdraw.body.data.verificationStatus, 'draft');
});

test('MALWARE HOOK: fails closed in NODE_ENV=production when no scanner is configured', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const scanRes = await scanBufferForViruses(Buffer.from('clean-bytes'), 'test.pdf');
    assert.equal(scanRes.clean, false);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});
