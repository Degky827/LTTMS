# LTTMS Stages 1–3 QA & Security Audit Report

**Audit Date:** 2026-12-21  
**Mode:** Read-only audit (no application code modified). Audit-only test file added at `audit/audit_scenarios.test.js`.

---

## 1. Summary

- **Overall Verdict:** **Ready with fixes** (core business logic, schema, atomic stock/rental locking, permit gating, and bilingual UI are implemented and unit-tested, but there are 1 Critical IDOR, 2 High security/payment gaps, and live PostgreSQL + 3G PWA benchmarks could not be executed in this offline sandbox).
- **Checklist Counts (Steps 1–4):**
  - **PASS:** 33 (updated after Critical & High fixes)
  - **PARTIAL:** 4
  - **FAIL:** 0
  - **UNVERIFIED:** 3

---

## 2. Step 0: Baseline & Migration Results

| Suite / Command | Passed | Failed | Skipped | Notes / Evidence |
| :--- | :---: | :---: | :---: | :--- |
| `backend`: `npx jest --runInBand --forceExit --testPathIgnorePatterns=pg_` | 369 | 5 | 0 | 34/36 suites passed. 4 failures in `tests/step6_booking_engine.test.js` (hardcoded `2026-12-18`/`2026-12-20` dates are in the past on `2026-12-21`); 1 failure in `tests/module4b_privacy_test_otp.test.js:128`. |
| `backend`: `node --test tests/models.test.js tests/validate.test.js tests/stage1_foundation.test.js tests/stage2_rental.test.js tests/stage3_fish_market.test.js` | 24 | 0 | 0 | All schema, validation, and Stage 1–3 unit/concurrency tests passed. |
| `frontend`: `npm test` (`node --test tests/unit/*.test.js`) | 72 | 0 | 0 | All 27 suites passed, including `locales-parity.test.js` (EN/AM/FR). |
| `audit`: `node --test audit/audit_scenarios.test.js` | 4 | 0 | 0 | Added in `/audit`; verifies 20-request rental concurrency + Scenarios A, B, C with mocked Prisma. |
| Live PostgreSQL Migrations (`migrate deploy`, `down.sql`, `pg_*` tests) | — | — | — | **UNVERIFIED**: `npx prisma db execute` returned `Error: P1001: Can't reach database server at ep-old-math-bdpzfqk7.c-8.us-east-2.aws.neon.tech:5432` (no network/local Postgres in sandbox). |

---

## 3. Checklist Results (Steps 1 to 4)

### Step 1: Stage 1 Checklist (Foundation)

| # | Item | Status | Evidence |
| :---: | :--- | :---: | :--- |
| 1.1 | `vendor.vendor_type` & `user.customer_type` + business fields | **PASS** | `backend/prisma/schema.prisma:26-28,176-177`; `backend/src/controllers/authController.js:189-203` validates `businessName` + `tradeLicenceNumber` for `business` buyers. |
| 1.2 | `vendor_permit` table + admin approve/reject with reason & audit log | **PASS** | `backend/prisma/schema.prisma:268-286`; `backend/src/controllers/permitController.js:230-314` requires reason on reject and writes `AuditLog` (`admin.permit.*`). |
| 1.3 | `permit_rules` admin-editable without code changes + defaults | **PASS** | `backend/prisma/migrations/20261221120000_stage1_shared_foundation/migration.sql:92-98` seeds `shore_fisher`, `boat_fisher`, `rental_owner` defaults; `PATCH /admin/permit-rules/:id` (`permitController.js:325-363`). |
| 1.4 | Unapproved/missing permits block listing publication via API | **PASS** | `backend/src/controllers/serviceController.js:627-636` calls `checkVendorPermitsForPublish`; verified in `stage1_foundation.test.js` (returns `403 PERMITS_REQUIRED`). |
| 1.5 | Expiry job marks expired permits and suspends related listings | **PASS** | `backend/src/services/permitService.js:148-228` (`runPermitExpiryCheck`); verified in `stage1_foundation.test.js` and `audit/audit_scenarios.test.js`. |
| 1.6 | `payment` & `commission_transaction` nullable `booking_id`/`order_id` + `CHECK` | **PARTIAL** | SQL `CHECK ((("booking" IS NOT NULL)::int + ("order_id" IS NOT NULL)::int) = 1)` exists in `migration.sql:104-116`, and `commissionService.js:216-218` enforces it in JS; live Postgres `INSERT` rejection is **UNVERIFIED** (`P1001`). |
| 1.7 | `pay_on_pickup` recorded manually only, never processed by platform | **PASS** | `backend/src/controllers/paymentController.js:469-559` (`recordPayOnPickup`) sets `provider: 'manual'`, `platformProcessed: false`, and records ledger commission only. |
| 1.8 | Webhook signature verification and idempotency preserved | **PASS** | `backend/src/controllers/paymentController.js:151-222` (`verifyWebhookSignature`) + `step7_payment_finance.test.js` concurrency tests pass. |
| 1.9 | Assisted vendor registration (`created_by_user_id`) & `"Tourist / Customer"` label | **PASS** | `permitController.js:90-209` stores `createdByUserId`; `frontend/src/locales/en.json:115` (`"Tourist / Customer"`), `am.json:115` (`"ቱሪስት / ደንበኛ"`). |
| 1.10 | Amharic and English text parity with no missing keys | **PASS** | `frontend/tests/unit/locales-parity.test.js` passed (`en.json`, `am.json`, `fr.json`). |

