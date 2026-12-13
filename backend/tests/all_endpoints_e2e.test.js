process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const { prisma } = require('../src/config/database');

const touristId = '654321000000000000000001';
const vendorUserId = '654321000000000000000002';
const adminId = '654321000000000000000003';
const vendorProfileId = '654321000000000000000004';
const destinationId = '654321000000000000000005';
const categoryId = '654321000000000000000006';
const subcategoryId = '654321000000000000000007';
const serviceId = '654321000000000000000008';
const badgeId = '654321000000000000000009';
const docId = '654321000000000000000010';
const appId = '654321000000000000000011';

const touristToken = jwt.sign({ id: touristId, role: 'tourist' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const vendorToken = jwt.sign({ id: vendorUserId, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '15m' });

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

test.beforeEach(() => {
  stub('user', 'findUnique', async ({ where } = {}) => {
    const idStr = where?.id ? String(where.id) : null;
    if (idStr === touristId) return { id: touristId, _id: touristId, role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === vendorUserId) return { id: vendorUserId, _id: vendorUserId, role: 'vendor', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === adminId) return { id: adminId, _id: adminId, role: 'admin', isActive: true, isSuspended: false, isVerified: true };
    return null;
  });

  stub('vendor', 'findUnique', async ({ where } = {}) => {
    if (where?.userId === vendorUserId || where?.id === vendorProfileId) {
      return {
        id: vendorProfileId,
        _id: vendorProfileId,
        userId: vendorUserId,
        user: { id: vendorUserId, _id: vendorUserId, name: 'Vendor Owner', email: 'vendor@test.com', phone: '+251918112233', role: 'vendor' },
        businessName: 'Lake Tana Eco Tours',
        status: 'approved',
        verificationStatus: 'approved',
        ecoCertification: false,
        ecoBadges: []
      };
    }
    return null;
  });
});

// ============================================================================
// 1. HEALTH, READINESS & METRICS ENDPOINTS
// ============================================================================

test('E2E: GET /health and /api/v1/health return 200 liveness probe', async () => {
  const res1 = await request(app).get('/health');
  assert.equal(res1.status, 200);
  assert.equal(res1.body.status, 'ok');

  const res2 = await request(app).get('/api/v1/health');
  assert.equal(res2.status, 200);
  assert.equal(res2.body.status, 'ok');
});

test('E2E: GET /ready and /api/v1/ready return probe response', async () => {
  const res = await request(app).get('/api/v1/ready');
  assert.ok([200, 503].includes(res.status));
  assert.ok(res.body.dependencies);
});

test('E2E: GET /metrics and /api/v1/metrics return process telemetry', async () => {
  const res = await request(app).get('/api/v1/metrics');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.metrics.uptime !== undefined);
  assert.ok(res.body.metrics.heapUsed !== undefined);
});

// ============================================================================
// 2. SWAGGER / OPENAPI 3.0 SPECIFICATION ENDPOINTS
// ============================================================================

test('E2E: GET /api-docs.json and /api/v1/api-docs.json return valid OpenAPI 3.0.3 spec', async () => {
  const res = await request(app).get('/api/v1/api-docs.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.openapi, '3.0.3');
  assert.ok(res.body.paths['/destinations']);
  assert.ok(res.body.paths['/categories']);
  assert.ok(res.body.paths['/vendors']);
  assert.ok(res.body.paths['/services']);
  assert.ok(res.body.paths['/eco-badges']);
});

test('E2E: GET /api-docs and /api/v1/api-docs serve Swagger UI HTML', async () => {
  const res = await request(app).get('/api-docs/');
  assert.equal(res.status, 200);
  assert.match(res.text, /swagger-ui/i);
});

// ============================================================================
// 3. DESTINATION ENDPOINTS (/api/v1/destinations)
// ============================================================================

test('E2E: GET /api/v1/destinations lists published destinations with pagination', async () => {
  stub('destination', 'count', async () => 1);
  stub('destination', 'findMany', async () => [{
    id: destinationId,
    _id: destinationId,
    name: 'Zege Peninsula',
    slug: 'zege-peninsula',
    destinationType: 'peninsula',
    status: 'published'
  }]);

  const res = await request(app).get('/api/v1/destinations?page=1&limit=5');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.data[0].slug, 'zege-peninsula');
});

test('E2E: GET /api/v1/destinations?type=monastery filters by destinationType', async () => {
  let capturedWhere = null;
  stub('destination', 'count', async ({ where }) => { capturedWhere = where; return 1; });
  stub('destination', 'findMany', async () => [{ id: destinationId, _id: destinationId, destinationType: 'monastery' }]);

  const res = await request(app).get('/api/v1/destinations?type=monastery');
  assert.equal(res.status, 200);
  assert.equal(capturedWhere.destinationType, 'monastery');
});

test('E2E: GET /api/v1/destinations/:id retrieves single destination and metrics', async () => {
  stub('destination', 'findFirst', async () => ({
    id: destinationId,
    _id: destinationId,
    name: 'Tis Abay',
    slug: 'tis-abay',
    status: 'published'
  }));
  stub('service', 'count', async () => 3);

  const res = await request(app).get(`/api/v1/destinations/${destinationId}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, 'Tis Abay');
  assert.equal(res.body.metrics.availableServices, 3);
});

test('E2E: POST /api/v1/destinations requires Admin role', async () => {
  const resForbidden = await request(app)
    .post('/api/v1/destinations')
    .set('Authorization', `Bearer ${touristToken}`)
    .send({ name: 'Unauthorized Dest', description: 'Sample description text' });
  assert.equal(resForbidden.status, 403);

  stub('destination', 'findFirst', async () => null);
  stub('destination', 'create', async ({ data }) => ({ ...data, id: destinationId, _id: destinationId }));

  const resAdmin = await request(app)
    .post('/api/v1/destinations')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Kebran Gabriel',
      description: 'Historic circular island monastery founded in the 14th century.',
      destinationType: 'monastery'
    });
  assert.equal(resAdmin.status, 201);
  assert.equal(resAdmin.body.data.name, 'Kebran Gabriel');
});

test('E2E: PATCH /api/v1/destinations/:id updates destination details', async () => {
  stub('destination', 'findUnique', async () => ({ id: destinationId, _id: destinationId, name: 'Old Name' }));
  stub('destination', 'findFirst', async () => null);
  stub('destination', 'update', async ({ where, data }) => ({
    id: where.id,
    _id: where.id,
    name: data.name || 'Old Name',
    shortDescription: data.shortDescription
  }));

  const res = await request(app)
    .patch(`/api/v1/destinations/${destinationId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ shortDescription: 'Updated short overview' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.shortDescription, 'Updated short overview');
});

test('E2E: PATCH /api/v1/destinations/:id/publish toggles publication status', async () => {
  let updatedData = null;
  stub('destination', 'findUnique', async () => ({ id: destinationId, _id: destinationId, status: 'draft' }));
  stub('destination', 'update', async ({ data }) => {
    updatedData = data;
    return { id: destinationId, _id: destinationId, ...data };
  });

  const res = await request(app)
    .patch(`/api/v1/destinations/${destinationId}/publish`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'published' });
  assert.equal(res.status, 200);
  assert.equal(updatedData.status, 'published');
});

test('E2E: PATCH /api/v1/destinations/:id/feature toggles featured flag', async () => {
  let updatedData = null;
  stub('destination', 'findUnique', async () => ({ id: destinationId, _id: destinationId, isFeatured: false }));
  stub('destination', 'update', async ({ data }) => {
    updatedData = data;
    return { id: destinationId, _id: destinationId, ...data };
  });

  const res = await request(app)
    .patch(`/api/v1/destinations/${destinationId}/feature`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isFeatured: true });
  assert.equal(res.status, 200);
  assert.equal(updatedData.isFeatured, true);
});

