const { prisma } = require('../config/database');
const {
  SPOILAGE_NOTE,
  createFishListing,
  placeFishOrder,
  transitionFishOrderStatus,
  fillFishRequest,
  recordFishHandover,
  confirmFishReceipt,
  parseAndHandleFishSms,
  getAdminFishReportsAndFraudFlags
} = require('../services/fishMarketService');
const { recordAuditLog } = require('../utils/auditLogger');

async function listFishListings(req, res) {
  try {
    const { species, form, maxPrice, minPrice, landingPlace, catchDate } = req.query || {};
    const where = { status: 'active', availableKg: { gt: 0 } };
    if (species) where.species = { equals: String(species).trim(), mode: 'insensitive' };
    if (form && ['fresh', 'dried'].includes(String(form))) where.form = String(form);
    if (landingPlace) where.landingPlace = { contains: String(landingPlace).trim(), mode: 'insensitive' };
    if (minPrice || maxPrice) {
      where.pricePerKgBirr = {
        ...(minPrice ? { gte: Number(minPrice) } : {}),
        ...(maxPrice ? { lte: Number(maxPrice) } : {})
      };
    }
    if (catchDate) {
      const start = new Date(`${String(catchDate).slice(0, 10)}T00:00:00Z`);
      const end = new Date(start.getTime() + 86400000);
      where.catchDate = { gte: start, lt: end };
    }

    const listings = await prisma.fishListing.findMany({
      where,
      include: {
        vendor: {
          select: {
            id: true,
            businessName: true,
            businessNameAm: true,
            vendorType: true,
            verificationStatus: true,
            location: true
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }]
    });

    return res.status(200).json({
      success: true,
      spoilageNote: SPOILAGE_NOTE,
      data: listings
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function postFishListing(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const isStaff = ['admin', 'cooperative_leader'].includes(req.user.role);
    let vendorId = req.body?.vendorId || null;

    if (!vendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
      vendorId = vendor?.id || null;
    } else if (!isStaff) {
      const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
      if (!vendor || String(vendor.id) !== String(vendorId)) {
        return res.status(403).json({ success: false, message: 'Not authorized to post for another vendor' });
      }
    }

    if (!vendorId) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }

    const listing = await createFishListing({
      vendorId,
      species: req.body?.species,
      form: req.body?.form || 'fresh',
      availableKg: req.body?.availableKg,
      pricePerKgBirr: req.body?.pricePerKgBirr,
      catchDate: req.body?.catchDate,
      landingPlace: req.body?.landingPlace,
      pickupFrom: req.body?.pickupFrom,
      pickupUntil: req.body?.pickupUntil,
      createdByUserId: actorId
    });

    return res.status(201).json({ success: true, data: listing });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message,
      missingPermits: err.missingPermits
    });
  }
}

async function createOrder(req, res) {
  try {
    const buyerId = String(req.user.id || req.user._id);
    const order = await placeFishOrder({
      buyerId,
      listingId: req.body?.listingId,
      quantityKg: req.body?.quantityKg,
      pickupTime: req.body?.pickupTime,
      pickupPlace: req.body?.pickupPlace,
      paymentMethod: req.body?.paymentMethod || 'pay_on_pickup'
    });
    return res.status(201).json({ success: true, spoilageNote: SPOILAGE_NOTE, data: order });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

async function listMyOrders(req, res) {
  try {
    const buyerId = String(req.user.id || req.user._id);
    const orders = await prisma.fishOrder.findMany({
      where: { buyerId },
      include: {
        listing: true,
        vendor: { select: { id: true, businessName: true, phone: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.status(200).json({ success: true, data: orders });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function listVendorFishData(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const [listings, orders, openRequests] = await Promise.all([
      prisma.fishListing.findMany({ where: { vendorId: vendor.id }, orderBy: { createdAt: 'desc' } }),
      prisma.fishOrder.findMany({
        where: { vendorId: vendor.id },
        include: { buyer: { select: { id: true, name: true, phone: true, customerType: true, businessName: true } }, listing: true },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.fishRequest.findMany({
        where: { status: { in: ['open', 'partially_filled'] } },
        include: { buyer: { select: { id: true, name: true, customerType: true, businessName: true } } },
        orderBy: { neededBy: 'asc' }
      })
    ]);

    const earnings = orders
      .filter((o) => o.status === 'completed')
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    return res.status(200).json({
      success: true,
      data: { listings, orders, openRequests, totalEarningsBirr: Math.round(earnings * 100) / 100 }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleOrderDecision(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const isAdmin = req.user?.role === 'admin';
    const action = String(req.body?.action || '').trim().toLowerCase();

    if (!isAdmin) {
      const existingOrder = await prisma.fishOrder.findUnique({
        where: { orderId: String(req.params.orderId) }
      });
      if (!existingOrder) {
        return res.status(404).json({ success: false, message: 'Fish order not found' });
      }
      const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
      const isOwningVendor = Boolean(vendor && String(existingOrder.vendorId) === String(vendor.id));
      const isOwningBuyerCancel = action === 'cancel' && String(existingOrder.buyerId) === actorId;
      if (!isOwningVendor && !isOwningBuyerCancel) {
        return res.status(403).json({
          success: false,
          message: 'Not authorized to update this fish order'
        });
      }
    }

    const updated = await transitionFishOrderStatus({
      orderId: req.params.orderId,
      actorId,
      action,
      reason: req.body?.reason
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

async function handoverOrder(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
    if (!vendor) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }
    const updated = await recordFishHandover({
      orderId: req.params.orderId,
      vendorId: vendor.id,
      actorId,
      finalWeightKg: req.body?.finalWeightKg
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

async function confirmReceipt(req, res) {
  try {
    const buyerId = String(req.user.id || req.user._id);
    const updated = await confirmFishReceipt({
      orderId: req.params.orderId,
      buyerId,
      sellerRating: req.body?.sellerRating,
      sellerReview: req.body?.sellerReview
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

async function listRequests(req, res) {
  try {
    const requests = await prisma.fishRequest.findMany({
      where: { status: { in: ['open', 'partially_filled'] } },
      include: { buyer: { select: { id: true, name: true, customerType: true, businessName: true } } },
      orderBy: { neededBy: 'asc' }
    });
    return res.status(200).json({ success: true, data: requests });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createRequest(req, res) {
  try {
    const buyerId = String(req.user.id || req.user._id);
    const { species, quantityKg, maxPricePerKg, neededBy, deliveryPlace } = req.body || {};
    const requestRow = await prisma.fishRequest.create({
      data: {
        buyerId,
        species: String(species || '').trim().toLowerCase(),
        quantityKg: Number(quantityKg),
        maxPricePerKg: Number(maxPricePerKg),
        neededBy: new Date(neededBy || Date.now() + 24 * 3600000),
        deliveryPlace: String(deliveryPlace || 'Bahir Dar').trim(),
        status: 'open'
      }
    });
    return res.status(201).json({ success: true, data: requestRow });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function fillRequest(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });
    if (!vendor) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }
    const result = await fillFishRequest({
      requestId: req.params.requestId,
      vendorId: vendor.id,
      quantityKg: req.body?.quantityKg,
      unitPriceBirr: req.body?.unitPriceBirr,
      pickupTime: req.body?.pickupTime,
      pickupPlace: req.body?.pickupPlace
    });
    return res.status(201).json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

async function handleSmsWebhook(req, res) {
  try {
    const result = await parseAndHandleFishSms({
      from: req.body?.from,
      text: req.body?.text,
      language: req.body?.language
    });
    return res.status(result.statusCode || 200).json({
      success: result.ok,
      reply: result.reply,
      action: result.action,
      data: result.data
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function adminOverview(req, res) {
  try {
    const [analytics, blocklist, recentOrders, listings] = await Promise.all([
      getAdminFishReportsAndFraudFlags(),
      prisma.fishSpeciesBlocklist.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.fishOrder.findMany({
        include: {
          buyer: { select: { id: true, name: true, customerType: true, businessName: true } },
          vendor: { select: { id: true, businessName: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 50
      }),
      prisma.fishListing.findMany({
        include: { vendor: { select: { id: true, businessName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50
      })
    ]);

    return res.status(200).json({
      success: true,
      data: { ...analytics, blocklist, recentOrders, listings }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function adminToggleBlocklist(req, res) {
  try {
    const adminId = String(req.user.id || req.user._id);
    const species = String(req.body?.species || '').trim().toLowerCase();
    if (!species) {
      return res.status(400).json({ success: false, message: 'species is required' });
    }
    const isActive = req.body?.isActive !== false;
    const row = await prisma.fishSpeciesBlocklist.upsert({
      where: { species },
      update: { isActive, reason: req.body?.reason || null },
      create: { species, isActive, reason: req.body?.reason || null, createdById: adminId }
    });

    await recordAuditLog({
      actorId: adminId,
      action: 'admin.fish_blocklist.updated',
      targetType: 'FishSpeciesBlocklist',
      targetId: row.id,
      newState: { species, isActive },
      req
    });

    return res.status(200).json({ success: true, data: row });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

module.exports = {
  listFishListings,
  postFishListing,
  createOrder,
  listMyOrders,
  listVendorFishData,
  handleOrderDecision,
  handoverOrder,
  confirmReceipt,
  listRequests,
  createRequest,
  fillRequest,
  handleSmsWebhook,
  adminOverview,
  adminToggleBlocklist
};
