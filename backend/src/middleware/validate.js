// validate({ params, query, body }) -> Express middleware.
// Each part is checked against its Zod schema. Clean, converted values are stored in
// req.validated.{params,query,body}; controllers read only from there.
// (Express 5 makes req.query read-only, so we don't overwrite req.query.)
const AppError = require('../utils/AppError');

function validate(schemas) {
  return function validateRequest(req, res, next) {
    req.validated = req.validated || {};
    const details = [];

    for (const location of ['params', 'query', 'body']) {
      const schema = schemas[location];
      if (!schema) continue;

      const result = schema.safeParse(req[location] ?? {});
      if (result.success) {
        req.validated[location] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({
            location,
            field: issue.path.join('.') || location,
            message: issue.message,
          });
        }
      }
    }

    if (details.length > 0) {
      return next(AppError.badRequest('The request contains invalid data.', details));
    }
    return next();
  };
}

module.exports = validate;