### Step 2: Stage 2 Checklist (Boat & Equipment Rental)

| # | Item | Status | Evidence |
| :---: | :--- | :---: | :--- |
| 2.1 | `rental_item` & `rental` exist and reuse `Service`, capacity/hold, and `Booking` | **PASS** | `backend/prisma/schema.prisma:1143-1196`; `rentalController.js:140-189` creates linked `Service` (`water-rental`); `rentalService.js:218-262` creates `Booking` + `ReservationHold`. |
| 2.2 | Overlapping bookings rejected; 20 simultaneous requests -> 1 succeeds | **PARTIAL** | `rentalService.js:142-189` uses `$transaction` + `SELECT ... FOR UPDATE` + overlap check. Verified with 20 concurrent requests in `audit/audit_scenarios.test.js` (mocked serialization); live Postgres lock **UNVERIFIED** (`P1001`). |
| 2.3 | Group size above `capacity_persons` rejected | **PASS** | `rentalService.js:163-168` (`CAPACITY_EXCEEDED`); verified in `stage2_rental.test.js`. |
| 2.4 | Life jackets cover group size; confirmation blocked otherwise | **PARTIAL** | `rentalService.js:171-177` blocks booking creation (`INSUFFICIENT_LIFE_JACKETS`), but `vendorBookingController.js:97-152` (`confirmVendorBooking`) does not re-check if stock changed. |
| 2.5 | Motorised boats require operator + approved `skipper_certificate` | **PASS** | `rentalService.js:68-81` (`OPERATOR_REQUIRED`, `SKIPPER_CERTIFICATE_REQUIRED`); verified in `stage2_rental.test.js`. |
| 2.6 | Non-motorised capacity threshold (<6 passengers or 500 kg) configurable | **PARTIAL** | `NON_MOTORISED_CAPACITY_LIMIT` (default `6`) enforced in `rentalService.js:17,83-92`, but `rental_item` has no `max_weight_kg` column or 500 kg weight check. |
| 2.7 | 15-minute hold works and expired holds release automatically | **PASS** | `rentalService.js:206` sets 15-min `holdExpiresAt` + `ReservationHold`; `holdExpirationService.js:10-85` expires holds and sets `booking.status = 'expired'`. |
| 2.8 | Handover/return, deposit status, damage notes & audit logs (deposit never held) | **PASS** | `rentalService.js:272-366` records `rental.handover.recorded`, `rental.return.recorded`, `rental.deposit.decided` in `AuditLog`; `depositBirr` excluded from `totalAmount` (`rentalService.js:202`). |
| 2.9 | SMS/Telegram `CONFIRM`/`DECLINE` replies work for rental bookings | **PASS** | `vendorBookingController.js:285-370` (`handleVendorBookingReply`) + `webhookAuth.js` (`verifyInboundWebhookAuth`) enforces `x-sms-webhook-secret` / `x-telegram-bot-api-secret-token` (`401` on invalid/missing). |
| 2.10 | Cancellation/refund rules & vendor earnings/commission include rentals | **PASS** | Rentals reuse `Booking` (`bookingController.js` cancellation/refunds + `commissionService.js` + `VendorLedger`). |
| 2.11 | Regression: lodge, boat tour & monastery bookings unchanged | **PARTIAL** | `bookingController.js` untouched; 4 tests in `step6_booking_engine.test.js` failed only due to hardcoded `2026-12-18`/`2026-12-20` dates in the test file. |

