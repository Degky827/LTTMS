const express = require('express');
const { protect, authorize } = require('../middlewares/auth');
const { verifyInboundWebhookAuth } = require('../middlewares/webhookAuth');
const fishController = require('../controllers/fishMarketController');

const router = express.Router();

/**
 * @openapi
 * /fish/listings:
 *   get:
 *     tags:
 *       - Fish Market
 *     summary: Browse and filter active fish catch listings
 *     parameters:
 *       - in: query
 *         name: species
 *         schema: { type: string }
 *       - in: query
 *         name: form
 *         schema: { type: string, enum: [fresh, dried] }
 *       - in: query
 *         name: landingPlace
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Active fish listings with spoilage notice
 *   post:
 *     tags:
 *       - Fish Market
 *     summary: Post a fish catch listing (or on behalf of a fisher by admin/cooperative leader)
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       201:
 *         description: Fish listing created
 */
router.get('/listings', fishController.listFishListings);
router.post('/listings', protect, authorize('vendor', 'admin', 'cooperative_leader'), fishController.postFishListing);

router.get('/vendor/mine', protect, authorize('vendor', 'admin'), fishController.listVendorFishData);

/**
 * @openapi
 * /fish/orders:
 *   post:
 *     tags:
 *       - Fish Market
 *     summary: Place a fish order with atomic stock reservation
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       201:
 *         description: Fish order created
 *       409:
 *         description: Insufficient stock
 */
router.post('/orders', protect, fishController.createOrder);
router.get('/orders/mine', protect, fishController.listMyOrders);
router.patch('/orders/:orderId/decision', protect, authorize('vendor', 'admin'), fishController.handleOrderDecision);
router.post('/orders/:orderId/handover', protect, authorize('vendor', 'admin'), fishController.handoverOrder);
router.post('/orders/:orderId/confirm-receipt', protect, fishController.confirmReceipt);

/**
 * @openapi
 * /fish/requests:
 *   get:
 *     tags:
 *       - Fish Market
 *     summary: List open buyer fish requests
 *     responses:
 *       200:
 *         description: Open fish requests
 *   post:
 *     tags:
 *       - Fish Market
 *     summary: Post a buyer fish demand request
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       201:
 *         description: Fish request created
 */
router.get('/requests', fishController.listRequests);
router.post('/requests', protect, fishController.createRequest);
router.post('/requests/:requestId/fill', protect, authorize('vendor', 'admin'), fishController.fillRequest);

/**
 * @openapi
 * /fish/sms:
 *   post:
 *     tags:
 *       - Fish Market
 *     summary: Inbound SMS handler for CATCH, CONFIRM, and DECLINE commands (EN/AM)
 *     responses:
 *       200:
 *         description: SMS command processed
 */
router.post('/sms', verifyInboundWebhookAuth, fishController.handleSmsWebhook);

router.get('/admin/overview', protect, authorize('admin'), fishController.adminOverview);
router.post('/admin/blocklist', protect, authorize('admin'), fishController.adminToggleBlocklist);

module.exports = router;
