const express = require('express');
const { protect, authorize } = require('../middlewares/auth');
const rentalController = require('../controllers/rentalController');

const router = express.Router();

/**
 * @openapi
 * /rentals:
 *   get:
 *     tags:
 *       - Rentals
 *     summary: Search and filter boat and water equipment rentals
 *     parameters:
 *       - in: query
 *         name: itemType
 *         schema: { type: string, enum: [tankwa, motor_boat, kayak, life_jacket, fishing_gear] }
 *       - in: query
 *         name: motorised
 *         schema: { type: string, enum: ['true', 'false'] }
 *       - in: query
 *         name: minCapacity
 *         schema: { type: integer }
 *       - in: query
 *         name: verifiedVendor
 *         schema: { type: string, enum: ['true', 'false'] }
 *     responses:
 *       200:
 *         description: List of active rental items with safety checklist and eco note
 *   post:
 *     tags:
 *       - Rentals
 *     summary: Create a new rental item (Vendor)
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       201:
 *         description: Rental item created
 */
router.get('/', rentalController.listRentals);
router.post('/', protect, authorize('vendor', 'admin'), rentalController.createRentalItem);

router.get('/vendor/mine', protect, authorize('vendor', 'admin'), rentalController.listMyRentals);
router.get('/admin/monitoring', protect, authorize('admin'), rentalController.adminMonitorRentals);

/**
 * @openapi
 * /rentals/{itemId}:
 *   get:
 *     tags:
 *       - Rentals
 *     summary: Get rental item details and safety checklist
 *     parameters:
 *       - in: path
 *         name: itemId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Rental item details
 */
router.get('/:itemId', rentalController.getRentalDetail);
router.patch('/:itemId', protect, authorize('vendor', 'admin'), rentalController.updateRentalItem);

/**
 * @openapi
 * /rentals/{itemId}/book:
 *   post:
 *     tags:
 *       - Rentals
 *     summary: Book a rental item for a non-overlapping time window (creates 15-minute hold)
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       201:
 *         description: Rental booking and 15-minute hold created
 *       409:
 *         description: Overlapping rental time conflict
 */
router.post('/:itemId/book', protect, rentalController.bookRentalItem);

/**
 * @openapi
 * /rentals/{rentalId}/handover:
 *   post:
 *     tags:
 *       - Rentals
 *     summary: Record equipment handover, life jackets given, and vendor-held deposit
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Handover recorded and audited
 */
router.post('/:rentalId/handover', protect, authorize('vendor', 'admin'), rentalController.handoverRental);

/**
 * @openapi
 * /rentals/{rentalId}/return:
 *   post:
 *     tags:
 *       - Rentals
 *     summary: Record equipment return, damage note, and deposit decision
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Return and deposit decision recorded and audited
 */
router.post('/:rentalId/return', protect, authorize('vendor', 'admin'), rentalController.returnRental);

router.patch('/:itemId/moderate', protect, authorize('admin'), rentalController.adminModerateRental);

module.exports = router;
