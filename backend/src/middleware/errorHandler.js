// Centralised error handling (like @ControllerAdvice in Spring).
// Every error thrown or rejected anywhere in a route ends up here and becomes the
// standard JSON shape: { "error": { "code", "message", "details"? } }.
const env = require('../config/env');
const AppError = require('../utils/AppError');

function notFoundApi(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No API route for ${req.method} ${req.originalUrl}.`));
}

// Translate known low-level errors into client errors.
function toAppError(err) {
  if (err instanceof AppError) return err;

  // Thrown by express.json()
  if (err.type === 'entity.parse.failed') {
    return new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
  if (err.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }

  // PostgreSQL constraint errors that a service did not already translate.
  // These are a safety net: validation should normally catch them first.
  if (err.code === '23505') return AppError.conflict('CONFLICT', 'This record already exists.');
  if (err.code === '23503') return AppError.conflict('CONFLICT', 'This record is linked to other data.');
  if (err.code === '23514' || err.code === '22P02' || err.code === '22003' || err.code === '22008') {
    return AppError.badRequest('The request contains invalid data.');
  }
  return null;
}

// Express recognises an error handler by its 4 parameters — keep `next` even if unused.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const appError = toAppError(err);

  if (!appError) {
    // Unexpected: log full details on the server, reveal nothing internal to the client.
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
    const body = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again later.' } };
    if (!env.isProduction && !env.isTest) body.error.debug = err.message;
    return res.status(500).json(body);
  }

  const body = { error: { code: appError.code, message: appError.message } };
  if (appError.details) body.error.details = appError.details;
  return res.status(appError.status).json(body);
}

module.exports = { errorHandler, notFoundApi };
