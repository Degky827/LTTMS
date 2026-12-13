process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { generateTestId } = require('./setup/test-helpers');

const destinationController = require('../src/controllers/destinationController');
const categoryController = require('../src/controllers/categoryController');
const vendorController = require('../src/controllers/vendorController');
const serviceController = require('../src/controllers/serviceController');
const ecoBadgeController = require('../src/controllers/ecoBadgeController');

const originals = new Map();
function stub(delegateName, methodName, fn) {
  const delegate = prisma[delegateName];
  const key = `${delegateName}.${methodName}`;
  if (!originals.has(key)) {
    originals.set(key, delegate[methodName]);
  }
  delegate[methodName] = fn;
}

test.afterEach(() => {
  for (const [key, orig] of originals.entries()) {
    const [delegateName, methodName] = key.split('.');
    prisma[delegateName][methodName] = orig;
  }
  originals.clear();
});

const createMockRes = () => ({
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
});

// ============================================================================
// SECTION 1: DESTINATION MANAGEMENT
// ============================================================================

test('DESTINATION: 1. Create destination sets default status, slug, and metadata', async () => {
  stub('destination', 'findFirst', async () => null);
  let capturedData = null;
  stub('destination', 'create', async ({ data }) => {
    capturedData = data;
    return { id: generateTestId(), _id: generateTestId(), isFeatured: false, ...data };
  });

  const req = {
    body: {
      name: 'Ura Kidane Mehret',
      description: '14th-century circular monastery renowned for vibrant historical frescoes.',
      destinationType: 'monastery',
      status: 'published'
    },
    user: { id: generateTestId(), role: 'admin' }
  };
  const res = createMockRes();
  await destinationController.createDestination(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(capturedData.destinationType, 'monastery');
  assert.equal(capturedData.slug, 'ura-kidane-mehret');
  assert.equal(res.body.data.isFeatured, false);
});

test('DESTINATION: 2. Create destination handles duplicate slug/name rejection', async () => {
  stub('destination', 'findFirst', async () => ({ id: generateTestId(), name: 'Ura Kidane Mehret' }));

  const req = {
    body: {
      name: 'Ura Kidane Mehret',
      description: 'Duplicate entry',
      destinationType: 'monastery'
    },
    user: { id: generateTestId(), role: 'admin' }
  };
  const res = createMockRes();
  await destinationController.createDestination(req, res);

  assert.equal(res.statusCode, 400);
});

test('DESTINATION: 3. Public getDestinations only queries published items for anonymous tourists', async () => {
  let capturedWhere = null;
  stub('destination', 'count', async ({ where }) => {
    capturedWhere = where;
    return 1;
  });
  stub('destination', 'findMany', async () => [{ id: generateTestId(), name: 'Lake Tana', status: 'published' }]);

  const req = { query: {}, user: null };
  const res = createMockRes();
  await destinationController.getDestinations(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedWhere.status, 'published', 'Anonymous tourist query MUST be constrained to status: published');
});

test('DESTINATION: 4. Admin getDestinations allows querying draft/archived destinations', async () => {
  let capturedWhere = null;
  stub('destination', 'count', async ({ where }) => {
    capturedWhere = where;
    return 1;
  });
  stub('destination', 'findMany', async () => [{ id: generateTestId(), name: 'Draft Destination', status: 'draft' }]);

  const req = { query: { status: 'draft' }, user: { role: 'admin', id: '654321000000000000000002' } };
  const res = createMockRes();
  await destinationController.getDestinations(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedWhere.status, 'draft', 'Admin query should respect requested status filter');
});

test('DESTINATION: 5. Safe deletion check blocks deleting destination referenced by active services', async () => {
  const dummyDestId = generateTestId();
  stub('destination', 'findUnique', async () => ({ id: dummyDestId, _id: dummyDestId, name: 'Tis Abay' }));
  stub('service', 'count', async () => 3);

  const req = {
    params: { id: dummyDestId },
    user: { id: '654321000000000000000002', role: 'admin' }
  };
  const res = createMockRes();
  await destinationController.deleteDestination(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'DESTINATION_IN_USE');
});

// ============================================================================
// SECTION 2: CATEGORY & SUBCATEGORY MANAGEMENT
// ============================================================================

test('CATEGORY: 1. Create category persists slug, parentCategoryId, and defaults', async () => {
  const parentId = generateTestId();
  stub('category', 'findFirst', async () => null);
  stub('category', 'findUnique', async () => ({ id: parentId, name: 'Boat Tours' }));
  let capturedData = null;
  stub('category', 'create', async ({ data }) => {
    capturedData = data;
    return { id: generateTestId(), isActive: true, ...data };
  });

  const req = {
    body: {
      name: 'Private Boat Tours',
      description: 'Private charter boats for island monastery exploration',
      parentCategory: parentId,
      displayOrder: 1
    },
    user: { id: generateTestId(), role: 'admin' }
  };
  const res = createMockRes();
  await categoryController.createCategory(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(capturedData.parentCategoryId, parentId);
  assert.equal(res.body.data.isActive, true);
});

test('CATEGORY: 2. Circular reference prevention blocks category being its own parent', async () => {
  const catId = generateTestId();
  stub('category', 'findUnique', async () => ({ id: catId, name: 'Self Cat' }));

  const req = {
    params: { id: catId },
    body: { parentCategory: catId },
    user: { id: '654321000000000000000002', role: 'admin' }
  };
  const res = createMockRes();
  await categoryController.updateCategory(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'CIRCULAR_CATEGORY_RELATIONSHIP');
});

test('CATEGORY: 3. Circular reference prevention blocks indirect circular loops (A -> B -> A)', async () => {
  const catAId = generateTestId();
  const catBId = generateTestId();

  stub('category', 'findUnique', async ({ where } = {}) => {
    if (where?.id === catAId) return { id: catAId, name: 'Category A', parentCategoryId: null };
    if (where?.id === catBId) return { id: catBId, name: 'Category B', parentCategoryId: catAId };
    return null;
  });

  const req = {
    params: { id: catAId },
    body: { parentCategory: catBId },
    user: { id: '654321000000000000000002', role: 'admin' }
  };
  const res = createMockRes();
  await categoryController.updateCategory(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'CIRCULAR_CATEGORY_RELATIONSHIP');
});

test('CATEGORY: 4. Deletion blocked if category has existing subcategories', async () => {
  const catId = generateTestId();
  stub('category', 'findUnique', async () => ({ id: catId, name: 'Parent Category' }));
  stub('category', 'count', async () => 2);

  const req = {
    params: { id: catId },
    user: { id: '654321000000000000000002', role: 'admin' }
  };
  const res = createMockRes();
  await categoryController.deleteCategory(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'CATEGORY_HAS_CHILDREN');
});

test('CATEGORY: 5. Deletion blocked if category is referenced by active services', async () => {
  const catId = generateTestId();
  stub('category', 'findUnique', async () => ({ id: catId, name: 'Boat Tours', slug: 'boat-tours' }));
  stub('category', 'count', async () => 0);
  stub('service', 'count', async () => 5);

  const req = {
    params: { id: catId },
    user: { id: '654321000000000000000002', role: 'admin' }
  };
  const res = createMockRes();
  await categoryController.deleteCategory(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'CATEGORY_IN_USE');
});

// ============================================================================
// SECTION 3: VENDOR PROFILE & VERIFICATION WORKFLOW
// ============================================================================

test('VENDOR: 1. Registration initializes pending status and draft verification', async () => {
  const dummyUserId = generateTestId();
  stub('vendor', 'findUnique', async () => null);
  let capturedData = null;
  stub('vendor', 'create', async ({ data }) => {
    capturedData = data;
    return { ...data, id: generateTestId() };
  });
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const req = {
    user: { id: dummyUserId },
    body: {
      businessName: 'Tana Sunset Charters',
      businessType: 'boat_operator',
      location: 'Bahir Dar Pier 2',
      phone: '+251918112233',
      status: 'approved',
      verificationStatus: 'approved',
      ecoCertification: true
    }
  };
  const res = createMockRes();
  await vendorController.registerVendor(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(capturedData.status, 'pending', 'Public registration MUST force status: pending');
  assert.equal(capturedData.verificationStatus, 'draft', 'Public registration MUST force verificationStatus: draft');
  assert.equal(capturedData.ecoCertification, undefined, 'Client-supplied ecoCertification must be deleted');
});

test('VENDOR: 2. Profile updates prevent mass-assignment privilege escalation', async () => {
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();

  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, userId: dummyUserId }));
  stub('vendor', 'findFirst', async () => null);
  let capturedUpdate = null;
  stub('vendor', 'update', async ({ data }) => {
    capturedUpdate = data;
    return { id: dummyVendorId, ...data };
  });

  const req = {
    user: { id: dummyUserId },
    body: {
      description: 'Updated description',
      phone: '+251918999999',
      status: 'approved',
      verificationStatus: 'approved',
      adminNotes: 'Self approved',
      ecoCertification: true
    }
  };
  const res = createMockRes();
  await vendorController.updateMyVendorProfile(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedUpdate.status, undefined, 'Vendor cannot alter status via profile update');
  assert.equal(capturedUpdate.verificationStatus, undefined, 'Vendor cannot alter verificationStatus via profile update');
  assert.equal(capturedUpdate.adminNotes, undefined, 'Vendor cannot alter adminNotes via profile update');
  assert.equal(capturedUpdate.ecoCertification, undefined, 'Vendor cannot self-award ecoCertification');
});