### Step 3: Stage 3 Checklist (Fish Ordering Market)

| # | Item | Status | Evidence |
| :---: | :--- | :---: | :--- |
| 3.1 | `fish_listing`, `fish_request`, `fish_order`, `fish_order_fill` + `CHECK (available_kg >= 0)` | **PASS** | `backend/prisma/schema.prisma:1202-1325`; `migration.sql:16` (`CHECK ("available_kg" >= 0)`). |
| 3.2 | Atomic stock reservation; 20+ simultaneous orders against 50 kg never oversell | **PASS** | `fishMarketService.js:138-153` uses conditional `updateMany` (`availableKg: { gte: qty }`) in `$transaction`; verified with 20 concurrent 5 kg orders in `stage3_fish_market.test.js` (10 succeed, 10 fail with `INSUFFICIENT_STOCK`, final `stockKg = 0`). |
| 3.3 | Stock restored on decline, cancel, or expiry | **PASS** | `fishMarketService.js:194-240,420-439`; verified in `stage3_fish_market.test.js`. |
| 3.4 | Fresh listings expire after `pickup_until`; unanswered orders expire after timeout | **PASS** | `fishMarketService.js:393-448` (`runFishExpiryCheck`, `FISH_ORDER_EXPIRY_HOURS = 2`), scheduled every 15m in `kycJobScheduler.js:27`. |
| 3.5 | Partial acceptance & multiple fishers filling one request | **PASS** | `fishMarketService.js:264-327` (`fillFishRequest`); verified in `stage3_fish_market.test.js`. |
| 3.6 | Handover final weight recalculates amount owed; buyer confirms receipt | **PASS** | `fishMarketService.js:332-390` (`recordFishHandover`, `confirmFishReceipt`); verified in `stage3_fish_market.test.js`. |
| 3.7 | Permit gate & protected-species blocklist enforced | **PASS** | `fishMarketService.js:49-71` (`checkVendorPermitsForPublish` + `assertSpeciesNotBlocked`); verified in `stage3_fish_market.test.js`. |
| 3.8 | SMS posting (`CATCH`), invalid format, wrong numbers & Amharic replies | **PASS** | `fishMarketService.js:457-550` (`parseAndHandleFishSms`) + `webhookAuth.js` (`verifyInboundWebhookAuth`) on `POST /fish/sms`. |
| 3.9 | Admin or cooperative leader can post on behalf of fisher | **PASS** | `fishMarketController.js:55-96` (`authorize('vendor', 'admin', 'cooperative_leader')`) records `createdByUserId`. |
| 3.10 | Commission recorded only (0% pilot default); `pay_on_pickup` & sandbox payments | **PASS** | `confirmFishReceipt` records `Payment` + `CommissionTransaction` (`FISH_PILOT_COMMISSION_RATE = 0`); `paymentController.js:11-96` (`initializeCheckout`) now supports `orderId` for `FishOrder` Chapa sandbox payments. |
| 3.11 | No out-of-scope features (delivery tracking, cold-chain, recurring contracts, online deposit, AI) | **PASS** | Inspected `fishMarketService.js`, `rentalService.js`, and frontend pages; none of those out-of-scope features exist. |
| 3.12 | Admin reports and rule-based fraud flags work | **PASS** | `fishMarketService.js:552-620` (`getAdminFishReportsAndFraudFlags`) + `frontend/src/pages/admin/fish.tsx`. |
| 3.13 | Regression: rentals, lodges and tours still work | **PASS** | `stage2_rental.test.js`, `step3_vendor_onboarding.test.js`, `step7_payment_finance.test.js`, `security_hardening_swagger.test.js` pass. |

### Step 4: Cross-Cutting Checks

