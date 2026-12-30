import { z } from 'zod';
import { uuidSchema } from '@axiom/contracts';

export const ALLOWED_UPLOAD_MIME_TYPES = Object.freeze([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/csv',
  'application/json',
]);

export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB

export const approvalIdParamSchema = z.object({ approvalId: uuidSchema }).strict();
export const subscriptionIdParamSchema = z.object({ subscriptionId: uuidSchema }).strict();
export const fileIdParamSchema = z.object({ fileId: uuidSchema }).strict();
export const connectionIdParamSchema = z.object({ connectionId: uuidSchema }).strict();
export const alertIdParamSchema = z.object({ alertId: uuidSchema }).strict();

export const createApprovalRequestSchema = z
  .object({
    action_type: z.string().trim().min(2).max(100),
    resource_type: z.string().trim().min(2).max(100),
    resource_id: uuidSchema.nullable().optional(),
    reason: z.string().trim().min(3).max(500),
    metadata: z.record(z.unknown()).default({}),
  })
  .strict();

export const decideApprovalSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    note: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict();

export const updateNotificationPreferenceSchema = z
  .object({
    channel: z.enum(['email', 'sms', 'in_app', 'webhook']),
    event_type: z.string().trim().min(2).max(100),
    enabled: z.boolean(),
  })
  .strict();

export const createWebhookSubscriptionSchema = z
  .object({
    url: z.string().trim().url().max(2048),
    events: z.array(z.string().trim().min(2).max(100)).min(1).max(50),
  })
  .strict();

export const updateWebhookSubscriptionSchema = z
  .object({
    url: z.string().trim().url().max(2048).optional(),
    events: z.array(z.string().trim().min(2).max(100)).min(1).max(50).optional(),
    status: z.enum(['active', 'paused', 'disabled']).optional(),
  })
  .strict()
  .refine((v) => v.url !== undefined || v.events !== undefined || v.status !== undefined, {
    message: 'At least one field must be provided for update',
  });

export const presignFileUploadSchema = z
  .object({
    category: z.string().trim().min(2).max(64).default('documents'),
    filename: z.string().trim().min(1).max(200),
    mime_type: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
    size_bytes: z.coerce.number().int().min(1).max(MAX_UPLOAD_SIZE_BYTES),
  })
  .strict();

export const completeFileUploadSchema = z
  .object({
    actual_size_bytes: z.coerce.number().int().min(1).max(MAX_UPLOAD_SIZE_BYTES).optional(),
    sha256: z
      .string()
      .trim()
      .regex(/^[0-9a-f]{64}$/, 'sha256 must be a lowercase 64-char hex digest')
      .optional(),
  })
  .strict();

export const createIntegrationConnectionSchema = z
  .object({
    provider: z.string().trim().min(2).max(64),
    display_name: z.string().trim().min(2).max(120),
    config: z.record(z.unknown()).default({}),
    secret_ref: z.string().trim().min(1).max(256).nullable().optional(),
  })
  .strict();

export const resolveRiskAlertSchema = z
  .object({
    status: z.enum(['resolved', 'dismissed']).default('resolved'),
    resolution_note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
