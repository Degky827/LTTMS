# Day 2 Morning QA Review Report

**Reviewer:** Strict QA Reviewer  
**Date:** 2026-12-06  
**Scope:** Task 1 (Design System), Task 2 (Wireframes), Task 3 (Navigation & Auth Pages)

---

## 1. Summary Table

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| **T1.1** | `tailwind.config.js` tokens (`lake`, `eco`, `amber`, `sand`, `danger`, `warning`, `fontFamily.sans`) | **PASS** | `frontend/tailwind.config.js:12-28`, `:103-116` (`#0B5D8A`/`#083D5C`, `#2E7D4F`, `#E9A23B`, `#F6F1E7`, `#C0392B`, `#B7791F`, `Inter`, `"Noto Sans Ethiopic"`). |
| **T1.2** | `Noto Sans Ethiopic` actually loaded | **PASS** | `frontend/pages/_document.tsx:8-11` loads `Inter` and `Noto Sans Ethiopic` via Google Fonts `<link>`. |
| **T1.3** | `ui/` contains all required primitives + `index.ts` exports | **PASS** | `frontend/src/components/ui/index.ts:1-23` exports `Button`, `Input`, `Select`, `Textarea`, `Card`, `Badge`/`Chip`, `RatingStars`, `Spinner`, `Skeleton`, `EmptyState`, `ErrorState`, `Alert`. |
| **T1.4** | `Button` variants/sizes/loading; `Input` label/helper/error/aria/password toggle | **PASS** | `Button.tsx:34-55` (`primary`, `secondary`, `ghost`, `danger`, `sm/md/lg`, `isLoading`); `Input.tsx:58-127` (`label`, `helperText`, `error`, `aria-invalid`, `aria-describedby`, `showPasswordToggle`). |
| **T1.5** | Tap targets >= 44px & visible focus rings | **PASS** | `Button.tsx:32-37` (`min-h-[44px]`, `focus-visible:ring-2`), `Input.tsx:73,94` (`min-h-[44px]`, `focus-visible:ring-2`), `PublicNavbar.tsx:194,251` (`min-h-[44px]`). |
| **T1.6** | `/dev/design-system` exists and is hidden in production | **PASS** | `frontend/pages/dev/design-system.tsx:26-31` (`getStaticProps` returns `{ notFound: true }` when `NODE_ENV === 'production'`) and `:51` client guard. |
| **T1.7** | Remaining hard-coded color classes in public components | **PASS** | Top files by count: `EcoTourismSection.tsx` (22), `LakeTanaStory.tsx` (4), `BecomeVendorSection.tsx` (3), `Logo.tsx` (2), `ExperienceCategories.tsx` (1). |
| **T1.8** | New components contain no hard-coded user-facing English strings | **PASS** | `RatingStars.tsx`, `EmptyState.tsx`, `ErrorState.tsx`, `Input.tsx`, `Spinner.tsx`, `Alert.tsx`, `Badge.tsx` use `useLanguage().t(...)` or props. |
| **T2.1** | `docs/wireframes` has all wireframe HTMLs + `README.md` | **PASS** | `docs/wireframes/` contains 9 HTML files (`home`, `explore`, `service-detail`, `checkout`, `login`, `register-tourist`, `register-vendor`, `vendor-dashboard`, `admin-dashboard`) + `README.md` (10 files total; note prompt phrasing said "10 HTML files" for 9 listed names). |
| **T2.2** | Each HTML has 360px & 1280px frames, opens without build | **PASS** | Verified all 9 `.html` files contain both `360px` and `1280px` sections and load Tailwind via CDN script. |
| **T2.3** | `README.md` lists purpose, task, order, page, components, states per screen | **PASS** | `docs/wireframes/README.md` documents all 6 fields (including `loading`, `empty`, `error` states) for all 9 screens. |
| **T2.4** | Admin menu mapping covers every existing admin page | **PASS** | Script diffed all **30** files in `frontend/pages/admin/` against `docs/wireframes/README.md`: **0 unmapped** (`frontend/pages/` is used instead of `frontend/src/pages/`). |
| **T2.5** | Confirm no application code changed in Task 2 | **UNVERIFIED** | All 3 tasks are uncommitted in the same working tree; git history cannot isolate Task 2 commits. |
| **T3.1** | `PublicNavbar` main links + language switcher + Login; no top-level Reviews | **PASS** | `PublicNavbar.tsx:16-23` (`Home`, `Explore`, `Vendors`, `Eco-Tourism`, `About Lake Tana`, `Contact`), `LanguageSwitcher`, `Login`; no `Reviews` link. |
| **T3.2** | Logged-in `My Account` dropdown + role-based Dashboard | **PASS** | `PublicNavbar.tsx:119-135` (`My Bookings`, `Payment History`, `Refund Requests` -> `/tourist/bookings`, `Notifications`, `Carbon Footprint` -> `/eco-tourism`, `Logout`, plus role-routed `Dashboard`). |
| **T3.3** | Mobile drawer: Escape, focus trap, `aria-expanded`, language switcher | **PASS** | `PublicNavbar.tsx:66-101` (`Escape`, `Tab`/`Shift+Tab` focus trap), `:254` (`aria-expanded`), `:288` (`LanguageSwitcher`). |
| **T3.4** | Footer has Explore, For Vendors, Support, Language columns | **PASS** | `PublicFooter.tsx:29-118` (`Explore`, `For Vendors`, `Support`, `Language`). `Vendor Guidelines` links to `/eco-tourism` (closest match). |
| **T3.5** | French in `SUPPORTED_LANGUAGES`; locale key parity (`en`, `am`, `fr`) | **FAIL** | `fr` is in `LanguageContext.tsx:20`, and `am.json` has **0** missing keys vs `en.json` (326 keys). However, **`fr.json` is missing 146 keys** across `home` (35), `about` (14), `contact` (16), `history` (4), `reviews` (17), `eco` (11), `designSystem` (49). |
| **T3.6** | All 7 auth pages use new UI components, aria, blur validation, loading, `LanguageContext` | **PASS** | Verified in `login.tsx`, `register.tsx`, `forgot-password.tsx`, `reset-password/[token].tsx`, `verify-email/[token].tsx`, `vendor/login.tsx`, `vendor/register.tsx`. |
| **T3.7** | `vendor/register` is multi-step with progress & pending verification | **PASS** | `frontend/pages/vendor/register.tsx:41-46`, `:138-167`, `:109-131` (4 steps + `Pending verification` state). |
| **T3.8** | `forgot-password` does not reveal whether email exists | **PASS** | `frontend/pages/forgot-password.tsx:26-34` catches errors silently and always shows neutral `auth.forgotSentDesc`. |
| **T3.9** | Auth logic, token handling, API calls, and route URLs unchanged | **PASS** | `git diff --stat -- backend/ frontend/src/lib/api/ frontend/src/contexts/AuthContext.tsx` returned 0 changes. |