test('VENDOR: 3. KYC document submission records in VendorDocument and history', async () => {
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();

  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, verificationStatus: 'draft' }));
  let docPayload = null;
  stub('vendorDocument', 'create', async ({ data }) => {
    docPayload = data;
    return { ...data, id: generateTestId() };
  });
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const req = {
    user: { id: dummyUserId },
    body: {
      documentType: 'business_license',
      fileUrl: '/uploads/licenses/license-123.pdf',
      originalFilename: 'trade_license_2026.pdf',
      mimeType: 'application/pdf',
      fileSize: 1048576
    }
  };
  const res = createMockRes();
  await vendorController.uploadVerificationDocument(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(docPayload.documentType, 'business_license');
  assert.equal(docPayload.status, 'submitted');
  assert.equal(docPayload.vendorId, dummyVendorId);
});

test('VENDOR: 4. Verification submit requires at least one uploaded document', async () => {
  const dummyUserId = generateTestId();
  stub('vendor', 'findUnique', async () => ({ id: generateTestId() }));
  stub('vendorDocument', 'count', async () => 0);

  const req = { user: { id: dummyUserId } };
  const res = createMockRes();
  await vendorController.submitVerification(req, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /upload at least one verification document/i);
});

test('VENDOR: 5. Admin approve promotes user role to vendor and updates statuses', async () => {
  const dummyAdminId = generateTestId();
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();

  let updatedVendor = null;
  stub('vendor', 'findUnique', async () => ({
    id: dummyVendorId,
    userId: dummyUserId,
    user: { id: dummyUserId, email: 'vendor@test.com', name: 'Vendor Owner' },
    businessName: 'Tana Eco Boat',
    status: 'pending'
  }));
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: dummyVendorId, ...data, user: { id: dummyUserId, email: 'vendor@test.com', name: 'Vendor Owner' } };
    return updatedVendor;
  });

  let promotedUserRole = null;
  stub('user', 'update', async ({ data }) => { promotedUserRole = data.role; return { id: dummyUserId, ...data }; });
  stub('vendorDocument', 'updateMany', async () => ({ count: 1 }));
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const req = {
    params: { id: dummyVendorId },
    user: { id: dummyAdminId, role: 'admin' },
    body: { reason: 'Verified license with trade bureau', notes: 'Verified license with trade bureau' }
  };
  const res = createMockRes();
  await vendorController.approveVendor(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedVendor.status, 'approved');
  assert.equal(updatedVendor.verificationStatus, 'approved');
  assert.equal(promotedUserRole, 'vendor', 'User role must be upgraded to vendor on approval');
});

