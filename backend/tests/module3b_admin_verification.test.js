process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';
process.env.DATA_ENCRYPTION_KEY = 'test-aes256-encryption-key-32-chars!!';
process.env.STORAGE_DRIVER = 'local';
process.env.ADMIN_DOC_VIEW_WARN_THRESHOLD = '3';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Readable } = require('stream');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { setKycStorageOverride } = require('../src/storage');
const { encryptField } = require('../src/utils/cryptoField');
const auditLogger = require('../src/utils/auditLogger');
const logger = require('../src/utils/logger');
const { transitionVendorStatus } = require('../src/services/vendorStateMachine');
const { VENDOR_STATUS, ADMIN_DECISION, OUTBOX_STATUS } = require('../src/constants/vendorStatuses');

const users = [
  { id: 'admin-1', role: 'admin', isActive: true, isSuspended: false, phoneVerified: true },
  { id: 'admin-2', role: 'admin', isActive: true, isSuspended: false, phoneVerified: true },
  { id: 'u-vendor-1', role: 'vendor', isActive: true, isSuspended: false, phoneVerified: true },
  { id: 'u-vendor-2', role: 'vendor', isActive: true, isSuspended: false, phoneVerified: true }
];

const vendors = [];
const docs = [];
const historyLog = [];
const auditLogs = [];
const notifications = [];
const matrixReqs = [];
const services = [];

setKycStorageOverride({
  driver: 'local',
  async put(key, buf) {
    return { key, size: buf.length };
  },
  async getStream() {
    return Readable.from(Buffer.from('%PDF-1.4 sample'));
  }
});

prisma.user.findUnique = async ({ where }) => users.find((u) => u.id === where.id) || null;
prisma.consent.findFirst = async () => ({ granted: true, timestamp: new Date() });
prisma.vendor.count = async () => vendors.length;
prisma.vendor.findMany = async () => vendors;
prisma.vendor.findUnique = async ({ where }) => {
  const v = vendors.find((x) => x.id === where.id || x.userId === where.userId) || null;
  if (!v) return null;
  return {
    ...v,
    documents: docs.filter((d) => d.vendorId === v.id),
    verificationHistory: historyLog.filter((h) => h.vendorId === v.id)
  };
};
prisma.vendor.update = async ({ where, data }) => {
  const v = vendors.find((x) => x.id === where.id);
  Object.assign(v, data, { updatedAt: new Date() });
  return v;
};
prisma.vendorDocument.findUnique = async ({ where }) => docs.find((d) => d.id === where.id) || null;
prisma.vendorDocument.findMany = async ({ where }) =>
  docs.filter((d) => d.vendorId === where.vendorId && (where.isCurrent === undefined || d.isCurrent === where.isCurrent));
