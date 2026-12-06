const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError
} = require('../src/shared/errors/AppError');
const { errorHandler, notFound } = require('../src/middlewares/errorHandlers');

const makeRes = () => {
  const state = { status: null, body: null };
  return {
    state,
    status(code) { state.status = code; return this; },
    json(body) { state.body = body; return this; }
  };
};

test('ERRORS: AppError subclasses set correct status codes and operational flags', () => {
  const badReq = new BadRequestError('Bad input', [{ field: 'email', message: 'invalid' }]);
  assert.equal(badReq.statusCode, 400);
  assert.equal(badReq.isOperational, true);
  assert.equal(badReq.errors.length, 1);

  assert.equal(new UnauthorizedError().statusCode, 401);
  assert.equal(new ForbiddenError().statusCode, 403);
  const notF = new NotFoundError('Service not found');
  assert.equal(notF.statusCode, 404);
  assert.equal(notF.message, 'Service not found');
  assert.equal(new ConflictError().statusCode, 409);
  assert.equal(new ValidationError().statusCode, 422);
});

test('ERRORS: notFound middleware returns 404 with requestId', () => {
  const req = { originalUrl: '/api/v1/unknown', method: 'GET', requestId: 'test-req-123' };
  const res = makeRes();
  notFound(req, res);

  assert.equal(res.state.status, 404);
  assert.equal(res.state.body.success, false);
  assert.equal(res.state.body.requestId, 'test-req-123');
  assert.ok(res.state.body.message.includes('/api/v1/unknown'));
});

test('ERRORS: errorHandler middleware transforms Prisma P2002 unique constraint to 409', () => {
  const p2002 = new Error('Unique constraint failed');
  p2002.code = 'P2002';
  p2002.meta = { target: ['email'] };

  const req = { originalUrl: '/api/v1/auth/register', method: 'POST', requestId: 'req-p2002' };
  const res = makeRes();
  errorHandler(p2002, req, res, () => {});

  assert.equal(res.state.status, 409);
  assert.equal(res.state.body.success, false);
  assert.ok(res.state.body.message.includes('Duplicate value entered for email'));
});

test('ERRORS: errorHandler middleware transforms Prisma P2025 record not found to 404', () => {
  const p2025 = new Error('Record to update not found');
  p2025.code = 'P2025';
  p2025.meta = { cause: 'Record to update not found.' };

  const req = { originalUrl: '/api/v1/services/missing', method: 'PATCH', requestId: 'req-p2025' };
  const res = makeRes();
  errorHandler(p2025, req, res, () => {});

  assert.equal(res.state.status, 404);
  assert.equal(res.state.body.success, false);
});

test('ERRORS: errorHandler middleware transforms Prisma P2003 foreign key & P2023 invalid ID to 400', () => {
  const p2003 = new Error('Foreign key constraint failed');
  p2003.code = 'P2003';
  p2003.meta = { field_name: 'service_id' };

  const req = { originalUrl: '/api/v1/bookings', method: 'POST', requestId: 'req-p2003' };
  const res1 = makeRes();
  errorHandler(p2003, req, res1, () => {});
  assert.equal(res1.state.status, 400);
  assert.ok(res1.state.body.message.includes('service_id'));

  const p2023 = new Error('Inconsistent column data');
  p2023.code = 'P2023';
  const res2 = makeRes();
  errorHandler(p2023, req, res2, () => {});
  assert.equal(res2.state.status, 400);
  assert.ok(res2.state.body.message.includes('Invalid resource identifier'));
});

test('ERRORS: errorHandler transforms PrismaClientValidationError and legacy duplicate key 11000', () => {
  const valErr = new Error('Invalid field type');
  valErr.name = 'PrismaClientValidationError';

  const req = { originalUrl: '/api/v1/services', method: 'POST', requestId: 'req-val' };
  const res1 = makeRes();
  errorHandler(valErr, req, res1, () => {});
  assert.equal(res1.state.status, 400);

  const dupErr = new Error('duplicate key');
  dupErr.code = 11000;
  dupErr.keyValue = { email: 'dup@test.com' };
  const res2 = makeRes();
  errorHandler(dupErr, req, res2, () => {});
  assert.equal(res2.state.status, 409);
  assert.ok(res2.state.body.message.includes('Duplicate value entered for email'));
});