test('VENDOR: 6. Admin suspend deactivates all services belonging to the vendor', async () => {
  const dummyAdminId = generateTestId();
  const dummyVendorId = generateTestId();

  let updatedVendor = null;
  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, status: 'approved', user: null }));
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: dummyVendorId, ...data };
    return updatedVendor;
  });

  let serviceWhere = null;
  let serviceUpdate = null;
  stub('service', 'updateMany', async ({ where, data }) => {
    serviceWhere = where;
    serviceUpdate = data;
    return { count: 2 };
  });
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const req = {
    params: { id: dummyVendorId },
    user: { id: dummyAdminId, role: 'admin' },
    body: { reason: 'Violated safety standards on Lake Tana' }
  };
  const res = createMockRes();
  await vendorController.suspendVendor(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedVendor.status, 'suspended');
  assert.equal(serviceWhere.vendorId, dummyVendorId);
  assert.equal(serviceUpdate.availability, false, 'Suspension must set all vendor service availability to false');
});

// ============================================================================
// SECTION 4: TOURISM SERVICE MANAGEMENT & MARKETPLACE SEARCH
// ============================================================================

test('SERVICE: 1. Unapproved vendor cannot create services', async () => {
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();

  stub('vendor', 'findUnique', async () => ({
    id: dummyVendorId,
    userId: dummyUserId,
    status: 'pending'
  }));

  const req = {
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      title: 'Island Tour',
      price: 500,
      category: 'tour',
      description: 'Scenic island tour'
    }
  };
  const res = createMockRes();
  await serviceController.createService(req, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'VENDOR_NOT_APPROVED');
});

