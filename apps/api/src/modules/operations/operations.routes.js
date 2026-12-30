import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  alertIdParamSchema,
  approvalIdParamSchema,
  completeFileUploadSchema,
  connectionIdParamSchema,
  createApprovalRequestSchema,
  createIntegrationConnectionSchema,
  createWebhookSubscriptionSchema,
  decideApprovalSchema,
  fileIdParamSchema,
  presignFileUploadSchema,
  resolveRiskAlertSchema,
  subscriptionIdParamSchema,
  updateNotificationPreferenceSchema,
  updateWebhookSubscriptionSchema,
} from './operations.schema.js';

/**
 * Mounts Phase 9 Operations endpoints (AX-132 through AX-150) under `/api/v1`.
 * AX-151..AX-153 (health/live, health/ready, metrics) are mounted by `health.routes.js`.
 */
export function createOperationsRouter({ authenticate, resolveTenant, controller }) {
  const router = Router();
  const p = ProvisionalPermissions;

  // Approvals (AX-132..AX-134)
  router.post(
    '/approval-requests',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.APPROVALS_REQUEST),
    validateRequest({ body: createApprovalRequestSchema }),
    controller.createApprovalRequest,
  );
  router.get(
    '/approval-requests',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.APPROVALS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listApprovalRequests,
  );
  router.post(
    '/approval-requests/:approvalId/decisions',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.APPROVALS_DECIDE),
    validateRequest({ params: approvalIdParamSchema, body: decideApprovalSchema }),
    controller.decideApprovalRequest,
  );

  // Audit logs (AX-135, append-only)
  router.get(
    '/audit-logs',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.AUDIT_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listAuditLogs,
  );

  // Notifications & Preferences (AX-136..AX-138)
  router.get(
    '/notifications',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.NOTIFICATIONS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listNotifications,
  );
  router.patch(
    '/notification-preferences',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.NOTIFICATIONS_MANAGE),
    validateRequest({ body: updateNotificationPreferenceSchema }),
    controller.updateNotificationPreference,
  );
  router.get(
    '/notification-preferences',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.NOTIFICATIONS_READ),
    controller.getNotificationPreferences,
  );

  // Webhooks (AX-139..AX-142)
  router.post(
    '/webhook-subscriptions',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.WEBHOOKS_MANAGE),
    validateRequest({ body: createWebhookSubscriptionSchema }),
    controller.createWebhookSubscription,
  );
  router.get(
    '/webhook-subscriptions',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.WEBHOOKS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listWebhookSubscriptions,
  );
  router.patch(
    '/webhook-subscriptions/:subscriptionId',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.WEBHOOKS_MANAGE),
    validateRequest({ params: subscriptionIdParamSchema, body: updateWebhookSubscriptionSchema }),
    controller.updateWebhookSubscription,
  );
  router.get(
    '/webhook-subscriptions/:subscriptionId/deliveries',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.WEBHOOKS_READ),
    validateRequest({ params: subscriptionIdParamSchema, query: paginationQuerySchema }),
    controller.listWebhookDeliveries,
  );

  // File Uploads (AX-143..AX-145)
  router.post(
    '/file-uploads/presign',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.FILES_UPLOAD),
    validateRequest({ body: presignFileUploadSchema }),
    controller.presignFileUpload,
  );
  router.post(
    '/file-uploads/:fileId/complete',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.FILES_UPLOAD),
    validateRequest({ params: fileIdParamSchema, body: completeFileUploadSchema }),
    controller.completeFileUpload,
  );
  router.get(
    '/file-uploads/:fileId',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.FILES_READ),
    validateRequest({ params: fileIdParamSchema }),
    controller.getFileUpload,
  );

  // Integration Connections (AX-146..AX-148)
  router.post(
    '/integration-connections',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.INTEGRATIONS_MANAGE),
    validateRequest({ body: createIntegrationConnectionSchema }),
    controller.createIntegrationConnection,
  );
  router.get(
    '/integration-connections',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.INTEGRATIONS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listIntegrationConnections,
  );
  router.post(
    '/integration-connections/:connectionId/disconnect',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.INTEGRATIONS_MANAGE),
    validateRequest({ params: connectionIdParamSchema }),
    controller.disconnectIntegrationConnection,
  );

  // Risk Alerts (AX-149..AX-150)
  router.get(
    '/risk-alerts',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.RISK_ALERTS_READ),
    validateRequest({ query: paginationQuerySchema }),
    controller.listRiskAlerts,
  );
  router.post(
    '/risk-alerts/:alertId/resolve',
    authenticate,
    resolveTenant,
    requireTenantPermission(p.RISK_ALERTS_RESOLVE),
    validateRequest({ params: alertIdParamSchema, body: resolveRiskAlertSchema }),
    controller.resolveRiskAlert,
  );

  return router;
}
