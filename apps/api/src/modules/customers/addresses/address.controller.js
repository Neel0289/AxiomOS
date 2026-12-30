import { okEnvelope } from '@axiom/contracts';

export function createCustomerAddressController(customerAddressService) {
  return {
    list: async (req, res) => {
      const data = await customerAddressService.listAddresses({
        tenant: req.tenant,
        customerId: req.validatedParams.customerId,
        limit: req.validatedQuery?.limit ?? 25,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await customerAddressService.createAddress({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        customerId: req.validatedParams.customerId,
        body: req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await customerAddressService.updateAddress({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        customerId: req.validatedParams.customerId,
        addressId: req.validatedParams.addressId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    remove: async (req, res) => {
      await customerAddressService.deleteAddress({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        customerId: req.validatedParams.customerId,
        addressId: req.validatedParams.addressId,
      });
      res.status(204).send();
    },
  };
}
