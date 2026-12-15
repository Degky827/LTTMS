/**
 * Lake Tana Tourism Management System (LTTMS V1)
 * Comprehensive Development Seed Script (Prisma ORM + Neon PostgreSQL)
 *
 * Usage:
 *   node backend/seed.js
 */

const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { config } = require('../src/config/env');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');
const { seedProvisionalKycRequirements } = require('./seedKycRequirements');

async function seedData() {
  const uri = config.DATABASE_URL;

  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force-prod')) {
    console.error('CRITICAL: Seed execution blocked in production environment. Use --force-prod if intended.');
    process.exit(1);
  }

  console.log('='.repeat(70));
  console.log(' LTTMS V1 — Database Development Seeder (Prisma ORM / Neon PostgreSQL)');
  console.log(` Target URI: ${uri.replace(/\/\/[^@]+@/, '//***:***@')}`);
  console.log('='.repeat(70));

  try {
    await connectDB(uri);
    console.log('[OK] Connected to Neon PostgreSQL via Prisma.');

    // Clean existing seed records in topological order (children before parents)
    console.log('[...] Purging previous development records...');
    await prisma.auditLog.deleteMany();
    await prisma.supportTicket.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.message.deleteMany();
    await prisma.review.deleteMany();
    await prisma.vendorLedger.deleteMany();
    await prisma.settlement.deleteMany();
    await prisma.commissionTransaction.deleteMany();
    await prisma.refundRequest.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.paymentEvent.deleteMany();
    await prisma.bookingStatusHistory.deleteMany();
    await prisma.reservationHold.deleteMany();
    await prisma.reservationCapacity.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.service.deleteMany();
    await prisma.ecoBadgeHistory.deleteMany();
    await prisma.ecoBadgeApplication.deleteMany();
    await prisma.ecoBadge.deleteMany();
    await prisma.vendorVerificationHistory.deleteMany();
    await prisma.vendorDocument.deleteMany();
    await prisma.commissionRule.deleteMany();
    await prisma.vendor.deleteMany();
    await prisma.categoryDocumentRequirement.deleteMany();
    await prisma.category.deleteMany();
    await prisma.otpVerification.deleteMany();
    await prisma.destination.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();

    // =========================================================================
    // 1. SEED ALL 5 USER ROLES
    // =========================================================================
    console.log('\n[1/10] Seeding 5 Target User Roles...');
    const passwordHash = await bcrypt.hash('password123', 12);

    const superAdmin = await prisma.user.create({
      data: {
        name: 'Desalegn SuperAdmin',
        email: 'superadmin@laketana.com',
        password: passwordHash,
        role: 'super_admin',
        phone: '+251918000001',
        isVerified: true,
        isActive: true
      }
    });

    const admin = await prisma.user.create({
      data: {
        name: 'System Admin',
        email: 'admin@laketana.com',
        password: passwordHash,
        role: 'admin',
        phone: '+251918000002',
        isVerified: true,
        isActive: true
      }
    });

    const support = await prisma.user.create({
      data: {
        name: 'Customer Support Lead',
        email: 'support@laketana.com',
        password: passwordHash,
        role: 'support',
        phone: '+251918000003',
        isVerified: true,
        isActive: true
      }
    });

    const vendorUser1 = await prisma.user.create({
      data: {
        name: 'Kassahun Tadesse',
        email: 'vendor@laketana.com',
        password: passwordHash,
        role: 'vendor',
        phone: '+251918112233',
        isVerified: true,
        isActive: true
      }
    });

    const vendorUser2 = await prisma.user.create({
      data: {
        name: 'Zege Peninsula Eco Guides',
        email: 'zegeguides@laketana.com',
        password: passwordHash,
        role: 'vendor',
        phone: '+251918445566',
        isVerified: true,
        isActive: true
      }
    });

    const tourist1 = await prisma.user.create({
      data: {
        name: 'Dawit Getachew',
        email: 'tourist@laketana.com',
        password: passwordHash,
        role: 'tourist',
        phone: '+251911998877',
        isVerified: true,
        isActive: true,
        avatar: '/uploads/avatars/tourist1.jpg',
        bio: 'Eco-traveler and Ethiopian history enthusiast.'
      }
    });

    const tourist2 = await prisma.user.create({
      data: {
        name: 'Elena Rostova',
        email: 'elena@worldtraveler.com',
        password: passwordHash,
        role: 'tourist',
        phone: '+447911123456',
        isVerified: true,
        isActive: true
      }
    });

    console.log('[OK] 7 users seeded across all 5 roles.');

    // =========================================================================
    // 2. SEED VENDORS
    // =========================================================================
    console.log('\n[2/10] Seeding Certified Tourism Vendors...');

    const vendor1 = await prisma.vendor.create({
      data: {
        userId: vendorUser1.id,
        businessName: 'Lake Tana Eco-Boat Tours',
        slug: 'lake-tana-eco-boat-tours',
        businessType: 'boat_operator',
        location: 'Bahir Dar Port & Marina, Lake Tana',
        address: 'Kebele 03, Marine Drive, Bahir Dar',
        city: 'Bahir Dar',
        phone: '+251918112233',
        description: 'Solar-assisted and modern motor boats licensed for monastery island expeditions and sunset cruises.',
        ecoCertification: true,
        ecoBadgeTier: 'gold',
        taxId: 'TIN-00982312',
        status: 'approved',
        verificationStatus: 'approved',
        approvedAt: new Date()
      }
    });

    const vendor2 = await prisma.vendor.create({
      data: {
        userId: vendorUser2.id,
        businessName: 'Zege Heritage & Monastery Guides Association',
        slug: 'zege-heritage-monastery-guides',
        businessType: 'guide',
        location: 'Zege Peninsula Forest Reserve',
        address: 'Afaf Port Entrance, Zege',
        city: 'Bahir Dar Zuria',
        phone: '+251918445566',
        description: 'Certified local guides dedicated to coffee forest conservation and 14th-century church heritage.',
        ecoCertification: true,
        ecoBadgeTier: 'platinum',
        taxId: 'TIN-00445588',
        status: 'approved',
        verificationStatus: 'approved',
        approvedAt: new Date()
      }
    });

    console.log('[OK] 2 certified vendors created.');

    // =========================================================================
    // 3. SEED CATEGORIES
    // =========================================================================
    console.log('\n[3/10] Seeding Tourism Categories...');

    const catMonastery = await prisma.category.create({
      data: {
        name: 'Island Monasteries & Heritage',
        slug: 'island-monasteries',
        description: 'Ancient 14th to 17th-century Ethiopian Orthodox Christian monasteries on Lake Tana islands.',
        icon: 'church',
        displayOrder: 1,
        isActive: true
      }
    });

    const catBoat = await prisma.category.create({
      data: {
        name: 'Lake Cruises & Traditional Boating',
        slug: 'lake-cruises-boating',
        description: 'Motorboat charters, sunset cruises, and traditional papyrus Tankwa boat excursions.',
        icon: 'boat',
        displayOrder: 2,
        isActive: true
      }
    });

    const catWaterfall = await prisma.category.create({
      data: {
        name: 'Waterfalls & Trekking',
        slug: 'waterfalls-trekking',
        description: 'Hikes to the spectacular Tis Abay (Blue Nile Falls) and surrounding rural landscapes.',
        icon: 'waterfall',
        displayOrder: 3,
        isActive: true
      }
    });

    await prisma.category.create({
      data: {
        name: 'Bird Watching & Biosphere Reserve',
        slug: 'bird-watching',
        description: 'UNESCO Biosphere birdwatching tours with over 300 registered wetland bird species.',
        icon: 'bird',
        displayOrder: 4,
        isActive: true
      }
    });

    console.log('[OK] 4 categories created.');

    const kycCategoriesSeeded = await seedProvisionalKycRequirements();
    console.log(`[OK] ${kycCategoriesSeeded} categories seeded with PROVISIONAL KYC document requirements.`);

    // =========================================================================
    // 4. SEED DESTINATIONS
    // =========================================================================
    console.log('\n[4/10] Seeding Lake Tana Destinations...');

    const destZege = await prisma.destination.create({
      data: {
        name: 'Zege Peninsula',
        slug: 'zege-peninsula',
        description: 'A densely forested peninsula hosting ancient monasteries like Ura Kidane Mehret, indigenous coffee forests, and vervet monkeys.',
        location: {
          type: 'Point',
          coordinates: [37.3308, 11.6931],
          address: 'Zege Peninsula, Lake Tana'
        },
        highlights: [
          'Ura Kidane Mehret 14th Century Murals',
          'Traditional wild coffee harvesting',
          'Lush indigenous rainforest canopy'
        ],
        travelTips: [
          'Modest attire required to enter monastery grounds',
          'Allow 45 minutes boat ride from Bahir Dar port'
        ],
        status: 'published',
        isFeatured: true,
        destinationType: 'monastery',
        coverImage: '/images/monastery.jpg'
      }
    });

    const destFalls = await prisma.destination.create({
      data: {
        name: 'Blue Nile Falls (Tis Abay)',
        slug: 'blue-nile-falls',
        description: 'Known locally as "Smoking Water", a dramatic 42-meter high waterfall downstream of Lake Tana.',
        location: {
          type: 'Point',
          coordinates: [37.5933, 11.4853],
          address: 'Tis Abay Village, 30km South of Bahir Dar'
        },
        highlights: [
          '17th-century Portuguese Stone Bridge',
          'Stunning gorge crossing and rainbow mist'
        ],
        travelTips: [
          'Best water volume during August to November rainy season',
          'Wear sturdy walking shoes for rocky trail'
        ],
        status: 'published',
        isFeatured: true,
        destinationType: 'waterfall',
        coverImage: '/images/waterfall.jpg'
      }
    });

    await prisma.destination.create({
      data: {
        name: 'Kibran Gebriel Island Monastery',
        slug: 'kibran-gebriel',
        description: '14th-century monastery island surrounded by towering acacia trees and housing ancient manuscripts.',
        location: {
          type: 'Point',
          coordinates: [37.3622, 11.6425],
          address: 'South Lake Tana, Bahir Dar'
        },
        highlights: [
          'Ancient library of parchment manuscripts',
          'Historic 14th-century stone church',
          'Tranquil island birdlife'
        ],
        travelTips: [
          'Respect sacred monastic regulations',
          'Combine with boat tour from Bahir Dar pier'
        ],
        status: 'published',
        isFeatured: true,
        destinationType: 'monastery',
        coverImage: '/images/Boat.jpg'
      }
    });

    await prisma.destination.create({
      data: {
        name: 'Tana Qirqos Historic Island',
        slug: 'tana-qirqos',
        description: 'Sacred island steeped in ancient biblical traditions and early Ethiopian ecclesiastical history.',
        location: {
          type: 'Point',
          coordinates: [37.4819, 11.8644],
          address: 'Eastern Lake Tana'
        },
        highlights: [
          'Sacred stone altars from ancient times',
          'Centuries of monastic sanctuary',
          'Panoramic views across Lake Tana'
        ],
        travelTips: [
          'Full day boat charter recommended',
          'Carry sun protection and drinking water'
        ],
        status: 'published',
        isFeatured: true,
        destinationType: 'cultural_site',
        coverImage: '/images/LakeTana.jpg'
      }
    });

    console.log('[OK] 4 Lake Tana destinations created.');

    // =========================================================================
    // 5. SEED TOURISM SERVICES
    // =========================================================================
    console.log('\n[5/10] Seeding Tourism Services...');

    const svcZege = await prisma.service.create({
      data: {
        vendorId: vendor1.id,
        categoryRefId: catMonastery.id,
        destinationId: destZege.id,
        title: 'Full-Day Zege Peninsula & Monastery Island Expedition',
        slug: 'full-day-zege-peninsula-monastery-island-expedition',
        category: 'monastery',
        description: 'Comprehensive guided cruise visiting Ura Kidane Mehret and Azwa Maryam monasteries with coffee forest nature walk.',
        price: 1850,
        currency: 'ETB',
        duration: '6 hours',
        dailyCapacity: 12,
        maxBookingCapacity: 12,
        location: 'Lake Tana Islands & Zege',
        highlights: [
          'Private certified boat with life jackets',
          'English & Amharic speaking local guide',
          'Traditional Ethiopian coffee ceremony included'
        ],
        ecoFriendly: true,
        ecoFeatures: [
          'Zero single-use plastic policy',
          'Engine noise reduction dampener',
          'Community guide revenue sharing'
        ],
        images: ['/uploads/services/zege-boat-tour.jpg'],
        status: 'published',
        rating: 4.9,
        reviewCount: 18
      }
    });

    const svcTankwa = await prisma.service.create({
      data: {
        vendorId: vendor1.id,
        categoryRefId: catBoat.id,
        title: 'Traditional Papyrus Tankwa Boat Sunset Experience',
        slug: 'traditional-papyrus-tankwa-boat-sunset-experience',
        category: 'boat',
        description: 'Glide quietly along the southern shore of Lake Tana on an authentic papyrus reed boat guided by heritage boat builders.',
        price: 650,
        currency: 'ETB',
        duration: '2 hours',
        dailyCapacity: 4,
        maxBookingCapacity: 4,
        location: 'Bahir Dar Shoreline',
        highlights: [
          'Authentic hand-woven Tankwa papyrus vessel',
          'Birdwatching near Pelican Island',
          'Spectacular Lake Tana sunset vista'
        ],
        ecoFriendly: true,
        ecoFeatures: [
          '100% human-powered (zero emissions)',
          'Preserves indigenous reed boat craftsmanship'
        ],
        images: ['/uploads/services/tankwa-sunset.jpg'],
        status: 'published',
        rating: 4.8,
        reviewCount: 9
      }
    });

    await prisma.service.create({
      data: {
        vendorId: vendor2.id,
        categoryRefId: catWaterfall.id,
        destinationId: destFalls.id,
        title: 'Blue Nile Falls Guided Hike & Countryside Trek',
        slug: 'blue-nile-falls-guided-hike-countryside-trek',
        category: 'waterfall',
        description: 'Guided 3-hour walking trail across the historic Portuguese Bridge, village trails, and misty viewpoints of Tis Abay.',
        price: 1200,
        currency: 'ETB',
        duration: '4 hours',
        dailyCapacity: 15,
        maxBookingCapacity: 15,
        location: 'Tis Abay Village',
        highlights: [
          'Crossing the 1626 Portuguese stone bridge',
          'Panoramic view of the 400m wide falls spray',
          'Local village community visit'
        ],
        ecoFriendly: true,
        ecoFeatures: [
          'Footpath conservation maintenance fee included',
          'Village cooperative guide partnership'
        ],
        images: ['/uploads/services/tis-abay-hike.jpg'],
        status: 'published',
        rating: 4.7,
        reviewCount: 12
      }
    });

    console.log('[OK] 3 published services created.');

    // =========================================================================
    // 6. SEED BOOKINGS
    // =========================================================================
    console.log('\n[6/10] Seeding Historical & Upcoming Bookings...');

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    const booking1 = await prisma.booking.create({
      data: {
        bookingReference: 'LTTMS-20261104-ZG01',
        userId: tourist1.id,
        serviceId: svcZege.id,
        vendorId: vendor1.id,
        destinationId: destZege.id,
        date: tomorrow,
        guests: 2,
        totalAmount: 3700,
        priceSnapshot: 1850,
        serviceTitleSnapshot: svcZege.title,
        currency: 'ETB',
        status: 'confirmed',
        paymentStatus: 'paid'
      }
    });

    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 5);

    const booking2 = await prisma.booking.create({
      data: {
        bookingReference: 'LTTMS-20261029-TK02',
        userId: tourist1.id,
        serviceId: svcTankwa.id,
        vendorId: vendor1.id,
        date: pastDate,
        guests: 1,
        totalAmount: 650,
        priceSnapshot: 650,
        serviceTitleSnapshot: svcTankwa.title,
        currency: 'ETB',
        status: 'completed',
        paymentStatus: 'paid'
      }
    });

    console.log('[OK] 2 bookings created (1 confirmed, 1 completed).');

    // =========================================================================
    // 7. SEED PAYMENTS & COMMISSIONS
    // =========================================================================
    console.log('\n[7/10] Seeding Payments and Commission Transactions...');

    const payment1 = await prisma.payment.create({
      data: {
        txRef: 'LTTMS-TX-20261104-001',
        bookingId: booking1.id,
        userId: tourist1.id,
        vendorId: vendor1.id,
        serviceId: svcZege.id,
        amount: 3700,
        currency: 'ETB',
        status: 'successful',
        chapaReference: 'CHP-REF-99882211',
        paymentMethod: 'telebirr',
        verifiedAt: new Date(),
        paidAt: new Date()
      }
    });

    const commissionAmount = 3700 * 0.05;
    const vendorPayout = 3700 - commissionAmount;

    await prisma.commissionTransaction.create({
      data: {
        bookingId: booking1.id,
        paymentId: payment1.id,
        vendorId: vendor1.id,
        totalBookingAmount: 3700,
        commissionRate: 0.05,
        commissionAmount,
        vendorEarning: vendorPayout,
        currency: 'ETB',
        status: 'earned'
      }
    });

    console.log(`[OK] Payment and 5% commission recorded (Commission: ${commissionAmount} ETB).`);

    // =========================================================================
    // 8. SEED VERIFIED REVIEWS
    // =========================================================================
    console.log('\n[8/10] Seeding Verified Tourist Reviews...');

    await prisma.review.create({
      data: {
        userId: tourist1.id,
        serviceId: svcTankwa.id,
        vendorId: vendor1.id,
        bookingId: booking2.id,
        rating: 5,
        categories: {
          cleanliness: 5,
          ecoFriendly: 5,
          hospitality: 5,
          value: 5
        },
        comment: 'An unforgettable, peaceful journey on Lake Tana. Floating on the traditional papyrus boat was pure magic.',
        isVerifiedBooking: true,
        vendorReply: 'Ameseginalehu Dawit! We are honored to preserve our papyrus boat culture with mindful travelers like you.',
        repliedAt: new Date()
      }
    });

    console.log('[OK] 1 verified review with vendor reply created.');

    // =========================================================================
    // 9. SEED MESSAGING, NOTIFICATIONS & SUPPORT TICKETS
    // =========================================================================
    console.log('\n[9/10] Seeding Messages, Notifications, and Support Tickets...');

    await prisma.message.create({
      data: {
        senderId: tourist1.id,
        receiverId: vendorUser1.id,
        bookingId: booking1.id,
        subject: 'Inquiry regarding departure location',
        content: 'Hello Kassahun, should we meet directly at the Marina gate 2 at 8:30 AM tomorrow?',
        isRead: true,
        readAt: new Date()
      }
    });

    await prisma.message.create({
      data: {
        senderId: vendorUser1.id,
        receiverId: tourist1.id,
        bookingId: booking1.id,
        subject: 'Re: Departure confirmation',
        content: 'Yes exactly Dawit, Gate 2 beside the tourist information office. Captain Samuel will be awaiting you!',
        isRead: false
      }
    });

    await prisma.notification.create({
      data: {
        recipientId: tourist1.id,
        type: 'booking',
        title: 'Booking Confirmed!',
        message: 'Your Zege Peninsula expedition has been confirmed for tomorrow at 8:30 AM.',
        relatedResource: {
          resourceType: 'Booking',
          resourceId: booking1.id
        },
        actionUrl: `/bookings/${booking1.id}`,
        isRead: false
      }
    });

    await prisma.supportTicket.create({
      data: {
        ticketNumber: 'TIK-2026-SEED01',
        userId: tourist2.id,
        userRole: 'tourist',
        subject: 'Inquiry on monastery entrance ticket currency',
        description: 'Does the church entrance require cash Ethiopian Birr or can card/telebirr be accepted at the gate?',
        category: 'booking',
        priority: 'medium',
        status: 'in_progress',
        assignedToId: support.id
      }
    });

    console.log('[OK] Communication records created.');

    // =========================================================================
    // 10. SEED AUDIT LOG
    // =========================================================================
    console.log('\n[10/10] Seeding Immutable Audit Logs...');

    await prisma.auditLog.create({
      data: {
        actorId: superAdmin.id,
        action: 'SYSTEM_INITIALIZED',
        targetType: 'System',
        targetId: 'LTTMS_V1',
        metadata: { version: '1.0.0', environment: process.env.NODE_ENV || 'development' },
        ipAddress: '127.0.0.1',
        userAgent: 'LTTMS-Seeder/1.0'
      }
    });

    await prisma.auditLog.create({
      data: {
        actorId: admin.id,
        action: 'VENDOR_APPROVED',
        targetType: 'Vendor',
        targetId: vendor1.id,
        newState: { status: 'approved', ecoBadgeTier: 'gold' },
        metadata: { reason: 'Eco-certification verified by Bahir Dar Tourism Bureau' },
        ipAddress: '127.0.0.1'
      }
    });

    console.log('[OK] Audit trail entries recorded.');
    console.log('\n' + '='.repeat(70));
    console.log(' SEEDING COMPLETED SUCCESSFULLY!');
    console.log('='.repeat(70));

    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('\n[ERROR] Seeding failed:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}

if (require.main === module) {
  seedData();
}

module.exports = { seedData };
