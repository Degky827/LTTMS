const { prisma } = require('../config/database');
const {
  RENTAL_ITEM_TYPES,
  validateRentalItemRules,
  createRentalBooking,
  recordHandover,
  recordReturn
} = require('../services/rentalService');
const { recordAuditLog } = require('../utils/auditLogger');

const ECO_NOTE_EN = 'Eco Tip: Non-motorised tankwas and kayaks produce zero fuel emissions and protect Lake Tana’s wetlands and fish habitats.';
const ECO_NOTE_AM = 'የኢኮ ምክር፦ ሞተር የሌላቸው ታንኳዎችና ካያኮች ምንም የነዳጅ ጭስ አያመነጩም፤ የጣና ሐይቅን እርጥበታማ መሬቶችና የዓሣ መኖሪያዎች ይጠብቃሉ።';

function buildSafetyChecklist(item) {
  return {
    lifeJacketsAvailable: item.lifeJacketsAvailable || 0,
    lifeJacketRule: 'One life jacket per passenger is mandatory.',
    capacityPersons: item.capacityPersons,
    motorised: item.motorised,
    requiresOperator: item.requiresOperator,
    vesselRegistrationNo: item.vesselRegistrationNo || null,
    depositBirr: item.depositBirr || 0,
    depositNote: 'Deposit is paid directly to the vendor at equipment handover, never held by the platform.'
  };
}

/**
 * GET /api/v1/rentals
 * Public search & filter for active rental items.
 */
