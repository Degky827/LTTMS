const { connectDB, disconnectDB, isDBConnected } = require('../../src/config/database');
const logger = require('../../src/utils/logger');

const TEST_DB_URI = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://localhost:5432/lttms_test';

async function connectTestDB() {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Safety check failed: connectTestDB must only run in test environment');
  }
  if (isDBConnected()) return;
  try {
    await connectDB(TEST_DB_URI);
    logger.info('Connected to isolated PostgreSQL test database');
  } catch (err) {
    logger.warn({ err: err.message }, 'PostgreSQL not available; continuing in standalone unit test mode');
  }
}

async function clearTestDB() {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Safety check failed: clearTestDB must only run in test environment');
  }
}

async function disconnectTestDB() {
  if (isDBConnected()) {
    await disconnectDB();
  }
}

module.exports = {
  TEST_DB_URI,
  connectTestDB,
  clearTestDB,
  disconnectTestDB
};
