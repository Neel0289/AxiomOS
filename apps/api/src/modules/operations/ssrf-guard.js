import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { BusinessRuleError, ErrorCodes } from '@axiom/contracts';

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // unspecified, RFC1918, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local & cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip) {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
  if (lower.startsWith('fe80:')) return true; // link-local
  const mappedDot = lower.match(/^(?:::ffff:|0:0:0:0:0:ffff:)(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDot) return isPrivateIpv4(mappedDot[1]);
  const mappedHex = lower.match(/^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateIpv4(v4);
  }
  return false;
}

/**
 * Validate outbound webhook URLs against SSRF targets (DEC-022).
 * Blocks credentials, non-HTTPS protocols (unless explicitly allowed), localhost,
 * internal suffixes, and private/loopback/metadata IP ranges.
 * @param {string} rawUrl
 * @param {{ requireHttps?: boolean }} [opts]
 * @returns {string} normalized URL string
 */
export function assertSafeWebhookUrl(rawUrl, { requireHttps = true } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BusinessRuleError('Invalid webhook URL', ErrorCodes.SSRF_BLOCKED);
  }

  if (requireHttps && parsed.protocol !== 'https:') {
    throw new BusinessRuleError('Webhook URL must use HTTPS', ErrorCodes.SSRF_BLOCKED);
  }
  if (!requireHttps && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new BusinessRuleError('Webhook URL must use HTTP or HTTPS', ErrorCodes.SSRF_BLOCKED);
  }
  if (parsed.username || parsed.password) {
    throw new BusinessRuleError('Webhook URL must not embed credentials', ErrorCodes.SSRF_BLOCKED);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    throw new BusinessRuleError(
      'Webhook URL hostname is blocked by SSRF policy',
      ErrorCodes.SSRF_BLOCKED,
    );
  }

  const ipVer = isIP(host);
  if (ipVer === 4 && isPrivateIpv4(host)) {
    throw new BusinessRuleError(
      'Webhook URL targets a restricted IPv4 address range',
      ErrorCodes.SSRF_BLOCKED,
    );
  }
  if (ipVer === 6 && isPrivateIpv6(host)) {
    throw new BusinessRuleError(
      'Webhook URL targets a restricted IPv6 address range',
      ErrorCodes.SSRF_BLOCKED,
    );
  }

  return parsed.toString();
}

/**
 * Compute HMAC-SHA256 signature header value for outbound webhook deliveries.
 * @param {string | Buffer} payload
 * @param {string} secret
 * @param {number} [timestampSeconds]
 */
export function signOutboundWebhook(
  payload,
  secret,
  timestampSeconds = Math.floor(Date.now() / 1000),
) {
  const body = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload);
  const signed = `${timestampSeconds}.${body}`;
  const sig = createHmac('sha256', secret).update(signed).digest('hex');
  return `t=${timestampSeconds},v1=${sig}`;
}
