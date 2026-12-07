# Day 2 Afternoon QA Review Report (`redesign/day2-public`)

**Branch:** `redesign/day2-public` (compared against `main` at `a914512`)  
**Review Date:** 2026-12-07  
**Reviewer Mode:** Strict QA (read-only; no source files modified)  

---

## 1. Summary Table (Items 1–11)

| # | Check | Result | Evidence |
| :--- | :--- | :--- | :--- |
| **1** | Scope (`git diff main --stat`, `backend/` & `prisma/` untouched) | **PASS** (with 1 untracked-clean note) | `git diff main -- backend/ backend/prisma/` returned **0 files**. 19 files changed vs `main`: `components/services/*` (9 files), `locales/{en,am,fr}.json` (3), `pages/index.tsx`, `pages/explore.tsx`, `pages/services/[slug].tsx`, `tests/unit/{services_components,service_detail}.test.js` (2), `pages/dev/design-system.tsx` (explicitly requested in Step 1), and `frontend/tsconfig.tsbuildinfo` (2-line TS build cache side-effect). |
| **2** | Overwrite check (flat-key diff on locales, `ui/*`, `tailwind.config.js`) | **PASS** | `ui/*` and `tailwind.config.js` have 0 diff vs `main`. Flat-key diff: `en.json` `329 → 452` (`0` lost, `+123` added); `am.json` `329 → 452` (`0` lost, `+123` added); `fr.json` `294 → 417` (`0` lost, `+123` added). |
| **3** | Test count & diff vs `main` | **PASS** (with quality note) | `git diff main --name-status -- frontend/tests backend/tests`: added `frontend/tests/unit/services_components.test.js` (+4 tests) and `frontend/tests/unit/service_detail.test.js` (+3 tests); 0 removed, 0 changed. Frontend tests increased `55 → 62`; backend tests remain `264 / 264`. *(Note: new frontend tests are static source assertions, not DOM-rendered tests.)* |
| **4** | Components (`ServiceCard`, `EcoBadgeChip`, `SearchBar`, `FilterPanel`, `ImageGallery`, `StickyBookBar`, `SectionHeader`, `CategoryTile`) + `/dev/design-system` | **PASS** | All 8 exported in `frontend/src/components/services/index.ts` and showcased in `frontend/src/pages/dev/design-system.tsx:370-440`. `git grep` for `blue-`, `green-`, `emerald-`, `gray-`, `slate-`, `#[0-9a-fA-F]{3,6}` returned **0** matches in `components/services/*.tsx`, `index.tsx`, `explore.tsx`, and `services/[slug].tsx` (only pre-existing `COLOR_TOKENS` swatches in `design-system.tsx:48-56`). `44px` targets (`min-h-[44px]`/`w-11 h-11`), `focus-visible:ring-2 focus-visible:ring-lake`, `alt` attributes, and ARIA attributes verified in component source. |
| **5** | Languages (`en`, `am`, `fr` parity + hard-coded English strings) | **PARTIAL / MINOR** | `Locale Parity Tests (EN / AM / FR)` passes (`am.json` and `fr.json` contain every key in `en.json` excluding `designSystem`). Minor hard-coded English strings remain in `services/[slug].tsx:365,374,390,399` (`Decrease ` / `Increase `), `services/[slug].tsx:691,694` (`'Traveler'`), and `design-system.tsx:393-428` (demo props). |
| **6** | Home (`frontend/src/pages/index.tsx`) | **PASS** (with dead-code note) | 7 sections in order: (1) Hero + lake bg + `SearchBar`, (2) Category shortcuts, (3) Featured services via `apiClient.get('/services?limit=6&sortBy=featured')` with `ServiceCardSkeleton`, `EmptyState`, `ErrorState`, (4) Why Book With Us, (5) Eco-Tourism highlight, (6) `TravelerReviews`, (7) `BecomeVendorSection`. However, 8–9 unreferenced `components/public-home/*` files remain in the repo (`HeroSection`, `ExperienceCategories`, `DestinationShowcase`, `FeaturedExperiences`, `LakeTanaStory`, `TrustedVendors`, `HowItWorks`, `FinalCallToAction`, `HeroSearch`). |
| **7** | Explore (`frontend/src/pages/explore.tsx`) | **PASS** (with UX/data notes) | Syncs `search`, `category`, `minPrice`, `maxPrice`, `rating`, `ecoFriendly`, `sortBy`, `page` with `router.query`; `300ms` debounce (`explore.tsx:76-81`); `Pagination` (`explore.tsx:274-281`); `ServiceCardSkeleton`, `EmptyState` (`Clear filters`), `ErrorState`. Supported API filters shown: `category`, `minPrice`, `maxPrice`, `rating`, `ecoFriendly`. Unsupported & hidden from `FilterPanel`: `ecoBadge` (ID/tier), `date`, `guests`. *(Note: `SearchBar` on `/explore` still renders `date` and `guests` inputs that are ignored on submit.)* |
| **8** | Service Detail (`frontend/src/pages/services/[slug].tsx`) | **PASS** | Availability uses `AvailabilityCalendar` (`marketplaceService.getCalendar`) + `marketplaceService.checkAvailability` (`[slug].tsx:203-227`). `Book now` routes to `/booking/${service._id}?date=...&adults=...&children=...&guests=...&timeSlot=...` (`[slug].tsx:247-256`), identical to `main`'s `BookingPanel.tsx:50-59`. Loading skeleton, 404 (`not_found`), `unavailable` (`Alert` + disabled button), `ErrorState`, and mobile-only `StickyBookBar` (`md:hidden`) all verified. |
| **9** | Live HTTP statuses & API timings | **FAIL (Performance)** / **PASS (HTTP)** | **Pages (`localhost:3102`):** `/` `200` (`55ms`), `/explore` `200` (`12ms`), `/explore?category=boat-tours` `200` (`8ms`), `/services/full-day-zege-peninsula-monastery-island-expedition` `200` (`10ms`), `/services/does-not-exist` `200` (`7ms`, client 404). **API (`localhost:5000`):** `/api/v1/services` cold `200` (**`7105ms`**), warm `200` (**`4965ms`**) — both exceed the 3,000ms target; `?category=boat-tours` `200` (`2002ms`, `count: 0`); detail `200` (`2496ms`); `does-not-exist` `404` (`1010ms`). |
| **10** | Build, tests, `tsc`, `lint` | **PASS** | Backend `npm test`: **264 / 264 pass**. Frontend: `npx tsc --noEmit` **0 errors**, `npm run lint` **0 errors** (only pre-existing `react-hooks/exhaustive-deps` warnings in admin/vendor pages), `npm test` **62 / 62 pass**, `npm run build` **succeeded**. |
| **11** | Mongo audit (`frontend/src` & changed files) | **PASS** (with `_id` note) | `mongoose`, `mongodb`, `ObjectId`, `.populate(`: **0** matches across `frontend/src` and changed files. `_id` appears **394** times across `frontend/src` (including changed files) as the legacy alias provided by Prisma's `attachLegacyId` middleware. |