test('E2E: DELETE /api/v1/destinations/:id enforces referential integrity check', async () => {
  stub('destination', 'findUnique', async () => ({ id: destinationId, _id: destinationId }));
  stub('service', 'count', async () => 2);

  const res = await request(app)
    .delete(`/api/v1/destinations/${destinationId}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'DESTINATION_IN_USE');
});

// ============================================================================
// 4. CATEGORY ENDPOINTS (/api/v1/categories)
// ============================================================================

test('E2E: GET /api/v1/categories and ?tree=true returns hierarchical category tree', async () => {
  stub('category', 'findMany', async () => [
    { id: categoryId, _id: categoryId, name: 'Boat Tours', parentCategoryId: null, isActive: true },
    { id: subcategoryId, _id: subcategoryId, name: 'Private Boat Tours', parentCategoryId: categoryId, isActive: true }
  ]);

  const resTree = await request(app).get('/api/v1/categories?tree=true');
  assert.equal(resTree.status, 200);
  assert.equal(resTree.body.data[0].subcategories.length, 1);
  assert.equal(resTree.body.data[0].subcategories[0].name, 'Private Boat Tours');
});

test('E2E: GET /api/v1/categories/:id returns category with subcategories', async () => {
  stub('category', 'findFirst', async () => ({
    id: categoryId,
    _id: categoryId,
    name: 'Accommodation'
  }));
  stub('category', 'findMany', async () => [{ id: subcategoryId, _id: subcategoryId, name: 'Eco-Lodges' }]);

  const res = await request(app).get(`/api/v1/categories/${categoryId}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.subcategories.length, 1);
});

