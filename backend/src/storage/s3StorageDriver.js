const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl: awsGetSignedUrl } = require('@aws-sdk/s3-request-presigner');

function normalizeObjectKey(key) {
  const clean = path.posix.basename(String(key || '').replace(/^kyc:\/\//, '').replace(/\\/g, '/'));
  if (!clean || clean === '.' || clean === '..') {
    throw new Error('Invalid storage key');
  }
  return `kyc/${clean}`;
}

function createS3StorageDriver(options = {}) {
  const bucket = options.bucket || process.env.S3_BUCKET;
  const endpoint = options.endpoint || process.env.S3_ENDPOINT;
  const region = options.region || process.env.S3_REGION || 'us-east-1';
  const accessKeyId = options.accessKeyId || process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = options.secretAccessKey || process.env.S3_SECRET_ACCESS_KEY;
  const defaultTtlSeconds = Number(options.presignTtlSeconds || process.env.S3_PRESIGN_TTL_SECONDS || 90);
  const sseAlgorithm = options.sse !== undefined ? options.sse : (process.env.S3_SSE || 'AES256');
  const forcePathStyle =
    options.forcePathStyle !== undefined
      ? options.forcePathStyle
      : String(process.env.S3_FORCE_PATH_STYLE || 'true') !== 'false';

  const client =
    options.client ||
    new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials: {
        accessKeyId,
        secretAccessKey
      }
    });

  const signUrlFn = options.getSignedUrlFn || awsGetSignedUrl;

  return {
    driver: 's3',
    bucket,

    async put(key, buffer, meta = {}) {
      const objectKey = normalizeObjectKey(key);
      const params = {
        Bucket: bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: meta.contentType || 'application/octet-stream',
        ...(sseAlgorithm ? { ServerSideEncryption: sseAlgorithm } : {})
      };

      try {
        await client.send(new PutObjectCommand(params));
      } catch (err) {
        // Fallback if a local S3-compatible provider (e.g. unconfigured MinIO) rejects SSE header
        if (sseAlgorithm && /ServerSideEncryption|SSE|encryption/i.test(String(err?.message || ''))) {
          const { ServerSideEncryption: _omit, ...fallbackParams } = params;
          await client.send(new PutObjectCommand(fallbackParams));
        } else {
          throw err;
        }
      }

      return { key: path.posix.basename(objectKey), objectKey, size: buffer.length };
    },

    async getStream(key) {
      const objectKey = normalizeObjectKey(key);
      const result = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey
        })
      );
      return result.Body;
    },

    async delete(key) {
      const objectKey = normalizeObjectKey(key);
      // Note: If bucket versioning is enabled, DeleteObjectCommand creates a delete marker.
      // Configure a lifecycle rule or pass VersionId if permanent purge of prior versions is required.
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: objectKey
        })
      );
      return { deleted: true, objectKey };
    },

    async exists(key) {
      const objectKey = normalizeObjectKey(key);
      try {
        const head = await client.send(
          new HeadObjectCommand({
            Bucket: bucket,
            Key: objectKey
          })
        );
        return {
          exists: true,
          size: Number(head.ContentLength || 0),
          contentType: head.ContentType || null
        };
      } catch (err) {
        if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
          return { exists: false, size: 0 };
        }
        throw err;
      }
    },

    async checkBucketReachable() {
      try {
        await client.send(new HeadBucketCommand({ Bucket: bucket }));
        return { ok: true, driver: 's3', bucket };
      } catch (err) {
        const status = err?.$metadata?.httpStatusCode;
        const msg = `[Storage Error] S3/MinIO bucket "${bucket}" is not reachable${status ? ` (HTTP ${status})` : ''}: ${err?.message || 'Unknown error'}`;
        const error = new Error(msg);
        error.cause = err;
        throw error;
      }
    },

    async getSignedUrl(key, ttlSeconds = defaultTtlSeconds, meta = {}) {
      const objectKey = normalizeObjectKey(key);
      const safeName = path.basename(meta.originalFilename || path.posix.basename(objectKey)).replace(/"/g, '');
      const cmd = new GetObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        ...(meta.contentType ? { ResponseContentType: meta.contentType } : {}),
        ResponseContentDisposition: `inline; filename="${safeName}"`
      });
      return signUrlFn(client, cmd, { expiresIn: Number(ttlSeconds) || defaultTtlSeconds });
    }
  };
}

module.exports = { createS3StorageDriver, normalizeObjectKey };