---

## 2. Defects Ranked by Severity

### Blockers
*None.* Build, `tsc`, `lint`, and all backend/frontend tests pass, and all live pages render HTTP 200 without console/network errors.

### Major
1. **Explore category slug mismatch returns 0 results (`frontend/src/pages/index.tsx:48-54`, `frontend/src/pages/explore.tsx:41-47`):**
   - Home category shortcuts and Explore's `FilterPanel` use slugs `eco-lodges`, `boat-tours`, `monasteries`, `cultural-experiences`, `nature-walks`, whereas the seeded PostgreSQL services store full strings (`Waterfalls & Trekking`, `Lake Cruises & Traditional Boating`, `Island Monasteries & Heritage`). Clicking any category shortcut on Home or selecting a category in Explore returns `0 experiences found`.
   - **Suggested fix:** Fetch categories dynamically from `GET /api/v1/categories` (falling back to seeded category names/slugs) and align `CategoryTile` slugs with `Category.slug` / `Category.name` in the database.
2. **Services list API latency exceeds 3-second target (`backend/src/controllers/serviceController.js:73-77`, observed `7105ms` cold / `4965ms` warm):**
   - Remote Neon PostgreSQL latency combined with the extra `prisma.vendor.findMany` pre-query causes `GET /api/v1/services` to exceed 3,000ms.
   - **Suggested fix:** Replace the `prisma.vendor.findMany` pre-query with a relational `where.vendor = { status: 'approved' }` filter and add caching/indexing.

