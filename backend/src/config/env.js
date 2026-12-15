const { z } = require('zod');
const path = require('path');
const dotenv = require('dotenv');

// Load backend/.env first, then fallback to root .env and .env.local (populated by `neon deploy`)
dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '.env.local') });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required').default('postgresql://localhost:5432/lttms'),
  DATABASE_URL_UNPOOLED: z.string().optional().default(''),
  MONGODB_URI: z.string().optional().default('mongodb://localhost:27017/lttms'),

  // JWT configuration
  JWT_SECRET: z.string().min(1, 'JWT_SECRET is required').default('default-dev-secret-key-change-in-production-64char'),
  JWT_REFRESH_SECRET: z.string().min(1).optional(),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  JWT_ISSUER: z.string().default('lttms-api'),
  JWT_AUDIENCE: z.string().default('lttms-client'),

  // Frontend origin(s) for CORS & redirect URLs
  FRONTEND_ORIGIN: z.string().default('http://localhost:3000,http://localhost:8080'),

  // Chapa Payment Gateway (https://chapa.co)
  CHAPA_SECRET_KEY: z.string().optional().default(''),
  CHAPA_API_URL: z.string().url().default('https://api.chapa.co/v1'),
  CHAPA_CALLBACK_URL: z.string().default('http://localhost:5000/api/v1/payments/verify'),
  CHAPA_WEBHOOK_SECRET: z.string().optional().default(''),

  // SMTP Email
  SMTP_HOST: z.string().default('smtp.ethereal.email'),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z.coerce.boolean().default(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('"Lake Tana Eco-Tourism" <noreply@laketana.com>'),

  // Reverse proxy trust (for Nginx, Render, AWS ALB, Cloudflare)
  TRUST_PROXY: z.union([z.coerce.number().int().nonnegative(), z.coerce.boolean()]).default(false),

  // Logging
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // Private KYC Storage Driver ('local', 's3', or 'upstash')
  STORAGE_DRIVER: z.enum(['local', 's3', 'upstash']).default('local'),
  UPSTASH_BLOB_TOKEN: z.string().optional().default(''),
  DATA_ENCRYPTION_KEY: z.string().optional().default(''),
  OTP_PEPPER: z.string().optional().default(''),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
  IN_COUNTRY_HOSTING: z.preprocess(
    (v) => (typeof v === 'string' ? ['true', '1', 'yes'].includes(v.trim().toLowerCase()) : Boolean(v)),
    z.boolean()
  ).default(false),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().optional().default(''),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_PRESIGN_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(90),
  S3_FORCE_PATH_STYLE: z.coerce.boolean().default(true),
  S3_SSE: z.string().optional().default('AES256')
});

