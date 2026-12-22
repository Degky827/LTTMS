const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { setKycStorageOverride } = require('../src/storage');
const permitController = require('../src/controllers/permitController');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; }
  };
}

test('VALIDATION & UPLOAD: rejects non-JPG/PNG/PDF file on POST /api/vendors/documents', async () => {
  const res = await request(app)
    .post('/api/vendors/documents')
    .attach('document', Buffer.from('not-a-valid-image-or-pdf'), 'evil.exe');

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Invalid file type/i);
});

test('SERVER ENFORCEMENT: POST /api/vendors/register enforces permit_rules and future expiry date', async () => {
  const origFindPhone = prisma.user.findUnique;
  const origRules = prisma.permitRule.findMany;

  try {
    prisma.user.findUnique = async () => null;
    prisma.permitRule.findMany = async () => ([
      {
        id: 'r_boat',
        vendorType: 'boat_fisher',
        ruleKey: 'fishing_primary',
        requiredPermitTypes: ['fishing_permit', 'cooperative_membership'],
        matchMode: 'any',
        enabled: true
      }
    ]);

    // Missing required documents
    const resMissing = await request(app)
      .post('/api/vendors/register')
      .send({
        vendor_type: 'boat_fisher',
        full_name: 'Abebe Kebede',
        phone: '0911223344',
        business_name: 'Abebe Boat Coop',
        location: 'Bahir Dar',
        password: 'StrongPassword#2026',
        consent_accepted: true,
        documents: []
      });
    assert.equal(resMissing.statusCode, 400);
    assert.equal(resMissing.body.code, 'REQUIRED_PERMITS_MISSING');

    // Past expiry date
    const resPast = await request(app)
      .post('/api/vendors/register')
      .send({
        vendor_type: 'boat_fisher',
        full_name: 'Abebe Kebede',
        phone: '0911223344',
        business_name: 'Abebe Boat Coop',
        location: 'Bahir Dar',
        password: 'StrongPassword#2026',
        consent_accepted: true,
        documents: [
          { permit_type: 'fishing_permit', file_ref: 'kyc_123.jpg', expires_at: '2020-01-01' }
        ]
      });
    assert.equal(resPast.statusCode, 400);
    assert.match(resPast.body.message, /future/i);
  } finally {
    prisma.user.findUnique = origFindPhone;
    prisma.permitRule.findMany = origRules;
  }
});

test('TRANSACTION ROLLBACK: failed permit insert rolls back user/vendor/consent creation', async () => {
  const origFindPhone = prisma.user.findUnique;
  const origRules = prisma.permitRule.findMany;
  const origTx = prisma.$transaction;

  try {
    prisma.user.findUnique = async () => null;
    prisma.permitRule.findMany = async () => ([
      {
        id: 'r_rental',
        vendorType: 'rental_owner',
        ruleKey: 'vessel',
        requiredPermitTypes: ['vessel_registration'],
        matchMode: 'all',
        enabled: true
      }
    ]);

    let rolledBack = false;
    prisma.$transaction = async (fn) => {
      const tx = {
        user: { create: async ({ data }) => ({ id: 'u_tmp', ...data }) },
        vendor: { create: async ({ data }) => ({ id: 'v_tmp', ...data }) },
        consent: { createMany: async () => ({ count: 3 }) },
        vendorPermit: {
          create: async () => {
            throw new Error('Simulated DB constraint failure');
          }
        }
      };
      try {
        return await fn(tx);
      } catch (err) {
        rolledBack = true;
        throw err;
      }
    };

    const req = {
      body: {
        vendor_type: 'rental_owner',
        full_name: 'Mulugeta Tadesse',
        phone: '+251911334455',
        business_name: 'Tana Kayaks',
        location: 'Bahir Dar',
        password: 'StrongPassword#2026',
        consent_accepted: true,
        documents: [
          { permit_type: 'vessel_registration', file_ref: 'safe.pdf', expires_at: '2028-01-01' }
        ]
      }
    };
    const res = mockRes();

    await permitController.registerVendorWithPermits(req, res);
    assert.equal(rolledBack, true);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Simulated DB constraint failure/);
  } finally {
    prisma.user.findUnique = origFindPhone;
    prisma.permitRule.findMany = origRules;
    prisma.$transaction = origTx;
  }
});

test('E2E REGISTRATION: upload PNG -> GET /api/permit-rules -> POST /api/vendors/register creates user, vendor, consents, permits & notification', async () => {
  const origFindPhone = prisma.user.findUnique;
  const origRules = prisma.permitRule.findMany;
  const origTx = prisma.$transaction;

  const storedObjects = [];
  setKycStorageOverride({
    put: async (key, body, contentType) => {
      storedObjects.push({ key, size: body.length, contentType });
      return { key };
    }
  });

  try {
    // 1. Upload valid PNG (1x1 minimal PNG)
    const minimalPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const upRes = await request(app)
      .post('/api/vendors/documents')
      .attach('document', minimalPng, 'vessel.png');

    assert.equal(upRes.statusCode, 201);
    assert.ok(upRes.body.data.file_ref);
    assert.equal(storedObjects.length, 1);

    // 2. Fetch permit rules
    prisma.permitRule.findMany = async () => ([
      {
        id: 'rule_rental_vessel',
        vendorType: 'rental_owner',
        ruleKey: 'rental_vessel_registration',
        requiredPermitTypes: ['vessel_registration'],
        matchMode: 'all',
        enabled: true
      }
    ]);
    const rulesRes = await request(app).get('/api/permit-rules?vendor_type=rental_owner');
    assert.equal(rulesRes.statusCode, 200);
    assert.equal(rulesRes.body.data[0].vendorType, 'rental_owner');

    // 3. Register vendor atomically
    prisma.user.findUnique = async () => null;
    let notifCreated = null;
    let auditCreated = null;

    prisma.$transaction = async (fn) => fn({
      user: { create: async ({ data }) => ({ id: 'u_e2e', ...data }) },
      vendor: { create: async ({ data }) => ({ id: 'v_e2e', ...data }) },
      consent: { createMany: async () => ({ count: 3 }) },
      vendorPermit: { create: async ({ data }) => ({ permitId: 'p_e2e', ...data }) },
      notification: { create: async ({ data }) => { notifCreated = data; return data; } },
      auditLog: { create: async ({ data }) => { auditCreated = data; return data; } }
    });

    const regRes = await request(app)
      .post('/api/vendors/register')
      .send({
        vendor_type: 'rental_owner',
        full_name: 'Dawit Alemu',
        phone: '0911445566',
        business_name: 'Tana Boat Rentals',
        location: 'Bahir Dar Pier 1',
        password: 'StrongPassword#2026',
        preferred_channel: 'sms',
        consent_accepted: true,
        documents: [
          {
            permit_type: 'vessel_registration',
            file_ref: upRes.body.data.file_ref,
            permit_number: 'VR-2026-001',
            expires_at: '2028-12-31'
          }
        ]
      });

    assert.equal(regRes.statusCode, 201);
    assert.equal(regRes.body.data.vendorType, 'rental_owner');
    assert.equal(regRes.body.data.verificationStatus, 'pending');
    assert.equal(regRes.body.data.permits.length, 1);
    assert.equal(notifCreated.channel, 'sms');
    assert.equal(auditCreated.action, 'vendor.registered');
  } finally {
    setKycStorageOverride(null);
    prisma.user.findUnique = origFindPhone;
    prisma.permitRule.findMany = origRules;
    prisma.$transaction = origTx;
  }
});