prisma.vendorDocument.findFirst = async () => null;
prisma.vendorDocument.create = async ({ data }) => {
  const d = { id: `doc-${docs.length + 1}`, createdAt: new Date(), ...data };
  docs.push(d);
  return d;
};
prisma.vendorDocument.updateMany = async ({ where, data }) => {
  for (const d of docs) {
    if (d.vendorId === where.vendorId && d.documentType === where.documentType && d.isCurrent === where.isCurrent && d.id !== where.id?.not) {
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
prisma.category.findUnique = async ({ where }) => ({
  id: 'cat-1',
  slug: where.slug,
  documentRequirements: matrixReqs.filter((r) => r.categoryId === 'cat-1' && r.isActive)
});
prisma.categoryDocumentRequirement = {
  findMany: async ({ where }) => matrixReqs.filter((r) => r.categoryId === where.categoryId),
  findUnique: async ({ where }) => matrixReqs.find((r) => r.id === where.id) || null,
  create: async ({ data }) => {
    const r = { id: `req-${matrixReqs.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
    matrixReqs.push(r);
    return r;
  },
  update: async ({ where, data }) => {
    const r = matrixReqs.find((x) => x.id === where.id);
    Object.assign(r, data, { updatedAt: new Date() });
    return r;
  }
};
prisma.vendorVerificationHistory.create = async ({ data }) => {
  const h = { id: `hist-${historyLog.length + 1}`, createdAt: new Date(), ...data };
  historyLog.push(h);
  return h;
};
prisma.auditLog.create = async ({ data }) => {
  const a = { id: `audit-${auditLogs.length + 1}`, createdAt: new Date(), ...data };
  auditLogs.push(a);
  return a;
};
prisma.notification.create = async ({ data }) => {
  const n = { id: `notif-${notifications.length + 1}`, createdAt: new Date(), ...data };
  notifications.push(n);
  return n;
};
prisma.service.updateMany = async ({ where, data }) => {
  for (const s of services) {
    if (s.vendorId === where.vendorId) Object.assign(s, data);
  }
  return { count: 1 };
};
prisma.$queryRaw = async () => [];
prisma.$transaction = async (fn) => fn(prisma);

function token(id, role = 'admin') {
  return jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: '15m' });
}

function seedBaseline() {
  vendors.length = 0;
  docs.length = 0;
  historyLog.length = 0;
  auditLogs.length = 0;
  notifications.length = 0;
  matrixReqs.length = 0;
  services.length = 0;

  matrixReqs.push({
    id: 'req-1',
    categoryId: 'cat-1',
    documentType: 'trade_licence',
    labelEn: 'Trade Licence',
    labelAm: 'የንግድ ፈቃድ',
    isRequired: true,
    requiresExpiry: true,
    isProvisional: true,
    isActive: true
  });

  vendors.push({
    id: 'v-1',
    userId: 'u-vendor-1',
    businessName: 'Tana Boat',
    businessNameAm: 'ጣና ጀልባ',
    businessType: 'boat_tour',
    location: 'Bahir Dar',
    subCity: 'Ginbot 20',
    verificationStatus: VENDOR_STATUS.SUBMITTED,
    status: 'pending',
    preferredChannel: 'sms',
    tinNumberEncrypted: encryptField('0012345678'),
    tradeLicenseEncrypted: encryptField('TL-AMH-2026-1042'),
    ownerIdType: 'fayda',
    ownerIdLast4: '9012',
    reviewedById: null,
    claimedAt: null,
    submittedAt: new Date(),
    rejectionReason: null,
    requiredDocsSnapshot: [{ documentType: 'trade_licence', isRequired: true, requiresExpiry: true }]
  });

  docs.push({
    id: 'doc-1',
    vendorId: 'v-1',
    documentType: 'trade_licence',
    version: 1,
    isCurrent: true,
    fileUrl: 'kyc://doc-1.pdf',
    originalFilename: 'trade.pdf',
    mimeType: 'application/pdf',
    fileSize: 1024,
    documentNumberEncrypted: encryptField('TL-AMH-2026-1042'),
    expiryDateGregorian: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    checklist: null,
    status: 'submitted'
  });
}

test('RBAC: blocks non-admin roles from admin KYC routes', async () => {
  seedBaseline();
  const res = await request(app)
    .get('/api/v1/admin/vendors/queue')
    .set('Authorization', `Bearer ${token('u-vendor-1', 'vendor')}`);
  assert.equal(res.status, 403);
});

test('SELF-REVIEW: prevents an admin from claiming or deciding on their own vendor account', async () => {
  seedBaseline();
  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/claim')
    .set('Authorization', `Bearer ${token('u-vendor-1', 'admin')}`);
  assert.equal(res.status, 403);
});

test('QUEUE: paginates and omits sensitive TIN, licence, and ID values', async () => {
  seedBaseline();
  const res = await request(app)
    .get('/api/v1/admin/vendors/queue?page=1&limit=10')
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.meta.page, 1);
  const serialized = JSON.stringify(res.body.data);
  assert.equal(serialized.includes('0012345678'), false);
  assert.equal(serialized.includes('TL-AMH-2026-1042'), false);
  assert.equal(serialized.includes('tinMasked'), false);
});

test('CLAIM: sets under_review, stores reviewerId, blocks second admin, and writes AuditLog', async () => {
  seedBaseline();
  const claim1 = await request(app)
    .post('/api/v1/admin/vendors/v-1/claim')
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(claim1.status, 200);
  assert.equal(claim1.body.data.verificationStatus, VENDOR_STATUS.UNDER_REVIEW);
  assert.equal(claim1.body.data.reviewedById, 'admin-1');
  assert.equal(auditLogs.some((a) => a.action === 'admin.kyc.claimed'), true);

  const claim2 = await request(app)
    .post('/api/v1/admin/vendors/v-1/claim')
    .set('Authorization', `Bearer ${token('admin-2')}`);
  assert.equal(claim2.status, 409);
});

test('CLAIM EXPIRY: allows second admin to claim after 24h expiry', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  vendors[0].reviewedById = 'admin-1';
  vendors[0].claimedAt = new Date(Date.now() - 25 * 60 * 60 * 1000);

  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/claim')
    .set('Authorization', `Bearer ${token('admin-2')}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.reviewedById, 'admin-2');
});

test('CLAIM RELEASE: claiming reviewer releases under_review -> submitted and writes AuditLog', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  vendors[0].reviewedById = 'admin-1';

  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/release')
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.verificationStatus, VENDOR_STATUS.SUBMITTED);
  assert.equal(auditLogs.some((a) => a.action === 'admin.kyc.released'), true);
});

test('TRANSITION GUARD: under_review -> submitted is blocked outside claim-release path', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;

  await assert.rejects(
    () =>
      transitionVendorStatus({
        vendorId: 'v-1',
        targetStatus: VENDOR_STATUS.SUBMITTED,
        actorId: 'admin-1',
        action: 'illegal.bypass'
      }),
    (err) => err.code === 'CLAIM_RELEASE_ONLY'
  );

  const decRes = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: 'submitted' });
  assert.equal(decRes.status, 400);
});

