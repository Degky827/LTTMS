# LTTMS Prisma Schema Data Model Reference

**Source:** `backend/prisma/schema.prisma` (branch `main`, PostgreSQL datasource)  
**Exact Model Count:** **27 models**  
**Prisma `enum` Blocks:** **0** (all status, role, and type columns are modeled as `String` with `@default(...)` values)

---

## 1. Domain Grouping

| Domain | Models |
| :--- | :--- |
| **Identity** | `User` (`customerType`, `businessName`, `tradeLicenceNumber`), `RefreshToken` |
| **Vendor & KYC** | `Vendor` (`vendorType`, `createdByUserId`), `VendorDocument`, `VendorPermit` (`vendor_permit`), `PermitRule` (`permit_rules`), `VendorVerificationHistory` |
| **Catalog** | `Category`, `Destination`, `Service` |
| **Booking & Capacity** | `ReservationCapacity`, `ReservationHold`, `Booking`, `BookingStatusHistory`, `RentalItem` (`rental_item`), `Rental` (`rental`) |
| **Fish Market (Stage 3)** | `FishListing` (`fish_listing`), `FishRequest` (`fish_request`), `FishOrder` (`fish_order`), `FishOrderFill` (`fish_order_fill`), `FishSpeciesBlocklist` (`fish_species_blocklist`) |
| **Payments & Finance** | `Payment` (nullable `bookingId` + `orderId`, `pay_on_pickup`), `PaymentEvent`, `RefundRequest`, `CommissionRule`, `CommissionTransaction` (nullable `bookingId` + `orderId`), `VendorLedger`, `Settlement` |
| **Reviews & Support** | `Review`, `Message`, `Notification`, `SupportTicket` |
| **Eco** | `EcoBadge`, `EcoBadgeApplication`, `EcoBadgeHistory` |
| **Admin & Audit** | `AuditLog` |

---

## 2. Proposal Entity Comparison

Proposal entity list (`21` entities):

| Proposal Entity | Schema Status | Exact Match / Mapping |
| :--- | :--- | :--- |
| `User` | **Exists with the same name** | `User` (`users`) |
| `Vendor` | **Exists with the same name** | `Vendor` (`vendors`) |
| `Category` | **Exists with the same name** | `Category` (`categories`) |
| `Service` | **Exists with the same name** | `Service` (`services`) |
| `ReservationCapacity` | **Exists with the same name** | `ReservationCapacity` (`reservation_capacities`) |
| `ReservationHold` | **Exists with the same name** | `ReservationHold` (`reservation_holds`) |
| `Booking` | **Exists with the same name** | `Booking` (`bookings`) |
| `Payment` | **Exists with the same name** | `Payment` (`payments`) |
| `RefundRequest` | **Exists with the same name** | `RefundRequest` (`refund_requests`) |
| `Review` | **Exists with the same name** | `Review` (`reviews`) |
| `CommissionRule` | **Exists with the same name** | `CommissionRule` (`commission_rules`) |
| `CommissionTransaction` | **Exists with the same name** | `CommissionTransaction` (`commission_transactions`) |
| `VendorLedger` | **Exists with the same name** | `VendorLedger` (`vendor_ledgers`) |
| `Notification` | **Exists with the same name** | `Notification` (`notifications`) |
| `SupportTicket` | **Exists with the same name** | `SupportTicket` (`support_tickets`) |
| `AuditLog` | **Exists with the same name** | `AuditLog` (`audit_logs`) |
| `KycDocument` | **Exists under another name** | `VendorDocument` (`vendor_documents`) |
| `EcoBadge` | **Exists with the same name** | `EcoBadge` (`eco_badges`) |
| `VendorEcoBadge` | **Exists under another name** | `EcoBadgeApplication` (`eco_badge_applications`) + `EcoBadgeHistory` (`eco_badge_history`); `Vendor` also stores `ecoCertification`, `ecoBadgeTier`, and `ecoBadges` (`Json`) |
| `CarbonRecord` | **Does not exist** | No carbon footprint or emissions model exists in `schema.prisma` |
| `FraudFlag` | **Does not exist** | No fraud flag model exists in `schema.prisma` |

### Additional Schema Models Not in the Proposal List (`9` models)

| Model | Table (`@@map`) | Purpose |
| :--- | :--- | :--- |
| `RefreshToken` | `refresh_tokens` | Stores rotated refresh token hashes, token families, and revocation metadata. |
| `VendorVerificationHistory` | `vendor_verification_history` | Append-only audit trail of vendor KYC verification state transitions. |
| `EcoBadgeApplication` | `eco_badge_applications` | Vendor applications for eco-badges with sustainability evidence and admin review status. |
| `EcoBadgeHistory` | `eco_badge_history` | Historical log of eco-badge actions (awarded, revoked, etc.) per vendor. |
| `Destination` | `destinations` | Lake Tana destination catalog (monasteries, islands, natural sites) linked to services and bookings. |
| `BookingStatusHistory` | `booking_status_history` | Chronological log of booking status transitions and actors. |
| `PaymentEvent` | `payment_events` | Inbound payment webhook event log (payload, signature validity, processing status). |
| `Settlement` | `settlements` | Vendor payout withdrawal requests, approvals, and settlement references. |
| `Message` | `messages` | Direct user-to-user messages optionally linked to a booking. |

---

## 3. Relationship Claims Verification

