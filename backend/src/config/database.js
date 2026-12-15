const { PrismaClient } = require('@prisma/client');
const { config } = require('./env');
const logger = require('../utils/logger');

let retryTimeout = null;
let connectionPromise = null;

const dbState = {
  readyState: 0, // 0: disconnected, 1: connected, 2: connecting, 3: disconnecting
  database: null,
  host: null,
  lastError: null
};

/**
 * Recursively attach `_id` mirroring `id` on plain objects and arrays
 * so API consumers expecting either `id` or `_id` stay compatible.
 */
function attachLegacyId(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      attachLegacyId(value[i], seen);
    }
    return value;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) {
    return value;
  }

  if (typeof value.id === 'string' && value._id === undefined) {
    value._id = value.id;
  }

  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child && typeof child === 'object') {
      attachLegacyId(child, seen);
    }
  }

  return value;
}

function ensurePrismaTimeouts(connectionString) {
  try {
    const url = new URL(connectionString);
    if (!url.searchParams.has('connect_timeout')) {
      url.searchParams.set('connect_timeout', '30');
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', '30');
    }
    if (url.hostname.includes('-pooler') && !url.searchParams.has('pgbouncer')) {
      url.searchParams.set('pgbouncer', 'true');
    }
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '5');
    }
    return url.toString();
  } catch {
    return connectionString;
  }
}

function createPrismaClient() {
  const url = config.DATABASE_URL ? ensurePrismaTimeouts(config.DATABASE_URL) : undefined;
  const client = new PrismaClient({
    ...(url ? { datasources: { db: { url } } } : {}),
    transactionOptions: {
      maxWait: 10000,
      timeout: 30000
    },
    log: config.isDevelopment ? ['warn', 'error'] : ['error']
  });

  const READ_ACTIONS = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy']);

  if (typeof client.$use === 'function') {
    client.$use(async (params, next) => {
      try {
        const result = await next(params);
        return attachLegacyId(result);
      } catch (err) {
        const msg = String(err?.message || '');
        const isTransient =
          ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
          msg.includes("Can't reach database server") ||
          msg.includes('Server has closed the connection');
        if (isTransient && READ_ACTIONS.has(params.action)) {
          await new Promise((r) => setTimeout(r, 400));
          const retried = await next(params);
          return attachLegacyId(retried);
        }
        throw err;
      }
    });
  }

  return client;
}

const prisma = createPrismaClient();

function parseConnectionMeta(connectionString) {
  try {
    const url = new URL(connectionString);
    return {
      database: url.pathname ? url.pathname.replace(/^\//, '') : null,
      host: url.hostname || null
    };
  } catch {
    return { database: null, host: null };
  }
}

function getPrisma() {
  return prisma;
}

async function connectDB(uri = config.DATABASE_URL) {
  if (dbState.readyState === 1) {
    return prisma;
  }

  if (dbState.readyState === 2 && connectionPromise) {
    return connectionPromise;
  }

  const meta = parseConnectionMeta(uri);
  dbState.readyState = 2;
  dbState.database = meta.database;
  dbState.host = meta.host;

  connectionPromise = (async () => {
    await prisma.$connect();
    await prisma.$queryRawUnsafe('SELECT 1 AS ok');
    dbState.readyState = 1;
    dbState.lastError = null;
    logger.info(
      { host: dbState.host, database: dbState.database, provider: 'neon-postgres', orm: 'prisma' },
      'PostgreSQL (Neon) connected via Prisma ORM'
    );
    if (retryTimeout) {
      clearTimeout(retryTimeout);
      retryTimeout = null;
    }
    return prisma;
  })().catch((err) => {
    dbState.readyState = 0;
    dbState.lastError = err.message;
    connectionPromise = null;
    logger.error({ err: err.message }, 'Failed to connect to PostgreSQL (Neon) via Prisma');
    if (config.NODE_ENV !== 'test' && !retryTimeout) {
      retryTimeout = setTimeout(() => {
        retryTimeout = null;
        connectDB(uri).catch(() => {});
      }, 10000);
      if (retryTimeout.unref) retryTimeout.unref();
    }
    throw err;
  });

  return connectionPromise;
}

async function disconnectDB() {
  if (retryTimeout) {
    clearTimeout(retryTimeout);
    retryTimeout = null;
  }
  dbState.readyState = 3;
  try {
    await prisma.$disconnect();
    connectionPromise = null;
    dbState.readyState = 0;
    logger.info('PostgreSQL (Prisma) disconnected gracefully');
  } catch (err) {
    dbState.readyState = 0;
    connectionPromise = null;
    logger.error({ err: err.message }, 'Error disconnecting Prisma client');
    throw err;
  }
}

function isDBConnected() {
  return dbState.readyState === 1;
}

async function withTransaction(fn, options) {
  return prisma.$transaction(fn, options);
}

function checkDBHealth() {
  const stateLabels = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };

  const state = dbState.readyState;
  const isConnected = state === 1;

  return {
    status: isConnected ? 'up' : 'down',
    readyState: state,
    stateLabel: stateLabels[state] || 'unknown',
    dialect: 'postgresql',
    orm: 'prisma',
    provider: 'neon',
    database: isConnected ? dbState.database : null,
    host: isConnected ? dbState.host : null
  };
}

module.exports = {
  prisma,
  getPrisma,
  attachLegacyId,
  connectDB,
  disconnectDB,
  checkDBHealth,
  isDBConnected,
  withTransaction
};
