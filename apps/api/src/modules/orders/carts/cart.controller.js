import { okEnvelope } from '@axiom/contracts';

export function createCartController(cartService) {
  return {
    create: async (req, res) => {
      const data = await cartService.createCart({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getById: async (req, res) => {
      const data = await cartService.getCart({
        tenant: req.tenant,
        cartId: req.validatedParams.cartId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    addItem: async (req, res) => {
      const data = await cartService.addItem({
        tenant: req.tenant,
        cartId: req.validatedParams.cartId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    updateItem: async (req, res) => {
      const data = await cartService.updateItem({
        tenant: req.tenant,
        cartId: req.validatedParams.cartId,
        itemId: req.validatedParams.itemId,
        ...req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    removeItem: async (req, res) => {
      await cartService.removeItem({
        tenant: req.tenant,
        cartId: req.validatedParams.cartId,
        itemId: req.validatedParams.itemId,
      });
      res.status(204).send();
    },
    checkout: async (req, res) => {
      const data = await cartService.checkoutCart({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        cartId: req.validatedParams.cartId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
  };
}