1. **Does `Payment` hold the FK to `Booking`, or the reverse?**
   - **`Payment` holds the FK to `Booking`**: `Payment.bookingId` (`@map("booking")`) references `Booking.id` with `onDelete: Cascade`. (`Booking.transactionId` is a plain nullable `String?`, not a foreign key.)
2. **Booking–Payment cardinality:**
   - **1-to-Many (`1:N`)**: `Booking.payments` is `Payment[]` and `Payment.bookingId` is not `@unique`, so one booking can have multiple payment attempts/records.
3. **Booking–RefundRequest cardinality:**
   - **1-to-Many (`1:N`)**: `Booking.refundRequests` is `RefundRequest[]` and `RefundRequest.bookingId` is not `@unique`, so one booking can have multiple refund requests.
4. **Where eco-badge approval is stored:**
   - Approval workflow is stored on **`EcoBadgeApplication`** (`status`, `reviewerId`, `reviewedAt`, `rejectionReason`, `validUntil`), with an audit log in **`EcoBadgeHistory`**. Denormalized summary fields (`ecoCertification`, `ecoBadgeTier`, `ecoBadges`) also live on **`Vendor`**, and **`Service`** has an optional `ecoBadgeId` FK to `EcoBadge`.
5. **Where KYC documents are stored:**
   - **`VendorDocument`** (`vendorId`, `documentType`, `fileUrl`, `originalFilename`, `mimeType`, `fileSize`, `status`, `rejectionReason`, `reviewerId`, `reviewedAt`), with transition logs in **`VendorVerificationHistory`** (plus a legacy `Vendor.licenseFile` string field).
6. **Does anything store a carbon footprint?**
   - **No.** No model or field in `schema.prisma` stores carbon footprint or emissions data.

---

## 4. Complete Model Reference (All 27 Models)

### 4.1 Identity

