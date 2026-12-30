import { okEnvelope } from '@axiom/contracts';

export function createCategoryController(categoryService) {
  return {
    list: async (req, res) => {
      const data = await categoryService.listCategories({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 100,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    create: async (req, res) => {
      const data = await categoryService.createCategory({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    update: async (req, res) => {
      const data = await categoryService.updateCategory({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        categoryId: req.validatedParams.categoryId,
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}
