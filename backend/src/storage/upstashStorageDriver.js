const path = require('path');
const { Readable } = require('stream');
const { Bucket } = require('@upstash/blob');
const { normalizeObjectKey } = require('./s3StorageDriver');

function isNotFoundError(err) {
  return err?.code === 'not_found' || err?.status === 404 || err?.statusCode === 404;
}

/**
 * Create a private KYC storage driver backed by Upstash Blob (`@upstash/blob`).
 */
function createUpstashStorageDriver(options = {}) {
  const token = options.token || process.env.UPSTASH_BLOB_TOKEN;
  const defaultTtlSeconds = Number(options.presignTtlSeconds || process.env.S3_PRESIGN_TTL_SECONDS || 90);
  const bucket = options.bucket || (token ? new Bucket({ token }) : Bucket.fromEnv());

  return {
    driver: 'upstash',

    async put(key, buffer, meta = {}) {
      const objectKey = normalizeObjectKey(key);
      await bucket.put(objectKey, buffer, {
        contentType: meta.contentType || 'application/octet-stream'
      });
      return { key: path.posix.basename(objectKey), objectKey, size: buffer.length };
    },

    async getStream(key) {
      const objectKey = normalizeObjectKey(key);
      try {
        const result = await bucket.get(objectKey);
        if (result?.body && typeof result.body.pipe === 'function') {
          return result.body;
        }
        return Readable.fromWeb(result.body);
      } catch (err) {
        if (isNotFoundError(err)) {
          const notFound = new Error('Object not found in Upstash KYC storage');
          notFound.statusCode = 404;
          notFound.cause = err;
          throw notFound;
        }
        throw err;
      }
    },

    async delete(key) {
      const objectKey = normalizeObjectKey(key);
      await bucket.del(objectKey);
      return { deleted: true, objectKey };
    },

    async exists(key) {
      const objectKey = normalizeObjectKey(key);
      try {
        const info = await bucket.info(objectKey);
        return {
          exists: true,
          size: Number(info.size || 0),
          contentType: info.contentType || null
        };
      } catch (err) {
        if (isNotFoundError(err)) {
          return { exists: false, size: 0 };
        }
        throw err;
      }
    },

    async checkBucketReachable() {
      try {
        await bucket.list({ limit: 1 });
        return { ok: true, driver: 'upstash' };
      } catch (err) {
        const msg = `[Storage Error] Upstash Blob bucket is not reachable: ${err?.message || 'Unknown error'}`;
        const error = new Error(msg);
        error.cause = err;
        throw error;
      }
    },

    async getSignedUrl(key, ttlSeconds = defaultTtlSeconds, meta = {}) {
      const objectKey = normalizeObjectKey(key);
      const safeName = path.basename(meta.originalFilename || path.posix.basename(objectKey)).replace(/"/g, '');
      const clampedTtl = Math.min(Math.max(1, Number(ttlSeconds) || defaultTtlSeconds), 600);
      const { url } = await bucket.signedReadUrl(objectKey, {
        expiresIn: `${clampedTtl}s`,
        downloadAs: safeName
      });
      return url;
    },

    async putPublic(filename, buffer, meta = {}) {
      const clean = path.posix.basename(String(filename || '').replace(/\\/g, '/'));
      const objectKey = `public/${clean}`;
      const blob = await bucket.put(objectKey, buffer, {
        contentType: meta.contentType || 'application/octet-stream',
        cache: 'public, max-age=31536000, immutable'
      });
      return {
        key: clean,
        objectKey,
        url: blob?.url || null,
        size: buffer.length
      };
    },

    async getPublicStream(filename) {
      const clean = path.posix.basename(String(filename || '').replace(/\\/g, '/'));
      const objectKey = `public/${clean}`;
      try {
        const result = await bucket.get(objectKey);
        const stream = result?.body && typeof result.body.pipe === 'function'
          ? result.body
          : Readable.fromWeb(result.body);
        return {
          stream,
          contentType: result?.contentType || 'application/octet-stream'
        };
      } catch (err) {
        if (isNotFoundError(err)) {
          const notFound = new Error('Public file not found in Upstash storage');
          notFound.statusCode = 404;
          notFound.cause = err;
          throw notFound;
        }
        throw err;
      }
    }
  };
}

module.exports = { createUpstashStorageDriver };