#### `User` (`@@map("users")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `email`
- **Indexes:** `@@index([role, isActive])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `name`: `String` (required)
  - `email`: `String` (required, unique)
  - `phone`: `String?` (optional)
  - `password`: `String` (required)
  - `role`: `String` (required, `@default("tourist")`)
  - `avatar`: `String?` (optional)
  - `bio`: `String?` (optional)
  - `languagePreference`: `String` (required, `@default("en")`)
  - `isVerified`: `Boolean` (required, `@default(false)`)
  - `verificationToken`: `String?` (optional)
  - `verificationTokenExpire`: `DateTime?` (optional)
  - `resetPasswordToken`: `String?` (optional)
  - `resetPasswordExpire`: `DateTime?` (optional)
  - `twoFactorEnabled`: `Boolean` (required, `@default(false)`)
  - `twoFactorSecret`: `String?` (optional)
  - `twoFactorCodeExpire`: `DateTime?` (optional)
  - `isActive`: `Boolean` (required, `@default(true)`)
  - `isSuspended`: `Boolean` (required, `@default(false)`)
  - `suspendedReason`: `String?` (optional)
  - `suspendedAt`: `DateTime?` (optional)
  - `loginAttempts`: `Int` (required, `@default(0)`)
  - `lockUntil`: `DateTime?` (optional)
  - `lastLogin`: `DateTime?` (optional)
  - `passwordChangedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendorProfile` → `Vendor?` (1-1, `Vendor.user` has `onDelete: Cascade`)
  - `reviewedVendors` → `Vendor[]` (1-N)
  - `reviewedVendorDocs` → `VendorDocument[]` (1-N)
  - `vendorVerificationActions` → `VendorVerificationHistory[]` (1-N)
  - `ecoBadgeReviews` → `EcoBadgeApplication[]` (1-N)
  - `ecoBadgeHistoryActions` → `EcoBadgeHistory[]` (1-N)
  - `bookings`, `cancelledBookings`, `rejectedBookings` → `Booking[]` (1-N)
  - `bookingStatusChanges` → `BookingStatusHistory[]` (1-N)
  - `payments` → `Payment[]` (1-N)
  - `refundRequests`, `reviewedRefunds` → `RefundRequest[]` (1-N)
  - `commissionRules` → `CommissionRule[]` (1-N)
  - `ledgerEntries` → `VendorLedger[]` (1-N)
  - `requestedSettlements`, `approvedSettlements`, `processedSettlements`, `rejectedSettlements` → `Settlement[]` (1-N)
  - `reviews`, `flaggedReviews`, `moderatedReviews` → `Review[]` (1-N)
  - `sentMessages`, `receivedMessages` → `Message[]` (1-N)
  - `notifications`, `sentNotifications` → `Notification[]` (1-N)
  - `supportTickets`, `assignedTickets`, `resolvedTickets` → `SupportTicket[]` (1-N)
  - `refreshTokens` → `RefreshToken[]` (1-N)
  - `auditLogs` → `AuditLog[]` (1-N)
  - `createdDestinations`, `updatedDestinations` → `Destination[]` (1-N)

#### `RefreshToken` (`@@map("refresh_tokens")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `tokenHash`
- **Indexes:** `@@index([userId, isRevoked])`, `@@index([family, isRevoked])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `userId`: `String` (required)
  - `tokenHash`: `String` (required, unique)
  - `family`: `String` (required)
  - `jti`: `String` (required)
  - `isRevoked`: `Boolean` (required, `@default(false)`)
  - `revokedAt`: `DateTime?` (optional)
  - `revokedReason`: `String?` (optional)
  - `replacedByTokenHash`: `String?` (optional)
  - `ip`: `String?` (optional)
  - `userAgent`: `String?` (optional)
  - `expiresAt`: `DateTime` (required)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `user` → `User` (N-1, `onDelete: Cascade`)

---

### 4.2 Vendor & KYC

#### `Vendor` (`@@map("vendors")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `userId`, `businessName`
- **Indexes:** `@@index([status, verificationStatus, businessType])`, `@@index([slug])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `userId`: `String` (required, unique)
  - `businessName`: `String` (required, unique)
  - `slug`: `String?` (optional)
  - `businessDescription`: `String?` (optional)
  - `businessType`: `String` (required, `@default("tour_operator")`)
  - `registrationNumber`: `String?` (optional)
  - `licenseNumber`: `String?` (optional)
  - `taxId`: `String?` (optional)
  - `logo`: `String?` (optional)
  - `coverImage`: `String?` (optional)
  - `gallery`: `Json` (required, `@default("[]")`)
  - `establishedDate`: `DateTime?` (optional)
  - `businessEmail`: `String?` (optional)
  - `phone`: `String?` (optional)
  - `altPhone`: `String?` (optional)
  - `website`: `String?` (optional)
  - `socialLinks`: `Json` (required, `@default("{\"facebook\":null,\"instagram\":null,\"twitter\":null,\"linkedin\":null}")`)
  - `location`: `String` (required)
  - `address`: `String?` (optional)
  - `city`: `String` (required, `@default("Bahir Dar")`)
  - `region`: `String` (required, `@default("Amhara")`)
  - `zone`: `String?` (optional)
  - `woreda`: `String?` (optional)
  - `coordinates`: `Json` (required, `@default("{\"latitude\":null,\"longitude\":null}")`)
  - `operatingHours`: `String?` (optional)
  - `languages`: `Json` (required, `@default("[\"Amharic\",\"English\"]")`)
  - `servicesOffered`: `Json` (required, `@default("[]")`)
  - `destinations`: `Json` (required, `@default("[]")`)
  - `ecoTourismInfo`: `Json` (required, `@default("{\"practices\":[],\"certifications\":[],\"communityInitiatives\":null}")`)
  - `ecoCertification`: `Boolean` (required, `@default(false)`)
  - `ecoBadgeTier`: `String` (required, `@default("none")`)
  - `ecoBadges`: `Json` (required, `@default("[]")`)
  - `description`: `String?` (optional)
  - `verificationStatus`: `String` (required, `@default("draft")`)
  - `status`: `String` (required, `@default("pending")`)
  - `licenseFile`: `String?` (optional)
  - `adminNotes`: `String?` (optional)
  - `rejectionReason`: `String?` (optional)
  - `approvedAt`: `DateTime?` (optional)
  - `suspendedAt`: `DateTime?` (optional)
  - `suspendedReason`: `String?` (optional)
  - `reviewedById`: `String?` (optional)
  - `reviewedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `user` → `User` (1-1, `onDelete: Cascade`)
  - `reviewedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `documents` → `VendorDocument[]` (1-N)
  - `verificationHistory` → `VendorVerificationHistory[]` (1-N)
  - `services` → `Service[]` (1-N)
  - `bookings` → `Booking[]` (1-N)
  - `payments` → `Payment[]` (1-N)
  - `refundRequests` → `RefundRequest[]` (1-N)
  - `commissionRules` → `CommissionRule[]` (1-N)
  - `commissions` → `CommissionTransaction[]` (1-N)
  - `ledgerEntries` → `VendorLedger[]` (1-N)
  - `settlements` → `Settlement[]` (1-N)
  - `reviews` → `Review[]` (1-N)
  - `ecoBadgeApps` → `EcoBadgeApplication[]` (1-N)
  - `ecoBadgeHistory` → `EcoBadgeHistory[]` (1-N)
  - `supportTickets` → `SupportTicket[]` (1-N)

#### `VendorDocument` (`@@map("vendor_documents")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, documentType, status])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `documentType`: `String` (required)
  - `fileUrl`: `String` (required)
  - `originalFilename`: `String` (required)
  - `mimeType`: `String` (required)
  - `fileSize`: `Float` (required)
  - `status`: `String` (required, `@default("submitted")`)
  - `rejectionReason`: `String?` (optional)
  - `reviewerId`: `String?` (optional)
  - `reviewedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `reviewer` → `User?` (N-1, `onDelete: SetNull`)

#### `VendorVerificationHistory` (`@@map("vendor_verification_history")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `action`: `String` (required)
  - `previousStatus`: `String?` (optional)
  - `newStatus`: `String?` (optional)
  - `actorId`: `String` (required)
  - `reason`: `String?` (optional)
  - `notes`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `actor` → `User` (N-1, `onDelete: Cascade`)

---

### 4.3 Eco