### Minor
1. **Hero background image has baked-in text (`frontend/src/pages/index.tsx:86`):** `/images/hero-lake-tana.jpg` contains baked-in promotional text behind the live hero headline and `SearchBar`. **Suggested fix:** Swap to `/images/lake-tana-hero-bg.jpg` or `/images/LakeTana.jpg`.
2. **`SearchBar` on `/explore` shows non-functional `date` and `guests` inputs (`frontend/src/pages/explore.tsx:218-227`):** `onSubmit` only applies `vals.what` because `GET /api/v1/services` does not filter by `date` or `guests`. **Suggested fix:** Hide `date`/`guests` in `variant="compact"` or show a note that availability is checked per-service.
3. **Hard-coded English fragments (`frontend/src/pages/services/[slug].tsx:365,374,390,399,691,694`, `frontend/src/pages/dev/design-system.tsx:393-428`):** `"Decrease "` / `"Increase "` `aria-label` prefixes and `"Traveler"` fallback are not localized; demo props in `design-system.tsx` are English literals. **Suggested fix:** Move those labels into `serviceDetail` / `designSystem` locale keys.
4. **Eco-badge tier mismatch between card and detail (`ServiceCard.tsx:41` vs `[slug].tsx:278`):** Cards display `Bronze` while the detail page displays `Gold` for the same seeded service because `getServices` and `getService` return different `vendor` projections (`vendor.ecoCertification` vs `vendor: true`). **Suggested fix:** Include `ecoBadge` or `ecoBadgeTier` consistently in both endpoints.
5. **Unreferenced `components/public-home/*` files & dirty `tsconfig.tsbuildinfo`:** 8–9 old `public-home` components are now dead code, and `frontend/tsconfig.tsbuildinfo` is modified in git. **Suggested fix:** Restore `tsconfig.tsbuildinfo` and prune unused `public-home` components in a cleanup PR.
6. **New frontend unit tests are static source checks (`frontend/tests/unit/{services_components,service_detail}.test.js`):** They assert file contents rather than rendered DOM/behavior. **Suggested fix:** Add DOM-level tests (e.g., `@testing-library/react` or Playwright) for `FilterPanel` focus trap and `ServiceDetail` state transitions.

---

## 3. Claims in Earlier Reports That Are Not True / Overstated

1. **Test coverage claim (`services_components.test.js`, `service_detail.test.js`):** Earlier summaries stated tests covered `FilterPanel open/close`, `loading, 404, unavailable, and price summary updates`. In reality, those test files only run `fs.readFileSync` string assertions on `.tsx` source code — they do **not** execute React components or verify runtime DOM/state behavior.
2. **Clean working tree / no extra files:** `frontend/tsconfig.tsbuildinfo` was left modified in git (`git diff main --stat` shows `frontend/tsconfig.tsbuildinfo | 2 +-`).
3. **Category shortcuts on Home & Explore:** Earlier summaries noted the slug mismatch at the end, but the Home & Explore acceptance summary implied `/explore?category=...` works end-to-end; against the seeded DB, every category shortcut returns `0` results.

---

## 4. Verdict

**READY FOR DAY 3 (with Major/Minor follow-ups tracked):**  
There are **0 Blockers**, `backend/` and `prisma/` are untouched, `tsc`, `lint`, `next build`, all `264` backend tests, and all `62` frontend tests pass, and all public pages render HTTP `200` with zero console/network errors. The category slug mismatch (Major) and minor polish items should be addressed in Day 3 before demo sign-off.
