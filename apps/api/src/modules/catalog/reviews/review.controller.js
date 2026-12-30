import { okEnvelope } from '@axiom/contracts';

export function createReviewController(reviewService) {
  return {
    list: async (req, res) => {
      const data = await reviewService.listReviews({
        tenant: req.tenant,
        productId: req.validatedParams.productId,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await reviewService.createReview({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        productId: req.validatedParams.productId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
  };
}