#### `EcoBadge` (`@@map("eco_badges")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `name`, `slug`
- **Indexes:** None
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `name`: `String` (required, unique)
  - `slug`: `String` (required, unique)
  - `tier`: `String` (required, `@default("bronze")`)
  - `description`: `String` (required)
  - `criteria`: `Json` (required, `@default("[]")`)
  - `icon`: `String` (required, `@default("leaf")`)
  - `isActive`: `Boolean` (required, `@default(true)`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `applications` → `EcoBadgeApplication[]` (1-N)
  - `history` → `EcoBadgeHistory[]` (1-N)
  - `services` → `Service[]` (1-N)

#### `EcoBadgeApplication` (`@@map("eco_badge_applications")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, badgeId, status])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `badgeId`: `String` (required)
  - `sustainabilityPractices`: `Json` (required, `@default("{}")`)
  - `evidenceDocuments`: `Json` (required, `@default("[]")`)
  - `status`: `String` (required, `@default("submitted")`)
  - `reviewerId`: `String?` (optional)
  - `reviewedAt`: `DateTime?` (optional)
  - `rejectionReason`: `String?` (optional)
  - `validUntil`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `badge` → `EcoBadge` (N-1, `onDelete: Cascade`)
  - `reviewer` → `User?` (N-1, `onDelete: SetNull`)

#### `EcoBadgeHistory` (`@@map("eco_badge_history")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `badgeId`: `String` (required)
  - `action`: `String` (required)
  - `actorId`: `String` (required)
  - `notes`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `badge` → `EcoBadge` (N-1, `onDelete: Cascade`)
  - `actor` → `User` (N-1, `onDelete: Cascade`)

---

### 4.4 Catalog

#### `Category` (`@@map("categories")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `name`, `slug`
- **Indexes:** `@@index([parentCategoryId, isActive, displayOrder])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `name`: `String` (required, unique)
  - `slug`: `String` (required, unique)
  - `description`: `String?` (optional)
  - `icon`: `String?` (optional)
  - `image`: `String?` (optional)
  - `parentCategoryId`: `String?` (optional)
  - `isActive`: `Boolean` (required, `@default(true)`)
  - `displayOrder`: `Int` (required, `@default(0)`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `parentCategory` → `Category?` (self N-1, `onDelete: SetNull`)
  - `subcategories` → `Category[]` (self 1-N)
  - `services` → `Service[]` (`"ServiceCategory"`, 1-N)
  - `subServices` → `Service[]` (`"ServiceSubcategory"`, 1-N)
  - `commissionRules` → `CommissionRule[]` (1-N)

#### `Destination` (`@@map("destinations")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `name`, `slug`
- **Indexes:** `@@index([status, isFeatured(sort: Desc), destinationType])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `name`: `String` (required, unique)
  - `slug`: `String` (required, unique)
  - `shortDescription`: `String?` (optional)
  - `description`: `String` (required)
  - `destinationType`: `String` (required, `@default("other")`)
  - `location`: `Json` (required, `@default("{}")`)
  - `coverImage`: `String?` (optional)
  - `images`: `Json` (required, `@default("[]")`)
  - `gallery`: `Json` (required, `@default("[]")`)
  - `culturalHistoricalInfo`: `String?` (optional)
  - `ecologicalInfo`: `String?` (optional)
  - `activities`: `Json` (required, `@default("[]")`)
  - `accessibility`: `String?` (optional)
  - `bestSeasons`: `Json` (required, `@default("[]")`)
  - `estimatedDuration`: `String?` (optional)
  - `entryFee`: `Json` (required, `@default("{\"amount\":0,\"currency\":\"ETB\"}")`)
  - `highlights`: `Json` (required, `@default("[]")`)
  - `travelTips`: `Json` (required, `@default("[]")`)
  - `isFeatured`: `Boolean` (required, `@default(false)`)
  - `status`: `String` (required, `@default("published")`)
  - `seoMetadata`: `Json` (required, `@default("{}")`)
  - `createdById`: `String?` (optional)
  - `updatedById`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `createdBy` → `User?` (N-1, `onDelete: SetNull`)
  - `updatedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `services` → `Service[]` (1-N)
  - `bookings` → `Booking[]` (1-N)

#### `Service` (`@@map("services")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([category, ecoFriendly, price, rating(sort: Desc), status])`, `@@index([vendorId, status])`, `@@index([destinationId, status])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `title`: `String` (required)
  - `slug`: `String?` (optional)
  - `shortDescription`: `String?` (optional)
  - `description`: `String` (required)
  - `serviceType`: `String` (required, `@default("tour")`)
  - `category`: `String` (required)
  - `categoryRefId`: `String?` (optional)
  - `subcategoryId`: `String?` (optional)
  - `destinationId`: `String?` (optional)
  - `price`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `pricingUnit`: `String` (required, `@default("per_person")`)
  - `adultPrice`: `Float?` (optional)
  - `childPrice`: `Float?` (optional)
  - `groupPricing`: `Json` (required, `@default("[]")`)
  - `extraCharges`: `Json` (required, `@default("[]")`)
  - `dailyCapacity`: `Int` (required, `@default(20)`)
  - `minBookingCapacity`: `Int` (required, `@default(1)`)
  - `maxBookingCapacity`: `Int` (required, `@default(20)`)
  - `operatingDays`: `Json` (required, `@default("[\"monday\",\"tuesday\",\"wednesday\",\"thursday\",\"friday\",\"saturday\",\"sunday\"]")`)
  - `timeSlots`: `Json` (required, `@default("[]")`)
  - `unavailableDates`: `Json` (required, `@default("[]")`)
  - `seasonalAvailability`: `Json` (required, `@default("{\"startDate\":null,\"endDate\":null,\"isAvailable\":true}")`)
  - `duration`: `String?` (optional)
  - `location`: `String?` (optional)
  - `coordinates`: `Json` (required, `@default("{\"latitude\":null,\"longitude\":null}")`)
  - `included`: `Json` (required, `@default("[]")`)
  - `excluded`: `Json` (required, `@default("[]")`)
  - `requirements`: `Json` (required, `@default("[]")`)
  - `whatToBring`: `Json` (required, `@default("[]")`)
  - `languages`: `Json` (required, `@default("[\"Amharic\",\"English\"]")`)
  - `accessibility`: `String?` (optional)
  - `cancellationPolicy`: `String` (required, `@default("Free cancellation up to 24 hours before experience start time.")`)
  - `safetyInfo`: `String` (required, `@default("Life jackets provided for boat tours; certified first-aid trained guides.")`)
  - `highlights`: `Json` (required, `@default("[]")`)
  - `coverImage`: `String?` (optional)
  - `images`: `Json` (required, `@default("[]")`)
  - `gallery`: `Json` (required, `@default("[]")`)
  - `availability`: `Boolean` (required, `@default(true)`)
  - `confirmationType`: `String` (required, `@default("instant")`)
  - `status`: `String` (required, `@default("published")`)
  - `isFeatured`: `Boolean` (required, `@default(false)`)
  - `moderationFeedback`: `String?` (optional)
  - `rating`: `Float` (required, `@default(0)`)
  - `reviewCount`: `Int` (required, `@default(0)`)
  - `ecoFriendly`: `Boolean` (required, `@default(false)`)
  - `ecoFeatures`: `Json` (required, `@default("[]")`)
  - `ecoBadgeId`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `categoryRef` → `Category?` (N-1, `onDelete: SetNull`)
  - `subcategory` → `Category?` (N-1, `onDelete: SetNull`)
  - `destination` → `Destination?` (N-1, `onDelete: SetNull`)
  - `ecoBadge` → `EcoBadge?` (N-1, `onDelete: SetNull`)
  - `capacities` → `ReservationCapacity[]` (1-N)
  - `holds` → `ReservationHold[]` (1-N)
  - `bookings` → `Booking[]` (1-N)
  - `payments` → `Payment[]` (1-N)
  - `reviews` → `Review[]` (1-N)

---

### 4.5 Booking & Capacity

#### `ReservationCapacity` (`@@map("reservation_capacities")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `@@unique([serviceId, date, timeSlot])`
- **Indexes:** `@@index([serviceId, date])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `serviceId`: `String` (required)
  - `date`: `DateTime` (required)
  - `timeSlot`: `String` (required, `@default("all_day")`)
  - `totalCapacity`: `Int` (required)
  - `reservedCapacity`: `Int` (required, `@default(0)`)
  - `heldCapacity`: `Int` (required, `@default(0)`)
  - `remainingCapacity`: `Int` (required)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `service` → `Service` (N-1, `onDelete: Cascade`)

#### `ReservationHold` (`@@map("reservation_holds")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `holdReference`
- **Indexes:** `@@index([status, expiresAt])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `holdReference`: `String?` (optional, unique)
  - `bookingId`: `String?` (optional)
  - `serviceId`: `String` (required)
  - `serviceDate`: `DateTime` (required)
  - `timeSlot`: `String` (required, `@default("all_day")`)
  - `reservedCapacity`: `Int` (required)
  - `status`: `String` (required, `@default("active")`)
  - `expiresAt`: `DateTime` (required)
  - `convertedAt`: `DateTime?` (optional)
  - `releasedAt`: `DateTime?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `booking` → `Booking?` (N-1, `onDelete: SetNull`)
  - `service` → `Service` (N-1, `onDelete: Cascade`)

#### `Booking` (`@@map("bookings")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `bookingReference`, `idempotencyKey`
- **Indexes:** `@@index([serviceId, date, status])`, `@@index([vendorId, status, date(sort: Desc)])`, `@@index([userId, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `bookingReference`: `String?` (optional, unique)
  - `userId`: `String` (required)
  - `vendorId`: `String` (required)
  - `serviceId`: `String` (required)
  - `destinationId`: `String?` (optional)
  - `date`: `DateTime` (required)
  - `startTime`: `String?` (optional)
  - `endTime`: `String?` (optional)
  - `timezone`: `String` (required, `@default("Africa/Addis_Ababa")`)
  - `timeSlot`: `String` (required, `@default("all_day")`)
  - `adults`: `Int` (required, `@default(1)`)
  - `children`: `Int` (required, `@default(0)`)
  - `guests`: `Int` (required, `@default(1)`)
  - `selectedOptions`: `Json` (required, `@default("[]")`)
  - `specialRequests`: `String?` (optional)
  - `contactInformation`: `Json` (required, `@default("{}")`)
  - `pricingSnapshot`: `Json` (required, `@default("{}")`)
  - `priceSnapshot`: `Float` (required)
  - `totalAmount`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `serviceTitleSnapshot`: `String?` (optional)
  - `confirmationType`: `String` (required, `@default("instant")`)
  - `status`: `String` (required, `@default("pending")`)
  - `paymentStatus`: `String` (required, `@default("unpaid")`)
  - `paymentMethod`: `String` (required, `@default("chapa")`)
  - `transactionId`: `String?` (optional)
  - `holdExpiresAt`: `DateTime?` (optional)
  - `cancellationPolicySnapshot`: `String?` (optional)
  - `idempotencyKey`: `String?` (optional, unique)
  - `adminNote`: `String?` (optional)
  - `cancelledAt`: `DateTime?` (optional)
  - `cancellationReason`: `String?` (optional)
  - `cancelledById`: `String?` (optional)
  - `rejectionReason`: `String?` (optional)
  - `rejectedAt`: `DateTime?` (optional)
  - `rejectedById`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `user` → `User` (N-1, `onDelete: Cascade`)
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `service` → `Service` (N-1, `onDelete: Cascade`)
  - `destination` → `Destination?` (N-1, `onDelete: SetNull`)
  - `cancelledBy` → `User?` (N-1, `onDelete: SetNull`)
  - `rejectedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `statusHistory` → `BookingStatusHistory[]` (1-N)
  - `holds` → `ReservationHold[]` (1-N)
  - `payments` → `Payment[]` (1-N)
  - `refundRequests` → `RefundRequest[]` (1-N)
  - `commissions` → `CommissionTransaction[]` (1-N)
  - `ledgerEntries` → `VendorLedger[]` (1-N)
  - `reviews` → `Review[]` (1-N)
  - `messages` → `Message[]` (1-N)
  - `supportTickets` → `SupportTicket[]` (1-N)

#### `BookingStatusHistory` (`@@map("booking_status_history")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([bookingId, timestamp(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `bookingId`: `String` (required)
  - `previousStatus`: `String` (required)
  - `newStatus`: `String` (required)
  - `actorId`: `String?` (optional)
  - `actorRole`: `String` (required, `@default("system")`)
  - `reason`: `String?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `timestamp`: `DateTime` (required, `@default(now())`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `booking` → `Booking` (N-1, `onDelete: Cascade`)
  - `actor` → `User?` (N-1, `onDelete: SetNull`)

---

### 4.6 Payments & Finance

#### `Payment` (`@@map("payments")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `txRef`, `receiptNumber`
- **Indexes:** `@@index([vendorId, status, createdAt(sort: Desc)])`, `@@index([userId, createdAt(sort: Desc)])`, `@@index([bookingId, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `bookingId`: `String` (required)
  - `userId`: `String` (required)
  - `vendorId`: `String?` (optional)
  - `serviceId`: `String?` (optional)
  - `txRef`: `String` (required, unique)
  - `merchantReference`: `String?` (optional)
  - `chapaReference`: `String?` (optional)
  - `processorReference`: `String?` (optional)
  - `provider`: `String` (required, `@default("chapa")`)
  - `providerApiVersion`: `String` (required, `@default("v1")`)
  - `amount`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `providerAmount`: `Float?` (optional)
  - `providerCurrency`: `String` (required, `@default("ETB")`)
  - `serviceFee`: `Float` (required, `@default(0)`)
  - `paymentMethod`: `String` (required, `@default("chapa")`)
  - `status`: `String` (required, `@default("pending")`)
  - `checkoutUrl`: `String?` (optional)
  - `receiptNumber`: `String?` (optional, unique)
  - `idempotencyKey`: `String?` (optional)
  - `initializedAt`: `DateTime?` (optional, `@default(now())`)
  - `verifiedAt`: `DateTime?` (optional)
  - `paidAt`: `DateTime?` (optional)
  - `failedAt`: `DateTime?` (optional)
  - `failureReason`: `String?` (optional)
  - `providerResponseMetadata`: `Json?` (optional)
  - `rawWebhookPayload`: `Json?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `booking` → `Booking` (N-1, `onDelete: Cascade`)
  - `user` → `User` (N-1, `onDelete: Cascade`)
  - `vendor` → `Vendor?` (N-1, `onDelete: SetNull`)
  - `service` → `Service?` (N-1, `onDelete: SetNull`)
  - `refundRequests` → `RefundRequest[]` (1-N)
  - `commissions` → `CommissionTransaction[]` (1-N)
  - `ledgerEntries` → `VendorLedger[]` (1-N)
  - `supportTickets` → `SupportTicket[]` (1-N)

#### `PaymentEvent` (`@@map("payment_events")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `eventId`
- **Indexes:** `@@index([txRef, eventType, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `eventId`: `String?` (optional, unique)
  - `deliveryId`: `String?` (optional)
  - `provider`: `String` (required, `@default("chapa")`)
  - `eventType`: `String` (required, `@default("charge.completed")`)
  - `txRef`: `String` (required)
  - `headers`: `Json` (required, `@default("{}")`)
  - `payload`: `Json` (required)
  - `signature`: `String?` (optional)
  - `signatureValid`: `Boolean` (required, `@default(true)`)
  - `status`: `String` (required, `@default("received")`)
  - `error`: `String?` (optional)
  - `processedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:** None (standalone event log keyed by `txRef`)

#### `RefundRequest` (`@@map("refund_requests")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `refundReference`
- **Indexes:** `@@index([status, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `refundReference`: `String?` (optional, unique)
  - `bookingId`: `String` (required)
  - `paymentId`: `String?` (optional)
  - `vendorId`: `String?` (optional)
  - `userId`: `String` (required)
  - `amount`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `reason`: `String` (required)
  - `description`: `String` (required)
  - `status`: `String` (required, `@default("requested")`)
  - `adminNote`: `String?` (optional)
  - `rejectionReason`: `String?` (optional)
  - `reviewedById`: `String?` (optional)
  - `reviewedAt`: `DateTime?` (optional)
  - `chapaRefundReference`: `String?` (optional)
  - `processedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `booking` → `Booking` (N-1, `onDelete: Cascade`)
  - `payment` → `Payment?` (N-1, `onDelete: SetNull`)
  - `vendor` → `Vendor?` (N-1, `onDelete: SetNull`)
  - `user` → `User` (N-1, `onDelete: Cascade`)
  - `reviewedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `ledgerEntries` → `VendorLedger[]` (1-N)

#### `CommissionRule` (`@@map("commission_rules")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([isActive, vendorId, serviceCategoryId])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `name`: `String` (required)
  - `description`: `String?` (optional)
  - `serviceCategoryId`: `String?` (optional)
  - `vendorId`: `String?` (optional)
  - `rate`: `Float` (required, `@default(0.08)`)
  - `effectiveStartDate`: `DateTime?` (optional, `@default(now())`)
  - `effectiveEndDate`: `DateTime?` (optional)
  - `isActive`: `Boolean` (required, `@default(true)`)
  - `createdById`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `serviceCategory` → `Category?` (N-1, `onDelete: SetNull`)
  - `vendor` → `Vendor?` (N-1, `onDelete: SetNull`)
  - `createdBy` → `User?` (N-1, `onDelete: SetNull`)

#### `CommissionTransaction` (`@@map("commission_transactions")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, status, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `bookingId`: `String` (required)
  - `paymentId`: `String?` (optional)
  - `vendorId`: `String` (required)
  - `totalBookingAmount`: `Float` (required)
  - `commissionRate`: `Float` (required, `@default(0.08)`)
  - `commissionAmount`: `Float` (required)
  - `vendorEarning`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `calculationRule`: `String` (required, `@default("standard_default")`)
  - `ruleSnapshot`: `Json?` (optional)
  - `status`: `String` (required, `@default("pending")`)
  - `settledAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `booking` → `Booking` (N-1, `onDelete: Cascade`)
  - `payment` → `Payment?` (N-1, `onDelete: SetNull`)
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)

#### `VendorLedger` (`@@map("vendor_ledgers")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([vendorId, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `entryType`: `String` (required)
  - `amount`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `balanceAfter`: `Float` (required)
  - `reference`: `String?` (optional)
  - `description`: `String?` (optional)
  - `paymentId`: `String?` (optional)
  - `bookingId`: `String?` (optional)
  - `settlementId`: `String?` (optional)
  - `refundRequestId`: `String?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `createdById`: `String?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `payment` → `Payment?` (N-1, `onDelete: SetNull`)
  - `booking` → `Booking?` (N-1, `onDelete: SetNull`)
  - `settlementRef` → `Settlement?` (`"LedgerToSettlement"`, N-1, `onDelete: SetNull`)
  - `refundRequest` → `RefundRequest?` (N-1, `onDelete: SetNull`)
  - `createdBy` → `User?` (N-1, `onDelete: SetNull`)
  - `settlements` → `Settlement[]` (`"SettlementToLedger"`, 1-N)

#### `Settlement` (`@@map("settlements")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `settlementReference`
- **Indexes:** `@@index([vendorId, status, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `vendorId`: `String` (required)
  - `settlementReference`: `String?` (optional, unique)
  - `amount`: `Float` (required)
  - `currency`: `String` (required, `@default("ETB")`)
  - `status`: `String` (required, `@default("requested")`)
  - `payoutMethod`: `String` (required, `@default("bank_transfer")`)
  - `payoutDetails`: `Json` (required, `@default("{}")`)
  - `requestedById`: `String` (required)
  - `approvedById`: `String?` (optional)
  - `approvedAt`: `DateTime?` (optional)
  - `processedById`: `String?` (optional)
  - `processedAt`: `DateTime?` (optional)
  - `completedAt`: `DateTime?` (optional)
  - `rejectedById`: `String?` (optional)
  - `rejectedAt`: `DateTime?` (optional)
  - `rejectionReason`: `String?` (optional)
  - `providerReference`: `String?` (optional)
  - `ledgerEntryId`: `String?` (optional)
  - `notes`: `String?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `vendor` → `Vendor` (N-1, `onDelete: Cascade`)
  - `requestedBy` → `User` (N-1, `onDelete: Cascade`)
  - `approvedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `processedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `rejectedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `ledgerEntry` → `VendorLedger?` (`"SettlementToLedger"`, N-1, `onDelete: SetNull`)
  - `ledgerEntries` → `VendorLedger[]` (`"LedgerToSettlement"`, 1-N)

---

### 4.7 Reviews & Support

#### `Review` (`@@map("reviews")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `@@unique([userId, serviceId])`
- **Indexes:** `@@index([serviceId, rating(sort: Desc), createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `userId`: `String` (required)
  - `vendorId`: `String?` (optional)
  - `serviceId`: `String` (required)
  - `bookingId`: `String?` (optional)
  - `rating`: `Float` (required)
  - `title`: `String?` (optional)
  - `comment`: `String` (required)
  - `images`: `Json` (required, `@default("[]")`)
  - `categories`: `Json` (required, `@default("{\"cleanliness\":5,\"ecoFriendly\":5,\"hospitality\":5,\"value\":5}")`)
  - `status`: `String` (required, `@default("approved")`)
  - `isVerifiedBooking`: `Boolean` (required, `@default(false)`)
  - `vendorResponse`: `Json` (required, `@default("{\"response\":null,\"respondedAt\":null,\"respondedBy\":null}")`)
  - `vendorReply`: `String?` (optional)
  - `repliedAt`: `DateTime?` (optional)
  - `helpfulCount`: `Int` (required, `@default(0)`)
  - `reportedCount`: `Int` (required, `@default(0)`)
  - `reports`: `Json` (required, `@default("[]")`)
  - `flagged`: `Boolean` (required, `@default(false)`)
  - `flagReason`: `String?` (optional)
  - `flaggedAt`: `DateTime?` (optional)
  - `flaggedById`: `String?` (optional)
  - `isApproved`: `Boolean` (required, `@default(true)`)
  - `moderatedById`: `String?` (optional)
  - `moderationReason`: `String?` (optional)
  - `moderatedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `user` → `User` (N-1, `onDelete: Cascade`)
  - `vendor` → `Vendor?` (N-1, `onDelete: SetNull`)
  - `service` → `Service` (N-1, `onDelete: Cascade`)
  - `booking` → `Booking?` (N-1, `onDelete: SetNull`)
  - `flaggedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `moderatedBy` → `User?` (N-1, `onDelete: SetNull`)

#### `Message` (`@@map("messages")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([senderId, receiverId, createdAt(sort: Desc)])`, `@@index([receiverId, isRead, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `senderId`: `String` (required)
  - `receiverId`: `String` (required)
  - `subject`: `String?` (optional)
  - `content`: `String` (required)
  - `bookingId`: `String?` (optional)
  - `isRead`: `Boolean` (required, `@default(false)`)
  - `readAt`: `DateTime?` (optional)
  - `attachments`: `Json` (required, `@default("[]")`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `sender` → `User` (N-1, `onDelete: Cascade`)
  - `receiver` → `User` (N-1, `onDelete: Cascade`)
  - `booking` → `Booking?` (N-1, `onDelete: SetNull`)

#### `Notification` (`@@map("notifications")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([recipientId, isRead, createdAt(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `recipientId`: `String` (required)
  - `recipientRole`: `String?` (optional)
  - `senderId`: `String?` (optional)
  - `type`: `String` (required)
  - `title`: `String` (required)
  - `message`: `String` (required)
  - `priority`: `String` (required, `@default("medium")`)
  - `channel`: `String` (required, `@default("in_app")`)
  - `relatedResource`: `Json` (required, `@default("{\"resourceType\":null,\"resourceId\":null}")`)
  - `actionUrl`: `String?` (optional)
  - `isRead`: `Boolean` (required, `@default(false)`)
  - `readAt`: `DateTime?` (optional)
  - `expiresAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `recipient` → `User` (N-1, `onDelete: Cascade`)
  - `sender` → `User?` (N-1, `onDelete: SetNull`)

#### `SupportTicket` (`@@map("support_tickets")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** `ticketNumber`
- **Indexes:** `@@index([status, priority(sort: Desc), createdAt(sort: Asc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `ticketNumber`: `String` (required, unique)
  - `userId`: `String` (required)
  - `userRole`: `String` (required, `@default("tourist")`)
  - `subject`: `String` (required)
  - `description`: `String` (required)
  - `category`: `String` (required, `@default("general")`)
  - `priority`: `String` (required, `@default("medium")`)
  - `status`: `String` (required, `@default("open")`)
  - `assignedToId`: `String?` (optional)
  - `relatedBookingId`: `String?` (optional)
  - `relatedPaymentId`: `String?` (optional)
  - `relatedVendorId`: `String?` (optional)
  - `messages`: `Json` (required, `@default("[]")`)
  - `resolution`: `String?` (optional)
  - `resolutionNote`: `String?` (optional)
  - `resolvedById`: `String?` (optional)
  - `resolvedAt`: `DateTime?` (optional)
  - `closedAt`: `DateTime?` (optional)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - `updatedAt`: `DateTime` (required, `@updatedAt`)
- **Relations:**
  - `user` → `User` (N-1, `onDelete: Cascade`)
  - `assignedTo` → `User?` (N-1, `onDelete: SetNull`)
  - `resolvedBy` → `User?` (N-1, `onDelete: SetNull`)
  - `relatedBooking` → `Booking?` (N-1, `onDelete: SetNull`)
  - `relatedPayment` → `Payment?` (N-1, `onDelete: SetNull`)
  - `relatedVendor` → `Vendor?` (N-1, `onDelete: SetNull`)

---

### 4.8 Admin & Audit

#### `AuditLog` (`@@map("audit_logs")`)
- **Primary Key:** `id` (`String`, `@default(cuid())`)
- **Unique Constraints:** None
- **Indexes:** `@@index([targetType, targetId, timestamp(sort: Desc)])`, `@@index([actorId, timestamp(sort: Desc)])`
- **Enums:** None
- **Fields:**
  - `id`: `String` (required, `@default(cuid())`)
  - `actorId`: `String?` (optional)
  - `action`: `String` (required)
  - `targetType`: `String` (required)
  - `targetId`: `String?` (optional)
  - `previousState`: `Json?` (optional)
  - `newState`: `Json?` (optional)
  - `ipAddress`: `String?` (optional)
  - `userAgent`: `String?` (optional)
  - `metadata`: `Json` (required, `@default("{}")`)
  - `timestamp`: `DateTime` (required, `@default(now())`)
  - `createdAt`: `DateTime` (required, `@default(now())`)
  - *(Note: append-only — no `updatedAt` column)*
- **Relations:**
  - `actor` → `User?` (N-1, `onDelete: SetNull`)