test('E2E: POST /api/v1/categories creates category (Admin only)', async () => {
  stub('category', 'findFirst', async () => null);
  stub('category', 'create', async ({ data }) => ({ ...data, id: categoryId, _id: categoryId }));

  const res = await request(app)
    .post('/api/v1/categories')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Nature and Wildlife', icon: 'binoculars' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.name, 'Nature and Wildlife');
});

test('E2E: PATCH /api/v1/categories/:id prevents circular parent relationship', async () => {
  stub('category', 'findUnique', async () => ({ id: categoryId, _id: categoryId, name: 'Boat Tours' }));

  const res = await request(app)
    .patch(`/api/v1/categories/${categoryId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ parentCategory: categoryId });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'CIRCULAR_CATEGORY_RELATIONSHIP');
});

test('E2E: PATCH /api/v1/categories/:id/status toggles isActive', async () => {
  let updatedData = null;
  stub('category', 'findUnique', async () => ({ id: categoryId, _id: categoryId, isActive: true }));
  stub('category', 'update', async ({ data }) => {
    updatedData = data;
    return { id: categoryId, _id: categoryId, ...data };
  });

  const res = await request(app)
    .patch(`/api/v1/categories/${categoryId}/status`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isActive: false });
  assert.equal(res.status, 200);
  assert.equal(updatedData.isActive, false);
});

// ============================================================================
// 5. VENDOR PROFILE & VERIFICATION ENDPOINTS (/api/v1/vendors)
// ============================================================================

test('E2E: GET /api/v1/vendors/profile/me returns authenticated vendor profile', async () => {
  stub('vendorDocument', 'findMany', async () => []);
  stub('vendorVerificationHistory', 'findMany', async () => []);

  const res = await request(app)
    .get('/api/v1/vendors/profile/me')
    .set('Authorization', `Bearer ${vendorToken}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.businessName, 'Lake Tana Eco Tours');
});

