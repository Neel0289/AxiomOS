import { okEnvelope } from '@axiom/contracts';

export function createShipmentController(shipmentService) {
  return {
    create: async (req, res) => {
      const data = await shipmentService.createShipment({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        orderId: req.validatedParams.orderId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await shipmentService.updateShipment({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        shipmentId: req.validatedParams.shipmentId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listByOrder: async (req, res) => {
      const data = await shipmentService.listOrderShipments({
        tenant: req.tenant,
        orderId: req.validatedParams.orderId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}
