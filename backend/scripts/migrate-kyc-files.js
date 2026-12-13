/**
 * Idempotent migration script: migrates KYC files from local storage
 * (both legacy backend/uploads/ and private KYC_UPLOAD_DIR) to the configured
 * STORAGE_DRIVER (e.g., S3-compatible bucket).
 *
 * Usage:
 *   node backend/scripts/migrate-kyc-files.js [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');
const { KYC_UPLOAD_DIR } = require('../src/utils/fileUploadSecurity');
const { getKycStorage, extractKycKey } = require('../src/storage');

async function migrateKycFiles() {
  const dryRun = process.argv.includes('--dry-run');
  await connectDB();

  const storage = getKycStorage();
  const legacyUploadDir = path.resolve(__dirname, '..', 'uploads');
  const docs = await prisma.vendorDocument.findMany();

  let moved = 0;
  let skipped = 0;
  let failed = 0;

  for (const doc of docs) {
    try {
      const key = extractKycKey(doc.fileUrl);
      if (!key) {
        failed += 1;
        console.warn(`[FAIL] Document ${doc.id} has empty/invalid fileUrl: ${doc.fileUrl}`);
        continue;
      }

      const candidatePaths = [
        path.join(KYC_UPLOAD_DIR, key),
        path.join(legacyUploadDir, key)
      ];
      const localPath = candidatePaths.find((p) => fs.existsSync(p));

      const remoteStatus = await storage.exists(key);
      if (remoteStatus.exists && (!localPath || doc.fileUrl.startsWith('kyc://'))) {
        // If already in configured storage and no local legacy copy remains, skip
        if (storage.driver === 's3' && localPath) {
          const localSize = fs.statSync(localPath).size;
          if (remoteStatus.size === localSize) {
            if (!dryRun) fs.unlinkSync(localPath);
            moved += 1;
            continue;
          }
        }
        skipped += 1;
        continue;
      }

      if (!localPath) {
        failed += 1;
        console.warn(`[FAIL] Document ${doc.id} (${key}) missing locally and in target storage`);
        continue;
      }

      const buffer = fs.readFileSync(localPath);
      if (dryRun) {
        console.log(`[DRY-RUN] Would upload ${localPath} -> ${storage.driver}:kyc://${key} (${buffer.length} bytes)`);
        moved += 1;
        continue;
      }

      await storage.put(key, buffer, { contentType: doc.mimeType || 'application/octet-stream' });
      const verified = await storage.exists(key);
      if (!verified.exists || verified.size !== buffer.length) {
        throw new Error(`Verification size mismatch for ${key} (expected ${buffer.length}, got ${verified.size})`);
      }

      if (doc.fileUrl !== `kyc://${key}`) {
        await prisma.vendorDocument.update({
          where: { id: doc.id },
          data: { fileUrl: `kyc://${key}` }
        });
      }

      // Delete local original only when migrating to remote S3 or from legacy /uploads to private dir
      const isLegacyCopy = path.dirname(localPath) === legacyUploadDir;
      if (storage.driver === 's3' || isLegacyCopy) {
        fs.unlinkSync(localPath);
      }

      moved += 1;
    } catch (err) {
      failed += 1;
      console.error(`[FAIL] Document ${doc.id}: ${err.message}`);
    }
  }

  console.log(`KYC migration summary (driver=${storage.driver}, dryRun=${dryRun}): moved=${moved}, skipped=${skipped}, failed=${failed}`);
  await disconnectDB();
}

migrateKycFiles().catch((err) => {
  console.error(err);
  process.exit(1);
});
