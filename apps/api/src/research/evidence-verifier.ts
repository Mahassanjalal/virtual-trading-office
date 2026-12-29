export type EvidenceStatus = 'VERIFIED' | 'UNREACHABLE' | 'INVALID';

export interface EvidenceVerification {
  url: string;
  status: EvidenceStatus;
  httpStatus?: number;
  detail: string;
  checkedAt: string;
}

const MAX_EVIDENCE_URLS = 5;
const FETCH_TIMEOUT_MS = 3000;
const MAX_BODY_BYTES = 64 * 1024;

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

/** Parses the URL and rejects anything that is not a public HTTPS address. */
export function validateEvidenceUrl(raw: string): { ok: true; url: URL } | { ok: false; detail: string } {
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return { ok: false, detail: 'Not a valid absolute URL.' }; }
  if (parsed.protocol !== 'https:') return { ok: false, detail: 'Only https URLs are accepted.' };
  if (!parsed.hostname) return { ok: false, detail: 'URL has no host.' };
  if (isPrivateHost(parsed.hostname)) return { ok: false, detail: 'Private, loopback and link-local hosts are not fetched.' };
  return { ok: true, url: parsed };
}

/**
 * Fetches each evidence URL once, with a short timeout, no redirect following
 * and no private-network access. The result is a reference check only: a 200
 * response does not prove the claim in the proposal is true.
 */
export async function verifyEvidenceUrls(
  urls: string[], fetchImpl: typeof fetch = fetch, now: () => Date = () => new Date(),
): Promise<EvidenceVerification[]> {
  const results: EvidenceVerification[] = [];
  for (const raw of urls.slice(0, MAX_EVIDENCE_URLS)) {
    const checkedAt = now().toISOString();
    const valid = validateEvidenceUrl(raw);
    if (!valid.ok) {
      results.push({ url: raw, status: 'INVALID', detail: valid.detail, checkedAt });
      continue;
    }
    try {
      const response = await fetchImpl(valid.url.toString(), {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: 'text/html,application/json,text/plain;q=0.9', 'User-Agent': 'VTO-EvidenceCheck/1.0' },
      });
      if (response.status >= 300 && response.status < 400) {
        results.push({ url: raw, status: 'INVALID', httpStatus: response.status, detail: 'Redirects are not followed for evidence checks.', checkedAt });
        continue;
      }
      // Read a bounded slice so a large page cannot exhaust API memory.
      try {
        const reader = response.body?.getReader();
        if (reader) {
          let read = 0;
          while (read < MAX_BODY_BYTES) {
            const chunk = await reader.read();
            if (chunk.done) break;
            read += chunk.value?.byteLength ?? 0;
          }
          await reader.cancel().catch(() => undefined);
        }
      } catch { /* body read is best-effort; status is what we record */ }
      if (response.status >= 200 && response.status < 300) {
        results.push({ url: raw, status: 'VERIFIED', httpStatus: response.status, detail: 'URL answered successfully at check time. Content is not verified.', checkedAt });
      } else {
        results.push({ url: raw, status: 'UNREACHABLE', httpStatus: response.status, detail: `URL answered with HTTP ${response.status}.`, checkedAt });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ url: raw, status: 'UNREACHABLE', detail: `Fetch failed: ${message.slice(0, 180)}`, checkedAt });
    }
  }
  if (urls.length > MAX_EVIDENCE_URLS) {
    results.push({
      url: '', status: 'INVALID', detail: `Only the first ${MAX_EVIDENCE_URLS} evidence URLs are checked.`,
      checkedAt: now().toISOString(),
    });
  }
  return results;
}
