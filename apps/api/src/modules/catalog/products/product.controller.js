import { okEnvelope } from '@axiom/contracts';

export function createProductController(productService) {
  return {
    list: async (req, res) => {
      const result = await productService.listProducts({
        tenant: req.tenant,
        ...req.validatedQuery,
      });
      res.status(200).json(okEnvelope(result.items, req.requestId, result.meta));
    },
    create: async (req, res) => {
      const data = await productService.createProduct({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await productService.getProduct({
        tenant: req.tenant,
        productId: req.validatedParams.productId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await productService.updateProduct({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        productId: req.validatedParams.productId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    createVariant: async (req, res) => {
      const data = await productService.createVariant({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        productId: req.validatedParams.productId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    updateVariant: async (req, res) => {
      const data = await productService.updateVariant({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        productId: req.validatedParams.productId,
        variantId: req.validatedParams.variantId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    schedulePrice: async (req, res) => {
      const data = await productService.scheduleVariantPrice({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        productId: req.validatedParams.productId,
        variantId: req.validatedParams.variantId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
  };
}
