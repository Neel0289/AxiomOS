import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const createInvitationSchema = z
  .object({
    email: z.string().trim().email('Must be a valid email address').max(254),
    role_id: uuidSchema.nullable().optional(),
    expires_in_hours: z.coerce.number().int().min(1).max(720).default(168),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().min(16, 'Invitation token is required').max(256),
  })
  .strict();
