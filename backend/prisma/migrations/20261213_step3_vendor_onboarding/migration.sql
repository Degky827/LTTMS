-- Step 3: Vendor onboarding fields (trade/tourism licence numbers, contact language, SMS/Telegram alerts)
ALTER TABLE "vendors"
  ADD COLUMN IF NOT EXISTS "trade_license_number" TEXT,
  ADD COLUMN IF NOT EXISTS "tourism_license_number" TEXT,
  ADD COLUMN IF NOT EXISTS "contact_language" TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS "sms_number" TEXT,
  ADD COLUMN IF NOT EXISTS "telegram_chat_id" TEXT;
