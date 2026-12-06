const logger = require('../utils/logger');
const { config } = require('../config/env');
const { AppError } = require('../shared/errors/AppError');

const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    requestId: req.requestId || req.id
  });
};

const errorHandler = (err, req, res, next) => {
  let error = err;
  const requestId = req.requestId || req.id;

  // Handle Prisma unique constraint violation (P2002) & legacy DB codes
  if (err.code === 'P2002' || err.code === 11000 || err.code === '23505') {
    let fieldName = 'field';
    if (Array.isArray(err.meta?.target) && err.meta.target.length > 0) {
      fieldName = err.meta.target.join(', ');
    } else if (typeof err.meta?.target === 'string' && err.meta.target) {
      fieldName = err.meta.target;
    } else if (err.keyValue && Object.keys(err.keyValue).length > 0) {
      fieldName = Object.keys(err.keyValue).join(', ');
    }
    const message = `Duplicate value entered for ${fieldName}. Please choose another value.`;
    error = new AppError(message, 409);
  }

  // Handle Prisma record not found (P2025)
  if (err.code === 'P2025') {
    const message = err.meta?.cause || 'Requested resource not found';
    error = new AppError(message, 404);
  }

  // Handle Prisma foreign key constraint failure (P2003)
  if (err.code === 'P2003') {
    const field = err.meta?.field_name ? `: ${err.meta.field_name}` : '';
    error = new AppError(`Invalid related resource reference${field}`, 400);
  }

  // Handle invalid identifier / cast errors (Prisma P2023, PostgreSQL 22P02, CastError)
  if (err.name === 'CastError' || err.code === '22P02' || err.code === 'P2023') {
    const message = `Invalid resource identifier${err.value ? `: ${err.value}` : ''}`;
    error = new AppError(message, 400);
  }

  // Handle Prisma client validation errors
  if (err.name === 'PrismaClientValidationError') {
    error = new AppError('Database query validation failed', 400);
  }

  // Handle generic schema validation error
  if (err.name === 'ValidationError' && !err.isOperational) {
    const errors = Object.values(err.errors || {}).map(val => ({
      field: val.path,
      message: val.message
    }));
    error = new AppError('Database validation failed', 400, errors);
  }

  // Handle Zod validation error
  if (err.name === 'ZodError' || Array.isArray(err.issues)) {
    const errors = (err.issues || []).map(issue => ({
      field: issue.path.join('.'),
      message: issue.message
    }));
    error = new AppError('Validation failed', 400, errors);
  }

  // Handle JWT invalid signature error
  if (err.name === 'JsonWebTokenError') {
    error = new AppError('Invalid authentication token. Please log in again.', 401);
  }

  // Handle JWT expired token error
  if (err.name === 'TokenExpiredError') {
    error = new AppError('Authentication token has expired. Please log in again.', 401);
  }

  const statusCode = error.statusCode || 500;
  const isOperational = error.isOperational || false;

  // Log error with request context
  if (statusCode >= 500) {
    logger.error(
      {
        err: error.message,
        stack: error.stack,
        requestId,
        path: req.originalUrl,
        method: req.method
      },
      'Unhandled internal server error'
    );
  } else {
    logger.warn(
      {
        err: error.message,
        statusCode,
        requestId,
        path: req.originalUrl,
        method: req.method
      },
      'Operational request error'
    );
  }

  // Format response payload
  const response = {
    success: false,
    message: isOperational || !config.isProduction ? error.message : 'An unexpected internal server error occurred',
    requestId
  };

  if (error.errors) {
    response.errors = error.errors;
  }

  if (!config.isProduction && error.stack && statusCode >= 500) {
    response.stack = error.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = {
  notFound,
  errorHandler
};