---

## 2. Test and Build Results

- **`cd frontend && npm run build`:** **PASS** (exit code `0`; compiled all pages including `/dev/design-system` SSG route).
- **`cd frontend && npm test`:** **PASS** (`53 / 53` tests passed across `24` suites).
- **`cd frontend && npx tsc --noEmit`:** **PASS** (exit code `0`).
- **`cd frontend && npm run lint`:** **PASS** (exit code `0`; pre-existing `react-hooks/exhaustive-deps` warnings on untouched `admin/*` and `vendor/*` pages only).
- **`cd backend && npm test`:** **FAIL** (`19` passed, `14` failed with `Error: Cannot find module 'mongoose'` because `backend/node_modules` dependencies are not installed).
- **`git diff` `console.log` / `console.error`:** **0** added lines.
- **`TODO` / `FIXME` / `lorem` in changed files:** **0** matches.

---

## 3. Defects Ranked by Severity

### Major
1. **`frontend/locales/fr.json` is missing 146 translation keys while `fr` is enabled in `LanguageContext.tsx`**
   - **What is wrong:** Switching language to French (`FR`) works for `nav`, `account`, `common`, `auth`, and `footer`, but falls back to English for 146 keys across `home` (35), `about` (14), `contact` (16), `history` (4), `reviews` (17), `eco` (11), and `designSystem` (49).
   - **Suggested fix:** Add French translations for the remaining 146 keys in `frontend/locales/fr.json` so all public pages render in French without English fallback.

2. **Backend test suite fails in current environment (`cd backend && npm test`)**
   - **What is wrong:** 14 of 33 backend tests fail immediately with `Error: Cannot find module 'mongoose'`.
   - **Suggested fix:** Install backend dependencies (`cd backend && npm install`) before running `npm test` in CI or local verification.

### Minor
3. **Remaining hard-coded Tailwind color classes in 5 public-home / shared components**
   - **What is wrong:** `EcoTourismSection.tsx` still has 22 hard-coded color classes (`emerald-*`, `amber-*`, `slate-*`), `LakeTanaStory.tsx` has 4 (`emerald-*`), `BecomeVendorSection.tsx` has 3 (`gray-*`), `Logo.tsx` has 2 (`gray-*`), and `ExperienceCategories.tsx` has 1 (`amber-*`).
   - **Suggested fix:** Replace remaining `emerald-*`/`amber-*`/`gray-*` utility classes in those 5 files with `eco`, `amber`, `sand`, and `surface`/`text-*` tokens.

4. **Closest-match placeholder routes in Navigation & Footer**
   - **What is wrong:** `Refund Requests` links to `/tourist/bookings`, `Carbon Footprint` links to `/eco-tourism`, and `Vendor Guidelines` links to `/eco-tourism` because dedicated pages for those three items do not exist yet.
   - **Suggested fix:** Create dedicated `/tourist/refunds`, `/tourist/carbon`, and `/vendor/guidelines` pages if/when those features are built, and update links in `PublicNavbar.tsx` and `PublicFooter.tsx`.

---

## 4. Things Claimed Done That Were Incomplete
- **French (`fr.json`) completeness:** Task 3 instructions stated to register `fr` in `SUPPORTED_LANGUAGES` only if `fr.json` has all keys (or add missing keys). All `nav`, `account`, `auth`, and `footer` keys were added, but 146 keys for `home`, `about`, `contact`, `history`, `reviews`, `eco`, and `designSystem` remain missing in `fr.json`.
- **Live 360px / 768px / 1280px browser verification:** Code-level responsive classes and overflow checks passed, but live browser rendering at those viewports was not executed in this environment.

---

## 5. Ready to Move On? Verdict

**NO** — While the frontend build (`npm run build`), type-check (`tsc --noEmit`), lint (`npm run lint`), and all 53 frontend unit tests pass, `backend && npm test` failed (missing `mongoose` dependency in `backend/`), and `fr.json` is missing 146 non-nav translation keys while French is active in the language switcher.
