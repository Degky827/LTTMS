# Field Verification Checklist (`docs/OPEN_QUESTIONS.md`)

> **Status:** All legal, regulatory, calendar, and process claims below are marked **UNVERIFIED — needs field check** with real Bahir Dar vendors, the Amhara Culture & Tourism Bureau, Bahir Dar City Trade Office, or legal counsel before production launch.

## 1. Legal & Regulatory Claims (UNVERIFIED — needs field check)
- [ ] **Proclamation No. 1321/2024 (Personal Data Protection Proclamation)**:
  - Verify exact effective/enforcement dates and ECA (Ethiopian Communications Authority) registration/compliance obligations for a university/pilot marketplace.
  - Verify **data localization** rules: confirm whether all vendor KYC documents and personal data must reside on physical servers inside Ethiopia.
  - Verify **72-hour breach-notice window** and exact notification procedure to ECA and affected data subjects.
  - Verify **retention periods**: confirm statutory retention window for rejected/abandoned vendor applications vs. financial/tax records (e.g., 5–10 years under commercial/tax law).
- [ ] **Proclamation No. 1284/2023 (Fayda Digital ID)**:
  - Verify whether collecting **only ID type + last 4 digits** of Fayda FIN/FAN (or Kebele ID/Passport) satisfies KYC without storing full ID numbers.

## 2. Tourism Licensing & Category Requirements (UNVERIFIED — needs field check)
- [ ] **Office Locations & Jurisdiction**:
  - Confirm exact office address and workflow of the **Amhara Region Culture and Tourism Bureau** (reported as Kebele 16, Bahir Dar) vs. **Ministry of Tourism** (`eservices.gov.et`) for each vendor category.
  - Confirm **Bahir Dar City Trade Office** / **Amhara Trade & Market Development Bureau** (`etrade.gov.et`) trade licence issuance & renewal process.
- [ ] **Boat Tour Operators**:
  - Verify whether **Ethiopian Maritime Authority (EMA)** vessel registration & safety permit + **Lake Tana Boat Transport Owners Association** membership are required, and whether association membership substitutes or supplements a Tourism COC.
- [ ] **Monastery & Cultural Guides / Nature & Bird Walks**:
  - Verify whether **TVET Certificate of Competence (COC) Level 4/5** + *Tana Certified Local Tour Guides Association* ID is sufficient for solo guides, or whether a separate **Trade Licence** is also required.
- [ ] **Eco-Lodges**:
  - Verify whether Environmental Impact Assessment (EIA), health/food-handler clearance, and premises lease/title deed are required at onboarding or only checked during bureau grading.

## 3. Calendar, Renewal & Identifier Formats (UNVERIFIED — needs field check)
- [ ] **Annual Renewal Window**:
  - Verify the **Hamle 1 – Tahsas 30** (approx. July 8 – January 8 Gregorian) trade licence renewal window and any grace period before an operator is barred from taking bookings.
  - Confirm whether Tourism COCs and EMA boat safety permits follow the same Hamle–Tahsas window or expire 1 year from issue date.
- [ ] **Licence Number Formats**:
  - Collect real sample licence numbers (Trade Licence, Tourism COC, EMA Boat Permit, Guide COC) from Bahir Dar vendors to confirm character sets (currently validated loosely: 3–64 printable characters).
- [ ] **Bahir Dar Location Taxonomy**:
  - Confirm exact list of Bahir Dar sub-cities, kebeles, and Lake Tana islands/peninsulas (e.g., Zege, Dek, Gorgora, Tis Abay) for the vendor location picker.

## 4. Vendor Field Behaviour & Channels (UNVERIFIED — needs field check)
- [ ] **Shared Phones & Staff**:
  - Confirm how lodge/boat teams share phones and whether Telegram bot linking (`/start <code>`) is practical for boat operators on Lake Tana.
- [ ] **Connectivity & File Sizes**:
  - Field-test 3G upload speed at Bahir Dar Harbor and confirm `< 500 KB` client-side image compression remains legible for admin document review.

## 5. Security Hardening Checklist (Pre-Production / End of 4c)
- [ ] **Switch CSP to Enforcing**: Review `/api/v1/security/csp-report` logs across all vendor/admin/tourist flows and switch `Content-Security-Policy-Report-Only` in `frontend/next.config.js` to enforcing `Content-Security-Policy`.
