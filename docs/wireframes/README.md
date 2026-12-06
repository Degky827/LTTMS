# LTTMS Low-Fidelity Wireframes

Low-fidelity, grayscale-only wireframes for the Lake Tana Tourism Management System (LTTMS), designed **mobile-first (360px)** alongside **desktop (1280px)** in each self-contained HTML file.

> **Note on file paths:** In this repository, Next.js Pages Router files live under `frontend/pages/` (there is no `frontend/src/pages/` directory). Reusable UI primitives live under `frontend/src/components/ui/`.

---

## Wireframe Index

| Screen | File | Existing Page File |
| --- | --- | --- |
| Home | [home.html](./home.html) | `frontend/pages/index.tsx` |
| Explore | [explore.html](./explore.html) | `frontend/pages/explore.tsx` (also `services.tsx`, `experiences.tsx`) |
| Service Detail | [service-detail.html](./service-detail.html) | `frontend/pages/services/[slug].tsx` |
| Checkout | [checkout.html](./checkout.html) | `frontend/pages/checkout/[id].tsx` (also `booking/[id].tsx`, `booking/payment-status.tsx`) |
| Login | [login.html](./login.html) | `frontend/pages/login.tsx` (also `vendor/login.tsx`) |
| Register (Tourist) | [register-tourist.html](./register-tourist.html) | `frontend/pages/register.tsx` |
| Register (Vendor) | [register-vendor.html](./register-vendor.html) | `frontend/pages/vendor/register.tsx` (also `vendor/onboarding.tsx`, `vendor/verification.tsx`) |
| Vendor Dashboard | [vendor-dashboard.html](./vendor-dashboard.html) | `frontend/pages/vendor/dashboard.tsx` |
| Admin Dashboard | [admin-dashboard.html](./admin-dashboard.html) | `frontend/pages/admin/dashboard.tsx` (also `admin/index.tsx`) |

---

## Screen Specifications

### 1. Home (`home.html`)
- **Purpose:** Primary entry point introducing Lake Tana eco-tourism, quick tour discovery, and trust pillars.
- **User's Main Task:** Search for a tour by destination/activity, date, and guest count, or jump into a featured category/service.
- **Section Order:**
  1. Navbar (Logo, navigation links, language switcher, Sign In / Get Started)
  2. Hero with Quick Search (`what`, `when`, `guests`)
  3. Category Shortcuts (Boat Tours, Island Monasteries, Eco-Lodges, Guided Excursions)
  4. Featured Services grid
  5. "Why Book With Us" value pillars
  6. Eco-Tourism Highlight (UNESCO Biosphere Reserve & conservation impact)
  7. Footer (Explore, Portals, Support, Payment methods)
- **Existing Page File:** `frontend/pages/index.tsx`
- **UI Components Used:** `Button`, `Input`, `Select`, `DatePicker`, `Card`, `Badge`, `RatingStars`
- **States to Design:**
  - **Loading:** `Skeleton` (`variant="card"`) for Featured Services cards while listings load.
  - **Empty:** `EmptyState` if featured services query returns 0 active listings, with CTA to `/explore`.
  - **Error:** `ErrorState` with `onRetry` if initial homepage data fetch fails.

### 2. Explore (`explore.html`)
- **Purpose:** Browse, search, filter, and sort all Lake Tana tours, stays, and experiences.
- **User's Main Task:** Narrow down listings by category, price, date, eco-certification, and rating to find a suitable experience.
- **Section Order:**
  - **Mobile (360px):** Navbar -> Search bar + `Filters` trigger + Sort select -> 1-column service card grid -> `Filters` bottom sheet overlay (category, price, date, eco-badge, rating).
  - **Desktop (1280px):** Navbar -> 2-column layout: Left Filters sidebar (category, price, date, eco-badge, rating) + Right results column (count, Sort dropdown, 3-column card grid, Pagination).
- **Existing Page File:** `frontend/pages/explore.tsx` (related: `frontend/pages/services.tsx`, `frontend/pages/experiences.tsx`)
- **UI Components Used:** `SearchInput`, `Input`, `Select`, `Checkbox`, `DatePicker`, `Button`, `Card`, `Badge`, `Chip`, `RatingStars`, `Pagination`, `Modal` (bottom sheet on mobile)
- **States to Design:**
  - **Loading:** Grid of `Skeleton` cards (`variant="card"` + `variant="text"`) + `Spinner` on filter change.
  - **Empty:** `EmptyState` ("No listings found matching your criteria") with a "Reset Filters" `Button`.
  - **Error:** `ErrorState` with `onRetry` when the search API fails.