test('SERVICE: 2. Approved vendor creates service with initial draft status', async () => {
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();

  stub('vendor', 'findUnique', async () => ({
    id: dummyVendorId,
    userId: dummyUserId,
    status: 'approved'
  }));

  let capturedService = null;
  stub('service', 'create', async ({ data }) => {
    capturedService = data;
    return { ...data, id: generateTestId() };
  });

  const req = {
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      title: 'Zege Monastery Half-Day Tour',
      price: 850,
      currency: 'ETB',
      category: 'monastery',
      description: 'Historical tour of 14th century churches with certified guide.',
      dailyCapacity: 15
    }
  };
  const res = createMockRes();
  await serviceController.createService(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(capturedService.status, 'draft', 'Vendor service creation should start as draft');
  assert.ok(capturedService.slug.startsWith('zege-monastery-half-day-tour'));
});

test('SERVICE: 3. Public marketplace query hides services from unapproved or suspended vendors', async () => {
  const approvedVendor1 = generateTestId();
  const approvedVendor2 = generateTestId();

  stub('vendor', 'findMany', async () => [{ id: approvedVendor1 }, { id: approvedVendor2 }]);
  let capturedWhere = null;
  stub('service', 'count', async ({ where }) => { capturedWhere = where; return 2; });
  stub('service', 'findMany', async () => [{ id: generateTestId(), title: 'Approved Tour' }]);

  const req = { query: {}, user: null };
  const res = createMockRes();
  await serviceController.getServices(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedWhere.status, 'published');
  assert.ok(capturedWhere.vendorId.in.includes(approvedVendor1));
  assert.ok(capturedWhere.vendorId.in.includes(approvedVendor2));
});

test('SERVICE: 4. Admin approval sets status to published and clears moderation feedback', async () => {
  const dummyAdminId = generateTestId();
  const dummyServiceId = generateTestId();

  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: dummyServiceId,
    status: 'pending_review',
    vendor: { status: 'approved' },
    moderationFeedback: 'Previously rejected for low resolution images'
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: dummyServiceId, ...data };
  });

  const req = {
    params: { id: dummyServiceId },
    user: { id: dummyAdminId, role: 'admin' }
  };
  const res = createMockRes();
  await serviceController.approveService(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedData.status, 'published');
  assert.equal(updatedData.availability, true);
  assert.equal(updatedData.moderationFeedback, null);
});

// ============================================================================
// SECTION 5: SERVICE MEDIA, PRICING & AVAILABILITY
// ============================================================================

test('MEDIA: 1. Add image to gallery updates coverImage when isCover is true', async () => {
  const dummyVendorId = generateTestId();
  const dummyUserId = generateTestId();
  const dummyServiceId = generateTestId();

  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: dummyServiceId,
    vendorId: dummyVendorId,
    coverImage: null,
    images: [],
    gallery: []
  }));
  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, userId: dummyUserId }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: dummyServiceId, ...data };
  });

  const req = {
    params: { id: dummyServiceId },
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      url: '/uploads/services/boat-expedition-cover.jpg',
      caption: 'Main boat vessel on Lake Tana',
      isCover: true,
      displayOrder: 0
    }
  };
  const res = createMockRes();
  await serviceController.addServiceImage(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(updatedData.coverImage, '/uploads/services/boat-expedition-cover.jpg');
  assert.equal(updatedData.gallery.length, 1);
  assert.equal(updatedData.gallery[0].isCover, true);
});