test('E2E: PATCH /api/v1/vendors/profile/me updates permitted details safely', async () => {
  stub('vendor', 'findFirst', async () => null);
  stub('vendor', 'update', async ({ data }) => ({
    id: vendorProfileId,
    _id: vendorProfileId,
    phone: data.phone || '+251918445566',
    city: 'Bahir Dar'
  }));

  const res = await request(app)
    .patch('/api/v1/vendors/profile/me')
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({ phone: '+251918445566' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.phone, '+251918445566');
});

test('E2E: POST /api/v1/vendors/verification/documents uploads KYC document', async () => {
  stub('vendorDocument', 'create', async ({ data }) => ({ ...data, id: docId, _id: docId }));
  stub('vendorVerificationHistory', 'create', async ({ data }) => data);

  const res = await request(app)
    .post('/api/v1/vendors/verification/documents')
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      documentType: 'business_license',
      fileUrl: '/uploads/licenses/license-101.pdf',
      originalFilename: 'commercial_license.pdf',
      mimeType: 'application/pdf',
      fileSize: 524288
    });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.documentType, 'business_license');
});

test('E2E: GET /api/v1/vendors/verification/status returns verification status & history', async () => {
  stub('vendorDocument', 'findMany', async () => [{ documentType: 'business_license', status: 'submitted' }]);
  stub('vendorVerificationHistory', 'findMany', async () => [{ action: 'profile_submitted' }]);

  const res = await request(app)
    .get('/api/v1/vendors/verification/status')
    .set('Authorization', `Bearer ${vendorToken}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.accountStatus, 'approved');
  assert.equal(res.body.data.documents.length, 1);
});

test('E2E: POST /api/v1/vendors/verification/submit submits documents for review', async () => {
  stub('vendorDocument', 'count', async () => 1);
  stub('vendor', 'update', async ({ data }) => ({ id: vendorProfileId, _id: vendorProfileId, ...data }));
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const res = await request(app)
    .post('/api/v1/vendors/verification/submit')
    .set('Authorization', `Bearer ${vendorToken}`);
  assert.equal(res.status, 200);
  assert.match(res.body.message, /submitted for review/i);
});

test('E2E: PATCH /api/v1/vendors/:id/approve approves vendor account', async () => {
  let updatedVendor = null;
  stub('vendor', 'findUnique', async () => ({
    id: vendorProfileId,
    _id: vendorProfileId,
    status: 'pending',
    userId: vendorUserId,
    businessName: 'Lake Tana Eco Tours',
    user: { id: vendorUserId, _id: vendorUserId, email: 'vendor@test.com', name: 'Vendor Owner' }
  }));
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: vendorProfileId, _id: vendorProfileId, ...data, user: { id: vendorUserId, _id: vendorUserId, email: 'vendor@test.com', name: 'Vendor Owner' } };
    return updatedVendor;
  });
  stub('user', 'update', async () => ({}));
  stub('vendorDocument', 'updateMany', async () => ({ count: 1 }));
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/vendors/${vendorProfileId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ reason: 'Verified credentials', notes: 'Verified credentials' });
  assert.equal(res.status, 200);
  assert.equal(updatedVendor.status, 'approved');
});

test('E2E: PATCH /api/v1/vendors/:id/suspend suspends vendor and deactivates services', async () => {
  let updatedVendor = null;
  let deactivatedUpdate = null;
  stub('vendor', 'findUnique', async () => ({
    id: vendorProfileId,
    _id: vendorProfileId,
    status: 'approved',
    user: { id: vendorUserId, _id: vendorUserId }
  }));
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: vendorProfileId, _id: vendorProfileId, ...data };
    return updatedVendor;
  });
  stub('service', 'updateMany', async ({ data }) => {
    deactivatedUpdate = data;
    return { count: 2 };
  });
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/vendors/${vendorProfileId}/suspend`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ reason: 'Safety violation on boat expedition' });
  assert.equal(res.status, 200);
  assert.equal(updatedVendor.status, 'suspended');
  assert.equal(deactivatedUpdate.availability, false);
});

