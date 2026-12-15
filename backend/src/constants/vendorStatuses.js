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

module.exports = {
  VENDOR_STATUS,
  ADMIN_DECISION,
  OUTBOX_STATUS,
  ACTOR_TYPE
};
