const VENDOR_STATUS = Object.freeze({
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  UNDER_REVIEW: 'under_review',
  NEEDS_INFO: 'needs_info',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  SUSPENDED: 'suspended'
});

const ADMIN_DECISION = Object.freeze({
  APPROVE: 'approve',
  NEEDS_INFO: 'needs_info',
  REJECT: 'reject',
  SUSPEND: 'suspend'
});

const OUTBOX_STATUS = Object.freeze({
  PENDING: 'pending',
  PROCESSING: 'processing',
  SENT: 'sent',
  FAILED: 'failed',
  DEAD: 'dead'
});

const ACTOR_TYPE = Object.freeze({
  USER: 'user',
  SYSTEM: 'system'
});

const VENDOR_TYPES = Object.freeze([
  'general',
  'rental_owner',
  'boat_fisher',
  'shore_fisher'
]);

const CUSTOMER_TYPES = Object.freeze([
  'individual',
  'business'
]);

const PERMIT_TYPES = Object.freeze([
  'fishing_permit',
  'trade_licence',
  'vessel_registration',
  'rental_permit',
  'cooperative_membership',
  'skipper_certificate'
]);

const PERMIT_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  EXPIRED: 'expired'
});

module.exports = {
  VENDOR_STATUS,
  ADMIN_DECISION,
  OUTBOX_STATUS,
  ACTOR_TYPE,
  VENDOR_TYPES,
  CUSTOMER_TYPES,
  PERMIT_TYPES,
  PERMIT_STATUS
};
