import { ApiError } from '../utils/ApiError.js';

function formatIssues(location, error) {
  const details = [];
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        details.push({ path: [location, ...issue.path, key].join('.'), message: 'Unknown field', code: issue.code });
      }
    } else {
      details.push({ path: [location, ...issue.path].join('.'), message: issue.message, code: issue.code });
    }
  }
  return details;
}

export { formatIssues };

/**
 * Validate request parts with Zod schemas: validate({ params, query, body }).
 * Parsed (coerced, trimmed, defaulted) values are placed on `req.valid.{params,query,body}`;
 * controllers read from there and never touch raw input.
 */
export const validate = (schemas) => (req, _res, next) => {
  const details = [];
  req.valid = req.valid ?? {};

  for (const location of ['params', 'query', 'body']) {
    const schema = schemas[location];
    if (!schema) continue;
    const input = location === 'body' ? (req.body ?? {}) : req[location];
    const result = schema.safeParse(input);
    if (result.success) req.valid[location] = result.data;
    else details.push(...formatIssues(location, result.error));
  }

  if (details.length) return next(ApiError.validation(details));
  return next();
};
