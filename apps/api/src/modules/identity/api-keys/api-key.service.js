import { NotFoundError } from '@axiom/contracts';
import { generateApiKey } from '@axiom/security';
import { toApiKeyMetadataDto } from './api-key.dto.js';

/**
 * Tenant API Key Service (AX-022..AX-024).
 */
export function createApiKeyService({ apiKeyRepo, config }) {
  return {
    /** AX-022: List API key metadata */
    async listApiKeys({ tenant, limit = 25 }) {
      const rows = await apiKeyRepo.listByTenant(tenant.id, limit);
      return rows.map(toApiKeyMetadataDto);
    },

    /** AX-023: Issue scoped API key (raw key returned ONCE, never stored) */
    async createApiKey({ tenant, auth, scopes }) {
      const uniqueScopes = [...new Set(scopes)];
      const { rawKey, keyHash } = generateApiKey(config.API_KEY_PREFIX);

      const created = await apiKeyRepo.createApiKey({
        tenantId: tenant.id,
        createdBy: auth.userId,
        keyHash,
        scopes: uniqueScopes,
      });

      return {
        ...toApiKeyMetadataDto(created),
        api_key: rawKey,
      };
    },

    /** AX-024: Revoke API key idempotently */
    async revokeApiKey({ tenant, keyId }) {
      const updated = await apiKeyRepo.revokeApiKey(keyId, tenant.id);
      if (!updated) {
        throw new NotFoundError('API key not found in this tenant');
      }
      return toApiKeyMetadataDto(updated);
    },
  };
}