test('PRICING: 2. Service pricing update configures adult, child, and group pricing', async () => {
  const dummyVendorId = generateTestId();
  const dummyUserId = generateTestId();
  const dummyServiceId = generateTestId();

  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: dummyServiceId,
    vendorId: dummyVendorId,
    price: 500
  }));
  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, userId: dummyUserId }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: dummyServiceId, ...data };
  });

  const req = {
    params: { id: dummyServiceId },
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      price: 1000,
      pricingUnit: 'per_person',
      adultPrice: 1000,
      childPrice: 500,
      groupPricing: [{ minGroupSize: 5, maxGroupSize: 10, pricePerGroup: 4000 }],
      extraCharges: [{ name: 'Monastery Entrance Fee', amount: 200 }]
    }
  };
  const res = createMockRes();
  await serviceController.updateServicePricing(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedData.price, 1000);
  assert.equal(updatedData.childPrice, 500);
  assert.equal(updatedData.groupPricing.length, 1);
  assert.equal(updatedData.extraCharges.length, 1);
});

test('AVAILABILITY: 3. Service availability configuration sets capacity, days, and time slots', async () => {
  const dummyVendorId = generateTestId();
  const dummyUserId = generateTestId();
  const dummyServiceId = generateTestId();

  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: dummyServiceId,
    vendorId: dummyVendorId
  }));
  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, userId: dummyUserId }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: dummyServiceId, ...data };
  });

  const req = {
    params: { id: dummyServiceId },
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      dailyCapacity: 25,
      minBookingCapacity: 2,
      maxBookingCapacity: 12,
      operatingDays: ['monday', 'wednesday', 'friday', 'saturday'],
      timeSlots: [
        { startTime: '08:30', endTime: '12:30', maxCapacity: 12 },
        { startTime: '13:30', endTime: '17:30', maxCapacity: 12 }
      ]
    }
  };
  const res = createMockRes();
  await serviceController.updateServiceAvailability(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedData.dailyCapacity, 25);
  assert.equal(updatedData.minBookingCapacity, 2);
  assert.equal(updatedData.operatingDays.length, 4);
  assert.equal(updatedData.timeSlots.length, 2);
});

// ============================================================================
// SECTION 6: ECO-TOURISM & ECO-BADGES
// ============================================================================

test('ECO-BADGE: 1. Create eco-badge persists badge tiers, slug, and criteria', async () => {
  let capturedData = null;
  stub('ecoBadge', 'create', async ({ data }) => {
    capturedData = data;
    return { id: generateTestId(), isActive: true, ...data };
  });

  const req = {
    body: {
      name: 'Sustainable Tourism Partner',
      tier: 'gold',
      description: 'Awarded to operators maintaining 100% renewable energy and community profit-sharing.',
      criteria: [
        'Solar-powered or electric propulsion vessels',
        'At least 75% local guide employment',
        'Zero single-use plastics on tour'
      ]
    },
    user: { id: generateTestId(), role: 'admin' }
  };
  const res = createMockRes();
  await ecoBadgeController.createEcoBadge(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(capturedData.tier, 'gold');
  assert.equal(res.body.data.isActive, true);
});

test('ECO-BADGE: 2. Vendor applyForEcoBadge requires evidence documents and records history', async () => {
  const dummyUserId = generateTestId();
  const dummyVendorId = generateTestId();
  const dummyBadgeId = generateTestId();

  stub('vendor', 'findUnique', async () => ({ id: dummyVendorId, userId: dummyUserId }));
  stub('ecoBadge', 'findUnique', async () => ({ id: dummyBadgeId, name: 'Eco-Friendly', isActive: true }));
  stub('ecoBadgeApplication', 'findFirst', async () => null);

  let appPayload = null;
  stub('ecoBadgeApplication', 'create', async ({ data }) => {
    appPayload = data;
    return { ...data, id: generateTestId() };
  });
  stub('ecoBadgeHistory', 'create', async () => ({}));

  const req = {
    user: { id: dummyUserId, role: 'vendor' },
    body: {
      badgeId: dummyBadgeId,
      sustainabilityPractices: {
        wasteManagement: 'All trash collected and sorted at marine dock recycling center',
        waterConservation: 'Greywater filtration installed on passenger boats'
      },
      evidenceDocuments: [
        { title: 'Waste Management Contract', fileUrl: '/uploads/docs/waste-contract.pdf' }
      ]
    }
  };
  const res = createMockRes();
  await ecoBadgeController.applyForEcoBadge(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(appPayload.status, 'submitted');
  assert.equal(appPayload.evidenceDocuments.length, 1);
});

test('ECO-BADGE: 3. Admin approval awards badge to vendor and sets ecoBadgeTier', async () => {
  const dummyAdminId = generateTestId();
  const dummyVendorId = generateTestId();
  const dummyBadgeId = generateTestId();
  const dummyAppId = generateTestId();

  let updatedApp = null;
  stub('ecoBadgeApplication', 'findUnique', async () => ({
    id: dummyAppId,
    vendorId: dummyVendorId,
    badgeId: dummyBadgeId,
    vendor: { id: dummyVendorId, ecoCertification: false, ecoBadgeTier: 'none', ecoBadges: [] },
    badge: { id: dummyBadgeId, tier: 'gold' },
    status: 'submitted'
  }));
  stub('ecoBadgeApplication', 'update', async ({ data }) => {
    updatedApp = { id: dummyAppId, ...data };
    return updatedApp;
  });

  let updatedVendor = null;
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: dummyVendorId, ...data };
    return updatedVendor;
  });
  stub('ecoBadgeHistory', 'create', async () => ({}));

  const req = {
    params: { id: dummyAppId },
    user: { id: dummyAdminId, role: 'admin' },
    body: { validUntilMonths: 12, notes: 'Solar boat audit verified on site' }
  };
  const res = createMockRes();
  await ecoBadgeController.approveBadgeApplication(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updatedApp.status, 'approved');
  assert.ok(updatedApp.validUntil instanceof Date);
  assert.equal(updatedVendor.ecoCertification, true);
  assert.equal(updatedVendor.ecoBadgeTier, 'gold');
  assert.ok(updatedVendor.ecoBadges.includes(dummyBadgeId));
});

