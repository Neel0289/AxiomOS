export function createOperationsRepository() {
  return {
    // Approvals
    async createApprovalRequest(
      client,
      { actionType, resourceType, resourceId, requestedBy, reason, metadata },
    ) {
      const res = await client.query(
        `INSERT INTO approval_requests (action_type, resource_type, resource_id, requested_by, status, reason, metadata)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6::jsonb)
         RETURNING id, action_type, resource_type, resource_id, requested_by, status, reason, metadata, created_at`,
        [
          actionType,
          resourceType,
          resourceId ?? null,
          requestedBy,
          reason,
          JSON.stringify(metadata ?? {}),
        ],
      );
      return res.rows[0];
    },
    async listApprovalRequests(client, limit) {
      const res = await client.query(
        `SELECT id, action_type, resource_type, resource_id, requested_by, status, reason, metadata, created_at
         FROM approval_requests ORDER BY created_at DESC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findApprovalRequestByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, action_type, resource_type, resource_id, requested_by, status, reason, metadata, created_at
         FROM approval_requests WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async listApprovalDecisions(client, requestIds) {
      if (requestIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, approval_request_id, decided_by, decision, note, decided_at
         FROM approval_decisions WHERE approval_request_id = ANY($1::uuid[]) ORDER BY decided_at ASC`,
        [requestIds],
      );
      return res.rows;
    },
    async createApprovalDecision(client, { approvalRequestId, decidedBy, decision, note }) {
      const res = await client.query(
        `INSERT INTO approval_decisions (approval_request_id, decided_by, decision, note)
         VALUES ($1, $2, $3, $4)
         RETURNING id, approval_request_id, decided_by, decision, note, decided_at`,
        [approvalRequestId, decidedBy, decision, note ?? null],
      );
      return res.rows[0];
    },
    async updateApprovalRequestStatus(client, id, status) {
      const res = await client.query(
        `UPDATE approval_requests SET status = $2 WHERE id = $1
         RETURNING id, action_type, resource_type, resource_id, requested_by, status, reason, metadata, created_at`,
        [id, status],
      );
      return res.rows[0] || null;
    },

    // Audit Logs (append-only)
    async listAuditLogs(client, limit) {
      const res = await client.query(
        `SELECT id, actor_user_id, actor_type, action, resource_type, resource_id, request_id, metadata, created_at
         FROM audit_logs ORDER BY created_at DESC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async insertAuditLogIfPresent(
      client,
      { actorUserId, actorType = 'user', action, resourceType, resourceId, requestId, metadata },
    ) {
      const reg = await client.query(
        `SELECT to_regclass(format('%I.audit_logs', current_schema())) AS tbl`,
      );
      if (!reg.rows[0]?.tbl) return false;
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_type, action, resource_type, resource_id, request_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          actorUserId ?? null,
          actorType,
          action,
          resourceType,
          resourceId !== null && resourceId !== undefined ? String(resourceId) : null,
          requestId ?? null,
          JSON.stringify(metadata ?? {}),
        ],
      );
      return true;
    },

    // Notifications & Preferences
    async listNotifications(client, userId, limit) {
      const res = await client.query(
        `SELECT id, user_id, channel, event_type, title, body, status, read_at, created_at
         FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [userId, limit],
      );
      return res.rows;
    },
    async listNotificationPreferences(client, userId) {
      const res = await client.query(
        `SELECT id, user_id, channel, event_type, enabled, updated_at
         FROM notification_preferences WHERE user_id = $1 ORDER BY channel ASC, event_type ASC`,
        [userId],
      );
      return res.rows;
    },
    async upsertNotificationPreference(client, { userId, channel, eventType, enabled }) {
      const res = await client.query(
        `INSERT INTO notification_preferences (user_id, channel, event_type, enabled, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id, channel, event_type)
         DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()
         RETURNING id, user_id, channel, event_type, enabled, updated_at`,
        [userId, channel, eventType, enabled],
      );
      return res.rows[0];
    },

    // Webhooks
    async createWebhookSubscription(client, { url, events, secretHash, secretHint }) {
      const res = await client.query(
        `INSERT INTO webhook_subscriptions (url, events, signing_secret_hash, signing_secret_hint, status)
         VALUES ($1, $2::text[], $3, $4, 'active')
         RETURNING id, url, events, signing_secret_hint, status, created_at, updated_at`,
        [url, events, secretHash, secretHint],
      );
      return res.rows[0];
    },
    async listWebhookSubscriptions(client, limit) {
      const res = await client.query(
        `SELECT id, url, events, signing_secret_hint, status, created_at, updated_at
         FROM webhook_subscriptions ORDER BY created_at DESC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findWebhookSubscriptionById(client, id) {
      const res = await client.query(
        `SELECT id, url, events, signing_secret_hint, status, created_at, updated_at
         FROM webhook_subscriptions WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async updateWebhookSubscription(client, id, patch) {
      const fields = ['updated_at = now()'];
      const values = [id];
      if (patch.url !== undefined) {
        values.push(patch.url);
        fields.push(`url = $${values.length}`);
      }
      if (patch.events !== undefined) {
        values.push(patch.events);
        fields.push(`events = $${values.length}::text[]`);
      }
      if (patch.status !== undefined) {
        values.push(patch.status);
        fields.push(`status = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE webhook_subscriptions SET ${fields.join(', ')} WHERE id = $1
         RETURNING id, url, events, signing_secret_hint, status, created_at, updated_at`,
        values,
      );
      return res.rows[0] || null;
    },
    async listWebhookDeliveries(client, subscriptionId, limit) {
      const res = await client.query(
        `SELECT id, subscription_id, event_id, event_type, status, attempts, http_status, last_error, next_retry_at, delivered_at, created_at
         FROM webhook_deliveries WHERE subscription_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [subscriptionId, limit],
      );
      return res.rows;
    },

    // File uploads
    async createFileUpload(
      client,
      { category, filename, storageKey, mimeType, expectedSizeBytes, uploadedBy },
    ) {
      const res = await client.query(
        `INSERT INTO file_uploads (category, filename, storage_key, mime_type, expected_size_bytes, status, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6)
         RETURNING id, category, filename, storage_key, mime_type, expected_size_bytes, actual_size_bytes, sha256, status, uploaded_by, created_at, completed_at`,
        [category, filename, storageKey, mimeType, expectedSizeBytes, uploadedBy ?? null],
      );
      return res.rows[0];
    },
    async findFileUploadById(client, id) {
      const res = await client.query(
        `SELECT id, category, filename, storage_key, mime_type, expected_size_bytes, actual_size_bytes, sha256, status, uploaded_by, created_at, completed_at
         FROM file_uploads WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findFileUploadByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, category, filename, storage_key, mime_type, expected_size_bytes, actual_size_bytes, sha256, status, uploaded_by, created_at, completed_at
         FROM file_uploads WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async completeFileUpload(client, id, { actualSizeBytes, sha256 }) {
      const res = await client.query(
        `UPDATE file_uploads
         SET status = 'completed',
             actual_size_bytes = $2,
             sha256 = $3,
             completed_at = now()
         WHERE id = $1
         RETURNING id, category, filename, storage_key, mime_type, expected_size_bytes, actual_size_bytes, sha256, status, uploaded_by, created_at, completed_at`,
        [id, actualSizeBytes, sha256 ?? null],
      );
      return res.rows[0] || null;
    },

    // Integration connections
    async createIntegrationConnection(client, { provider, displayName, config, secretRef }) {
      const res = await client.query(
        `INSERT INTO integration_connections (provider, display_name, config, secret_ref, status)
         VALUES ($1, $2, $3::jsonb, $4, 'active')
         RETURNING id, provider, display_name, config, secret_ref, status, created_at, disconnected_at`,
        [provider, displayName, JSON.stringify(config ?? {}), secretRef ?? null],
      );
      return res.rows[0];
    },
    async listIntegrationConnections(client, limit) {
      const res = await client.query(
        `SELECT id, provider, display_name, config, secret_ref, status, created_at, disconnected_at
         FROM integration_connections ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findIntegrationConnectionByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, provider, display_name, config, secret_ref, status, created_at, disconnected_at
         FROM integration_connections WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async disconnectIntegrationConnection(client, id) {
      const res = await client.query(
        `UPDATE integration_connections
         SET status = 'disconnected', secret_ref = NULL, disconnected_at = now()
         WHERE id = $1
         RETURNING id, provider, display_name, config, secret_ref, status, created_at, disconnected_at`,
        [id],
      );
      return res.rows[0] || null;
    },

    // Risk alerts
    async listRiskAlerts(client, limit) {
      const res = await client.query(
        `SELECT id, rule_code, severity, resource_type, resource_id, summary, status, resolution_note, resolved_by, resolved_at, created_at
         FROM risk_alerts ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findRiskAlertByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, rule_code, severity, resource_type, resource_id, summary, status, resolution_note, resolved_by, resolved_at, created_at
         FROM risk_alerts WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async resolveRiskAlert(client, id, { status, resolutionNote, resolvedBy }) {
      const res = await client.query(
        `UPDATE risk_alerts
         SET status = $2,
             resolution_note = $3,
             resolved_by = $4,
             resolved_at = now()
         WHERE id = $1
         RETURNING id, rule_code, severity, resource_type, resource_id, summary, status, resolution_note, resolved_by, resolved_at, created_at`,
        [id, status, resolutionNote ?? null, resolvedBy ?? null],
      );
      return res.rows[0] || null;
    },
  };
}
