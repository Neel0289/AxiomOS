import { BusinessRuleError, ErrorCodes, ForbiddenError, UnauthorizedError } from '@axiom/contracts';
import { withTransaction } from '@axiom/database';
import { JobNames, QueueNames } from '@axiom/messaging';
import { generateOpaqueToken, sha256Hex } from '@axiom/security';

/**
 * Invitation Service (AX-017, AX-018).
 * One-time invitation token is stored ONLY as SHA-256 hash and deleted atomically on acceptance (DEC-006).
 */
export function createInvitationService({
  pool,
  invitationRepo,
  config,
  emailAdapter,
  jobProducer,
}) {
  return {
    /** AX-017: Invite business member */
    async createInvitation({
      tenant,
      auth,
      email,
      role_id: roleId,
      expires_in_hours: expiresInHours,
      requestId,
    }) {
      const normalizedEmail = email.trim().toLowerCase();

      if (roleId) {
        const role = await invitationRepo.findAssignableRole(roleId, tenant.id);
        if (!role) {
          throw new BusinessRuleError('Specified role is not valid for this tenant');
        }
      }

      const rawToken = generateOpaqueToken(32);
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000);

      const invitation = await invitationRepo.createInvitation({
        tenantId: tenant.id,
        invitedBy: auth.userId,
        roleId: roleId ?? null,
        email: normalizedEmail,
        tokenHash,
        expiresAt,
      });

      if (config.FEATURE_EMAIL_DISPATCH && emailAdapter) {
        await emailAdapter.send({
          to: normalizedEmail,
          subject: `Invitation to join ${tenant.business_name} on Axiom OS`,
          type: 'tenant_invitation',
          payload: { tenant_id: tenant.id, token: rawToken, expires_at: expiresAt.toISOString() },
        });
      }
      if (jobProducer) {
        await jobProducer.enqueue(QueueNames.IDENTITY, JobNames.SEND_INVITATION_EMAIL, {
          tenantId: tenant.id,
          invitationId: invitation.id,
          email: normalizedEmail,
          correlationId: requestId,
        });
      }

      return {
        id: invitation.id,
        tenant_id: invitation.tenant_id,
        email: invitation.email,
        role_id: invitation.role_id ?? null,
        expires_at: invitation.expires_at,
      };
    },

    /** AX-018: Accept membership invitation (single-use, email-matched, atomic) */
    async acceptInvitation({ auth, token }) {
      const tokenHash = sha256Hex(token);

      return withTransaction(pool, async (client) => {
        const invitation = await invitationRepo.findByTokenHashForUpdate(tokenHash, client);
        if (!invitation) {
          throw new UnauthorizedError('Invalid invitation token', ErrorCodes.INVITATION_INVALID);
        }

        if (new Date(invitation.expires_at).getTime() <= Date.now()) {
          await invitationRepo.deleteInvitation(invitation.id, client);
          throw new UnauthorizedError('Invitation has expired', ErrorCodes.INVITATION_EXPIRED);
        }

        if (
          typeof auth.email === 'string' &&
          auth.email.trim().toLowerCase() !== String(invitation.email).trim().toLowerCase()
        ) {
          throw new ForbiddenError('Invitation email does not match authenticated account');
        }

        const membership = await invitationRepo.upsertMembership(
          {
            tenantId: invitation.tenant_id,
            userId: auth.userId,
            roleId: invitation.role_id,
          },
          client,
        );

        await invitationRepo.deleteInvitation(invitation.id, client);
        return { accepted: true, membership };
      });
    },
  };
}
