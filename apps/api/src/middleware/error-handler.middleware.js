import { AppError, ErrorCodes, errorEnvelope } from '@axiom/contracts';

/**
 * Centralized Express error handler. Maps domain, Zod, JSON parse, and PostgreSQL errors
 * into sanitized JSON envelopes without exposing SQL text, stack traces, or secrets.
 */
export function errorHandlerMiddleware(err, req, res, _next) {
  const requestId = req.requestId || 'unknown';

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      req.log?.error?.({ err: err.message, code: err.code }, 'Unhandled application error');
    }
    return res.status(err.statusCode).json(
      errorEnvelope(
        {
          code: err.code,
          message: err.expose ? err.message : 'Internal server error',
          details: err.expose ? err.details : undefined,
        },
        requestId,
      ),
    );
  }

  if (err?.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json(
        errorEnvelope({ code: ErrorCodes.BAD_REQUEST, message: 'Malformed JSON body' }, requestId),
      );
  }

  if (err?.type === 'entity.too.large') {
    return res
      .status(413)
      .json(
        errorEnvelope(
          { code: ErrorCodes.BAD_REQUEST, message: 'Request payload too large' },
          requestId,
        ),
      );
  }

  // PostgreSQL error code mapping (sanitized)
  if (typeof err?.code === 'string') {
    if (err.code === '23505') {
      return res
        .status(409)
        .json(
          errorEnvelope(
            { code: ErrorCodes.CONFLICT, message: 'Resource already exists' },
            requestId,
          ),
        );
    }
    if (err.code === '23503') {
      return res.status(422).json(
        errorEnvelope(
          {
            code: ErrorCodes.UNPROCESSABLE_ENTITY,
            message: 'Referenced resource does not exist',
          },
          requestId,
        ),
      );
    }
    if (err.code === '22P02' || err.code === '23514') {
      return res
        .status(400)
        .json(
          errorEnvelope(
            { code: ErrorCodes.VALIDATION_ERROR, message: 'Invalid field format or value' },
            requestId,
          ),
        );
    }
    if (err.code === '57014' || err.code === 'ECONNREFUSED' || err.code === '53300') {
      req.log?.error?.({ pg_code: err.code }, 'Database temporarily unavailable');
      return res
        .status(503)
        .json(
          errorEnvelope(
            { code: ErrorCodes.SERVICE_UNAVAILABLE, message: 'Database temporarily unavailable' },
            requestId,
          ),
        );
    }
  }

  req.log?.error?.(
    { err_name: err?.name, err_message: err?.message },
    'Unexpected unhandled request error',
  );
  return res
    .status(500)
    .json(
      errorEnvelope(
        { code: ErrorCodes.INTERNAL_ERROR, message: 'Internal server error' },
        requestId,
      ),
    );
}
