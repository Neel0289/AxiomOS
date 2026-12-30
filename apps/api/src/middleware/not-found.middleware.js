import { ErrorCodes, errorEnvelope } from '@axiom/contracts';

export function notFoundMiddleware(req, res) {
  res
    .status(404)
    .json(
      errorEnvelope(
        { code: ErrorCodes.NOT_FOUND, message: `Route not found: ${req.method} ${req.path}` },
        req.requestId,
      ),
    );
}