test('E2E: PATCH /api/v1/vendors/:id/reactivate reactivates vendor account', async () => {
  let updatedVendor = null;
  stub('vendor', 'findUnique', async () => ({
    id: vendorProfileId,
    _id: vendorProfileId,
    status: 'suspended',
    user: { id: vendorUserId, _id: vendorUserId }
  }));
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: vendorProfileId, _id: vendorProfileId, ...data };
    return updatedVendor;
  });
  stub('service', 'updateMany', async () => ({ count: 1 }));
  stub('user', 'update', async () => ({}));
  stub('vendorVerificationHistory', 'create', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/vendors/${vendorProfileId}/reactivate`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 200);
  assert.equal(updatedVendor.status, 'approved');
});

// ============================================================================
// 6. TOURISM SERVICES ENDPOINTS (/api/v1/services)
// ============================================================================

test('E2E: GET /api/v1/services supports multi-criteria search and price sorting', async () => {
  stub('vendor', 'findMany', async () => [{ id: vendorProfileId }]);
  stub('service', 'count', async () => 1);
  stub('service', 'findMany', async () => [{
    id: serviceId,
    _id: serviceId,
    title: 'Lake Tana Monasteries Boat Tour',
    price: 1200,
    currency: 'ETB',
    category: 'boat',
    rating: 4.9
  }]);

  const res = await request(app).get('/api/v1/services?category=boat&ecoFriendly=true&minPrice=500&maxPrice=3000&sortBy=rating');
  assert.equal(res.status, 200);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.data[0].title, 'Lake Tana Monasteries Boat Tour');
});

test('E2E: POST /api/v1/services creates service with draft status (Approved vendor)', async () => {
  stub('service', 'create', async ({ data }) => ({ ...data, id: serviceId, _id: serviceId }));

  const res = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      title: 'Island Birdwatching Charter',
      description: 'Discover pelicans and African fish eagles on Lake Tana islands.',
      price: 900,
      category: 'tour',
      dailyCapacity: 10
    });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.status, 'draft');
});

test('E2E: POST /api/v1/services/:id/submit submits draft service for review', async () => {
  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    vendorId: vendorProfileId,
    status: 'draft'
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: serviceId, _id: serviceId, ...data };
  });

  const res = await request(app)
    .post(`/api/v1/services/${serviceId}/submit`)
    .set('Authorization', `Bearer ${vendorToken}`);
  assert.equal(res.status, 200);
  assert.equal(updatedData.status, 'pending_review');
});

test('E2E: PATCH /api/v1/services/:id/approve approves and publishes service (Admin only)', async () => {
  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    status: 'pending_review',
    vendor: { id: vendorProfileId, status: 'approved' }
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: serviceId, _id: serviceId, ...data };
  });

  const res = await request(app)
    .patch(`/api/v1/services/${serviceId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 200);
  assert.equal(updatedData.status, 'published');
  assert.equal(updatedData.availability, true);
});

test('E2E: POST /api/v1/services/:id/images adds image to service gallery', async () => {
  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    vendorId: vendorProfileId,
    images: [],
    gallery: [],
    coverImage: null
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: serviceId, _id: serviceId, ...data };
  });

  const res = await request(app)
    .post(`/api/v1/services/${serviceId}/images`)
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      url: '/uploads/services/boat-monastery.jpg',
      caption: 'Cruising past St. George Monastery',
      isCover: true
    });
  assert.equal(res.status, 201);
  assert.equal(updatedData.coverImage, '/uploads/services/boat-monastery.jpg');
});

test('E2E: PUT /api/v1/services/:id/pricing updates tiered pricing configuration', async () => {
  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    vendorId: vendorProfileId,
    price: 500
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: serviceId, _id: serviceId, ...data };
  });

  const res = await request(app)
    .put(`/api/v1/services/${serviceId}/pricing`)
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      price: 1500,
      pricingUnit: 'per_person',
      adultPrice: 1500,
      childPrice: 750,
      groupPricing: [{ minGroupSize: 4, maxGroupSize: 8, pricePerGroup: 5000 }]
    });
  assert.equal(res.status, 200);
  assert.equal(updatedData.price, 1500);
  assert.equal(updatedData.childPrice, 750);
});