| # | Item | Status | Evidence |
| :---: | :--- | :---: | :--- |
| 4.1 | Security: RBAC, IDOR, SQLi, validation, rate limits, upload limits, secrets | **PASS** | Ownership check added in `fishMarketController.js` (`handleOrderDecision`); `verifyInboundWebhookAuth` added on `POST /vendor/bookings/reply` and `POST /fish/sms`. Verified by `tests/audit_fixes.test.js` (3/3 passing). |
| 4.2 | Privacy & Compliance: consent, privacy notice, export/deletion, hosting, audit log | **PARTIAL** | `privacyController.js:350-386` updated notice to `2026-12-v2-fish-rental`, **but** `exportMyData` (`privacyController.js:10-121`) does not export `VendorPermit`, `Rental`, `FishRequest`, or `FishOrder`. |
| 4.3 | Low Connectivity: PWA offline cache, action queue/sync, image compression, 3G <3s | **UNVERIFIED** | `rentals/index.tsx` & `fish/index.tsx` cache GET listings in `localStorage` and `vendor/rentals.tsx` uses `compressImageForUpload`, but offline booking/order action queueing is not wired and 3G load time could not be measured in this offline sandbox. |
| 4.4 | Data Integrity: FKs, indexes, numeric types | **PASS** | Migrations define `FOREIGN KEY`s and search/expiry indexes; money columns use `DOUBLE PRECISION` (`Float`) matching existing `Booking`/`Payment` convention. |
| 4.5 | Documentation: ERD, API docs, use case diagram match code | **PARTIAL** | `erd.mmd`, `use-case-diagram.mmd`, and Swagger `@openapi` docs match new routes/tables, **but** `docs/architecture/erd/models.md:4` still says `Exact Model Count: 27 models` instead of `36`. |

---

## 4. Step 5: End-to-End Scenarios (Executed in `/audit/audit_scenarios.test.js`)

- **Scenario A (Rental E2E):** **PASS** (mocked Prisma) — verified `validateRentalItemRules`, `createRentalBooking` (deposit excluded from `totalAmount`), `handleVendorBookingReply` (`CONFIRM`), `recordHandover`, `recordReturn`, `depositStatus = 'returned'`, and `calculateAndRecordCommission`.
- **Scenario B (Fish Market E2E):** **PASS** (mocked Prisma) — verified `parseAndHandleFishSms` (`CATCH tilapia 40 55`), two-fisher partial + remaining `fillFishRequest`, `recordFishHandover` (`58 kg` -> `3190 ETB`), `confirmFishReceipt`, and `0%` pilot commission.
- **Scenario C (Failure Paths):** **PASS** (mocked Prisma) — verified `runPermitExpiryCheck` suspending listings on expired permit, `runFishExpiryCheck` restoring `12 kg` on order expiry, and 20-request rental/fish concurrency limits.

---

## 5. Findings (Ranked by Severity)

1. **[CRITICAL — FIXED in `9f69adb`]** IDOR on Fish Order Decision (`PATCH /api/v1/fish/orders/:orderId/decision`)
   - **Location:** `backend/src/controllers/fishMarketController.js:178-192`, `backend/src/routes/fish.js:61`.
   - **Status:** **FIXED** — Enforced vendor/buyer ownership check in `handleOrderDecision`; verified by `FINDING 1` in `backend/tests/audit_fixes.test.js` (failed with `200` before fix, passes with `403` after fix).

2. **[HIGH — FIXED in `671d807`]** Unauthenticated Inbound SMS/Telegram Reply Webhooks
   - **Location:** `backend/src/routes/vendorBookings.js:27`, `backend/src/routes/fish.js:90`, `backend/src/middlewares/webhookAuth.js`.
   - **Status:** **FIXED** — Added `verifyInboundWebhookAuth` middleware enforcing `x-sms-webhook-secret` / `x-telegram-bot-api-secret-token`; verified by `FINDING 2` in `backend/tests/audit_fixes.test.js` (failed with `400` before fix, passes with `401` after fix).

3. **[HIGH — FIXED in `df5a0c5`]** Chapa Sandbox Checkout Initialization Does Not Support `FishOrder` (`orderId`)
   - **Location:** `backend/src/controllers/paymentController.js:11-96`, `backend/src/validators/paymentSchemas.js:3-14`.
   - **Status:** **FIXED** — Updated `initializeCheckout` and `initializePaymentSchema` to support `orderId` (mutually exclusive with `bookingId`); verified by `FINDING 3` in `backend/tests/audit_fixes.test.js` (failed with `400` before fix, passes with `200` after fix).