async function listRentals(req, res) {
  try {
    const {
      itemType,
      motorised,
      minCapacity,
      minPrice,
      maxPrice,
      verifiedVendor,
      date
    } = req.query || {};

    const where = {
      status: 'active',
      service: { status: 'published', availability: true }
    };

    if (itemType && RENTAL_ITEM_TYPES.includes(String(itemType))) {
      where.itemType = String(itemType);
    }
    if (motorised === 'true' || motorised === 'false') {
      where.motorised = motorised === 'true';
    }
    if (minCapacity) {
      where.capacityPersons = { gte: Math.max(1, Number(minCapacity)) };
    }
    if (minPrice || maxPrice) {
      where.pricePerHourBirr = {
        ...(minPrice ? { gte: Number(minPrice) } : {}),
        ...(maxPrice ? { lte: Number(maxPrice) } : {})
      };
    }
    if (verifiedVendor === 'true') {
      where.vendor = { verificationStatus: 'approved' };
    }

    const items = await prisma.rentalItem.findMany({
      where,
      include: {
        vendor: {
          select: {
            id: true,
            businessName: true,
            businessNameAm: true,
            location: true,
            verificationStatus: true,
            ecoCertification: true,
            ecoBadgeTier: true
          }
        },
        service: {
          select: {
            id: true,
            title: true,
            description: true,
            rating: true,
            reviewCount: true,
            cancellationPolicy: true,
            operatingDays: true,
            timeSlots: true
          }
        }
      },
      orderBy: [{ motorised: 'asc' }, { createdAt: 'desc' }]
    });

    // Optional date filter: exclude items whose service marks the date as unavailable
    const filtered = date
      ? items.filter((item) => {
          const unavailable = Array.isArray(item.service?.unavailableDates) ? item.service.unavailableDates : [];
          return !unavailable.includes(String(date).slice(0, 10));
        })
      : items;

    return res.status(200).json({
      success: true,
      ecoNote: { en: ECO_NOTE_EN, am: ECO_NOTE_AM },
      data: filtered.map((item) => ({
        ...item,
        safetyChecklist: buildSafetyChecklist(item)
      }))
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * GET /api/v1/rentals/:itemId
 */
async function getRentalDetail(req, res) {
  try {
    const item = await prisma.rentalItem.findUnique({
      where: { itemId: String(req.params.itemId) },
      include: {
        vendor: {
          select: {
            id: true,
            businessName: true,
            businessNameAm: true,
            location: true,
            verificationStatus: true,
            ecoCertification: true,
            ecoBadgeTier: true
          }
        },
        service: true
      }
    });

    if (!item) {
      return res.status(404).json({ success: false, message: 'Rental item not found' });
    }

    return res.status(200).json({
      success: true,
      ecoNote: { en: ECO_NOTE_EN, am: ECO_NOTE_AM },
      data: {
        ...item,
        safetyChecklist: buildSafetyChecklist(item)
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/rentals
 * Vendor creates a rental item + linked Service in Water Rental category.
 */
async function createRentalItem(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }

    const body = req.body || {};
    const publishRequested = body.status === 'active';

    const validation = await validateRentalItemRules(body, vendor.id, {
      requirePublishPermits: publishRequested
    });

    const slugBase = String(body.name || body.itemType || 'rental')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const category = await prisma.category.findFirst({
      where: { slug: 'water-rental' }
    });

    const result = await prisma.$transaction(async (tx) => {
      const service = await tx.service.create({
        data: {
          vendorId: vendor.id,
          title: String(body.name || `${body.itemType} Rental`).trim(),
          slug: `${slugBase}-${Math.floor(1000 + Math.random() * 9000)}`,
          description: String(body.description || `${body.itemType} rental on Lake Tana`).trim(),
          serviceType: 'rental',
          category: 'water-rental',
          categoryRefId: category?.id || null,
          price: Number(body.pricePerHourBirr || body.pricePerDayBirr || 0),
          currency: 'ETB',
          pricingUnit: 'per_booking',
          dailyCapacity: Number(body.capacityPersons || 1),
          maxBookingCapacity: Number(body.capacityPersons || 1),
          operatingDays: Array.isArray(body.operatingDays) ? body.operatingDays : undefined,
          timeSlots: Array.isArray(body.timeSlots) ? body.timeSlots : [],
          photos: undefined,
          images: Array.isArray(body.photos) ? body.photos : [],
          coverImage: Array.isArray(body.photos) && body.photos[0] ? body.photos[0] : null,
          ecoFriendly: !validation.motorised,
          confirmationType: body.confirmationType || 'vendor_confirmation',
          status: publishRequested ? 'published' : 'draft',
          availability: publishRequested
        }
      });

      const item = await tx.rentalItem.create({
        data: {
          vendorId: vendor.id,
          serviceId: service.id,
          itemType: String(body.itemType),
          name: String(body.name).trim(),
          capacityPersons: Number(body.capacityPersons || 1),
          motorised: validation.motorised,
          pricePerHourBirr: Number(body.pricePerHourBirr || 0),
          pricePerDayBirr: Number(body.pricePerDayBirr || 0),
          depositBirr: Number(body.depositBirr || 0),
          condition: String(body.condition || 'good'),
          vesselRegistrationNo: body.vesselRegistrationNo ? String(body.vesselRegistrationNo).trim() : null,
          requiresOperator: validation.requiresOperator,
          lifeJacketsAvailable: Number(body.lifeJacketsAvailable || 0),
          photos: Array.isArray(body.photos) ? body.photos : [],
          status: publishRequested ? 'active' : (body.status || 'draft')
        }
      });

      return { service, item };
    });

    return res.status(201).json({ success: true, data: result.item, service: result.service });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message,
      missingPermits: err.missingPermits
    });
  }
}

/**
 * PATCH /api/v1/rentals/:itemId
 */
async function updateRentalItem(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    const item = await prisma.rentalItem.findUnique({ where: { itemId: String(req.params.itemId) } });
    if (!item) {
      return res.status(404).json({ success: false, message: 'Rental item not found' });
    }
    if (!vendor || String(item.vendorId) !== String(vendor.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to update this rental item' });
    }

    const body = req.body || {};
    const merged = {
      itemType: body.itemType ?? item.itemType,
      motorised: body.motorised ?? item.motorised,
      requiresOperator: body.requiresOperator ?? item.requiresOperator,
      capacityPersons: body.capacityPersons ?? item.capacityPersons
    };

    const nextStatus = body.status ?? item.status;
    await validateRentalItemRules(merged, vendor.id, {
      requirePublishPermits: nextStatus === 'active'
    });

    const updated = await prisma.rentalItem.update({
      where: { itemId: item.itemId },
      data: {
        ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
        ...(body.capacityPersons !== undefined ? { capacityPersons: Number(body.capacityPersons) } : {}),
        ...(body.motorised !== undefined ? { motorised: Boolean(body.motorised) } : {}),
        ...(body.pricePerHourBirr !== undefined ? { pricePerHourBirr: Number(body.pricePerHourBirr) } : {}),
        ...(body.pricePerDayBirr !== undefined ? { pricePerDayBirr: Number(body.pricePerDayBirr) } : {}),
        ...(body.depositBirr !== undefined ? { depositBirr: Number(body.depositBirr) } : {}),
        ...(body.condition !== undefined ? { condition: String(body.condition) } : {}),
        ...(body.vesselRegistrationNo !== undefined ? { vesselRegistrationNo: body.vesselRegistrationNo } : {}),
        ...(body.requiresOperator !== undefined ? { requiresOperator: Boolean(body.requiresOperator) } : {}),
        ...(body.lifeJacketsAvailable !== undefined ? { lifeJacketsAvailable: Number(body.lifeJacketsAvailable) } : {}),
        ...(Array.isArray(body.photos) ? { photos: body.photos } : {}),
        ...(body.status !== undefined ? { status: nextStatus } : {})
      }
    });

    if (body.status !== undefined || body.timeSlots !== undefined) {
      await prisma.service.update({
        where: { id: item.serviceId },
        data: {
          ...(body.status !== undefined ? { status: nextStatus === 'active' ? 'published' : 'draft', availability: nextStatus === 'active' } : {}),
          ...(Array.isArray(body.timeSlots) ? { timeSlots: body.timeSlots } : {})
        }
      });
    }

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

/**
 * GET /api/v1/rentals/vendor/mine
 */
async function listMyRentals(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const items = await prisma.rentalItem.findMany({
      where: { vendorId: vendor.id },
      include: {
        service: { select: { id: true, status: true, timeSlots: true, operatingDays: true } },
        rentals: {
          include: {
            booking: {
              select: {
                id: true,
                bookingReference: true,
                status: true,
                paymentStatus: true,
                guests: true,
                totalAmount: true,
                date: true,
                timeSlot: true,
                user: { select: { id: true, name: true, phone: true } }
              }
            }
          },
          orderBy: { startTime: 'desc' }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return res.status(200).json({ success: true, data: items });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/rentals/:itemId/book
 */
async function bookRentalItem(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const idempotencyKey = req.headers?.['idempotency-key'] || req.body?.idempotencyKey || null;
    const result = await createRentalBooking({
      itemId: req.params.itemId,
      userId,
      date: req.body?.date,
      timeSlot: req.body?.timeSlot,
      startTime: req.body?.startTime,
      dueTime: req.body?.dueTime,
      guests: req.body?.guests || 1,
      pricingMode: req.body?.pricingMode || 'hourly',
      specialRequests: req.body?.specialRequests,
      idempotencyKey
    });

    return res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

/**
 * POST /api/v1/rentals/:rentalId/handover
 */
async function handoverRental(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
    if (!vendor) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }
    const updated = await recordHandover({
      rentalId: req.params.rentalId,
      vendorId: vendor.id,
      actorId,
      conditionOut: req.body?.conditionOut,
      lifeJacketsGiven: req.body?.lifeJacketsGiven,
      depositReceived: Boolean(req.body?.depositReceived),
      req
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/rentals/:rentalId/return
 */
async function returnRental(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
    if (!vendor) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }
    const updated = await recordReturn({
      rentalId: req.params.rentalId,
      vendorId: vendor.id,
      actorId,
      actorUser: req.user,
      conditionIn: req.body?.conditionIn,
      damageNote: req.body?.damageNote,
      depositStatus: req.body?.depositStatus || 'returned',
      req
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

/**
 * GET /api/v1/rentals/admin/monitoring
 */
async function adminMonitorRentals(req, res) {
  try {
    const [items, activeRentals] = await Promise.all([
      prisma.rentalItem.findMany({
        include: {
          vendor: { select: { id: true, businessName: true, verificationStatus: true } },
          service: { select: { id: true, status: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.rental.findMany({
        include: {
          item: { select: { itemId: true, name: true, itemType: true, depositBirr: true } },
          booking: { select: { id: true, bookingReference: true, status: true, totalAmount: true } }
        },
        orderBy: { startTime: 'desc' },
        take: 50
      })
    ]);

    return res.status(200).json({ success: true, data: { items, rentals: activeRentals } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * PATCH /api/v1/rentals/:itemId/moderate
 */
async function adminModerateRental(req, res) {
  try {
    const adminId = String(req.user.id || req.user._id);
    const item = await prisma.rentalItem.findUnique({ where: { itemId: String(req.params.itemId) } });
    if (!item) {
      return res.status(404).json({ success: false, message: 'Rental item not found' });
    }

    const { action, reason } = req.body || {};
    if (!['approve', 'takedown'].includes(action)) {
      return res.status(400).json({ success: false, message: "action must be 'approve' or 'takedown'" });
    }

    if (action === 'approve') {
      await validateRentalItemRules(item, item.vendorId, { requirePublishPermits: true });
    }

    const nextStatus = action === 'approve' ? 'active' : 'suspended';
    const updated = await prisma.rentalItem.update({
      where: { itemId: item.itemId },
      data: { status: nextStatus }
    });

    await prisma.service.update({
      where: { id: item.serviceId },
      data: {
        status: action === 'approve' ? 'published' : 'suspended',
        availability: action === 'approve'
      }
    });

    await recordAuditLog({
      actorId: adminId,
      action: `admin.rental.${action}`,
      targetType: 'RentalItem',
      targetId: item.itemId,
      previousState: { status: item.status },
      newState: { status: nextStatus, reason: reason || null },
      req
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

module.exports = {
  listRentals,
  getRentalDetail,
  createRentalItem,
  updateRentalItem,
  listMyRentals,
  bookRentalItem,
  handoverRental,
  returnRental,
  adminMonitorRentals,
  adminModerateRental
};
