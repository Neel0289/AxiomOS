import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const apiKeyParamsSchema = z
  .object({
    tenantId: uuidSchema,
    keyId: uuidSchema,
  })
  .strict();

/**
 * Strictly accepts ONLY `scopes` — never client-supplied `key_hash` (DEC-009).
 */
export const createApiKeySchema = z
  .object({
    scopes: z
      .array(z.string().trim().min(2).max(120))
      .min(1, 'At least one scope is required')
      .max(100),
  })
  .strict();
