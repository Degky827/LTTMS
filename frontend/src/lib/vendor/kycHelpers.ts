/**
 * Pure frontend helpers for Module 4b Vendor KYC & Privacy flows.
 */

export function normalizeEthiopianPhoneInput(raw: string): {
  display: string;
  normalized: string;
  isValid: boolean;
} {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '');
  let normalized = cleaned;

  if (/^0[79]\d{0,8}$/.test(cleaned)) {
    normalized = `+251${cleaned.slice(1)}`;
  } else if (/^251[79]\d{0,8}$/.test(cleaned)) {
    normalized = `+${cleaned}`;
  } else if (/^[79]\d{0,8}$/.test(cleaned)) {
    normalized = `+251${cleaned}`;
  }

  const isValid = /^\+251[79]\d{8}$/.test(normalized);
  return {
    display: raw,
    normalized,
    isValid
  };
}

export function getEnumerationSafeOtpMessage(
  status: number | undefined,
  code: string | undefined,
  messages: {
    genericSent: string;
    rateLimited: string;
    invalidOrExpired: string;
  }
): string {
  if (status === 429 || code === 'OTP_DAILY_CAP_EXCEEDED' || code === 'RATE_LIMIT_EXCEEDED') {
    return messages.rateLimited;
  }
  if (status && status >= 400) {
    return messages.invalidOrExpired;
  }
  return messages.genericSent;
}

export type DocumentUiState = 'not_uploaded' | 'queued' | 'uploading' | 'uploaded' | 'needs_reupload';

export function resolveDocumentUiState(
  serverDoc?: { status?: string; rejectionReason?: string | null } | null,
  queueItem?: { status?: 'queued' | 'uploading' | 'failed' } | null
): DocumentUiState {
  if (queueItem?.status === 'uploading') return 'uploading';
  if (queueItem?.status === 'queued' || queueItem?.status === 'failed') return 'queued';
  if (!serverDoc) return 'not_uploaded';
  const s = String(serverDoc?.status || '').toLowerCase();
  if (s === 'rejected' || s === 'needs_info' || s === 'needs_reupload') {
    return 'needs_reupload';
  }
  return 'uploaded';
}

const SENSITIVE_KEYS = new Set([
  'tin',
  'tinnumber',
  'documentnumber',
  'licencenumber',
  'licensenumber',
  'owneridnumber',
  'idnumber',
  'faydaid',
  'otp',
  'code'
]);

export function sanitizeTelemetryPayload<T extends Record<string, unknown>>(payload: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function stripSensitiveQueryParams(urlStr: string): string {
  try {
    const u = new URL(urlStr, 'http://localhost');
    for (const key of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    return u.pathname + (u.search ? u.search : '');
  } catch {
    return '/';
  }
}