test('MASKED & REVEAL: detail masks sensitive fields; reveal decrypts one field and audits', async () => {
  seedBaseline();
  const detail = await request(app)
    .get('/api/v1/admin/vendors/v-1/kyc')
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.tinMasked, '******5678');
  assert.equal(JSON.stringify(detail.body).includes('0012345678'), false);

  const reveal = await request(app)
    .post('/api/v1/admin/vendors/v-1/reveal')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ field: 'tinNumber' });
  assert.equal(reveal.status, 200);
  assert.equal(reveal.body.data.value, '0012345678');
  assert.equal(auditLogs.some((a) => a.action === 'admin.kyc.field_revealed'), true);
});

test('DOC VIEWER & VOLUME WARNING: streams with nosniff, audits, and logs warning on unusual volume', async () => {
  seedBaseline();
  const warnings = [];
  const origWarn = logger.warn.bind(logger);
  logger.warn = (obj, msg) => {
    warnings.push({ obj, msg });
    return origWarn(obj, msg);
  };

  try {
    for (let i = 0; i < 3; i++) {
      const view = await request(app)
        .get('/api/v1/admin/vendors/v-1/documents/doc-1/view')
        .set('Authorization', `Bearer ${token('admin-1')}`);
      assert.equal(view.status, 200);
      assert.equal(view.headers['x-content-type-options'], 'nosniff');
    }
    assert.equal(auditLogs.filter((a) => a.action === 'admin.kyc_document.viewed').length, 3);
    assert.equal(warnings.some((w) => String(w.msg).includes('Unusual admin KYC document view volume')), true);
  } finally {
    logger.warn = origWarn;
  }
});

test('CHECKLIST RESET: new document version starts with null checklist; approval uses current version only', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  docs[0].checklist = { valid: true, nameMatches: true, notExpired: true, numberRecorded: true };
  docs[0].isCurrent = false;
  docs.push({
    id: 'doc-2',
    vendorId: 'v-1',
    documentType: 'trade_licence',
    version: 2,
    isCurrent: true,
    expiryDateGregorian: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    checklist: null,
    status: 'submitted'
  });

  const approve = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.APPROVE });
  assert.equal(approve.status, 400);
});

test('DECISION APPROVE: succeeds when current required docs are checked and unexpired', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  await request(app)
    .patch('/api/v1/admin/vendors/v-1/documents/doc-1/check')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ checklist: { valid: true, nameMatches: true, notExpired: true, numberRecorded: true }, status: 'approved' });

  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.APPROVE });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.verificationStatus, VENDOR_STATUS.APPROVED);
  assert.equal(notifications[0].deliveryStatus, OUTBOX_STATUS.PENDING);
  assert.equal(notifications[0].senderId, null);
});

test('DECISION NEEDS_INFO: requires reason and transitions to needs_info', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.NEEDS_INFO, reason: 'Upload clearer scan' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.verificationStatus, VENDOR_STATUS.NEEDS_INFO);
});

