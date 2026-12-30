import { provisionTenantSchema } from '@axiom/database';
import { JobNames } from '@axiom/messaging';

/**
 * Process Phase 1 Identity background jobs (J01, J02, J03).
 * Never sends real external emails without configured production provider.
 */
export function createIdentityProcessor({ pool, logger }) {
  return async function processIdentityJob(job) {
    logger.info(
      { job_id: job.id, job_name: job.name, correlation_id: job.data?.correlationId },
      'Processing identity background job',
    );

    switch (job.name) {
      case 'identity.sessions.cleanup': {
        const res = await pool.query(
          `DELETE FROM platform.sessions
           WHERE (expires_at < now() - interval '7 days')
              OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')`,
        );
        return { deleted_sessions: res.rowCount || 0 };
      }
      case 'identity.tenant.provision': {
        if (!job.data?.schemaName) {
          throw new Error('Missing schemaName for tenant provisioning job');
        }
        return provisionTenantSchema(pool, job.data.schemaName, { logger });
      }
      case 'identity.email_verification.send':
      case 'identity.password_reset.send':
      case 'identity.invitation.send': {
        // Provider dispatch deferred until DEC-007 (email provider selection)
        logger.info(
          { job_name: job.name, email: job.data?.email },
          'Identity email job acknowledged (sandbox/no-op mode)',
        );
        return { delivered: true, mode: 'sandbox' };
      }
      default:
        logger.warn({ job_name: job.name }, 'Unhandled identity job name');
        return { skipped: true };
    }
  };
}

export { JobNames };
