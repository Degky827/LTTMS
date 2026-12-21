const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../src/config/database');
const {
  evaluateVendorPermits,
  checkVendorPermitsForPublish,
  runPermitExpiryCheck
} = require('../src/services/permitService');
const serviceController = require('../src/controllers/serviceController');
const commissionService = require('../src/services/commissionService');

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

test('PERMITS: permit-required rule blocks listing publication when permits are missing or unapproved', async () => {
  const origServiceFind = prisma.service.findUnique;
  const origVendorFind = prisma.vendor.findUnique;
  const origRuleFind = prisma.permitRule.findMany;
  const origPermitFind = prisma.vendorPermit.findMany;
  const origServiceUpdate = prisma.service.update;

  try {
    prisma.service.findUnique = async () => ({
      id: 'svc_fisher_1',
      vendorId: 'vnd_fisher_1',
      status: 'draft',
      vendor: { id: 'vnd_fisher_1', userId: 'usr_fisher_1', status: 'approved', vendorType: 'boat_fisher' }
    });
    prisma.vendor.findUnique = async () => ({
      id: 'vnd_fisher_1',
      userId: 'usr_fisher_1',
      status: 'approved',
      vendorType: 'boat_fisher'
    });
    prisma.permitRule.findMany = async () => ([
      {
        id: 'rule_boat_fisher_primary',
        vendorType: 'boat_fisher',
        ruleKey: 'fishing_primary',
        requiredPermitTypes: ['fishing_permit', 'cooperative_membership'],
        matchMode: 'any',
        enabled: true
      }
    ]);
    // Only a pending fishing_permit -> must block publication
    prisma.vendorPermit.findMany = async () => ([
      {
        permitId: 'perm_1',
        vendorId: 'vnd_fisher_1',
        permitType: 'fishing_permit',
        status: 'pending',
        expiresAt: null
      }
    ]);

    let updateCalled = false;
    prisma.service.update = async () => {
      updateCalled = true;
      return {};
    };

    const req = { params: { id: 'svc_fisher_1' }, user: { id: 'usr_fisher_1', role: 'vendor' } };
    const res = mockRes();

    await serviceController.publishService(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'PERMITS_REQUIRED');
    assert.equal(updateCalled, false);
    assert.ok(res.body.missingPermits.includes('fishing_permit'));
  } finally {
    prisma.service.findUnique = origServiceFind;
    prisma.vendor.findUnique = origVendorFind;
    prisma.permitRule.findMany = origRuleFind;
    prisma.vendorPermit.findMany = origPermitFind;
    prisma.service.update = origServiceUpdate;
  }
});

test('PERMITS: rental_owner rule allows vessel_registration alone when rental_permit is disabled, and blocks when enabled', () => {
  const rulesDisabled = [
    { vendorType: 'rental_owner', ruleKey: 'vessel', requiredPermitTypes: ['vessel_registration'], matchMode: 'all', enabled: true },
    { vendorType: 'rental_owner', ruleKey: 'rental', requiredPermitTypes: ['rental_permit'], matchMode: 'all', enabled: false }
  ];
  const permits = [
    { permitId: 'p1', permitType: 'vessel_registration', status: 'approved', expiresAt: null }
  ];

  const whenDisabled = evaluateVendorPermits({ vendorType: 'rental_owner', permits, rules: rulesDisabled });
  assert.equal(whenDisabled.allowed, true);

  const rulesEnabled = rulesDisabled.map((r) => (r.ruleKey === 'rental' ? { ...r, enabled: true } : r));
  const whenEnabled = evaluateVendorPermits({ vendorType: 'rental_owner', permits, rules: rulesEnabled });
  assert.equal(whenEnabled.allowed, false);
  assert.deepEqual(whenEnabled.missingPermits, ['rental_permit']);
});

