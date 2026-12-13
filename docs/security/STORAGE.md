# LTTMS Private KYC Object Storage

KYC documents (trade licences, tourism permits, owner IDs) are stored **privately** and never served from public `express.static` or public buckets. Public service photos remain separate in `backend/uploads/public` (`/uploads`).

## 1. Drivers & Environment Variables

Select the storage driver with `STORAGE_DRIVER`:
- `local` (default for local dev/tests): stores files outside the web root in `KYC_UPLOAD_DIR`.
- `s3`: uses AWS SDK v3 against any S3-compatible private bucket (AWS S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, MinIO, or an in-country provider).

Required variables when `STORAGE_DRIVER=s3` (server fails fast at startup if any are missing):

| Variable | Description | Example |
|---|---|---|
| `STORAGE_DRIVER` | `local` or `s3` | `s3` |
| `S3_ENDPOINT` | S3-compatible endpoint URL | `https://<account>.r2.cloudflarestorage.com` or `http://127.0.0.1:9000` |
| `S3_REGION` | Bucket region (`auto` for R2) | `us-east-1` |
| `S3_BUCKET` | Private bucket name (public access blocked) | `lttms-kyc-private` |
| `S3_ACCESS_KEY_ID` | Access key ID (never logged) | `...` |
| `S3_SECRET_ACCESS_KEY` | Secret access key (never logged) | `...` |
| `S3_PRESIGN_TTL_SECONDS` | Short-lived presigned URL TTL in seconds | `90` |
| `S3_FORCE_PATH_STYLE` | Path-style addressing (`true` for MinIO) | `true` |
| `S3_SSE` | Server-side encryption algorithm (`AES256`) | `AES256` |

## 2. Data Localisation Note (Ethiopian Proclamation 1321/2024)

- **Pilot / Staging**: May use a foreign S3-compatible provider **with test/synthetic data only**.
- **Production**: Must use in-country Ethiopian object storage or a provider contractually and technically confirmed to store KYC personal data inside Ethiopia.
- **Switching Providers**: Change `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, and credentials in the environment, then run `node backend/scripts/migrate-kyc-files.js` if migrating existing local files.

## 3. Backup, Restore & Versioning

- Enable **Bucket Versioning** and **Default Server-Side Encryption (SSE-S3 / SSE-KMS)** on the private bucket.
- `delete(key)` issues `DeleteObjectCommand` (which creates a delete marker when versioning is enabled); configure a lifecycle rule to expire non-current versions after your retention window (or pass `VersionId` for immediate GDPR/Proclamation 1321/2024 erasure).
- Replicate or back up the private bucket to a second in-country vault; restore by syncing objects back to `kyc/<filename>` matching `VendorDocument.fileUrl` (`kyc://<filename>`).
