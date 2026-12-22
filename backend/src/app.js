const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const path = require('path');

const { config } = require('./config/env');
const { httpLogger, requestContext } = require('./middlewares/requestContext');
const { errorHandler, notFound } = require('./middlewares/errorHandlers');
const { publicLimiter } = require('./middlewares/rateLimiters');
const { checkDBHealth } = require('./config/database');
const { swaggerSpec, swaggerUi } = require('./config/swagger');
const { PUBLIC_UPLOAD_DIR } = require('./utils/fileUploadSecurity');
const { getKycStorage } = require('./storage');

// Import route modules
const authRoutes = require('./routes/auth');
const servicesRoutes = require('./routes/services');
const destinationsRoutes = require('./routes/destinations');
const categoriesRoutes = require('./routes/categories');
const ecoBadgesRoutes = require('./routes/ecoBadges');
const bookingsRoutes = require('./routes/bookings');
const rentalsRoutes = require('./routes/rentals');
const fishRoutes = require('./routes/fish');
const vendorBookingsRoutes = require('./routes/vendorBookings');
const refundRequestsRoutes = require('./routes/refundRequests');
const { getVendorRefundRequests } = require('./controllers/vendorBookingController');
const { protect, authorize } = require('./middlewares/auth');
const vendorsRoutes = require('./routes/vendors');
const { getPublicPermitRules } = require('./controllers/permitController');
const reviewsRoutes = require('./routes/reviews');
const messagesRoutes = require('./routes/messages');
const adminRoutes = require('./routes/admin');
const uploadsRoutes = require('./routes/uploads');
const paymentsRoutes = require('./routes/payments');
const vendorFinanceRoutes = require('./routes/vendorFinance');
const adminFinanceRoutes = require('./routes/adminFinance');
const notificationsRoutes = require('./routes/notifications');
const supportRoutes = require('./routes/support');

const app = express();

// Trust reverse proxy (Nginx, Render, AWS ALB, Cloudflare)
if (config.isProduction || config.TRUST_PROXY) {
  app.set('trust proxy', config.TRUST_PROXY ? (typeof config.TRUST_PROXY === 'number' ? config.TRUST_PROXY : 1) : 1);
}

// Security and request context middleware
app.use(httpLogger);
app.use(requestContext);

// Hardened HTTP security headers with relaxed CSP for Swagger UI assets
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        fontSrc: ["'self'", 'https:', 'data:']
      }
    }
  })
);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, health probes, mobile apps)
    if (!origin) return callback(null, true);
    if (config.ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    if (!config.isProduction && (origin.includes('localhost') || origin.includes('127.0.0.1'))) {
      return callback(null, true);
    }
    const corsErr = new Error('Not allowed by CORS');
    corsErr.statusCode = 403;
    return callback(corsErr);
  },
  credentials: true
}));

app.use(cookieParser());
app.use(express.json({
  limit: '100kb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(publicLimiter);

// Serve public images from Upstash Blob (when configured) with local static fallback for legacy files
app.get('/uploads/:filename', async (req, res, next) => {
  try {
    const storage = getKycStorage();
    if (typeof storage.getPublicStream === 'function') {
      const { stream, contentType } = await storage.getPublicStream(req.params.filename);
      res.setHeader('Content-Type', contentType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return stream.pipe(res);
    }
  } catch (err) {
    if (err?.statusCode !== 404) {
      return next(err);
    }
  }
  return next();
});
app.use('/uploads', express.static(PUBLIC_UPLOAD_DIR));

// Swagger UI & OpenAPI 3.0 Documentation Endpoints
const swaggerUiOptions = {
  customSiteTitle: 'LTTMS API Documentation',
  customCss: '.swagger-ui .topbar { display: none }',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: true
  }
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, swaggerUiOptions));
app.use('/api/v1/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, swaggerUiOptions));

// Raw OpenAPI JSON specifications
const serveSwaggerJson = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.status(200).send(swaggerSpec);
};
app.get('/api-docs.json', serveSwaggerJson);
app.get('/api/v1/api-docs.json', serveSwaggerJson);
app.get('/swagger.json', serveSwaggerJson);

// Root landing endpoint
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    name: 'Lake Tana Tourism Management System (LTTMS) API',
    version: '1.0.0',
    status: 'online',
    docs: '/api-docs',
    endpoints: {
      v1: '/api/v1',
      legacy: '/api'
    }
  });
});