test('EXPIRY JOB: runPermitExpiryCheck marks expired permits and suspends related published listings', async () => {
  const now = new Date('2026-12-21T10:00:00Z');
  const past = new Date('2026-12-01T00:00:00Z');

  const updatedPermits = [];
  const suspendedVendors = [];
  const auditEntries = [];
  const notifications = [];

  const mockPrisma = {
    vendorPermit: {
      findMany: async ({ where }) => {
        if (where?.expiresAt?.lt) {
          return [{
            permitId: 'perm_exp_1',
            vendorId: 'vnd_exp_1',
            permitType: 'vessel_registration',
            status: 'approved',
            expiresAt: past
          }];
        }
        return [{
          permitId: 'perm_exp_1',
          vendorId: 'vnd_exp_1',
          permitType: 'vessel_registration',
          status: 'expired',
          expiresAt: past
        }];
      },
      update: async ({ where, data }) => {
        updatedPermits.push({ where, data });
        return { permitId: where.permitId, ...data };
      }
    },
    vendor: {
      findUnique: async () => ({
        id: 'vnd_exp_1',
        userId: 'usr_exp_1',
        vendorType: 'rental_owner',
        preferredChannel: 'sms'
      })
    },
    permitRule: {
      findMany: async () => ([
        {
          id: 'r1',
          vendorType: 'rental_owner',
          ruleKey: 'rental_vessel_registration',
          requiredPermitTypes: ['vessel_registration'],
          matchMode: 'all',
          enabled: true
        }
      ])
    },
    service: {
      updateMany: async ({ where, data }) => {
        suspendedVendors.push({ where, data });
        return { count: 2 };
      }
    },
    notification: {
      create: async ({ data }) => {
        notifications.push(data);
        return data;
      }
    },
    auditLog: {
      create: async ({ data }) => {
        auditEntries.push(data);
        return data;
      }
    }
  };

  // Also stub global prisma.auditLog for recordAuditLog
  const origAuditCreate = prisma.auditLog.create;
  prisma.auditLog.create = async ({ data }) => {
    auditEntries.push(data);
    return data;
  };

  try {
    const result = await runPermitExpiryCheck({ prismaClient: mockPrisma, now });
    assert.equal(result.expiredPermitCount, 1);
    assert.equal(result.suspendedVendorCount, 1);
    assert.equal(result.suspendedListingCount, 2);
    assert.equal(updatedPermits[0].data.status, 'expired');
    assert.equal(suspendedVendors[0].where.vendorId, 'vnd_exp_1');
    assert.equal(suspendedVendors[0].data.status, 'suspended');
    assert.equal(suspendedVendors[0].data.availability, false);
    assert.equal(notifications.length, 1);
    assert.ok(auditEntries.length >= 2);
  } finally {
    prisma.auditLog.create = origAuditCreate;
  }
});

test('PAYMENT CHECK CONSTRAINT & MIGRATION: migration defines reversible SQL and enforces booking_id XOR order_id', async () => {
  const upSql = fs.readFileSync(
    path.join(__dirname, '../prisma/migrations/20261221120000_stage1_shared_foundation/migration.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(__dirname, '../prisma/migrations/20261221120000_stage1_shared_foundation/down.sql'),
    'utf8'
  );

  // Verify CHECK constraint on both payments and commission_transactions
  assert.match(upSql, /CONSTRAINT\s+"payments_booking_or_order_chk"\s+CHECK\s*\(\(\("booking"\s+IS\s+NOT\s+NULL\)::int\s*\+\s*\("order_id"\s+IS\s+NOT\s+NULL\)::int\)\s*=\s*1\)/i);
  assert.match(upSql, /CONSTRAINT\s+"commission_transactions_booking_or_order_chk"\s+CHECK\s*\(\(\("booking"\s+IS\s+NOT\s+NULL\)::int\s*\+\s*\("order_id"\s+IS\s+NOT\s+NULL\)::int\)\s*=\s*1\)/i);

  // Verify reversibility in down.sql
  assert.match(downSql, /DROP CONSTRAINT IF EXISTS "payments_booking_or_order_chk"/i);
  assert.match(downSql, /DROP TABLE IF EXISTS "permit_rules"/i);
  assert.match(downSql, /DROP TABLE IF EXISTS "vendor_permit"/i);

  // Verify application-level commission guard rejects both or neither
  await assert.rejects(
    () => commissionService.calculateAndRecordCommission({}),
    /Exactly one of booking or orderId is required/
  );
  await assert.rejects(
    () => commissionService.calculateAndRecordCommission({ booking: { id: 'b1' }, orderId: 'o1' }),
    /Exactly one of booking or orderId is required/
  );
});
