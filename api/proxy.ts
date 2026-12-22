// Vercel Serverless Function: optional CORS proxy for OpenAI-compatible API endpoints.
// Validates URL scheme and blocks SSRF to private / loopback IP ranges.

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  url?: string;
}

interface VercelRes {
  status(code: number): VercelRes;
  setHeader(name: string, value: string): VercelRes;
  send(body: string): void;
  json(data: unknown): void;
  end(): void;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // Block raw IPv4 private/loopback/link-local/metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Block IPv6 private/link-local prefixes
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }

  return false;
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-target-url,HTTP-Referer,X-Title');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawTarget = req.headers['x-target-url'];
  const targetUrlStr = Array.isArray(rawTarget) ? rawTarget[0] : rawTarget;

  if (!targetUrlStr) {
    res.status(400).json({ error: 'Missing x-target-url header' });
    return;
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(targetUrlStr);
  } catch {
    res.status(400).json({ error: 'Invalid target URL' });
    return;
  }

  if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') {
    res.status(400).json({ error: 'Only http/https schemes are allowed' });
    return;
  }

  if (isBlockedHostname(targetUrl.hostname)) {
    res.status(403).json({ error: 'Private or loopback target hosts are blocked' });
    return;
  }

  const forwardHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'x-target-url' || lower.startsWith('x-vercel-') || lower.startsWith('x-forwarded-')) {
      continue;
    }
    if (typeof value === 'string') {
      forwardHeaders[key] = value;
    } else if (Array.isArray(value) && value.length > 0) {
      forwardHeaders[key] = value.join(', ');
    }
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: forwardHeaders,
      body:
        req.method === 'POST'
          ? typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body ?? {})
          : undefined,
    });

    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.setHeader('Content-Type', contentType);
    const text = await upstream.text();
    res.status(upstream.status).send(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream request failed';
    res.status(502).json({ error: message });
  }
}
