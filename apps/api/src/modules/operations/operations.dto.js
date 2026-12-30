export function toApprovalRequestDto(row, decisions) {
  const dto = {
    id: row.id,
    action_type: row.action_type,
    resource_type: row.resource_type,
    resource_id: row.resource_id ?? null,
    requested_by: row.requested_by,
    status: row.status,
    reason: row.reason,
    metadata: row.metadata ?? {},
    created_at: row.created_at,
  };
  if (Array.isArray(decisions)) {
    dto.decisions = decisions.map((d) => ({
      id: d.id,
      approval_request_id: d.approval_request_id,
      decided_by: d.decided_by,
      decision: d.decision,
      note: d.note ?? null,
      decided_at: d.decided_at,
    }));
  }
  return dto;
}

export function toWebhookSubscriptionDto(row, plainSecret) {
  const dto = {
    id: row.id,
    url: row.url,
    events: row.events,
    signing_secret_hint: row.signing_secret_hint,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  // Plaintext secret is emitted ONCE on creation, never again.
  if (plainSecret) dto.signing_secret = plainSecret;
  return dto;
}

export function toFileUploadDto(row, uploadTarget) {
  const dto = {
    id: row.id,
    category: row.category,
    filename: row.filename,
    storage_key: row.storage_key,
    mime_type: row.mime_type,
    expected_size_bytes: Number(row.expected_size_bytes),
    actual_size_bytes:
      row.actual_size_bytes !== null && row.actual_size_bytes !== undefined
        ? Number(row.actual_size_bytes)
        : null,
    sha256: row.sha256 ?? null,
    status: row.status,
    uploaded_by: row.uploaded_by ?? null,
    created_at: row.created_at,
    completed_at: row.completed_at ?? null,
  };
  if (uploadTarget) dto.upload = uploadTarget;
  return dto;
}

export function toIntegrationConnectionDto(row) {
  return {
    id: row.id,
    provider: row.provider,
    display_name: row.display_name,
    config: row.config ?? {},
    has_secret_ref: Boolean(row.secret_ref),
    status: row.status,
    created_at: row.created_at,
    disconnected_at: row.disconnected_at ?? null,
  };
}

export function toRiskAlertDto(row) {
  return {
    id: row.id,
    rule_code: row.rule_code,
    severity: row.severity,
    resource_type: row.resource_type,
    resource_id: row.resource_id ?? null,
    summary: row.summary,
    status: row.status,
    resolution_note: row.resolution_note ?? null,
    resolved_by: row.resolved_by ?? null,
    resolved_at: row.resolved_at ?? null,
    created_at: row.created_at,
  };
}