// Health check handler (liveness probe)
const healthHandler = (req, res) => {
  const dbHealth = checkDBHealth();
  const io = req.app.get('io');
  res.status(200).json({
    success: true,
    status: 'ok',
    dependencies: {
      postgresql: dbHealth.status,
      provider: 'neon',
      socketio: io ? 'up' : 'down'
    },
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
};

// Readiness check handler (readiness probe)
const readinessHandler = (req, res) => {
  const dbHealth = checkDBHealth();
  const isReady = dbHealth.status === 'up';
  const statusCode = isReady ? 200 : 503;

  res.status(statusCode).json({
    success: isReady,
    status: isReady ? 'ready' : 'not_ready',
    dependencies: {
      database: dbHealth
    },
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
};

// Metrics handler
const metricsHandler = (req, res) => {
  const dbHealth = checkDBHealth();
  res.status(200).json({
    success: true,
    metrics: {
      uptime: process.uptime(),
      memoryUsageRss: process.memoryUsage().rss,
      heapUsed: process.memoryUsage().heapUsed,
      databaseReadyState: dbHealth.readyState
    },
    timestamp: new Date().toISOString()
  });
};

// Mount health and readiness routes (both at root and under /api/v1)
app.get('/health', healthHandler);
app.get('/ready', readinessHandler);
app.get('/metrics', metricsHandler);

// Create API v1 Router
const v1Router = express.Router();
v1Router.get('/health', healthHandler);
v1Router.get('/ready', readinessHandler);
v1Router.get('/metrics', metricsHandler);
v1Router.post(
  '/security/csp-report',
  express.json({ type: ['application/csp-report', 'application/json'], limit: '16kb' }),
  (req, res) => {
    const logger = require('./utils/logger');
    logger.warn({ cspReport: req.body?.['csp-report'] || req.body }, 'CSP report-only violation');
    return res.status(204).end();
  }
);

v1Router.use('/auth', authRoutes);
v1Router.use('/services', servicesRoutes);
v1Router.use('/destinations', destinationsRoutes);
v1Router.use('/categories', categoriesRoutes);
v1Router.use('/eco-badges', ecoBadgesRoutes);
v1Router.use('/bookings', bookingsRoutes);
v1Router.use('/rentals', rentalsRoutes);
v1Router.use('/fish', fishRoutes);
v1Router.use('/vendor/bookings', vendorBookingsRoutes);
v1Router.get('/vendor/refund-requests', protect, authorize('vendor', 'admin'), getVendorRefundRequests);
v1Router.use('/refund-requests', refundRequestsRoutes);
v1Router.use('/vendors', vendorsRoutes);
v1Router.get('/permit-rules', getPublicPermitRules);
v1Router.use('/reviews', reviewsRoutes);
v1Router.use('/messages', messagesRoutes);
v1Router.use('/admin', adminRoutes);
v1Router.use('/uploads', uploadsRoutes);
v1Router.use('/payments', paymentsRoutes);
v1Router.use('/vendor/finance', vendorFinanceRoutes);
v1Router.use('/admin/finance', adminFinanceRoutes);
v1Router.use('/notifications', notificationsRoutes);
v1Router.use('/support', supportRoutes);

// Mount v1 router at /api/v1
app.use('/api/v1', v1Router);

// BACKWARD COMPATIBILITY: Mount the exact same router at /api
// This ensures that existing frontend calls (which target /api/*) continue to work seamlessly!
app.use('/api', v1Router);

// 404 and global error handlers
app.use(notFound);
app.use(errorHandler);

module.exports = app;
