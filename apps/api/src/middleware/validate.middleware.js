import { ValidationError } from '@axiom/contracts';

/**
 * Validate request body, params, and/or query against Zod schemas.
 * Rejects unknown fields when schemas use `.strict()`.
 * @param {{ body?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny }} schemas
 */
export function validateRequest(schemas) {
  return function validateMiddleware(req, _res, next) {
    const issues = [];

    if (schemas.params) {
      const res = schemas.params.safeParse(req.params);
      if (!res.success) {
        issues.push(
          ...res.error.issues.map((i) => ({
            location: 'params',
            path: i.path.join('.'),
            message: i.message,
          })),
        );
      } else {
        req.validatedParams = res.data;
      }
    }

    if (schemas.query) {
      const res = schemas.query.safeParse(req.query);
      if (!res.success) {
        issues.push(
          ...res.error.issues.map((i) => ({
            location: 'query',
            path: i.path.join('.'),
            message: i.message,
          })),
        );
      } else {
        req.validatedQuery = res.data;
      }
    }

    if (schemas.body) {
      const res = schemas.body.safeParse(req.body ?? {});
      if (!res.success) {
        issues.push(
          ...res.error.issues.map((i) => ({
            location: 'body',
            path: i.path.join('.'),
            message: i.message,
          })),
        );
      } else {
        req.validatedBody = res.data;
      }
    }

    if (issues.length > 0) {
      return next(new ValidationError('Invalid request payload or parameters', issues));
    }
    return next();
  };
}