### 3. Service Detail (`service-detail.html`)
- **Purpose:** Present full excursion/stay details, availability, reviews, and operator trust signals to convert a visitor into a booking.
- **User's Main Task:** Inspect itinerary, verify open dates/seats, and click **Book now**.
- **Section Order:**
  - **Mobile (360px):** Back/Save bar -> Gallery carousel -> Title, Rating & Eco-Badge -> Description -> Availability Calendar -> Reviews -> Vendor Card -> Sticky bottom bar (Price + `Book now`).
  - **Desktop (1280px):** Navbar/Breadcrumb -> Photo gallery grid -> 2-column body: Left (Title/Rating/Eco-Badge, Description, Availability Calendar, Reviews, Vendor Card) + Right sticky Price & Booking box.
- **Existing Page File:** `frontend/pages/services/[slug].tsx`
- **UI Components Used:** `Breadcrumb`, `Badge`, `RatingStars`, `Card`, `Button`, `DatePicker`, `Avatar`, `Tabs`, `Alert`
- **States to Design:**
  - **Loading:** Full-page `Skeleton` layout for gallery, title, and booking box.
  - **Empty:** `EmptyState` for the Reviews section when a service has no reviews yet; unavailable date notice in calendar.
  - **Error:** `ErrorState` if the service slug fails to load or is not found (`404`).

### 4. Checkout (`checkout.html`)
- **Purpose:** Guide the tourist through a transparent 4-step booking and payment flow.
- **User's Main Task:** Confirm date and guests, review itemized pricing (including platform commission and total), select a payment method, and receive confirmation.
- **Section Order:**
  1. Checkout Header + 4-step progress indicator (`1. Date and guests` -> `2. Review price` -> `3. Pay` -> `4. Confirmation`)
  2. Always-visible Order Summary (compact/top summary on mobile; sticky right-hand summary on desktop showing base price, platform commission, and total due)
  3. Active Step Panel (Date & guests -> Traveler details & price review -> Payment gateway selection -> Receipt confirmation)
- **Existing Page File:** `frontend/pages/checkout/[id].tsx` (related: `frontend/pages/booking/[id].tsx`, `frontend/pages/booking/payment-status.tsx`)
- **UI Components Used:** `Card`, `Input`, `Textarea`, `Select`, `Button`, `Badge`, `Alert`, `Spinner`
- **States to Design:**
  - **Loading:** `Spinner` inside payment submit `Button` (`isLoading`) and `Skeleton` while loading booking quote.
  - **Empty:** `EmptyState` if checkout session/booking ID is missing or expired, with link back to `/explore`.
  - **Error:** `Alert` (`variant="danger"`) for payment/validation errors and `ErrorState` with `onRetry` if quote fetch fails.

### 5. Login (`login.html`)
- **Purpose:** Authenticate Tourists, Vendors, and Admins into their role-appropriate portals.
- **User's Main Task:** Sign in with email and password (with show/hide toggle) or navigate to password recovery / registration.
- **Section Order:**
  - **Mobile (360px):** Compact header (Logo + Language switcher) -> Heading -> Email & Password form -> Remember me / Forgot password -> Sign In CTA -> Tourist / Vendor sign-up links.
  - **Desktop (1280px):** Split 2-column layout: Left brand/context panel + Right centered login form.
- **Existing Page File:** `frontend/pages/login.tsx` (also `frontend/pages/vendor/login.tsx`)
- **UI Components Used:** `Input` (including password show/hide toggle), `Checkbox`, `Button`, `Alert`, `Card`
- **States to Design:**
  - **Loading:** `Button` `isLoading` state during authentication request.
  - **Empty:** N/A (form screen; validation prompts shown inline).
  - **Error:** `Alert` (`variant="danger"`) for invalid credentials / locked account + field-level `Input` `error` props.

### 6. Register (Tourist) (`register-tourist.html`)
- **Purpose:** Onboard new travelers to book tours, save favorites, and manage receipts.
- **User's Main Task:** Complete account details and accept terms to create a tourist account.
- **Section Order:**
  - **Mobile (360px):** Header -> Title -> Full Name, Email, Phone, Password, Confirm Password -> Terms checkbox -> Create Account CTA -> Sign In link.
  - **Desktop (1280px):** Split 2-column layout: Left traveler benefits panel + Right registration form.
