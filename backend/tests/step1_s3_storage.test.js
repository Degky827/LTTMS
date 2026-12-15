const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { loadConfig } = require('../src/config/env');
const {
  createS3StorageDriver,
  setKycStorageOverride,
  resetKycStorageCache
} = require('../src/storage');

function signTestToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char', {
    expiresIn: '15m'
  });
}

test('S3 CONFIG: fails fast at startup when STORAGE_DRIVER=s3 and required vars are missing', () => {
  assert.throws(
    () =>
      loadConfig(
        {
          NODE_ENV: 'test',
          STORAGE_DRIVER: 's3',
          S3_BUCKET: 'only-bucket'
        },
        true
      ),
    /STORAGE_DRIVER=s3 requires the following environment variables/
  );
});

test('S3 DRIVER: put, exists, getStream, delete, and presigned URL expiry with mocked S3 client', async () => {
  const objects = new Map();
  let lastSignedArgs = null;

  const mockS3Client = {
    async send(cmd) {
      const name = cmd.constructor.name;
      if (name === 'PutObjectCommand') {
        assert.equal(cmd.input.ServerSideEncryption, 'AES256');
        objects.set(cmd.input.Key, {
          body: Buffer.from(cmd.input.Body),
          contentType: cmd.input.ContentType
        });
        return {};
      }
      if (name === 'HeadObjectCommand') {
        const entry = objects.get(cmd.input.Key);
        if (!entry) {
          const err = new Error('NotFound');
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return { ContentLength: entry.body.length, ContentType: entry.contentType };
      }
      if (name === 'GetObjectCommand') {
        const entry = objects.get(cmd.input.Key);
        if (!entry) {
          const err = new Error('NoSuchKey');
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return { Body: Readable.from(entry.body) };
      }
      if (name === 'DeleteObjectCommand') {
        objects.delete(cmd.input.Key);
        return {};
      }
      throw new Error(`Unexpected command: ${name}`);
    }
  };

  const mockGetSignedUrl = async (_client, cmd, opts) => {
    lastSignedArgs = { input: cmd.input, expiresIn: opts.expiresIn };
    return `https://s3.mock.local/${cmd.input.Bucket}/${cmd.input.Key}?X-Amz-Expires=${opts.expiresIn}`;
  };

  const s3 = createS3StorageDriver({
    bucket: 'lttms-kyc-private',
    endpoint: 'https://s3.mock.local',
    region: 'us-east-1',
    accessKeyId: 'test-key',
    secretAccessKey: 'test-secret',
    presignTtlSeconds: 90,
    client: mockS3Client,
    getSignedUrlFn: mockGetSignedUrl
  });

  const pdfBytes = Buffer.from('%PDF-1.4\n%MockS3\n');
  const putRes = await s3.put('kyc://abc-123.pdf', pdfBytes, { contentType: 'application/pdf' });
  assert.equal(putRes.objectKey, 'kyc/abc-123.pdf');

  const headRes = await s3.exists('abc-123.pdf');
  assert.equal(headRes.exists, true);
  assert.equal(headRes.size, pdfBytes.length);

  const stream = await s3.getStream('abc-123.pdf');
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  assert.deepEqual(Buffer.concat(chunks), pdfBytes);

  const signedUrl = await s3.getSignedUrl('abc-123.pdf', undefined, {
    contentType: 'application/pdf',
    originalFilename: 'trade-license.pdf'
  });
  assert.equal(lastSignedArgs.expiresIn, 90);
  assert.ok(signedUrl.includes('X-Amz-Expires=90'));

  await s3.delete('abc-123.pdf');
  const afterDelete = await s3.exists('abc-123.pdf');
  assert.equal(afterDelete.exists, false);
});

test('S3 KYC ACCESS MATRIX: owner & admin allowed; other vendor, legacy dpo & tourist get 403; anonymous gets 401', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origDocFindUnique = prisma.vendorDocument.findUnique;
  const origDocDelete = prisma.vendorDocument.delete;

  const objects = new Map([
    ['kyc-doc.pdf', { body: Buffer.from('%PDF-1.4\n%Private\n'), contentType: 'application/pdf' }]
  ]);

  const mockAdapter = {
    driver: 's3',
    async exists(key) {
      const obj = objects.get(key);
      return obj ? { exists: true, size: obj.body.length } : { exists: false, size: 0 };
    },
    async getStream(key) {
      return Readable.from(objects.get(key).body);
    },
    async getSignedUrl(key, ttl) {
      return `https://s3.mock.local/private/kyc/${key}?X-Amz-Expires=${ttl}`;
    },
    async delete(key) {
      objects.delete(key);
      return { deleted: true };
    }
  };
  setKycStorageOverride(mockAdapter);

  const usersById = {
    owner_v: { id: 'owner_v', role: 'vendor', isActive: true, isSuspended: false, isVerified: true },
    other_v: { id: 'other_v', role: 'vendor', isActive: true, isSuspended: false, isVerified: true },
    tourist_u: { id: 'tourist_u', role: 'tourist', isActive: true, isSuspended: false, isVerified: true },
    admin_u: { id: 'admin_u', role: 'admin', isActive: true, isSuspended: false, isVerified: true },
    dpo_u: { id: 'dpo_u', role: 'dpo', isActive: true, isSuspended: false, isVerified: true }
  };

  prisma.user.findUnique = async ({ where }) => usersById[where.id] || null;
  prisma.vendorDocument.findUnique = async () => ({
    id: 'doc_s3_1',
    fileUrl: 'kyc://kyc-doc.pdf',
    originalFilename: 'trade-license.pdf',
    mimeType: 'application/pdf',
    vendor: { id: 'vnd_s3_1', userId: 'owner_v' }
  });
  prisma.vendorDocument.delete = async () => ({ id: 'doc_s3_1' });

  try {
    // Anonymous -> 401
    const anonRes = await request(app).get('/api/v1/vendors/verification/documents/doc_s3_1/download');
    assert.equal(anonRes.statusCode, 401);

    // Tourist -> 403
    const touristRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_s3_1/download')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'tourist_u', role: 'tourist' })}`]);
    assert.equal(touristRes.statusCode, 403);

    // Other vendor -> 403
    const otherRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_s3_1/download')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'other_v', role: 'vendor' })}`]);
    assert.equal(otherRes.statusCode, 403);

    // Admin (?mode=url) -> 200 streamed directly through backend (no presigned URL returned to browser)
    const adminUrlModeRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_s3_1/download?mode=url')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'admin_u', role: 'admin' })}`]);
    assert.equal(adminUrlModeRes.statusCode, 200);
    assert.equal(adminUrlModeRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(adminUrlModeRes.headers['content-type'], 'application/pdf');
    assert.equal(adminUrlModeRes.body?.url, undefined);

    // Legacy dpo -> 403 (only tourist, vendor, admin supported)
    const dpoRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_s3_1/download')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'dpo_u', role: 'dpo' })}`]);
    assert.equal(dpoRes.statusCode, 403);

    // Admin -> 200 stream with security headers
    const adminStreamRes = await request(app)
      .get('/api/v1/vendors/verification/documents/doc_s3_1/download')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'admin_u', role: 'admin' })}`]);
    assert.equal(adminStreamRes.statusCode, 200);
    assert.equal(adminStreamRes.headers['x-content-type-options'], 'nosniff');

    // Owner vendor -> 200 & delete removes object
    const ownerDelRes = await request(app)
      .delete('/api/v1/vendors/verification/documents/doc_s3_1')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${signTestToken({ id: 'owner_v', role: 'vendor' })}`]);
    assert.equal(ownerDelRes.statusCode, 200);
    assert.equal(objects.has('kyc-doc.pdf'), false);
  } finally {
    setKycStorageOverride(null);
    resetKycStorageCache();
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendorDocument.findUnique = origDocFindUnique;
    prisma.vendorDocument.delete = origDocDelete;
  }
});

test('S3/MINIO STORAGE: checkBucketReachable fails fast when bucket is unreachable', async () => {
  const failingClient = {
    async send() {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:9000');
      err.$metadata = { httpStatusCode: 503 };
      throw err;
    }
  };
  const driver = createS3StorageDriver({
    bucket: 'lttms-kyc',
    endpoint: 'http://127.0.0.1:9000',
    region: 'us-east-1',
    accessKeyId: 'app-key',
    secretAccessKey: 'super-secret-value',
    forcePathStyle: true,
    client: failingClient
  });

  await assert.rejects(
    () => driver.checkBucketReachable(),
    (err) => {
      assert.match(err.message, /lttms-kyc.*not reachable/i);
      assert.equal(err.message.includes('super-secret-value'), false);
      return true;
    }
  );
});