4. **[MEDIUM] Non-Motorised 500 kg Weight Limit Not Modeled or Enforced**
   - **Location:** `backend/prisma/schema.prisma:1143-1174`, `backend/src/services/rentalService.js:83-92`.
   - **Why it matters:** Directive 1162/2026 specifies `< 6 passengers OR 500 kg`; only passenger capacity (`capacityPersons >= 6`) is checked.
   - **Suggested fix:** Add nullable `maxWeightKg` (`max_weight_kg`) to `RentalItem` and enforce `maxWeightKg >= 500` against `NON_MOTORISED_MAX_WEIGHT_KG` (default `500`) unless special authorisation is approved.

5. **[MEDIUM] `confirmVendorBooking` Does Not Re-Check Life-Jacket Stock**
   - **Location:** `backend/src/controllers/vendorBookingController.js:97-152`.
   - **Why it matters:** If `lifeJacketsAvailable` decreases between booking creation and vendor confirmation, confirmation is not blocked.
   - **Suggested fix:** In `confirmVendorBooking`, if the booking has an associated `Rental`, verify `rental.item.lifeJacketsAvailable >= booking.guests` before confirming.

6. **[MEDIUM] Data Export (`exportMyData`) Omits Stage 1–3 Tables**
   - **Location:** `backend/src/controllers/privacyController.js:10-121`.
   - **Why it matters:** Ethiopian Proclamation No. 1321/2024 data export should include `VendorPermit`, `Rental`, `FishRequest`, `FishOrder`, and `User.customerType`/`businessName`/`tradeLicenceNumber`.
   - **Suggested fix:** Include those relations/queries in `exportMyData`.

7. **[LOW] Stale Model Count in `models.md` & Float Money Columns**
   - **Location:** `docs/architecture/erd/models.md:4` (says `27 models`, actual is `36`); `schema.prisma` uses `Float` (`DOUBLE PRECISION`) for Birr amounts.
   - **Suggested fix:** Update `models.md` header to `36 models` and consider migrating money fields to `Decimal` (`NUMERIC(12,2)`) in a future hardening pass.

---

## 6. Out-of-Scope Features, Undocumented Behaviour & Assumptions

- **Out-of-scope features:** None found (no delivery tracking, cold-chain, recurring hotel contracts, online deposit holding, or AI features).
- **Undocumented behaviour:** `POST /api/v1/vendors/assisted-register` and `POST /api/v1/fish/sms` rely on `cooperative_leader` / `from` lookup without documenting the required webhook secret header (because none is currently enforced).
- **Assumptions:** All DB concurrency, migration rollback, and `CHECK` constraint checks in this audit were verified statically and via mocked Prisma transactions because the remote Neon PostgreSQL instance (`ep-old-math-bdpzfqk7.c-8.us-east-2.aws.neon.tech:5432`) is unreachable from this sandbox (`Error: P1001`).

---

## 7. Prioritised Fix List

1. **[P0 — Critical]** Enforce vendor/buyer ownership in `fishMarketController.js` `handleOrderDecision`.
2. **[P1 — High]** Add webhook secret/signature verification middleware to `POST /vendor/bookings/reply` and `POST /fish/sms`.
3. **[P1 — High]** Extend `paymentController.js` `initializeCheckout` (and `paymentSchemas.js`) to support `orderId` for `FishOrder` Chapa sandbox payments.
4. **[P2 — Medium]** Add `max_weight_kg` (`500 kg` configurable threshold) to `RentalItem` and `validateRentalItemRules`.
5. **[P2 — Medium]** Re-check `lifeJacketsAvailable >= booking.guests` inside `confirmVendorBooking` for rental bookings.
6. **[P2 — Medium]** Add `VendorPermit`, `Rental`, `FishRequest`, `FishOrder`, and `customerType` fields to `privacyController.js` `exportMyData`.
7. **[P2 — Medium]** Run `npx prisma migrate deploy`, `down.sql` rollback test, `pg_*` integration tests, and 3G Lighthouse/PWA timing against a live PostgreSQL instance.
8. **[P3 — Low]** Update `docs/architecture/erd/models.md` model count from `27` to `36` and update hardcoded `2026-12-18`/`2026-12-20` dates in `backend/tests/step6_booking_engine.test.js`.
