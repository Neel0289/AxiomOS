import { randomUUID } from 'node:crypto';
import { ConflictError, ErrorCodes, NotFoundError, UnauthorizedError } from '@axiom/contracts';
import { withTransaction } from '@axiom/database';
import { JobNames, QueueNames } from '@axiom/messaging';
import {
  hashPassword,
  passwordFingerprint,
  safeEqual,
  sha256Hex,
  signAccessToken,
  signActionToken,
  signRefreshToken,
  verifyActionToken,
  verifyPassword,
  verifyRefreshToken,
} from '@axiom/security';
import { toMembershipSummaryDto, toUserDto } from './auth.dto.js';

/**
 * Identity Auth Service implementing AX-001 through AX-010.
 */
export function createAuthService({ pool, authRepo, config, metrics, emailAdapter, jobProducer }) {
  const hashOpts = {
    memoryCost: config.ARGON2_MEMORY_COST,
    timeCost: config.ARGON2_TIME_COST,
    parallelism: config.ARGON2_PARALLELISM,
  };

  async function issueSessionTokens({ user, sessionId, client }) {
    const jti = randomUUID();
    const expiresAt = new Date(Date.now() + config.JWT_REFRESH_TTL_SECONDS * 1000);
    const refreshToken = await signRefreshToken({
      sub: user.id,
      sid: sessionId,
      jti,
      secret: config.JWT_REFRESH_SECRET,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSeconds: config.JWT_REFRESH_TTL_SECONDS,
    });
    const refreshHash = sha256Hex(refreshToken);

    if (client) {
      await authRepo.createSession(
        { id: sessionId, userId: user.id, refreshTokenHash: refreshHash, expiresAt },
        client,
      );
    }

    const accessToken = await signAccessToken({
      sub: user.id,
      email: user.email,
      sid: sessionId,
      secret: config.JWT_ACCESS_SECRET,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSeconds: config.JWT_ACCESS_TTL_SECONDS,
    });

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: config.JWT_ACCESS_TTL_SECONDS,
      session_id: sessionId,
    };
  }

  return {
    /** AX-001: Register platform user */
    async register({ email, password }) {
      const normalizedEmail = email.trim().toLowerCase();
      const existing = await authRepo.findUserByEmail(normalizedEmail);
      if (existing) {
        metrics?.authEventsTotal?.inc({ event: 'register', outcome: 'conflict' });
        throw new ConflictError('An account with this email already exists');
      }

      const passwordHash = await hashPassword(password, hashOpts);
      const sessionId = randomUUID();

      const { user, tokens } = await withTransaction(pool, async (client) => {
        const createdUser = await authRepo.createUser(
          { email: normalizedEmail, passwordHash },
          client,
        );
        const sessionTokens = await issueSessionTokens({
          user: createdUser,
          sessionId,
          client,
        });
        return { user: createdUser, tokens: sessionTokens };
      });

      metrics?.authEventsTotal?.inc({ event: 'register', outcome: 'success' });
      return { user: toUserDto(user), tokens };
    },

    /** AX-002: Authenticate user */
    async login({ email, password }) {
      const normalizedEmail = email.trim().toLowerCase();
      const user = await authRepo.findUserByEmail(normalizedEmail);
      const valid = user?.password_hash
        ? await verifyPassword(user.password_hash, password)
        : false;

      if (!user || !valid) {
        metrics?.authEventsTotal?.inc({ event: 'login', outcome: 'failure' });
        throw new UnauthorizedError('Invalid email or password', ErrorCodes.INVALID_CREDENTIALS);
      }

      if (user.status !== 'active') {
        metrics?.authEventsTotal?.inc({ event: 'login', outcome: 'disabled' });
        throw new UnauthorizedError('Account is not active', ErrorCodes.ACCOUNT_DISABLED);
      }

      const sessionId = randomUUID();
      const tokens = await withTransaction(pool, async (client) =>
        issueSessionTokens({ user, sessionId, client }),
      );

      metrics?.authEventsTotal?.inc({ event: 'login', outcome: 'success' });
      return { user: toUserDto(user), tokens };
    },

    /** AX-003: Rotate refresh token with reuse detection */
    async refresh({ refresh_token: rawRefreshToken }) {
      let payload;
      try {
        payload = await verifyRefreshToken(rawRefreshToken, {
          secret: config.JWT_REFRESH_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
        });
      } catch {
        metrics?.authEventsTotal?.inc({ event: 'refresh', outcome: 'invalid_jwt' });
        throw new UnauthorizedError('Invalid or expired refresh token', ErrorCodes.TOKEN_INVALID);
      }

      const presentedHash = sha256Hex(rawRefreshToken);

      const result = await withTransaction(pool, async (client) => {
        const session = await authRepo.findSessionForUpdate(payload.sid, client);
        if (!session || session.user_id !== payload.sub) {
          throw new UnauthorizedError('Session not found', ErrorCodes.TOKEN_INVALID);
        }

        if (session.revoked_at !== null || new Date(session.expires_at).getTime() <= Date.now()) {
          throw new UnauthorizedError(
            'Session has expired or been revoked',
            ErrorCodes.TOKEN_EXPIRED,
          );
        }

        // Reuse detection: valid JWT signature for this session, but hash doesn't match latest stored hash!
        if (!safeEqual(session.refresh_token_hash, presentedHash)) {
          await authRepo.revokeAllUserSessions(session.user_id, client);
          metrics?.authEventsTotal?.inc({ event: 'refresh', outcome: 'reuse_detected' });
          return { reused: true };
        }

        const user = await authRepo.findUserById(session.user_id, client);
        if (!user || user.status !== 'active') {
          throw new UnauthorizedError('Account is not active', ErrorCodes.ACCOUNT_DISABLED);
        }

        const newJti = randomUUID();
        const newExpiresAt = new Date(Date.now() + config.JWT_REFRESH_TTL_SECONDS * 1000);
        const newRefreshToken = await signRefreshToken({
          sub: user.id,
          sid: session.id,
          jti: newJti,
          secret: config.JWT_REFRESH_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
          ttlSeconds: config.JWT_REFRESH_TTL_SECONDS,
        });
        const newHash = sha256Hex(newRefreshToken);
        await authRepo.rotateSessionHash({ sessionId: session.id, newHash, newExpiresAt }, client);

        const accessToken = await signAccessToken({
          sub: user.id,
          email: user.email,
          sid: session.id,
          secret: config.JWT_ACCESS_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
          ttlSeconds: config.JWT_ACCESS_TTL_SECONDS,
        });

        return {
          reused: false,
          tokens: {
            access_token: accessToken,
            refresh_token: newRefreshToken,
            token_type: 'Bearer',
            expires_in: config.JWT_ACCESS_TTL_SECONDS,
            session_id: session.id,
          },
        };
      });

      if (result.reused) {
        throw new UnauthorizedError(
          'Refresh token reuse detected; all sessions have been revoked',
          ErrorCodes.TOKEN_REUSED,
        );
      }

      metrics?.authEventsTotal?.inc({ event: 'refresh', outcome: 'success' });
      return { tokens: result.tokens };
    },

    /** AX-004: Revoke current session */
    async logout({ auth, refresh_token: rawRefreshToken }) {
      let targetSessionId = auth.sessionId;
      if (!targetSessionId && rawRefreshToken) {
        try {
          const payload = await verifyRefreshToken(rawRefreshToken, {
            secret: config.JWT_REFRESH_SECRET,
            issuer: config.JWT_ISSUER,
            audience: config.JWT_AUDIENCE,
          });
          if (payload.sub === auth.userId) targetSessionId = payload.sid;
        } catch {
          // Safe logout still completes idempotently when no valid session ID
        }
      }
      if (targetSessionId) {
        await authRepo.revokeSessionById(targetSessionId, auth.userId);
      }
      metrics?.authEventsTotal?.inc({ event: 'logout', outcome: 'success' });
      return { revoked: true };
    },

    /** AX-005: Revoke all sessions for current user */
    async logoutAll({ auth }) {
      const revokedCount = await authRepo.revokeAllUserSessions(auth.userId);
      metrics?.authEventsTotal?.inc({ event: 'logout_all', outcome: 'success' });
      return { revoked_sessions: revokedCount };
    },

    /** AX-006: Read current user profile + memberships */
    async getMe({ auth }) {
      const user = await authRepo.findUserById(auth.userId);
      if (!user) {
        throw new NotFoundError('User not found');
      }
      const memberships = await authRepo.listUserMemberships(auth.userId);
      return {
        user: toUserDto(user),
        memberships: memberships.map(toMembershipSummaryDto),
      };
    },

    /** AX-007: Request email verification (signed purpose-bound action token — DEC-003) */
    async requestEmailVerification({ auth, requestId }) {
      const user = await authRepo.findUserById(auth.userId);
      if (!user) {
        throw new NotFoundError('User not found');
      }
      if (user.email_verified_at) {
        return { already_verified: true, accepted: true };
      }

      const token = await signActionToken({
        sub: user.id,
        email: user.email,
        purpose: 'email_verify',
        secret: config.JWT_ACTION_SECRET,
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
        ttlSeconds: config.JWT_EMAIL_VERIFY_TTL_SECONDS,
      });

      if (config.FEATURE_EMAIL_DISPATCH && emailAdapter) {
        await emailAdapter.send({
          to: user.email,
          subject: 'Verify your Axiom OS email address',
          type: 'email_verification',
          payload: { token, expires_in_seconds: config.JWT_EMAIL_VERIFY_TTL_SECONDS },
        });
      }
      if (jobProducer) {
        await jobProducer.enqueue(QueueNames.IDENTITY, JobNames.SEND_EMAIL_VERIFICATION, {
          userId: user.id,
          email: user.email,
          correlationId: requestId,
        });
      }

      return {
        accepted: true,
        already_verified: false,
        expires_in_seconds: config.JWT_EMAIL_VERIFY_TTL_SECONDS,
      };
    },

    /** AX-008: Confirm email verification */
    async confirmEmailVerification({ token }) {
      let payload;
      try {
        payload = await verifyActionToken(token, {
          secret: config.JWT_ACTION_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
          purpose: 'email_verify',
        });
      } catch {
        throw new UnauthorizedError(
          'Invalid or expired verification token',
          ErrorCodes.TOKEN_INVALID,
        );
      }

      const updated = await authRepo.markEmailVerified(payload.sub);
      if (!updated) {
        const user = await authRepo.findUserById(payload.sub);
        if (!user) {
          throw new NotFoundError('User not found');
        }
        return { user: toUserDto(user), verified: true, already_verified: true };
      }

      return { user: toUserDto(updated), verified: true, already_verified: false };
    },

    /** AX-009: Request password reset (generic response prevents account enumeration) */
    async requestPasswordReset({ email, requestId }) {
      const normalizedEmail = email.trim().toLowerCase();
      const user = await authRepo.findUserByEmail(normalizedEmail);

      if (user && user.status === 'active') {
        const token = await signActionToken({
          sub: user.id,
          email: user.email,
          purpose: 'password_reset',
          fingerprint: passwordFingerprint(user.password_hash),
          secret: config.JWT_ACTION_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
          ttlSeconds: config.JWT_PASSWORD_RESET_TTL_SECONDS,
        });

        if (config.FEATURE_EMAIL_DISPATCH && emailAdapter) {
          await emailAdapter.send({
            to: user.email,
            subject: 'Reset your Axiom OS password',
            type: 'password_reset',
            payload: { token, expires_in_seconds: config.JWT_PASSWORD_RESET_TTL_SECONDS },
          });
        }
        if (jobProducer) {
          await jobProducer.enqueue(QueueNames.IDENTITY, JobNames.SEND_PASSWORD_RESET, {
            userId: user.id,
            email: user.email,
            correlationId: requestId,
          });
        }
      }

      return {
        accepted: true,
        message: 'If an eligible account exists, password reset instructions have been queued',
      };
    },

    /** AX-010: Confirm password reset (atomic password update + full session revocation) */
    async confirmPasswordReset({ token, new_password: newPassword }) {
      let payload;
      try {
        payload = await verifyActionToken(token, {
          secret: config.JWT_ACTION_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
          purpose: 'password_reset',
        });
      } catch {
        throw new UnauthorizedError('Invalid or expired reset token', ErrorCodes.TOKEN_INVALID);
      }

      const newHash = await hashPassword(newPassword, hashOpts);

      const revokedSessions = await withTransaction(pool, async (client) => {
        const user = await authRepo.findUserById(payload.sub, client);
        if (!user) {
          throw new UnauthorizedError('Invalid or expired reset token', ErrorCodes.TOKEN_INVALID);
        }
        const currentFp = passwordFingerprint(user.password_hash);
        if (!payload.fp || !safeEqual(currentFp, String(payload.fp))) {
          throw new UnauthorizedError(
            'Reset token has already been used or invalidated',
            ErrorCodes.TOKEN_INVALID,
          );
        }
        await authRepo.updatePasswordHash(user.id, newHash, client);
        return authRepo.revokeAllUserSessions(user.id, client);
      });

      metrics?.authEventsTotal?.inc({ event: 'password_reset', outcome: 'success' });
      return { reset: true, revoked_sessions: revokedSessions };
    },
  };
}
