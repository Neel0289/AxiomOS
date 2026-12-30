import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  ForbiddenError,
  NotFoundError,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { buildTenantObjectKey } from '@axiom/storage';
import {
  toApprovalRequestDto,
  toFileUploadDto,
  toIntegrationConnectionDto,
  toRiskAlertDto,
  toWebhookSubscriptionDto,
} from './operations.dto.js';
import { assertSafeWebhookUrl } from './ssrf-guard.js';

/**
 * Operations & Platform Reliability Service (AX-132..AX-150).
 */
export function createOperationsService({ pool, operationsRepo, config, auditRecorder }) {
  const requireHttps = config?.NODE_ENV === 'production';

  return {
    // --- Approval Requests & Decisions (AX-132..AX-134) ---
    async createApprovalRequest({
      tenant,
      auth,
      requestId,
      action_type,
      resource_type,
      resource_id,
      reason,
      metadata,
    }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.createApprovalRequest(c, {
          actionType: action_type,
          resourceType: resource_type,
          resourceId: resource_id ?? null,
          requestedBy: auth.userId,
          reason,
          metadata,
        }),
      );
      auditRecorder?.record?.({
        action: 'approval_request.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'approval_request',
        resource_id: row.id,
        request_id: requestId,
      });
      return toApprovalRequestDto(row, []);
    },

    async listApprovalRequests({ tenant, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const rows = await operationsRepo.listApprovalRequests(c, limit);
        const decisions = await operationsRepo.listApprovalDecisions(
          c,
          rows.map((r) => r.id),
        );
        const byReq = new Map();
        for (const d of decisions) {
          if (!byReq.has(d.approval_request_id)) byReq.set(d.approval_request_id, []);
          byReq.get(d.approval_request_id).push(d);
        }
        return rows.map((r) => toApprovalRequestDto(r, byReq.get(r.id) || []));
      });
    },

    async decideApprovalRequest({ tenant, auth, requestId, approvalId, decision, note }) {
      const result = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const reqRow = await operationsRepo.findApprovalRequestByIdForUpdate(c, approvalId);
        if (!reqRow) throw new NotFoundError('Approval request not found');
        if (reqRow.status !== 'pending') {
          throw new ConflictError(
            `Approval request in status '${reqRow.status}' cannot be decided`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        // Segregation of duties: requester cannot self-approve
        if (decision === 'approved' && reqRow.requested_by === auth.userId) {
          throw new ForbiddenError(
            'Requesters cannot approve their own approval request',
            ErrorCodes.SELF_APPROVAL_FORBIDDEN,
          );
        }
        const decisionRow = await operationsRepo.createApprovalDecision(c, {
          approvalRequestId: approvalId,
          decidedBy: auth.userId,
          decision,
          note: note ?? null,
        });
        const updated = await operationsRepo.updateApprovalRequestStatus(c, approvalId, decision);
        return toApprovalRequestDto(updated, [decisionRow]);
      });
      auditRecorder?.record?.({
        action: `approval_request.${decision}`,
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'approval_request',
        resource_id: result.id,
        request_id: requestId,
      });
      return result;
    },

    // --- Audit Logs (AX-135, append-only read) ---
    async listAuditLogs({ tenant, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listAuditLogs(c, limit),
      );
    },

    // --- Notifications & Preferences (AX-136..AX-138) ---
    async listNotifications({ tenant, auth, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listNotifications(c, auth.userId, limit),
      );
    },
    async getNotificationPreferences({ tenant, auth }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listNotificationPreferences(c, auth.userId),
      );
    },
    async updateNotificationPreference({ tenant, auth, channel, event_type, enabled }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.upsertNotificationPreference(c, {
          userId: auth.userId,
          channel,
          eventType: event_type,
          enabled,
        }),
      );
    },

    // --- Webhook Subscriptions & Deliveries (AX-139..AX-142, SSRF-guarded) ---
    async createWebhookSubscription({ tenant, auth, requestId, url, events }) {
      const safeUrl = assertSafeWebhookUrl(url, { requireHttps });
      const plainSecret = `whsec_${randomBytes(24).toString('base64url')}`;
      const secretHash = createHash('sha256').update(plainSecret).digest('hex');
      const secretHint = `...${plainSecret.slice(-4)}`;

      const row = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.createWebhookSubscription(c, {
          url: safeUrl,
          events,
          secretHash,
          secretHint,
        }),
      );
      auditRecorder?.record?.({
        action: 'webhook_subscription.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'webhook_subscription',
        resource_id: row.id,
        request_id: requestId,
      });
      return toWebhookSubscriptionDto(row, plainSecret);
    },

    async listWebhookSubscriptions({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listWebhookSubscriptions(c, limit),
      );
      return rows.map((r) => toWebhookSubscriptionDto(r));
    },

    async updateWebhookSubscription({
      tenant,
      auth,
      requestId,
      subscriptionId,
      url,
      events,
      status,
    }) {
      const safeUrl = url !== undefined ? assertSafeWebhookUrl(url, { requireHttps }) : undefined;
      const row = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await operationsRepo.findWebhookSubscriptionById(c, subscriptionId);
        if (!existing) throw new NotFoundError('Webhook subscription not found');
        return operationsRepo.updateWebhookSubscription(c, subscriptionId, {
          url: safeUrl,
          events,
          status,
        });
      });
      auditRecorder?.record?.({
        action: 'webhook_subscription.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'webhook_subscription',
        resource_id: row.id,
        request_id: requestId,
      });
      return toWebhookSubscriptionDto(row);
    },

    async listWebhookDeliveries({ tenant, subscriptionId, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await operationsRepo.findWebhookSubscriptionById(c, subscriptionId);
        if (!existing) throw new NotFoundError('Webhook subscription not found');
        return operationsRepo.listWebhookDeliveries(c, subscriptionId, limit);
      });
    },

    // --- File Uploads (AX-143..AX-145, tenant-isolated storage keys) ---
    async presignFileUpload({ tenant, auth, category, filename, mime_type, size_bytes }) {
      const uniqueName = `${randomUUID()}-${filename}`;
      let storageKey;
      try {
        storageKey = buildTenantObjectKey(tenant.id, category, uniqueName);
      } catch (err) {
        throw new BusinessRuleError(
          err instanceof Error ? err.message : 'Invalid upload filename',
          ErrorCodes.INVALID_UPLOAD,
        );
      }
      const row = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.createFileUpload(c, {
          category,
          filename,
          storageKey,
          mimeType: mime_type,
          expectedSizeBytes: size_bytes,
          uploadedBy: auth.userId,
        }),
      );
      return toFileUploadDto(row, {
        driver: config?.STORAGE_DRIVER || 'local',
        method: 'PUT',
        expires_in_seconds: 900,
        object_key: storageKey,
      });
    },

    async completeFileUpload({ tenant, auth, requestId, fileId, actual_size_bytes, sha256 }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await operationsRepo.findFileUploadByIdForUpdate(c, fileId);
        if (!existing) throw new NotFoundError('File upload not found');
        if (existing.status !== 'pending') {
          throw new ConflictError(
            `File upload in status '${existing.status}' cannot be completed`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const finalSize = actual_size_bytes ?? Number(existing.expected_size_bytes);
        if (finalSize > Number(existing.expected_size_bytes)) {
          throw new BusinessRuleError(
            'Uploaded object exceeds declared size limit',
            ErrorCodes.INVALID_UPLOAD,
          );
        }
        return operationsRepo.completeFileUpload(c, fileId, {
          actualSizeBytes: finalSize,
          sha256: sha256 ?? null,
        });
      });
      auditRecorder?.record?.({
        action: 'file_upload.completed',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'file_upload',
        resource_id: row.id,
        request_id: requestId,
      });
      return toFileUploadDto(row);
    },

    async getFileUpload({ tenant, fileId }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.findFileUploadById(c, fileId),
      );
      if (!row) throw new NotFoundError('File upload not found');
      return toFileUploadDto(row);
    },

    // --- Integration Connections (AX-146..AX-148) ---
    async createIntegrationConnection({
      tenant,
      auth,
      requestId,
      provider,
      display_name,
      config: connConfig,
      secret_ref,
    }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.createIntegrationConnection(c, {
          provider,
          displayName: display_name,
          config: connConfig,
          secretRef: secret_ref ?? null,
        }),
      );
      auditRecorder?.record?.({
        action: 'integration_connection.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'integration_connection',
        resource_id: row.id,
        request_id: requestId,
      });
      return toIntegrationConnectionDto(row);
    },

    async listIntegrationConnections({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listIntegrationConnections(c, limit),
      );
      return rows.map((r) => toIntegrationConnectionDto(r));
    },

    async disconnectIntegrationConnection({ tenant, auth, requestId, connectionId }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await operationsRepo.findIntegrationConnectionByIdForUpdate(
          c,
          connectionId,
        );
        if (!existing) throw new NotFoundError('Integration connection not found');
        if (existing.status === 'disconnected') {
          throw new ConflictError(
            'Integration connection is already disconnected',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        return operationsRepo.disconnectIntegrationConnection(c, connectionId);
      });
      auditRecorder?.record?.({
        action: 'integration_connection.disconnected',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'integration_connection',
        resource_id: row.id,
        request_id: requestId,
      });
      return toIntegrationConnectionDto(row);
    },

    // --- Risk Alerts (AX-149..AX-150) ---
    async listRiskAlerts({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        operationsRepo.listRiskAlerts(c, limit),
      );
      return rows.map((r) => toRiskAlertDto(r));
    },

    async resolveRiskAlert({ tenant, auth, requestId, alertId, status, resolution_note }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const existing = await operationsRepo.findRiskAlertByIdForUpdate(c, alertId);
        if (!existing) throw new NotFoundError('Risk alert not found');
        if (existing.status === 'resolved' || existing.status === 'dismissed') {
          throw new ConflictError(
            `Risk alert is already closed (${existing.status})`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        return operationsRepo.resolveRiskAlert(c, alertId, {
          status,
          resolutionNote: resolution_note ?? null,
          resolvedBy: auth.userId,
        });
      });
      auditRecorder?.record?.({
        action: 'risk_alert.resolved',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        tenant_schema: tenant.schema_name,
        resource_type: 'risk_alert',
        resource_id: row.id,
        request_id: requestId,
      });
      return toRiskAlertDto(row);
    },
  };
}
