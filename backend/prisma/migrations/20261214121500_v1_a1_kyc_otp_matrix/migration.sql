-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "phone_verified" BOOLEAN NOT NULL DEFAULT false,
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'tourist',
    "avatar" TEXT,
    "bio" TEXT,
    "language_preference" TEXT NOT NULL DEFAULT 'en',
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "verification_token" TEXT,
    "verification_token_expire" TIMESTAMP(3),
    "reset_password_token" TEXT,
    "reset_password_expire" TIMESTAMP(3),
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "two_factor_secret" TEXT,
    "two_factor_code_expire" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_suspended" BOOLEAN NOT NULL DEFAULT false,
    "suspended_reason" TEXT,
    "suspended_at" TIMESTAMP(3),
    "login_attempts" INTEGER NOT NULL DEFAULT 0,
    "lock_until" TIMESTAMP(3),
    "last_login" TIMESTAMP(3),
    "password_changed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "user" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "is_revoked" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,
    "replaced_by_token_hash" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_verifications" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'register',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT true,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notice_version" TEXT NOT NULL DEFAULT '2026-12-v1',

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deletion_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewer_id" TEXT,
    "review_notes" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deletion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendors" (
    "id" TEXT NOT NULL,
    "user" TEXT NOT NULL,
    "business_name" TEXT NOT NULL,
    "business_name_am" TEXT,
    "slug" TEXT,
    "business_description" TEXT,
    "business_type" TEXT NOT NULL DEFAULT 'tour_operator',
    "registration_number" TEXT,
    "license_number" TEXT,
    "trade_license_number" TEXT,
    "tourism_license_number" TEXT,
    "trade_license_encrypted" TEXT,
    "tourism_license_encrypted" TEXT,
    "tin_number_encrypted" TEXT,
    "trade_license_blind_index" TEXT,
    "tourism_license_blind_index" TEXT,
    "tin_blind_index" TEXT,
    "owner_id_type" TEXT,
    "owner_id_last4" TEXT,
    "tax_id" TEXT,
    "contact_language" TEXT NOT NULL DEFAULT 'en',
    "preferred_channel" TEXT NOT NULL DEFAULT 'sms',
    "sms_number" TEXT,
    "telegram_chat_id" TEXT,
    "logo" TEXT,
    "cover_image" TEXT,
    "gallery" JSONB NOT NULL DEFAULT '[]',
    "established_date" TIMESTAMP(3),
    "business_email" TEXT,
    "phone" TEXT,
    "alt_phone" TEXT,
    "website" TEXT,
    "social_links" JSONB NOT NULL DEFAULT '{"facebook":null,"instagram":null,"twitter":null,"linkedin":null}',
    "location" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT NOT NULL DEFAULT 'Bahir Dar',
    "region" TEXT NOT NULL DEFAULT 'Amhara',
    "zone" TEXT,
    "woreda" TEXT,
    "sub_city" TEXT,
    "kebele" TEXT,
    "lake_area" TEXT,
    "submitted_at" TIMESTAMP(3),
    "coordinates" JSONB NOT NULL DEFAULT '{"latitude":null,"longitude":null}',
    "operating_hours" TEXT,
    "languages" JSONB NOT NULL DEFAULT '["Amharic","English"]',
    "services_offered" JSONB NOT NULL DEFAULT '[]',
    "destinations" JSONB NOT NULL DEFAULT '[]',
    "eco_tourism_info" JSONB NOT NULL DEFAULT '{"practices":[],"certifications":[],"communityInitiatives":null}',
    "eco_certification" BOOLEAN NOT NULL DEFAULT false,
    "eco_badge_tier" TEXT NOT NULL DEFAULT 'none',
    "eco_badges" JSONB NOT NULL DEFAULT '[]',
    "description" TEXT,
    "verification_status" TEXT NOT NULL DEFAULT 'draft',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "license_file" TEXT,
    "admin_notes" TEXT,
    "rejection_reason" TEXT,
    "approved_at" TIMESTAMP(3),
    "suspended_at" TIMESTAMP(3),
    "suspended_reason" TEXT,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "claimed_at" TIMESTAMP(3),
    "required_docs_snapshot" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_documents" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "document_group_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "retired_at" TIMESTAMP(3),
    "file_url" TEXT NOT NULL,
    "original_filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" DOUBLE PRECISION NOT NULL,
    "document_number_encrypted" TEXT,
    "document_number_blind_index" TEXT,
    "issuing_authority" TEXT,
    "issue_date_gregorian" TIMESTAMP(3),
    "expiry_date_gregorian" TIMESTAMP(3),
    "issue_date_et" TEXT,
    "expiry_date_et" TEXT,
    "checklist" JSONB,
    "expiry_warned_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "rejection_reason" TEXT,
    "reviewer" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_verification_history" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previous_status" TEXT,
    "new_status" TEXT,
    "actor" TEXT NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_verification_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eco_badges" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "tier" TEXT NOT NULL DEFAULT 'bronze',
    "description" TEXT NOT NULL,
    "criteria" JSONB NOT NULL DEFAULT '[]',
    "icon" TEXT NOT NULL DEFAULT 'leaf',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eco_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eco_badge_applications" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "badge" TEXT NOT NULL,
    "sustainability_practices" JSONB NOT NULL DEFAULT '{}',
    "evidence_documents" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "reviewer" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "valid_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eco_badge_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eco_badge_history" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "badge" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eco_badge_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_am" TEXT,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "image" TEXT,
    "parent_category" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_document_requirements" (
    "id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "label_en" TEXT NOT NULL,
    "label_am" TEXT NOT NULL,
    "description_en" TEXT,
    "description_am" TEXT,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "requires_expiry" BOOLEAN NOT NULL DEFAULT true,
    "is_provisional" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "category_document_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "destinations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "short_description" TEXT,
    "description" TEXT NOT NULL,
    "destination_type" TEXT NOT NULL DEFAULT 'other',
    "location" JSONB NOT NULL DEFAULT '{}',
    "cover_image" TEXT,
    "images" JSONB NOT NULL DEFAULT '[]',
    "gallery" JSONB NOT NULL DEFAULT '[]',
    "cultural_historical_info" TEXT,
    "ecological_info" TEXT,
    "activities" JSONB NOT NULL DEFAULT '[]',
    "accessibility" TEXT,
    "best_seasons" JSONB NOT NULL DEFAULT '[]',
    "estimated_duration" TEXT,
    "entry_fee" JSONB NOT NULL DEFAULT '{"amount":0,"currency":"ETB"}',
    "highlights" JSONB NOT NULL DEFAULT '[]',
    "travel_tips" JSONB NOT NULL DEFAULT '[]',
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'published',
    "seo_metadata" JSONB NOT NULL DEFAULT '{}',
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "short_description" TEXT,
    "description" TEXT NOT NULL,
    "service_type" TEXT NOT NULL DEFAULT 'tour',
    "category" TEXT NOT NULL,
    "category_ref" TEXT,
    "subcategory" TEXT,
    "destination" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "pricing_unit" TEXT NOT NULL DEFAULT 'per_person',
    "adult_price" DOUBLE PRECISION,
    "child_price" DOUBLE PRECISION,
    "group_pricing" JSONB NOT NULL DEFAULT '[]',
    "extra_charges" JSONB NOT NULL DEFAULT '[]',
    "daily_capacity" INTEGER NOT NULL DEFAULT 20,
    "min_booking_capacity" INTEGER NOT NULL DEFAULT 1,
    "max_booking_capacity" INTEGER NOT NULL DEFAULT 20,
    "operating_days" JSONB NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    "time_slots" JSONB NOT NULL DEFAULT '[]',
    "unavailable_dates" JSONB NOT NULL DEFAULT '[]',
    "seasonal_availability" JSONB NOT NULL DEFAULT '{"startDate":null,"endDate":null,"isAvailable":true}',
    "duration" TEXT,
    "location" TEXT,
    "coordinates" JSONB NOT NULL DEFAULT '{"latitude":null,"longitude":null}',
    "included" JSONB NOT NULL DEFAULT '[]',
    "excluded" JSONB NOT NULL DEFAULT '[]',
    "requirements" JSONB NOT NULL DEFAULT '[]',
    "what_to_bring" JSONB NOT NULL DEFAULT '[]',
    "languages" JSONB NOT NULL DEFAULT '["Amharic","English"]',
    "accessibility" TEXT,
    "cancellation_policy" TEXT NOT NULL DEFAULT 'Free cancellation up to 24 hours before experience start time.',
    "safety_info" TEXT NOT NULL DEFAULT 'Life jackets provided for boat tours; certified first-aid trained guides.',
    "highlights" JSONB NOT NULL DEFAULT '[]',
    "cover_image" TEXT,
    "images" JSONB NOT NULL DEFAULT '[]',
    "gallery" JSONB NOT NULL DEFAULT '[]',
    "availability" BOOLEAN NOT NULL DEFAULT true,
    "confirmation_type" TEXT NOT NULL DEFAULT 'instant',
    "status" TEXT NOT NULL DEFAULT 'published',
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "moderation_feedback" TEXT,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "eco_friendly" BOOLEAN NOT NULL DEFAULT false,
    "eco_features" JSONB NOT NULL DEFAULT '[]',
    "eco_badge" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_capacities" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "time_slot" TEXT NOT NULL DEFAULT 'all_day',
    "total_capacity" INTEGER NOT NULL,
    "reserved_capacity" INTEGER NOT NULL DEFAULT 0,
    "held_capacity" INTEGER NOT NULL DEFAULT 0,
    "remaining_capacity" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_capacities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_holds" (
    "id" TEXT NOT NULL,
    "hold_reference" TEXT,
    "booking" TEXT,
    "service" TEXT NOT NULL,
    "service_date" TIMESTAMP(3) NOT NULL,
    "time_slot" TEXT NOT NULL DEFAULT 'all_day',
    "reserved_capacity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "converted_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "booking_reference" TEXT,
    "user" TEXT,
    "is_guest" BOOLEAN NOT NULL DEFAULT false,
    "guest_name" TEXT,
    "guest_email" TEXT,
    "guest_phone" TEXT,
    "guest_access_token" TEXT,
    "consent_accepted_at" TIMESTAMP(3),
    "vendor" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "destination" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
    "time_slot" TEXT NOT NULL DEFAULT 'all_day',
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "guests" INTEGER NOT NULL DEFAULT 1,
    "selected_options" JSONB NOT NULL DEFAULT '[]',
    "special_requests" TEXT,
    "contact_information" JSONB NOT NULL DEFAULT '{}',
    "pricing_snapshot" JSONB NOT NULL DEFAULT '{}',
    "price_snapshot" DOUBLE PRECISION NOT NULL,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "service_title_snapshot" TEXT,
    "confirmation_type" TEXT NOT NULL DEFAULT 'instant',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payment_status" TEXT NOT NULL DEFAULT 'unpaid',
    "payment_method" TEXT NOT NULL DEFAULT 'chapa',
    "transaction_id" TEXT,
    "hold_expires_at" TIMESTAMP(3),
    "cancellation_policy_snapshot" TEXT,
    "idempotency_key" TEXT,
    "admin_note" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancellation_reason" TEXT,
    "cancelled_by" TEXT,
    "rejection_reason" TEXT,
    "rejected_at" TIMESTAMP(3),
    "rejected_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_history" (
    "id" TEXT NOT NULL,
    "booking" TEXT NOT NULL,
    "previous_status" TEXT NOT NULL,
    "new_status" TEXT NOT NULL,
    "actor" TEXT,
    "actor_role" TEXT NOT NULL DEFAULT 'system',
    "reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "booking" TEXT NOT NULL,
    "user" TEXT,
    "vendor" TEXT,
    "service" TEXT,
    "tx_ref" TEXT NOT NULL,
    "merchant_reference" TEXT,
    "chapa_reference" TEXT,
    "processor_reference" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'chapa',
    "provider_api_version" TEXT NOT NULL DEFAULT 'v1',
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "provider_amount" DOUBLE PRECISION,
    "provider_currency" TEXT NOT NULL DEFAULT 'ETB',
    "service_fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "payment_method" TEXT NOT NULL DEFAULT 'chapa',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "checkout_url" TEXT,
    "receipt_number" TEXT,
    "idempotency_key" TEXT,
    "initialized_at" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "verified_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),
    "failure_reason" TEXT,
    "provider_response_metadata" JSONB,
    "raw_webhook_payload" JSONB,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "event_id" TEXT,
    "delivery_id" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'chapa',
    "event_type" TEXT NOT NULL DEFAULT 'charge.completed',
    "tx_ref" TEXT NOT NULL,
    "headers" JSONB NOT NULL DEFAULT '{}',
    "payload" JSONB NOT NULL,
    "signature" TEXT,
    "signature_valid" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'received',
    "error" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_requests" (
    "id" TEXT NOT NULL,
    "refund_reference" TEXT,
    "booking" TEXT NOT NULL,
    "payment" TEXT,
    "vendor" TEXT,
    "user" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "reason" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "admin_note" TEXT,
    "rejection_reason" TEXT,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "claimed_at" TIMESTAMP(3),
    "required_docs_snapshot" JSONB,
    "chapa_refund_reference" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refund_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "service_category" TEXT,
    "vendor" TEXT,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0.08,
    "effective_start_date" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "effective_end_date" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_transactions" (
    "id" TEXT NOT NULL,
    "booking" TEXT NOT NULL,
    "payment" TEXT,
    "vendor" TEXT NOT NULL,
    "total_booking_amount" DOUBLE PRECISION NOT NULL,
    "commission_rate" DOUBLE PRECISION NOT NULL DEFAULT 0.08,
    "commission_amount" DOUBLE PRECISION NOT NULL,
    "vendor_earning" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "calculation_rule" TEXT NOT NULL DEFAULT 'standard_default',
    "rule_snapshot" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "settled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_ledgers" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "entry_type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "balance_after" DOUBLE PRECISION NOT NULL,
    "reference" TEXT,
    "description" TEXT,
    "payment" TEXT,
    "booking" TEXT,
    "settlement" TEXT,
    "refund_request" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlements" (
    "id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "settlement_reference" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "status" TEXT NOT NULL DEFAULT 'requested',
    "payout_method" TEXT NOT NULL DEFAULT 'bank_transfer',
    "payout_details" JSONB NOT NULL DEFAULT '{}',
    "requested_by" TEXT NOT NULL,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "processed_by" TEXT,
    "processed_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "rejected_by" TEXT,
    "rejected_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "provider_reference" TEXT,
    "ledger_entry" TEXT,
    "notes" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "user" TEXT NOT NULL,
    "vendor" TEXT,
    "service" TEXT NOT NULL,
    "booking" TEXT,
    "rating" DOUBLE PRECISION NOT NULL,
    "title" TEXT,
    "comment" TEXT NOT NULL,
    "images" JSONB NOT NULL DEFAULT '[]',
    "categories" JSONB NOT NULL DEFAULT '{"cleanliness":5,"ecoFriendly":5,"hospitality":5,"value":5}',
    "status" TEXT NOT NULL DEFAULT 'approved',
    "is_verified_booking" BOOLEAN NOT NULL DEFAULT false,
    "vendor_response" JSONB NOT NULL DEFAULT '{"response":null,"respondedAt":null,"respondedBy":null}',
    "vendor_reply" TEXT,
    "replied_at" TIMESTAMP(3),
    "helpful_count" INTEGER NOT NULL DEFAULT 0,
    "reported_count" INTEGER NOT NULL DEFAULT 0,
    "reports" JSONB NOT NULL DEFAULT '[]',
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "flag_reason" TEXT,
    "flagged_at" TIMESTAMP(3),
    "flagged_by" TEXT,
    "is_approved" BOOLEAN NOT NULL DEFAULT true,
    "moderated_by" TEXT,
    "moderation_reason" TEXT,
    "moderated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "receiver" TEXT NOT NULL,
    "subject" TEXT,
    "content" TEXT NOT NULL,
    "booking" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "recipient_role" TEXT,
    "sender" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "channel" TEXT NOT NULL DEFAULT 'in_app',
    "delivery_status" TEXT NOT NULL DEFAULT 'pending',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "related_resource" JSONB NOT NULL DEFAULT '{"resourceType":null,"resourceId":null}',
    "action_url" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" TEXT NOT NULL,
    "ticket_number" TEXT NOT NULL,
    "user" TEXT NOT NULL,
    "user_role" TEXT NOT NULL DEFAULT 'tourist',
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'general',
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'open',
    "assigned_to" TEXT,
    "related_booking" TEXT,
    "related_payment" TEXT,
    "related_vendor" TEXT,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "resolution" TEXT,
    "resolution_note" TEXT,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor" TEXT,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "previous_state" JSONB,
    "new_state" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_role_is_active_idx" ON "users"("role", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_is_revoked_idx" ON "refresh_tokens"("user", "is_revoked");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_is_revoked_idx" ON "refresh_tokens"("family", "is_revoked");

-- CreateIndex
CREATE INDEX "otp_verifications_phone_purpose_created_at_idx" ON "otp_verifications"("phone", "purpose", "created_at" DESC);

-- CreateIndex
CREATE INDEX "consents_user_id_purpose_timestamp_idx" ON "consents"("user_id", "purpose", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "deletion_requests_status_created_at_idx" ON "deletion_requests"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "deletion_requests_user_id_idx" ON "deletion_requests"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "vendors_user_key" ON "vendors"("user");

-- CreateIndex
CREATE UNIQUE INDEX "vendors_business_name_key" ON "vendors"("business_name");

-- CreateIndex
CREATE INDEX "vendors_status_verification_status_business_type_idx" ON "vendors"("status", "verification_status", "business_type");

-- CreateIndex
CREATE INDEX "vendors_slug_idx" ON "vendors"("slug");

-- CreateIndex
CREATE INDEX "vendor_documents_vendor_document_type_status_idx" ON "vendor_documents"("vendor", "document_type", "status");

-- CreateIndex
CREATE INDEX "vendor_documents_vendor_document_group_id_version_idx" ON "vendor_documents"("vendor", "document_group_id", "version");

-- CreateIndex
CREATE INDEX "vendor_documents_expiry_date_gregorian_idx" ON "vendor_documents"("expiry_date_gregorian");

-- CreateIndex
CREATE INDEX "vendor_verification_history_vendor_created_at_idx" ON "vendor_verification_history"("vendor", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "eco_badges_name_key" ON "eco_badges"("name");

-- CreateIndex
CREATE UNIQUE INDEX "eco_badges_slug_key" ON "eco_badges"("slug");

-- CreateIndex
CREATE INDEX "eco_badge_applications_vendor_badge_status_idx" ON "eco_badge_applications"("vendor", "badge", "status");

-- CreateIndex
CREATE INDEX "eco_badge_history_vendor_created_at_idx" ON "eco_badge_history"("vendor", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "categories_name_key" ON "categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_parent_category_is_active_display_order_idx" ON "categories"("parent_category", "is_active", "display_order");

-- CreateIndex
CREATE INDEX "category_document_requirements_category_id_display_order_idx" ON "category_document_requirements"("category_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "category_document_requirements_category_id_document_type_key" ON "category_document_requirements"("category_id", "document_type");

-- CreateIndex
CREATE UNIQUE INDEX "destinations_name_key" ON "destinations"("name");

-- CreateIndex
CREATE UNIQUE INDEX "destinations_slug_key" ON "destinations"("slug");

-- CreateIndex
CREATE INDEX "destinations_status_is_featured_destination_type_idx" ON "destinations"("status", "is_featured" DESC, "destination_type");

-- CreateIndex
CREATE INDEX "services_category_eco_friendly_price_rating_status_idx" ON "services"("category", "eco_friendly", "price", "rating" DESC, "status");

-- CreateIndex
CREATE INDEX "services_vendor_status_idx" ON "services"("vendor", "status");

-- CreateIndex
CREATE INDEX "services_destination_status_idx" ON "services"("destination", "status");

-- CreateIndex
CREATE INDEX "reservation_capacities_service_date_idx" ON "reservation_capacities"("service", "date");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_capacities_service_date_time_slot_key" ON "reservation_capacities"("service", "date", "time_slot");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_holds_hold_reference_key" ON "reservation_holds"("hold_reference");

-- CreateIndex
CREATE INDEX "reservation_holds_status_expires_at_idx" ON "reservation_holds"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_booking_reference_key" ON "bookings"("booking_reference");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_guest_access_token_key" ON "bookings"("guest_access_token");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_idempotency_key_key" ON "bookings"("idempotency_key");

-- CreateIndex
CREATE INDEX "bookings_service_date_status_idx" ON "bookings"("service", "date", "status");

-- CreateIndex
CREATE INDEX "bookings_vendor_status_date_idx" ON "bookings"("vendor", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "bookings_user_created_at_idx" ON "bookings"("user", "created_at" DESC);

-- CreateIndex
CREATE INDEX "booking_status_history_booking_timestamp_idx" ON "booking_status_history"("booking", "timestamp" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payments_tx_ref_key" ON "payments"("tx_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_number_key" ON "payments"("receipt_number");

-- CreateIndex
CREATE INDEX "payments_vendor_status_created_at_idx" ON "payments"("vendor", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payments_user_created_at_idx" ON "payments"("user", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payments_booking_created_at_idx" ON "payments"("booking", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_event_id_key" ON "payment_events"("event_id");

-- CreateIndex
CREATE INDEX "payment_events_tx_ref_event_type_created_at_idx" ON "payment_events"("tx_ref", "event_type", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "refund_requests_refund_reference_key" ON "refund_requests"("refund_reference");

-- CreateIndex
CREATE INDEX "refund_requests_status_created_at_idx" ON "refund_requests"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "commission_rules_is_active_vendor_service_category_idx" ON "commission_rules"("is_active", "vendor", "service_category");

-- CreateIndex
CREATE INDEX "commission_transactions_vendor_status_created_at_idx" ON "commission_transactions"("vendor", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "vendor_ledgers_vendor_created_at_idx" ON "vendor_ledgers"("vendor", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "settlements_settlement_reference_key" ON "settlements"("settlement_reference");

-- CreateIndex
CREATE INDEX "settlements_vendor_status_created_at_idx" ON "settlements"("vendor", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "reviews_service_rating_created_at_idx" ON "reviews"("service", "rating" DESC, "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "reviews_user_service_key" ON "reviews"("user", "service");

-- CreateIndex
CREATE INDEX "messages_sender_receiver_created_at_idx" ON "messages"("sender", "receiver", "created_at" DESC);

-- CreateIndex
CREATE INDEX "messages_receiver_is_read_created_at_idx" ON "messages"("receiver", "is_read", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_recipient_is_read_created_at_idx" ON "notifications"("recipient", "is_read", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_ticket_number_key" ON "support_tickets"("ticket_number");

-- CreateIndex
CREATE INDEX "support_tickets_status_priority_created_at_idx" ON "support_tickets"("status", "priority" DESC, "created_at" ASC);

-- CreateIndex
CREATE INDEX "audit_logs_target_type_target_id_timestamp_idx" ON "audit_logs"("target_type", "target_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_actor_timestamp_idx" ON "audit_logs"("actor", "timestamp" DESC);

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deletion_requests" ADD CONSTRAINT "deletion_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deletion_requests" ADD CONSTRAINT "deletion_requests_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_reviewer_fkey" FOREIGN KEY ("reviewer") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_verification_history" ADD CONSTRAINT "vendor_verification_history_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_verification_history" ADD CONSTRAINT "vendor_verification_history_actor_fkey" FOREIGN KEY ("actor") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_applications" ADD CONSTRAINT "eco_badge_applications_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_applications" ADD CONSTRAINT "eco_badge_applications_badge_fkey" FOREIGN KEY ("badge") REFERENCES "eco_badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_applications" ADD CONSTRAINT "eco_badge_applications_reviewer_fkey" FOREIGN KEY ("reviewer") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_history" ADD CONSTRAINT "eco_badge_history_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_history" ADD CONSTRAINT "eco_badge_history_badge_fkey" FOREIGN KEY ("badge") REFERENCES "eco_badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eco_badge_history" ADD CONSTRAINT "eco_badge_history_actor_fkey" FOREIGN KEY ("actor") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_category_fkey" FOREIGN KEY ("parent_category") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_document_requirements" ADD CONSTRAINT "category_document_requirements_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "destinations" ADD CONSTRAINT "destinations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "destinations" ADD CONSTRAINT "destinations_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_category_ref_fkey" FOREIGN KEY ("category_ref") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_subcategory_fkey" FOREIGN KEY ("subcategory") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_destination_fkey" FOREIGN KEY ("destination") REFERENCES "destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_eco_badge_fkey" FOREIGN KEY ("eco_badge") REFERENCES "eco_badges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_capacities" ADD CONSTRAINT "reservation_capacities_service_fkey" FOREIGN KEY ("service") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_holds" ADD CONSTRAINT "reservation_holds_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_holds" ADD CONSTRAINT "reservation_holds_service_fkey" FOREIGN KEY ("service") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_fkey" FOREIGN KEY ("service") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_destination_fkey" FOREIGN KEY ("destination") REFERENCES "destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_rejected_by_fkey" FOREIGN KEY ("rejected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_actor_fkey" FOREIGN KEY ("actor") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_service_fkey" FOREIGN KEY ("service") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_payment_fkey" FOREIGN KEY ("payment") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_service_category_fkey" FOREIGN KEY ("service_category") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_transactions" ADD CONSTRAINT "commission_transactions_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_transactions" ADD CONSTRAINT "commission_transactions_payment_fkey" FOREIGN KEY ("payment") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_transactions" ADD CONSTRAINT "commission_transactions_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_payment_fkey" FOREIGN KEY ("payment") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_settlement_fkey" FOREIGN KEY ("settlement") REFERENCES "settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_refund_request_fkey" FOREIGN KEY ("refund_request") REFERENCES "refund_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_ledgers" ADD CONSTRAINT "vendor_ledgers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_processed_by_fkey" FOREIGN KEY ("processed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_rejected_by_fkey" FOREIGN KEY ("rejected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_ledger_entry_fkey" FOREIGN KEY ("ledger_entry") REFERENCES "vendor_ledgers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_vendor_fkey" FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_service_fkey" FOREIGN KEY ("service") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_flagged_by_fkey" FOREIGN KEY ("flagged_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_moderated_by_fkey" FOREIGN KEY ("moderated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_fkey" FOREIGN KEY ("sender") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_receiver_fkey" FOREIGN KEY ("receiver") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_booking_fkey" FOREIGN KEY ("booking") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_fkey" FOREIGN KEY ("recipient") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_sender_fkey" FOREIGN KEY ("sender") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_related_booking_fkey" FOREIGN KEY ("related_booking") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_related_payment_fkey" FOREIGN KEY ("related_payment") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_related_vendor_fkey" FOREIGN KEY ("related_vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_fkey" FOREIGN KEY ("actor") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