- **Existing Page File:** `frontend/pages/register.tsx`
- **UI Components Used:** `Input` (with password show/hide toggle), `Checkbox`, `Button`, `Alert`
- **States to Design:**
  - **Loading:** `Button` `isLoading` state while submitting registration.
  - **Empty:** N/A (form screen).
  - **Error:** Field-level `Input` `error` messages and `Alert` (`variant="danger"`) for duplicate email or server errors.

### 7. Register (Vendor) (`register-vendor.html`)
- **Purpose:** Multi-step onboarding for boat cooperatives, guides, and eco-lodges to join the marketplace and submit KYC documents.
- **User's Main Task:** Complete the 4-step registration (`Account`, `Business`, `KYC documents`, `Review`) and submit for admin verification.
- **Section Order:**
  1. Partner Header + 4-step progress indicator (`1. Account`, `2. Business`, `3. KYC documents`, `4. Review`)
  2. Active Step Form (left/main column on desktop; full-width on mobile)
  3. Step Summary Overview sidebar (desktop only)
  4. Back / Next navigation buttons
- **Existing Page File:** `frontend/pages/vendor/register.tsx` (related: `frontend/pages/vendor/onboarding.tsx`, `frontend/pages/vendor/verification.tsx`)
- **UI Components Used:** `Input`, `Select`, `Textarea`, `Button`, `Card`, `Badge`, `Alert`
- **States to Design:**
  - **Loading:** `Button` `isLoading` during step submission / document upload.
  - **Empty:** Empty file-upload state in Step 3 (`KYC documents`) prompting license upload.
  - **Error:** `Alert` (`variant="danger"`) for upload failures or validation errors per step.

### 8. Vendor Dashboard (`vendor-dashboard.html`)
- **Purpose:** Give operators an at-a-glance operational hub for bookings, net revenue, ratings, and KYC status.
- **User's Main Task:** Monitor KYC verification progress, track KPIs (bookings, revenue, rating), and act on recent bookings.
- **Section Order:**
  - **Mobile (360px):** Top bar (Drawer menu + Notifications) -> KYC Progress Banner -> Summary Cards (Bookings, Revenue, Rating) -> Recent Bookings cards.
  - **Desktop (1280px):** Left Vendor Sidebar + Main Workspace (Header with `+ Add Service` CTA -> KYC Progress Banner -> 3 Summary Cards -> Recent Bookings Table).
- **Existing Page File:** `frontend/pages/vendor/dashboard.tsx`
- **UI Components Used:** `Card`, `Badge`, `Button`, `DataTable`, `RatingStars`, `Alert`, `Skeleton`, `EmptyState`, `ErrorState`
- **States to Design:**
  - **Loading:** `Skeleton` for summary KPI cards and recent bookings table rows.
  - **Empty:** `EmptyState` in Recent Bookings when a new vendor has no bookings yet.
  - **Error:** `ErrorState` with `onRetry` if dashboard metrics fail to load.

### 9. Admin Dashboard (`admin-dashboard.html`)
- **Purpose:** Central governance console for platform administrators to oversee users, vendor KYC, finances, moderation, and system health.
- **User's Main Task:** Review pending queues (Vendor KYC, Service Moderation, Refunds, Complaints) and navigate to management modules.
- **Section Order:**
  - **Mobile (360px):** Top bar (Menu + Role badge) -> Horizontal scrollable group pills (`Users`, `Vendors`, `Finance`, `Moderation`, `System`) -> 2x2 KPI grid -> Pending Action Queues list.
  - **Desktop (1280px):** Left Admin Sidebar grouped into `Users`, `Vendors`, `Finance`, `Moderation`, `System` -> Main Workspace (Header -> 4 KPI Cards -> Revenue/Bookings Chart + Action Queues).
- **Existing Page File:** `frontend/pages/admin/dashboard.tsx` (also `frontend/pages/admin/index.tsx`)
- **UI Components Used:** `Card`, `Badge`, `Button`, `DataTable`, `Tabs`, `Alert`, `Skeleton`, `EmptyState`, `ErrorState`
- **States to Design:**
  - **Loading:** `Skeleton` for KPI cards, chart area, and action queue items.
  - **Empty:** `EmptyState` inside queues when no pending KYC/moderation items exist.
  - **Error:** `ErrorState` with `onRetry` if admin overview metrics fail to load.

---

## Admin Sidebar Menu Mapping (All 29 Existing Admin Pages)

Every existing file in `frontend/pages/admin/` is mapped into the 5 sidebar groups:

