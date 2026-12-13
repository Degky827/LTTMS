const fs = require('fs');
const path = require('path');
const { KYC_UPLOAD_DIR } = require('../utils/fileUploadSecurity');

function resolveSafeLocalPath(key) {
  const filename = path.basename(String(key || '').replace(/^kyc:\/\//, ''));
  const resolved = path.resolve(KYC_UPLOAD_DIR, filename);
  const root = path.resolve(KYC_UPLOAD_DIR);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return resolved;
}

function createLocalStorageDriver() {
  return {
    driver: 'local',

    async put(key, buffer) {
      const targetPath = resolveSafeLocalPath(key);
      await fs.promises.writeFile(targetPath, buffer);
      return { key: path.basename(targetPath), size: buffer.length };
    },

    async getStream(key) {
      const targetPath = resolveSafeLocalPath(key);
      if (!fs.existsSync(targetPath)) {
        const err = new Error('Object not found in local KYC storage');
        err.statusCode = 404;
        throw err;
      }
      return fs.createReadStream(targetPath);
    },

    async delete(key) {
      const targetPath = resolveSafeLocalPath(key);
      if (fs.existsSync(targetPath)) {
        await fs.promises.unlink(targetPath);
        return { deleted: true };
      }
      return { deleted: false };
    },

    async exists(key) {
      const targetPath = resolveSafeLocalPath(key);
      try {
        const stat = await fs.promises.stat(targetPath);
        return { exists: true, size: stat.size };
      } catch {
        return { exists: false, size: 0 };
      }
    },

    async getSignedUrl() {
      return null; // Local driver streams through authenticated backend endpoint
    },

    async checkBucketReachable() {
      return { ok: true, driver: 'local' };
    }
  };
}

module.exports = { createLocalStorageDriver };