test('DECISION REJECT: requires reason and transitions to rejected', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.REJECT, reason: 'Forged trade licence' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.verificationStatus, VENDOR_STATUS.REJECTED);
});

test('DECISION SUSPEND: requires reason, transitions to suspended, and hides V2 listings', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.APPROVED;
  services.push({ id: 'svc-1', vendorId: 'v-1', availability: true, status: 'active' });

  const res = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.SUSPEND, reason: 'Safety permit expired' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.verificationStatus, VENDOR_STATUS.SUSPENDED);
  assert.equal(services[0].availability, false);
});

test('REASONS VALIDATION & ESCAPING: enforces presence, <=500 length, HTML escaping, and vendor-only visibility', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;

  const noReason = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.REJECT });
  assert.equal(noReason.status, 400);

  const tooLong = await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.REJECT, reason: 'x'.repeat(501) });
  assert.equal(tooLong.status, 400);

  await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.REJECT, reason: '<script>bad</script>' });
  assert.equal(vendors[0].rejectionReason, '&lt;script&gt;bad&lt;/script&gt;');

  // Other vendor cannot see v-1's rejectionReason via /vendors/me/application
  const otherVendorApp = await request(app)
    .get('/api/v1/vendors/me/application')
    .set('Authorization', `Bearer ${token('u-vendor-2', 'vendor')}`);
  assert.equal(otherVendorApp.status, 200);
  assert.equal(JSON.stringify(otherVendorApp.body).includes('&lt;script&gt;bad&lt;/script&gt;'), false);
});

test('OUTBOX PRIVACY: contains no admin identity, TIN, licence, or other vendor data', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.UNDER_REVIEW;
  await request(app)
    .post('/api/v1/admin/vendors/v-1/decision')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ decision: ADMIN_DECISION.REJECT, reason: 'Expired' });

  const outboxStr = JSON.stringify(notifications[0]);
  assert.equal(notifications[0].senderId, null);
  assert.equal(outboxStr.includes('admin-1'), false);
  assert.equal(outboxStr.includes('0012345678'), false);
  assert.equal(outboxStr.includes('TL-AMH-2026-1042'), false);
});

test('PENDING REPLACEMENT: approving pending_review doc promotes it and retires old version', async () => {
  seedBaseline();
  vendors[0].verificationStatus = VENDOR_STATUS.APPROVED;
  docs[0].status = 'approved';
  docs.push({
    id: 'doc-2',
    vendorId: 'v-1',
    documentType: 'trade_licence',
    version: 2,
    isCurrent: false,
    status: 'pending_review',
    checklist: null
  });

  const promote = await request(app)
    .patch('/api/v1/admin/vendors/v-1/documents/doc-2/check')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({
      checklist: { valid: true, nameMatches: true, notExpired: true, numberRecorded: true },
      status: 'approved'
    });
  assert.equal(promote.status, 200);
  assert.equal(docs[1].isCurrent, true);
  assert.equal(docs[0].isCurrent, false);
});

test('MATRIX CRUD & SNAPSHOT: soft-deactivates requirements, audits changes, and preserves submitted snapshot', async () => {
  seedBaseline();
  const created = await request(app)
    .post('/api/v1/admin/categories/cat-1/requirements')
    .set('Authorization', `Bearer ${token('admin-1')}`)
    .send({ documentType: 'boat_permit', labelEn: 'EMA Boat Permit', isProvisional: false });
  assert.equal(created.status, 201);

  const deactivated = await request(app)
    .delete(`/api/v1/admin/categories/requirements/${created.body.data.id}`)
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.data.isActive, false);
  assert.equal(auditLogs.some((a) => a.action === 'admin.kyc_matrix.deactivated'), true);
  assert.equal(vendors[0].requiredDocsSnapshot.length, 1);
});

test('AUDIT LOG APPEND-ONLY: no update/delete service function or admin route exists', async () => {
  assert.equal(auditLogger.updateAuditLog, undefined);
  assert.equal(auditLogger.deleteAuditLog, undefined);
  const delRes = await request(app)
    .delete('/api/v1/admin/audit-logs/audit-1')
    .set('Authorization', `Bearer ${token('admin-1')}`);
  assert.equal(delRes.status, 404);
});