| Sidebar Group | Admin Page File | Purpose |
| --- | --- | --- |
| **Overview** | `admin/index.tsx` | Admin portal entry / redirect |
| **Overview** | `admin/dashboard.tsx` | Main admin KPI & queue overview |
| **1. Users** | `admin/users/index.tsx` | All platform users directory |
| **1. Users** | `admin/tourists/index.tsx` | Tourists list & status |
| **1. Users** | `admin/tourists/[userId].tsx` | Individual tourist profile & bookings |
| **1. Users** | `admin/support-agents.tsx` | Support staff management |
| **1. Users** | `admin/roles.tsx` | RBAC roles management |
| **1. Users** | `admin/permissions.tsx` | Granular permissions matrix |
| **2. Vendors** | `admin/vendors/index.tsx` | Vendors directory |
| **2. Vendors** | `admin/vendors/[vendorId].tsx` | Individual vendor details & actions |
| **2. Vendors** | `admin/vendors/verification.tsx` | Vendor KYC verification queue |
| **2. Vendors** | `admin/eco-badges/index.tsx` | Eco-badge certification management |
| **3. Finance** | `admin/bookings/index.tsx` | All marketplace bookings |
| **3. Finance** | `admin/bookings/[bookingId].tsx` | Booking financial & status detail |
| **3. Finance** | `admin/payments/index.tsx` | Payment transactions ledger |
| **3. Finance** | `admin/commissions/index.tsx` | Commission ledger & payouts |
| **3. Finance** | `admin/commissions/configuration.tsx` | Tiered commission rules config |
| **3. Finance** | `admin/refunds/index.tsx` | Refund requests & rollback queue |
| **3. Finance** | `admin/refunds/[refundId].tsx` | Individual refund review & execution |
| **3. Finance** | `admin/reports/index.tsx` | Financial & operational reports |
| **4. Moderation** | `admin/services/index.tsx` | All listed services directory |
| **4. Moderation** | `admin/services/[serviceId].tsx` | Individual service inspection |
| **4. Moderation** | `admin/services/moderation.tsx` | Pending services approval queue |
| **4. Moderation** | `admin/reviews/index.tsx` | Traveler reviews moderation |
| **4. Moderation** | `admin/complaints/index.tsx` | Customer complaints queue |
| **4. Moderation** | `admin/support/index.tsx` | Support tickets inbox |
| **4. Moderation** | `admin/support/[ticketId].tsx` | Individual support ticket thread |
| **5. System** | `admin/analytics.tsx` | Platform-wide analytics |
| **5. System** | `admin/audit-logs.tsx` | Security & admin audit logs |
| **5. System** | `admin/settings.tsx` | Global platform settings |

---

## Other Existing Pages (Outside Core 9 Wireframes)

The following existing pages in `frontend/pages/` are secondary or portal subpages not covered by the 9 core wireframes:
- **Public informational & secondary routes:** `about.tsx`, `contact.tsx`, `history.tsx`, `eco-tourism.tsx`, `destinations/index.tsx`, `destinations/[slug].tsx`, `vendors.tsx`, `vendors/[slug].tsx`, `reviews.tsx`, `booking.tsx`.
- **Auth utility & error routes:** `forgot-password.tsx`, `reset-password/[token].tsx`, `verify-email/[token].tsx`, `404.tsx`, `forbidden.tsx`, `unauthorized.tsx`.
- **Tourist portal subpages:** `tourist/index.tsx`, `tourist/dashboard.tsx`, `tourist/bookings/index.tsx`, `tourist/bookings/[id].tsx`, `tourist/destinations/index.tsx`, `tourist/marketplace.tsx`, `tourist/notifications.tsx`, `tourist/payments.tsx`, `tourist/profile.tsx`, `tourist/receipts.tsx`, `tourist/reviews.tsx`, `tourist/saved.tsx`, `tourist/support/index.tsx`, `tourist/support/[id].tsx`.
- **Vendor portal subpages:** `vendor/availability.tsx`, `vendor/bookings/index.tsx`, `vendor/bookings/[bookingId].tsx`, `vendor/commissions.tsx`, `vendor/customers.tsx`, `vendor/eco-badge.tsx`, `vendor/notifications.tsx`, `vendor/pricing.tsx`, `vendor/profile.tsx`, `vendor/revenue.tsx`, `vendor/reviews.tsx`, `vendor/services/index.tsx`, `vendor/services/new.tsx`, `vendor/services/[serviceId]/edit.tsx`, `vendor/settings.tsx`, `vendor/support.tsx`.
- **Dev & Next.js internals:** `dev/design-system.tsx`, `_app.tsx`, `_document.tsx`.
