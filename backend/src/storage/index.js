const path = require('path');
const { config } = require('../config/env');
const { createLocalStorageDriver } = require('./localStorageDriver');
const { createS3StorageDriver } = require('./s3StorageDriver');
const { createUpstashStorageDriver } = require('./upstashStorageDriver');

let storageOverride = null;
let cachedDriver = null;

function extractKycKey(fileUrlOrKey) {
  return path.basename(String(fileUrlOrKey || '').replace(/^kyc:\/\//, '').replace(/^\/uploads\//, ''));
}

function getKycStorage() {
  if (storageOverride) return storageOverride;
  if (cachedDriver) return cachedDriver;

  const driver = process.env.STORAGE_DRIVER || config.STORAGE_DRIVER || 'local';
  if (driver === 'upstash') {
    cachedDriver = createUpstashStorageDriver({
      token: process.env.UPSTASH_BLOB_TOKEN || config.UPSTASH_BLOB_TOKEN,
      presignTtlSeconds: Number(process.env.S3_PRESIGN_TTL_SECONDS || config.S3_PRESIGN_TTL_SECONDS || 90)
    });
  } else if (driver === 's3') {
    cachedDriver = createS3StorageDriver({
      endpoint: process.env.S3_ENDPOINT || config.S3_ENDPOINT,
      region: process.env.S3_REGION || config.S3_REGION,
      bucket: process.env.S3_BUCKET || config.S3_BUCKET,
      accessKeyId: process.env.S3_ACCESS_KEY_ID || config.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || config.S3_SECRET_ACCESS_KEY,
      presignTtlSeconds: Number(process.env.S3_PRESIGN_TTL_SECONDS || config.S3_PRESIGN_TTL_SECONDS || 90),
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== undefined
        ? process.env.S3_FORCE_PATH_STYLE !== 'false'
        : config.S3_FORCE_PATH_STYLE,
      sse: process.env.S3_SSE !== undefined ? process.env.S3_SSE : config.S3_SSE
    });
  } else {
    cachedDriver = createLocalStorageDriver();
  }

  return cachedDriver;
}

function setKycStorageOverride(adapter) {
  storageOverride = adapter;
}

function resetKycStorageCache() {
  cachedDriver = null;
}

module.exports = {
  getKycStorage,
  setKycStorageOverride,
  resetKycStorageCache,
  extractKycKey,
  createLocalStorageDriver,
  createS3StorageDriver,
  createUpstashStorageDriver
};