function loadConfig(env = process.env, throwOnError = false) {
  const normalizedEnv = {
    ...env,
    DATABASE_URL: env.DATABASE_URL || env.POSTGRES_URL || env.DATABASE_URL_UNPOOLED || undefined,
    DATABASE_URL_UNPOOLED: env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING || undefined,
    JWT_REFRESH_SECRET: (env.JWT_REFRESH_SECRET && env.JWT_REFRESH_SECRET.trim() !== '') ? env.JWT_REFRESH_SECRET : undefined,
    FRONTEND_ORIGIN: env.FRONTEND_ORIGIN || env.FRONTEND_URL || env.CORS_ORIGINS || env.APP_ORIGIN || undefined,
    CHAPA_API_URL: env.CHAPA_API_URL || env.CHAPA_BASE_URL || undefined,
    CHAPA_CALLBACK_URL: env.CHAPA_CALLBACK_URL || env.CHAPA_RETURN_URL || undefined,
    SMTP_PASS: env.SMTP_PASS || env.SMTP_PASSWORD || undefined
  };

  const result = envSchema.safeParse(normalizedEnv);

  if (!result.success) {
    const errorDetails = result.error.issues.map(issue => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
    const errorMessage = `[Config Error] Invalid environment configuration:\n${errorDetails}`;

    if (throwOnError || process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
      throw new Error(errorMessage);
    }
    console.error(errorMessage);
    process.exit(1);
  }

  const parsed = result.data;

  // In production, enforce stronger secret length & in-country hosting compliance (Proclamation 1321/2024)
  if (parsed.NODE_ENV === 'production') {
    if (!parsed.JWT_SECRET || parsed.JWT_SECRET.length < 32 || parsed.JWT_SECRET.includes('default-dev-secret')) {
      const msg = '[Config Error] Production requires a secure JWT_SECRET of at least 32 characters.';
      if (throwOnError || process.env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }

    if (!parsed.DATA_ENCRYPTION_KEY || parsed.DATA_ENCRYPTION_KEY.length < 32 || parsed.DATA_ENCRYPTION_KEY.includes('dev-only')) {
      const msg = '[Config Error] Production requires a secure DATA_ENCRYPTION_KEY of at least 32 characters.';
      if (throwOnError || process.env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }

    if (!parsed.OTP_PEPPER || parsed.OTP_PEPPER.length < 32) {
      const msg = '[Config Error] Production requires OTP_PEPPER (at least 32 characters, no code default).';
      if (throwOnError || process.env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }

    if (!parsed.TELEGRAM_WEBHOOK_SECRET || parsed.TELEGRAM_WEBHOOK_SECRET.length < 32) {
      const msg = '[Config Error] Production requires TELEGRAM_WEBHOOK_SECRET (at least 32 characters, no code default).';
      if (throwOnError || process.env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }

    const dbHost = String(parsed.DATABASE_URL || '').toLowerCase();
    const s3Host = String(parsed.S3_ENDPOINT || '').toLowerCase();
    const usesForeignDevProvider =
      parsed.STORAGE_DRIVER === 'upstash' ||
      dbHost.includes('neon.tech') ||
      dbHost.includes('upstash.io') ||
      s3Host.includes('upstash.io');

    if (!parsed.IN_COUNTRY_HOSTING || usesForeignDevProvider) {
      const msg =
        '[Config Error] Production refuses to start without IN_COUNTRY_HOSTING=true and in-country DB/storage (Neon/Upstash are dev-only).';
      if (throwOnError || process.env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }
  }

  // Fail fast at startup if STORAGE_DRIVER=upstash and UPSTASH_BLOB_TOKEN is missing
  if (parsed.STORAGE_DRIVER === 'upstash' && (!parsed.UPSTASH_BLOB_TOKEN || String(parsed.UPSTASH_BLOB_TOKEN).trim() === '')) {
    const msg = '[Config Error] STORAGE_DRIVER=upstash requires UPSTASH_BLOB_TOKEN.';
    if (throwOnError || process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
      throw new Error(msg);
    }
    console.error(msg);
    process.exit(1);
  }

  // Fail fast at startup if STORAGE_DRIVER=s3 and required S3 vars are missing (never log secrets)
  if (parsed.STORAGE_DRIVER === 's3') {
    const requiredS3Vars = [
      'S3_ENDPOINT',
      'S3_REGION',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY'
    ];
    const missingS3Vars = requiredS3Vars.filter((key) => !parsed[key] || String(parsed[key]).trim() === '');
    if (missingS3Vars.length > 0) {
      const msg = `[Config Error] STORAGE_DRIVER=s3 requires the following environment variables: ${missingS3Vars.join(', ')}`;
      if (throwOnError || process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
        throw new Error(msg);
      }
      console.error(msg);
      process.exit(1);
    }
  }

  // Fallback JWT_REFRESH_SECRET to JWT_SECRET if not explicitly set
  const jwtRefreshSecret = parsed.JWT_REFRESH_SECRET || parsed.JWT_SECRET;

  const allowedOrigins = parsed.FRONTEND_ORIGIN
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

  return Object.freeze({
    ...parsed,
    JWT_REFRESH_SECRET: jwtRefreshSecret,
    ALLOWED_ORIGINS: allowedOrigins,
    isProduction: parsed.NODE_ENV === 'production',
    isDevelopment: parsed.NODE_ENV === 'development',
    isTest: parsed.NODE_ENV === 'test'
  });
}

const config = loadConfig(process.env, false);

module.exports = {
  config,
  loadConfig,
  envSchema
};
