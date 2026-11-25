// An error we expect and want to show to the client in a controlled way.
// Anything that is NOT an AppError is treated as an unexpected 500 by errorHandler.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details, code = 'VALIDATION_ERROR') {
    return new AppError(400, code, message, details);
  }

  static unauthorized(message = 'You must be logged in.', code = 'UNAUTHENTICATED') {
    return new AppError(401, code, message);
  }

  static notFound(resource = 'Resource') {
    return new AppError(404, 'NOT_FOUND', `${resource} not found.`);
  }

  static conflict(code, message) {
    return new AppError(409, code, message);
  }
}

module.exports = AppError;
