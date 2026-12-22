/**
 * Idempotent Marketplace Demo Seeder for Lake Tana Eco-Tourism (Rentals + Fish Market)
 * Ensures any tourist who logs in sees active, admin-verified rentals and fish listings.
 *
 * Usage: node prisma/seedMarketplaceDemo.js
 */
const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('Password#2026', 12);
  const admin = await prisma.user.findFirst({ where: { role: 'admin' } });
  const adminId = admin?.id || null;

  // 1. Ensure Rental Owner vendor & approved permits exist
  let rentalUser = await prisma.user.findUnique({ where: { email: 'rental.qa1@laketana.test' } });
  if (!rentalUser) {
    rentalUser = await prisma.user.create({
      data: {
        name: 'Abebe Rental QA',
        email: 'rental.qa1@laketana.test',
        phone: '+251911887766',
        password: passwordHash,
        role: 'vendor',
        isVerified: true,
        phoneVerified: true
      }
    });
  }

  let rentalVendor = await prisma.vendor.findUnique({ where: { userId: rentalUser.id } });
  if (!rentalVendor) {
    rentalVendor = await prisma.vendor.create({
      data: {
        userId: rentalUser.id,
        businessName: 'Tana QA Boat Rentals',
        businessType: 'boat_operator',
        vendorType: 'rental_owner',
        location: 'Bahir Dar Pier 1',
        phone: '+251911887766',
        status: 'approved',
        verificationStatus: 'approved',
        ecoCertification: true,
        approvedAt: new Date()
      }
    });
  } else {
    rentalVendor = await prisma.vendor.update({
      where: { id: rentalVendor.id },
      data: { vendorType: 'rental_owner', status: 'approved', verificationStatus: 'approved' }
    });
  }

  const futureExpiry = new Date('2028-12-31T00:00:00.000Z');
  for (const permitType of ['vessel_registration', 'skipper_certificate']) {
    const existingPermit = await prisma.vendorPermit.findFirst({
      where: { vendorId: rentalVendor.id, permitType }
    });
    if (!existingPermit) {
      await prisma.vendorPermit.create({
        data: {
          vendorId: rentalVendor.id,
          permitType,
          permitNumber: permitType === 'vessel_registration' ? 'VR-QA-2026' : 'SC-QA-2026',
          issuer: 'Lake Tana Maritime Authority',
          fileRef: 'permits/qa-demo-permit.png',
          expiresAt: futureExpiry,
          status: 'approved',
          verifiedById: adminId,
          verifiedAt: new Date()
        }
      });
    } else if (existingPermit.status !== 'approved') {
      await prisma.vendorPermit.update({
        where: { permitId: existingPermit.permitId },
        data: { status: 'approved', verifiedById: adminId, verifiedAt: new Date() }
      });
    }
  }

  // Ensure Water Rental category exists
  let rentalCategory = await prisma.category.findFirst({ where: { slug: 'water-rental' } });
  if (!rentalCategory) {
    rentalCategory = await prisma.category.create({
      data: {
        name: 'Water Rental',
        slug: 'water-rental',
        description: 'Boats, tankwas, kayaks, life jackets, and fishing gear for Lake Tana',
        isActive: true
      }
    });
  }

  const rentalCatalog = [
    {
      itemType: 'tankwa',
      name: 'Blue Nile Tankwa',
      capacityPersons: 4,
      motorised: false,
      requiresOperator: false,
      pricePerHourBirr: 300,
      pricePerDayBirr: 1200,
      depositBirr: 500,
      lifeJacketsAvailable: 4,
      vesselRegistrationNo: 'TNK-001'
    },
    {
      itemType: 'motor_boat',
      name: 'Lake Tana Explorer Motor Boat',
      capacityPersons: 8,
      motorised: true,
      requiresOperator: true,
      pricePerHourBirr: 900,
      pricePerDayBirr: 4500,
      depositBirr: 1500,
      lifeJacketsAvailable: 10,
      vesselRegistrationNo: 'MTR-2026-08'
    },
    {
      itemType: 'kayak',
      name: 'Papyrus Solo Kayak',
      capacityPersons: 1,
      motorised: false,
      requiresOperator: false,
      pricePerHourBirr: 200,
      pricePerDayBirr: 800,
      depositBirr: 300,
      lifeJacketsAvailable: 2,
      vesselRegistrationNo: 'KYK-104'
    },
    {
      itemType: 'life_jacket',
      name: 'Certified Life Jacket Set',
      capacityPersons: 10,
      motorised: false,
      requiresOperator: false,
      pricePerHourBirr: 50,
      pricePerDayBirr: 200,
      depositBirr: 100,
      lifeJacketsAvailable: 10,
      vesselRegistrationNo: null
    },
    {
      itemType: 'fishing_gear',
      name: 'Traditional Lake Tana Fishing Gear Kit',
      capacityPersons: 4,
      motorised: false,
      requiresOperator: false,
      pricePerHourBirr: 150,
      pricePerDayBirr: 600,
      depositBirr: 250,
      lifeJacketsAvailable: 4,
      vesselRegistrationNo: null
    }
  ];

  for (const item of rentalCatalog) {
    const existingItem = await prisma.rentalItem.findFirst({
      where: { vendorId: rentalVendor.id, name: item.name }
    });
    if (!existingItem) {
      const slug = `${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.floor(1000 + Math.random() * 9000)}`;
      const service = await prisma.service.create({
        data: {
          vendorId: rentalVendor.id,
          categoryRefId: rentalCategory.id,
          title: item.name,
          slug,
          shortDescription: `${item.itemType.replace('_', ' ')} rental at Bahir Dar Pier 1`,
          description: `Verified ${item.itemType.replace('_', ' ')} equipment available for hourly or daily rental on Lake Tana.`,
          serviceType: 'boat',
          category: 'boat',
          price: item.pricePerHourBirr,
          currency: 'ETB',
          maxBookingCapacity: item.capacityPersons,
          dailyCapacity: item.capacityPersons,
          ecoFriendly: !item.motorised,
          status: 'published',
          availability: true
        }
      });
      await prisma.rentalItem.create({
        data: {
          vendorId: rentalVendor.id,
          serviceId: service.id,
          itemType: item.itemType,
          name: item.name,
          capacityPersons: item.capacityPersons,
          motorised: item.motorised,
          requiresOperator: item.requiresOperator,
          pricePerHourBirr: item.pricePerHourBirr,
          pricePerDayBirr: item.pricePerDayBirr,
          depositBirr: item.depositBirr,
          lifeJacketsAvailable: item.lifeJacketsAvailable,
          vesselRegistrationNo: item.vesselRegistrationNo,
          condition: 'good',
          status: 'active'
        }
      });
    } else if (existingItem.status !== 'active') {
      await prisma.rentalItem.update({
        where: { itemId: existingItem.itemId },
        data: { status: 'active' }
      });
    }
  }

  // 2. Ensure Boat Fisher vendor & fish listings exist
  let fisherUser = await prisma.user.findUnique({ where: { email: 'fisher.qa1@laketana.test' } });
  if (!fisherUser) {
    fisherUser = await prisma.user.create({
      data: {
        name: 'Tadesse Fisher Cooperative',
        email: 'fisher.qa1@laketana.test',
        phone: '+251911776655',
        password: passwordHash,
        role: 'vendor',
        isVerified: true,
        phoneVerified: true
      }
    });
  }

  let fisherVendor = await prisma.vendor.findUnique({ where: { userId: fisherUser.id } });
  if (!fisherVendor) {
    fisherVendor = await prisma.vendor.create({
      data: {
        userId: fisherUser.id,
        businessName: 'Zege Fishers Cooperative',
        businessType: 'fishery',
        vendorType: 'boat_fisher',
        location: 'Zege Landing',
        phone: '+251911776655',
        status: 'approved',
        verificationStatus: 'approved',
        ecoCertification: true,
        approvedAt: new Date()
      }
    });
  }

  const existingFisherPermit = await prisma.vendorPermit.findFirst({
    where: { vendorId: fisherVendor.id, permitType: 'fishing_permit' }
  });
  if (!existingFisherPermit) {
    await prisma.vendorPermit.create({
      data: {
        vendorId: fisherVendor.id,
        permitType: 'fishing_permit',
        permitNumber: 'FP-QA-2026',
        issuer: 'Amhara Fisheries Bureau',
        fileRef: 'permits/qa-fisher-permit.png',
        expiresAt: futureExpiry,
        status: 'approved',
        verifiedById: adminId,
        verifiedAt: new Date()
      }
    });
  }

  const today = new Date();
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const fishCatalog = [
    { species: 'tilapia', form: 'fresh', availableKg: 25, pricePerKgBirr: 55, landingPlace: 'Bahir Dar Landing', pickupUntil: tomorrow },
    { species: 'catfish', form: 'fresh', availableKg: 30, pricePerKgBirr: 65, landingPlace: 'Zege Landing', pickupUntil: tomorrow },
    { species: 'barbus', form: 'dried', availableKg: 15, pricePerKgBirr: 120, landingPlace: 'Gorgora Landing', pickupUntil: nextWeek }
  ];

  for (const fish of fishCatalog) {
    const existingFish = await prisma.fishListing.findFirst({
      where: { vendorId: fisherVendor.id, species: fish.species, form: fish.form, status: 'active' }
    });
    if (!existingFish) {
      await prisma.fishListing.create({
        data: {
          vendorId: fisherVendor.id,
          species: fish.species,
          form: fish.form,
          availableKg: fish.availableKg,
          pricePerKgBirr: fish.pricePerKgBirr,
          catchDate: today,
          landingPlace: fish.landingPlace,
          pickupFrom: today,
          pickupUntil: fish.pickupUntil,
          status: 'active'
        }
      });
    }
  }

  console.log('Marketplace demo seed complete: rentals (5 types) + fish (tilapia, catfish, barbus) verified.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
