#!/usr/bin/env sh
# Idempotent MinIO initialization script for LTTMS private KYC storage.
# Safe to run multiple times.
#
# Required env vars (or defaults for local dev):
#   MINIO_ENDPOINT       (default: http://127.0.0.1:9000)
#   MINIO_ROOT_USER      (default: lttms_minio_root)
#   MINIO_ROOT_PASSWORD  (required in non-dev)
#   S3_BUCKET            (default: lttms-kyc)
#   S3_ACCESS_KEY_ID     (restricted app user, default: lttms_kyc_app)
#   S3_SECRET_ACCESS_KEY (restricted app user secret)

set -eu

MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://127.0.0.1:9000}"
MINIO_ROOT_USER="${MINIO_ROOT_USER:-lttms_minio_root}"
MINIO_ROOT_PASSWORD="${MINIO_ROOT_PASSWORD:-change_me_minio_root_password}"
S3_BUCKET="${S3_BUCKET:-lttms-kyc}"
S3_ACCESS_KEY_ID="${S3_ACCESS_KEY_ID:-lttms_kyc_app}"
S3_SECRET_ACCESS_KEY="${S3_SECRET_ACCESS_KEY:-change_me_kyc_app_secret}"
POLICY_NAME="lttms-kyc-rw"
ALIAS_NAME="lttms-minio"

echo "[minio-init] Configuring mc alias against ${MINIO_ENDPOINT}..."
mc alias set "${ALIAS_NAME}" "${MINIO_ENDPOINT}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}"

echo "[minio-init] Ensuring private bucket '${S3_BUCKET}' exists..."
mc mb --ignore-existing "${ALIAS_NAME}/${S3_BUCKET}"

echo "[minio-init] Disabling anonymous access on '${S3_BUCKET}'..."
mc anonymous set none "${ALIAS_NAME}/${S3_BUCKET}"

echo "[minio-init] Enabling object versioning on '${S3_BUCKET}'..."
mc version enable "${ALIAS_NAME}/${S3_BUCKET}"

POLICY_FILE="$(mktemp)"
trap 'rm -f "${POLICY_FILE}"' EXIT

cat > "${POLICY_FILE}" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetBucketLocation",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::${S3_BUCKET}"
      ]
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:ListBucketMultipartUploads",
        "s3:AbortMultipartUpload"
      ],
      "Resource": [
        "arn:aws:s3:::${S3_BUCKET}/*"
      ]
    }
  ]
}
EOF

echo "[minio-init] Creating/updating restricted policy '${POLICY_NAME}'..."
mc admin policy create "${ALIAS_NAME}" "${POLICY_NAME}" "${POLICY_FILE}"

echo "[minio-init] Ensuring restricted app user '${S3_ACCESS_KEY_ID}' exists..."
if ! mc admin user info "${ALIAS_NAME}" "${S3_ACCESS_KEY_ID}" >/dev/null 2>&1; then
  mc admin user add "${ALIAS_NAME}" "${S3_ACCESS_KEY_ID}" "${S3_SECRET_ACCESS_KEY}"
fi

echo "[minio-init] Attaching policy '${POLICY_NAME}' to '${S3_ACCESS_KEY_ID}'..."
mc admin policy attach "${ALIAS_NAME}" "${POLICY_NAME}" --user "${S3_ACCESS_KEY_ID}"

echo "[minio-init] Done. Bucket '${S3_BUCKET}' is private, versioned, and scoped to '${S3_ACCESS_KEY_ID}'."
