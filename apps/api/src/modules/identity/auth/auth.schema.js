import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must not exceed 128 characters')
  .refine((val) => /[a-z]/.test(val) && /[A-Z]/.test(val) && /[0-9]/.test(val), {
    message: 'Password must contain lowercase, uppercase, and numeric characters',
  });

export const registerSchema = z
  .object({
    email: z.string().trim().email('Must be a valid email address').max(254),
    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email('Must be a valid email address').max(254),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const refreshSchema = z
  .object({
    refresh_token: z.string().min(10, 'Valid refresh_token is required'),
  })
  .strict();

export const logoutSchema = z
  .object({
    refresh_token: z.string().min(10).optional(),
  })
  .strict();

export const emailVerificationConfirmSchema = z
  .object({
    token: z.string().min(10, 'Verification token is required'),
  })
  .strict();

export const passwordResetRequestSchema = z
  .object({
    email: z.string().trim().email('Must be a valid email address').max(254),
  })
  .strict();

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().min(10, 'Reset token is required'),
    new_password: passwordSchema,
  })
  .strict();
