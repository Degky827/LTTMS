/**
 * Cross-platform PostgreSQL Database Backup, Restore & Verification Tool
 * Runs on Windows, Linux, and macOS using pg_dump / pg_restore (or Docker postgres).
 *
 * Note for Neon PostgreSQL deployments:
 *   Neon provides automated continuous backups and instant Point-in-Time Restore (PITR)
 *   via database branching in the Neon Console / CLI (`neon branches create --timestamp ...`).
 *   Use this script for portable logical SQL/custom-format backups (`pg_dump` / `pg_restore`).
 *
 * Usage:
 *   node scripts/dbBackupUtil.js backup
 *   node scripts/dbBackupUtil.js verify <backup_file.dump>
 *   node scripts/dbBackupUtil.js restore <backup_file.dump> [--target-db=dbname]
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BACKUP_DIR = path.resolve(__dirname, '..', 'backups');
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: true, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Command failed with exit code ${result.status}`);
  return result;
}

function generateChecksum(filePath) {
  const fileBuffer = fs.readFileSync(filePath);
  const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const checksumPath = `${filePath}.sha256`;
  fs.writeFileSync(checksumPath, `${hash}  ${path.basename(filePath)}\n`);
  return hash;
}

function verifyChecksum(filePath) {
  const checksumPath = `${filePath}.sha256`;
  if (!fs.existsSync(checksumPath)) {
    console.warn(`[WARN] No checksum file found at ${checksumPath}`);
    return true;
  }
  const expectedHash = fs.readFileSync(checksumPath, 'utf8').trim().split(/\s+/)[0];
  const fileBuffer = fs.readFileSync(filePath);
  const actualHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  if (expectedHash !== actualHash) {
    throw new Error(`Checksum mismatch! Expected: ${expectedHash}, Actual: ${actualHash}`);
  }
  console.log(`[OK] SHA-256 Checksum verified: ${actualHash}`);
  return true;
}

const action = process.argv[2];
const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/lttms';

if (!action || action === '--help' || action === 'help') {
  console.log(`
LTTMS Cross-Platform PostgreSQL Backup & Restore Utility
========================================================
Note: On Neon PostgreSQL, automated backups and Point-in-Time Restore (PITR)
are built into Neon branching. Use this script for portable pg_dump archives.

Usage:
  node scripts/dbBackupUtil.js backup
  node scripts/dbBackupUtil.js verify <path-to-backup.dump>
  node scripts/dbBackupUtil.js restore <path-to-backup.dump>
`);
  process.exit(0);
}

if (action === 'backup') {
  const timestamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const filename = `lttms_backup_${timestamp}.dump`;
  const targetPath = path.join(BACKUP_DIR, filename);

  console.log(`[INFO] Creating PostgreSQL backup to: ${targetPath}`);

  let backupSuccessful = false;
  try {
    const isDockerRunning = spawnSync('docker', ['compose', 'ps', 'postgres'], { encoding: 'utf8' });
    if (isDockerRunning.stdout && isDockerRunning.stdout.includes('postgres')) {
      console.log('[INFO] Using Docker Compose PostgreSQL container...');
      const outStream = fs.openSync(targetPath, 'w');
      const child = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'pg_dump', '-U', 'postgres', '-Fc', 'lttms'], {
        stdio: ['ignore', outStream, 'inherit']
      });
      fs.closeSync(outStream);
      if (child.status === 0 && fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
        backupSuccessful = true;
      }
    }
  } catch {
    // Docker check failed, fallback to host pg_dump
  }

  if (!backupSuccessful) {
    console.log('[INFO] Checking for host pg_dump...');
    const hasPgDump = spawnSync('pg_dump', ['--version'], { shell: true });
    if (hasPgDump.status === 0) {
      runCommand('pg_dump', ['-Fc', `-f "${targetPath}"`, `"${dbUrl}"`]);
      backupSuccessful = true;
    } else {
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      console.error('[ERROR] Neither running Docker PostgreSQL container nor host "pg_dump" command found.');
      console.error('Start PostgreSQL via Docker ("docker compose up -d postgres"), install PostgreSQL client tools, or use Neon PITR.');
      process.exit(1);
    }
  }

  const hash = generateChecksum(targetPath);
  const stats = fs.statSync(targetPath);
  console.log(`[OK] Backup completed successfully! Size: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`[OK] SHA-256: ${hash}`);
} else if (action === 'verify') {
  const targetFile = process.argv[3];
  if (!targetFile || !fs.existsSync(targetFile)) {
    console.error('[ERROR] Please specify an existing backup file to verify.');
    process.exit(1);
  }

  console.log(`[INFO] Verifying archive: ${targetFile}`);
  verifyChecksum(targetFile);

  const hasPgRestore = spawnSync('pg_restore', ['--version'], { shell: true });
  if (hasPgRestore.status === 0) {
    runCommand('pg_restore', ['--list', `"${targetFile}"`]);
  }
  console.log('[SUCCESS] Backup verification succeeded!');
} else if (action === 'restore') {
  const targetFile = process.argv[3];
  if (!targetFile || !fs.existsSync(targetFile)) {
    console.error('[ERROR] Please specify an existing backup file to restore.');
    process.exit(1);
  }

  verifyChecksum(targetFile);
  runCommand('pg_restore', ['--clean', '--if-exists', '--no-owner', `-d "${dbUrl}"`, `"${targetFile}"`]);
  console.log('[SUCCESS] PostgreSQL restore completed!');
} else {
  console.log('Usage: node scripts/dbBackupUtil.js [backup|verify|restore] [filepath]');
}
