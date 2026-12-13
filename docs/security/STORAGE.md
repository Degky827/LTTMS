# Private KYC Object Storage (MinIO / S3-Compatible)

LTTMS stores vendor KYC documents (trade licences, tourism licences, owner IDs) in **private** object storage separate from public service photos (`backend/uploads/public/`). KYC files are referenced in PostgreSQL as `kyc://<uuid>.<ext>` and **streamed only through the authenticated backend** (`GET /api/v1/vendors/verification/documents/:documentId/download`) to the owning vendor, `admin`, `super_admin`, or `dpo`. No presigned or public URLs are returned to browsers.

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `STORAGE_DRIVER` | Yes | `local` | `local` (dev/tests) or `s3` (MinIO / S3-compatible). |
| `KYC_UPLOAD_DIR` | When `local` | OS temp dir | Must point **outside** this repository and **outside** OneDrive (e.g. `C:\lttms_data\kyc` or `/var/lib/lttms/kyc`). |
| `S3_ENDPOINT` | When `s3` | — | MinIO / S3 endpoint URL (e.g. `http://127.0.0.1:9000` or `http://minio:9000` in Docker). |
| `S3_REGION` | When `s3` | `us-east-1` | Region name. |
| `S3_BUCKET` | When `s3` | — | Private bucket name (e.g. `lttms-kyc`). |
| `S3_ACCESS_KEY_ID` | When `s3` | — | Restricted IAM access key scoped only to `lttms-kyc`. |
| `S3_SECRET_ACCESS_KEY` | When `s3` | — | Restricted IAM secret key (never logged). |
| `S3_FORCE_PATH_STYLE` | When `s3` | `true` | Must be `true` for MinIO path-style URLs. |

At startup, when `STORAGE_DRIVER=s3`, the backend validates all required variables and runs `HeadBucket` against `S3_BUCKET`. Missing variables or an unreachable/missing bucket fail fast at startup.

## Local MinIO Setup (Docker Compose)

1. Start MinIO (bound to `127.0.0.1:9000` API and `127.0.0.1:9001` console):
   ```bash
   docker compose -f deploy/docker-compose.yml up -d minio
   ```
2. Initialize the private bucket, versioning, and restricted app user (safe to run multiple times):
   ```bash
   MINIO_ROOT_USER=lttms_minio_root \
   MINIO_ROOT_PASSWORD=change_me_minio_root_password \
   S3_ACCESS_KEY_ID=lttms_kyc_app \
   S3_SECRET_ACCESS_KEY=change_me_kyc_app_secret \
   sh scripts/minio-init.sh
   ```

### Restricted MinIO Bucket Policy (`lttms-kyc`)
`scripts/minio-init.sh` attaches a least-privilege policy (`lttms-kyc-rw`) to the backend app user that allows `GetBucketLocation`/`ListBucket` on `arn:aws:s3:::lttms-kyc` and `GetObject`/`PutObject`/`DeleteObject` on `arn:aws:s3:::lttms-kyc/*`, with anonymous access disabled (`mc anonymous set none`).

## Data Localisation (Proclamation 1321/2024)
- **Local development**: MinIO stores KYC objects on the developer's local machine (`minio_data` volume) or `KYC_UPLOAD_DIR` outside OneDrive/repo.
- **Production**: MinIO (or an S3-compatible provider) **must** run on an in-country Ethiopian server or a provider contractually confirmed to store data within Ethiopia.

## Encryption at Rest & Versioning
- **Pilot encryption at rest**: Enable full-disk encryption (e.g. LUKS / dm-crypt on Linux or BitLocker on Windows) on the host volume backing `minio_data`, alongside `S3_SSE=AES256` where configured.
- **Versioning & deletion**: `scripts/minio-init.sh` enables bucket versioning. Deleting a vendor document or approving a `DeletionRequest` issues `DeleteObject` (which inserts a delete marker in versioned buckets); configure an ILM lifecycle rule on `lttms-kyc` to expire noncurrent versions after your retention window.

## Backup & Restore Test (`mc mirror`)
```bash
# Backup private KYC bucket to an encrypted backup directory
mc mirror --preserve lttms-minio/lttms-kyc /mnt/encrypted-backups/lttms-kyc

# Restore test into a verification bucket
mc mb --ignore-existing lttms-minio/lttms-kyc-restore-test
mc mirror --preserve /mnt/encrypted-backups/lttms-kyc lttms-minio/lttms-kyc-restore-test
mc ls lttms-minio/lttms-kyc-restore-test/kyc/
```

## Migrating Existing Local Files
```bash
# Preview migration without modifying files or DB
node backend/scripts/migrate-kyc-files.js --dry-run

# Execute idempotent migration (verifies object size before deleting local file)
node backend/scripts/migrate-kyc-files.js
```

## Switching Providers
To switch from MinIO to another S3-compatible provider, update `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_FORCE_PATH_STYLE` without changing any application code.
