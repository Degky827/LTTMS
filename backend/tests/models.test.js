const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');

const schemaPath = path.join(__dirname, '../prisma/schema.prisma');
const schemaContent = fs.readFileSync(schemaPath, 'utf8');

function getDmmfModel(name) {
  return Prisma.dmmf.datamodel.models.find(m => m.name === name);
}

test('PRISMA SCHEMA: defines all core domain models plus Consent & DeletionRequest for Neon PostgreSQL', () => {
  const expectedModels = [
    'User', 'RefreshToken', 'Vendor', 'VendorDocument', 'VendorVerificationHistory',
    'EcoBadge', 'EcoBadgeApplication', 'EcoBadgeHistory', 'Category', 'Destination',
    'Service', 'ReservationCapacity', 'ReservationHold', 'Booking', 'BookingStatusHistory',
    'Payment', 'PaymentEvent', 'RefundRequest', 'CommissionRule', 'CommissionTransaction',
    'VendorLedger', 'Settlement', 'Review', 'Message', 'Notification', 'SupportTicket', 'AuditLog'
  ];

  const actualModels = Prisma.dmmf.datamodel.models.map(m => m.name);
  for (const name of expectedModels) {
    assert.ok(actualModels.includes(name), `Prisma DMMF must include model ${name}`);
  }
  assert.ok(actualModels.length >= 27, `Expected at least 27 models, got ${actualModels.length}`);
  assert.match(schemaContent, /model\s+Consent\s+\{/);
  assert.match(schemaContent, /model\s+DeletionRequest\s+\{/);
});

test('PRISMA SCHEMA: uses postgresql datasource with pooled url and directUrl', () => {
  assert.match(schemaContent, /provider\s*=\s*"postgresql"/);
  assert.match(schemaContent, /url\s*=\s*env\("DATABASE_URL"\)/);
  assert.match(schemaContent, /directUrl\s*=\s*env\("DATABASE_URL_UNPOOLED"\)/);
});

test('PRISMA SCHEMA: User model has email unique constraint and lockUntil without dangerous TTL expiry', () => {
  const userModel = getDmmfModel('User');
  assert.ok(userModel);
  const emailField = userModel.fields.find(f => f.name === 'email');
  assert.equal(emailField.isUnique, true);
  assert.ok(userModel.fields.find(f => f.name === 'lockUntil'));
  assert.ok(userModel.fields.find(f => f.name === 'isVerified'));
  assert.ok(userModel.fields.find(f => f.name === 'passwordChangedAt'));
});

test('PRISMA SCHEMA: Booking model enforces unique bookingReference and idempotencyKey', () => {
  const bookingModel = getDmmfModel('Booking');
  assert.ok(bookingModel);
  assert.equal(bookingModel.fields.find(f => f.name === 'bookingReference')?.isUnique, true);
  assert.equal(bookingModel.fields.find(f => f.name === 'idempotencyKey')?.isUnique, true);
  assert.equal(bookingModel.fields.find(f => f.name === 'currency')?.default, 'ETB');
});

test('PRISMA SCHEMA: ReservationCapacity enforces composite unique [serviceId, date, timeSlot]', () => {
  const capModel = getDmmfModel('ReservationCapacity');
  assert.ok(capModel);
  const hasUnique = capModel.uniqueFields.some(
    cols => cols.length === 3 && cols.includes('serviceId') && cols.includes('date') && cols.includes('timeSlot')
  );
  assert.ok(hasUnique, 'ReservationCapacity must have composite unique (serviceId, date, timeSlot)');
});

test('PRISMA SCHEMA: Review enforces one review per user per service [userId, serviceId]', () => {
  const reviewModel = getDmmfModel('Review');
  assert.ok(reviewModel);
  const hasUnique = reviewModel.uniqueFields.some(
    cols => cols.length === 2 && cols.includes('userId') && cols.includes('serviceId')
  );
  assert.ok(hasUnique, 'Review must have compound unique (userId, serviceId)');
});

test('PRISMA SCHEMA: Payment enforces unique txRef and receiptNumber', () => {
  const paymentModel = getDmmfModel('Payment');
  assert.ok(paymentModel);
  assert.equal(paymentModel.fields.find(f => f.name === 'txRef')?.isUnique, true);
  assert.equal(paymentModel.fields.find(f => f.name === 'receiptNumber')?.isUnique, true);
  assert.equal(paymentModel.fields.find(f => f.name === 'currency')?.default, 'ETB');
});

test('PRISMA SCHEMA: AuditLog is append-only (no updatedAt column)', () => {
  const auditModel = getDmmfModel('AuditLog');
  assert.ok(auditModel);
  assert.equal(auditModel.fields.find(f => f.name === 'updatedAt'), undefined, 'AuditLog must be immutable (no updatedAt)');
});
