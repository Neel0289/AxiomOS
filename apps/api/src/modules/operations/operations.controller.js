import { okEnvelope } from '@axiom/contracts';

export function createOperationsController(operationsService) {
  return {
    createApprovalRequest: async (req, res) =>
      res.status(201).json(
        okEnvelope(
          await operationsService.createApprovalRequest({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    listApprovalRequests: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listApprovalRequests({
            tenant: req.tenant,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    decideApprovalRequest: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.decideApprovalRequest({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            approvalId: req.validatedParams.approvalId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    listAuditLogs: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listAuditLogs({
            tenant: req.tenant,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    listNotifications: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listNotifications({
            tenant: req.tenant,
            auth: req.auth,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    getNotificationPreferences: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.getNotificationPreferences({
            tenant: req.tenant,
            auth: req.auth,
          }),
          req.requestId,
        ),
      ),
    updateNotificationPreference: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.updateNotificationPreference({
            tenant: req.tenant,
            auth: req.auth,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    createWebhookSubscription: async (req, res) =>
      res.status(201).json(
        okEnvelope(
          await operationsService.createWebhookSubscription({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    listWebhookSubscriptions: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listWebhookSubscriptions({
            tenant: req.tenant,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    updateWebhookSubscription: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.updateWebhookSubscription({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            subscriptionId: req.validatedParams.subscriptionId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    listWebhookDeliveries: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listWebhookDeliveries({
            tenant: req.tenant,
            subscriptionId: req.validatedParams.subscriptionId,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    presignFileUpload: async (req, res) =>
      res.status(201).json(
        okEnvelope(
          await operationsService.presignFileUpload({
            tenant: req.tenant,
            auth: req.auth,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    completeFileUpload: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.completeFileUpload({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            fileId: req.validatedParams.fileId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    getFileUpload: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.getFileUpload({
            tenant: req.tenant,
            fileId: req.validatedParams.fileId,
          }),
          req.requestId,
        ),
      ),
    createIntegrationConnection: async (req, res) =>
      res.status(201).json(
        okEnvelope(
          await operationsService.createIntegrationConnection({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
    listIntegrationConnections: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listIntegrationConnections({
            tenant: req.tenant,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    disconnectIntegrationConnection: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.disconnectIntegrationConnection({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            connectionId: req.validatedParams.connectionId,
          }),
          req.requestId,
        ),
      ),
    listRiskAlerts: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.listRiskAlerts({
            tenant: req.tenant,
            limit: req.validatedQuery?.limit,
          }),
          req.requestId,
        ),
      ),
    resolveRiskAlert: async (req, res) =>
      res.status(200).json(
        okEnvelope(
          await operationsService.resolveRiskAlert({
            tenant: req.tenant,
            auth: req.auth,
            requestId: req.requestId,
            alertId: req.validatedParams.alertId,
            ...req.validatedBody,
          }),
          req.requestId,
        ),
      ),
  };
}