// ============================================================================
// SECTION 7: END-TO-END HTTP INTEGRATION & SWAGGER VERIFICATION
// ============================================================================

test('HTTP: GET /api/v1/destinations returns 200 with structured pagination', async () => {
  stub('destination', 'count', async () => 1);
  stub('destination', 'findMany', async () => [{ id: '654321000000000000000001', _id: '654321000000000000000001', name: 'Lake Tana', status: 'published' }]);

  const res = await request(app).get('/api/v1/destinations');

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(Array.isArray(res.body.data));
  assert.ok(res.body.pagination);
});

test('HTTP: GET /api/v1/categories returns 200 with category list', async () => {
  stub('category', 'findMany', async () => [{ id: '654321000000000000000002', _id: '654321000000000000000002', name: 'Boat Tours', isActive: true }]);

  const res = await request(app).get('/api/v1/categories');

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(Array.isArray(res.body.data));
});

test('HTTP: GET /api/v1/eco-badges returns 200 with eco-badge list', async () => {
  stub('ecoBadge', 'findMany', async () => [{ id: '654321000000000000000003', _id: '654321000000000000000003', name: 'Eco-Aware', tier: 'bronze', isActive: true }]);

  const res = await request(app).get('/api/v1/eco-badges');

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(Array.isArray(res.body.data));
});

test('HTTP: GET /api/v1/services returns 200 with paginated marketplace search', async () => {
  stub('vendor', 'findMany', async () => [{ id: '654321000000000000000004' }]);
  stub('service', 'count', async () => 1);
  stub('service', 'findMany', async () => [{ id: '654321000000000000000005', _id: '654321000000000000000005', title: 'Sunset Boat Tour', price: 500 }]);

  const res = await request(app).get('/api/v1/services?limit=4');

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(Array.isArray(res.body.data));
  assert.ok(res.body.pagination);
});

test('SWAGGER: OpenAPI 3.0 spec includes new destination, category, vendor, service, and eco-badge paths', async () => {
  const res = await request(app).get('/api-docs.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.openapi, '3.0.3');
  const paths = Object.keys(res.body.paths);

  assert.ok(paths.some(p => p.includes('/destinations')), 'OpenAPI spec must document /destinations');
  assert.ok(paths.some(p => p.includes('/categories')), 'OpenAPI spec must document /categories');
  assert.ok(paths.some(p => p.includes('/vendors')), 'OpenAPI spec must document /vendors');
  assert.ok(paths.some(p => p.includes('/services')), 'OpenAPI spec must document /services');
  assert.ok(paths.some(p => p.includes('/eco-badges')), 'OpenAPI spec must document /eco-badges');
});