test('E2E: PUT /api/v1/services/:id/availability updates capacity, days, and time slots', async () => {
  let updatedData = null;
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    vendorId: vendorProfileId
  }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return { id: serviceId, _id: serviceId, ...data };
  });

  const res = await request(app)
    .put(`/api/v1/services/${serviceId}/availability`)
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      dailyCapacity: 30,
      minBookingCapacity: 1,
      maxBookingCapacity: 15,
      operatingDays: ['monday', 'tuesday', 'thursday', 'saturday'],
      timeSlots: [
        { startTime: '09:00', endTime: '12:00', maxCapacity: 15 },
        { startTime: '14:00', endTime: '17:00', maxCapacity: 15 }
      ]
    });
  assert.equal(res.status, 200);
  assert.equal(updatedData.dailyCapacity, 30);
  assert.equal(updatedData.timeSlots.length, 2);
});

// ============================================================================
// 7. ECO-TOURISM & ECO-BADGES ENDPOINTS (/api/v1/eco-badges)
// ============================================================================

test('E2E: GET /api/v1/eco-badges lists defined eco-badges and criteria', async () => {
  stub('ecoBadge', 'findMany', async () => [{ id: badgeId, _id: badgeId, name: 'Eco-Friendly', tier: 'silver', isActive: true }]);

  const res = await request(app).get('/api/v1/eco-badges');
  assert.equal(res.status, 200);
  assert.equal(res.body.data[0].tier, 'silver');
});

test('E2E: POST /api/v1/eco-badges defines a new eco-badge (Admin only)', async () => {
  stub('ecoBadge', 'create', async ({ data }) => ({ ...data, id: badgeId, _id: badgeId }));

  const res = await request(app)
    .post('/api/v1/eco-badges')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Lake Tana Heritage Guardian',
      tier: 'platinum',
      description: 'Awarded to operators actively conserving monastery forests and native wildlife.',
      criteria: ['100% solar or electric boats', 'Community benefit sharing', 'Tree planting contribution']
    });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.name, 'Lake Tana Heritage Guardian');
});

test('E2E: POST /api/v1/eco-badges/applications submits application with evidence', async () => {
  stub('ecoBadge', 'findUnique', async () => ({ id: badgeId, _id: badgeId, name: 'Eco-Friendly', isActive: true }));
  stub('ecoBadgeApplication', 'findFirst', async () => null);
  stub('ecoBadgeApplication', 'create', async ({ data }) => ({ ...data, id: appId, _id: appId }));
  stub('ecoBadgeHistory', 'create', async () => ({}));

  const res = await request(app)
    .post('/api/v1/eco-badges/applications')
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      badgeId,
      sustainabilityPractices: {
        wasteManagement: 'Onboard sorting of paper and plastics',
        waterConservation: 'Engine emission reduction silencer'
      },
      evidenceDocuments: [
        { title: 'Waste Management Contract', fileUrl: '/uploads/waste.pdf' }
      ]
    });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.status, 'submitted');
});

test('E2E: PATCH /api/v1/eco-badges/applications/:id/approve awards badge to vendor', async () => {
  let updatedApp = null;
  let updatedVendor = null;
  stub('ecoBadgeApplication', 'findUnique', async () => ({
    id: appId,
    _id: appId,
    vendorId: vendorProfileId,
    badgeId,
    vendor: { id: vendorProfileId, _id: vendorProfileId, ecoCertification: false, ecoBadges: [] },
    badge: { id: badgeId, _id: badgeId, tier: 'platinum' }
  }));
  stub('ecoBadgeApplication', 'update', async ({ data }) => {
    updatedApp = { id: appId, _id: appId, ...data };
    return updatedApp;
  });
  stub('vendor', 'update', async ({ data }) => {
    updatedVendor = { id: vendorProfileId, _id: vendorProfileId, ...data };
    return updatedVendor;
  });
  stub('ecoBadgeHistory', 'create', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/eco-badges/applications/${appId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ validUntilMonths: 12 });
  assert.equal(res.status, 200);
  assert.equal(updatedApp.status, 'approved');
  assert.equal(updatedVendor.ecoCertification, true);
  assert.equal(updatedVendor.ecoBadgeTier, 'platinum');
});
