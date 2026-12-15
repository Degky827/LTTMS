import { test, expect } from '@playwright/test';

const BACKEND_URL = process.env.E2E_BACKEND_URL || 'http://127.0.0.1:5000/api/v1';
const FRONTEND_URL = process.env.E2E_FRONTEND_URL || 'http://127.0.0.1:3000';

test.describe('Module 4b Vendor KYC E2E (360x640, Throttled 3G)', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('register -> OTP (test hook) -> consent -> offline draft -> upload -> telegram -> submit -> privacy -> logout clears IDB', async ({
    page,
    context
  }) => {
    test.setTimeout(120_000);
    const suffix = Date.now().toString().slice(-8);
    const localPhone = `09${suffix}`;
    const normalizedPhone = `+2519${suffix}`;

    // Emulate Slow 3G via CDP
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 250,
      downloadThroughput: 64 * 1024,
      uploadThroughput: 32 * 1024
    });

    // 1. Register + Send OTP
    await page.goto(`${FRONTEND_URL}/vendor/register`);
    const cookieBannerBtn = page.locator('aside[aria-label="Privacy and Cookie Consent"] button').first();
    if (await cookieBannerBtn.isVisible().catch(() => false)) {
      await cookieBannerBtn.click();
    }
    await page.fill('#reg-name', 'Abebe Bikila');
    await page.fill('#reg-phone', localPhone);
    await expect(page.locator('text=' + normalizedPhone)).toBeVisible();
    await page.fill('#reg-password', 'StrongPass123!');
    await page.check('#reg-consent-terms');
    await page.click('button[type="submit"]');

    await expect(page.locator('#reg-otp')).toBeVisible({ timeout: 20000 });

    // 2. Fetch OTP via test-only hook (NODE_ENV=test)
    const otpRes = await page.request.get(
      `${BACKEND_URL}/auth/test/last-otp?phone=${encodeURIComponent(normalizedPhone)}&purpose=register`
    );
    expect(otpRes.ok()).toBeTruthy();
    const otpJson = await otpRes.json();
    const otpCode = otpJson.data.code;

    await page.fill('#reg-otp', otpCode);
    await page.click('button[type="submit"]');

    // 3. Consent
    await expect(page.locator('input[type="checkbox"]').first()).toBeVisible({ timeout: 20000 });
    await page.locator('input[type="checkbox"]').first().check();
    await page.click('button[type="submit"]');

    await page.waitForURL('**/vendor/onboarding', { timeout: 20000 });

    // 4. Offline draft & reconnect sync
    await page.fill('#kyc-biz-en', `Tana Boat ${suffix}`);
    await page.fill('#kyc-location', 'Bahir Dar Harbor');
    await page.fill('#kyc-tin', `100${suffix.slice(0, 7)}`);
    await page.fill('#kyc-id-last4', '4321');

    await context.setOffline(true);
    await page.click('button:has-text("Save & Sync")');
    await expect(page.locator('[role="alert"]')).toBeVisible();

    await context.setOffline(false);
    await page.click('button:has-text("Save & Sync")');
    await expect(page.locator('[role="status"]')).toBeVisible({ timeout: 20000 });

    // 5. Upload all required documents for boat_tour (minimal valid PDF)
    await page.click('button:has-text("KYC Documents")');
    const minimalPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    for (const docType of [
      'trade_licence',
      'boat_safety_permit',
      'tourism_licence',
      'tin_certificate',
      'owner_id'
    ]) {
      await page.selectOption('#doc-type', docType);
      await page.setInputFiles('#doc-file', {
        name: `${docType}.pdf`,
        mimeType: 'application/pdf',
        buffer: minimalPdf
      });
      await page.click('form button[type="submit"]');
      await expect(page.locator('[role="status"]')).toBeVisible({ timeout: 20000 });
    }

    // 6. Telegram link code
    await page.click('button:has-text("Telegram")');
    await page.click('button:has-text("Generate")');
    await expect(page.locator('text=/start')).toBeVisible({ timeout: 15000 });

    // 7. Submit & verify read-only status
    await page.click('button:has-text("Status")');
    await page.click('button:has-text("Submit Application")');
    await expect(page.locator('text=submitted')).toBeVisible({ timeout: 20000 });

    // 8. Privacy & Logout clears IndexedDB drafts
    await page.goto(`${FRONTEND_URL}/vendor/privacy`);
    await page.click('button:has-text("Logout")');

    const remainingDrafts = await page.evaluate(async () => {
      return new Promise((resolve) => {
        const req = indexedDB.open('lttms_kyc_offline_v1', 1);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('drafts')) return resolve(0);
          const tx = db.transaction('drafts', 'readonly');
          const countReq = tx.objectStore('drafts').count();
          countReq.onsuccess = () => resolve(countReq.result);
          countReq.onerror = () => resolve(0);
        };
        req.onerror = () => resolve(0);
      });
    });
    expect(remainingDrafts).toBe(0);
  });
});
