import { db, schema } from '../db/client';
import { AppError } from './errors';
import { logger } from './logger';
import { maskDeep } from './mask';

export interface HttpRequest {
  provider: string;
  operation: string;
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** Pre-serialised body (needed when the body is signed). */
  rawBody?: string;
  form?: Record<string, string>;
  timeoutMs: number;
  bookingId?: string | null;
  /** Retries only for idempotent requests. */
  retries?: number;
  /** Accept non-JSON (e.g. PDF) responses. */
  binary?: boolean;
}

export interface HttpResponse<T = unknown> {
  status: number;
  headers: Headers;
  json: T | null;
  text: string | null;
  buffer: Buffer | null;
  contentType: string;
}

type Outcome = 'SUCCESS' | 'HTTP_ERROR' | 'TIMEOUT' | 'NETWORK_ERROR' | 'INVALID_RESPONSE' | 'AUTH_FAILED';

async function record(
  req: HttpRequest,
  outcome: Outcome,
  durationMs: number,
  status: number | null,
  responseBody: unknown,
  errorMessage: string | null,
) {
  try {
    let requestBody: unknown = req.body ?? req.form ?? null;
    if (requestBody === null && req.rawBody) {
      try {
        requestBody = JSON.parse(req.rawBody);
      } catch {
        requestBody = { raw: '[unparseable]' };
      }
    }
    await db()
      .insert(schema.apiTransactions)
      .values({
        provider: req.provider,
        operation: req.operation,
        bookingId: req.bookingId ?? null,
        method: req.method,
        url: req.url.replace(/([?&](secret|key|token)=)[^&]+/gi, '$1[REDACTED]'),
        requestBody: maskDeep(requestBody) as object,
        responseStatus: status,
        responseBody: maskDeep(truncate(responseBody)) as object,
        durationMs,
        outcome,
        errorMessage,
      });
  } catch (e) {
    logger.error({ err: e }, 'Failed to record api transaction');
  }
}

function truncate(v: unknown): unknown {
  if (typeof v === 'string' && v.length > 20000) return v.slice(0, 20000) + '…[truncated]';
  return v;
}

export async function httpRequest<T = unknown>(req: HttpRequest): Promise<HttpResponse<T>> {
  const attempts = 1 + (req.retries ?? 0);
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await once<T>(req);
    } catch (e) {
      lastErr = e;
      const retriable = e instanceof AppError && (e.code === 'PROVIDER_TIMEOUT' || e.code === 'PROVIDER_UNAVAILABLE');
      if (!retriable || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr;
}

async function once<T>(req: HttpRequest): Promise<HttpResponse<T>> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs);
  const headers: Record<string, string> = { Accept: req.binary ? '*/*' : 'application/json', ...req.headers };
  let body: string | undefined;
  if (req.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(req.form).toString();
  } else if (req.rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = req.rawBody;
  } else if (req.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(req.body);
  }

  let res: Response;
  try {
    res = await fetch(req.url, { method: req.method, headers, body, signal: controller.signal });
  } catch (e) {
    clearTimeout(timer);
    const duration = Date.now() - started;
    const aborted = (e as Error).name === 'AbortError';
    await record(req, aborted ? 'TIMEOUT' : 'NETWORK_ERROR', duration, null, null, (e as Error).message);
    throw new AppError(
      aborted ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNAVAILABLE',
      aborted ? `${req.provider} did not respond in time` : `${req.provider} is unreachable`,
    );
  }

  const contentType = res.headers.get('content-type') ?? '';
  let json: T | null = null;
  let text: string | null = null;
  let buffer: Buffer | null = null;
  try {
    if (req.binary && !contentType.includes('json')) {
      buffer = Buffer.from(await res.arrayBuffer());
    } else {
      text = await res.text();
      if (text) {
        try {
          json = JSON.parse(text) as T;
        } catch {
          json = null;
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
  const duration = Date.now() - started;
  const logged = json ?? (buffer ? { binary: true, bytes: buffer.length, contentType } : text);

  if (res.status === 401 || res.status === 403) {
    await record(req, 'AUTH_FAILED', duration, res.status, logged, 'Authentication failed');
    throw new AppError('PROVIDER_REJECTED', `${req.provider} rejected our credentials`, { status: res.status });
  }
  if (res.status >= 500) {
    await record(req, 'HTTP_ERROR', duration, res.status, logged, `HTTP ${res.status}`);
    throw new AppError('PROVIDER_UNAVAILABLE', `${req.provider} returned an error (${res.status})`);
  }
  if (!req.binary && text && json === null) {
    await record(req, 'INVALID_RESPONSE', duration, res.status, text, 'Non-JSON response');
    throw new AppError('PROVIDER_INVALID_RESPONSE', `${req.provider} returned an unreadable response`);
  }
  await record(req, res.status >= 400 ? 'HTTP_ERROR' : 'SUCCESS', duration, res.status, logged, res.status >= 400 ? `HTTP ${res.status}` : null);
  return { status: res.status, headers: res.headers, json, text, buffer, contentType };
}

/** Mark a recorded call as semantically invalid (e.g. JSON that cannot be mapped). */
export async function recordInvalidResponse(provider: string, operation: string, message: string, bookingId?: string | null) {
  try {
    await db().insert(schema.apiTransactions).values({
      provider,
      operation,
      bookingId: bookingId ?? null,
      method: '-',
      url: '-',
      outcome: 'INVALID_RESPONSE',
      errorMessage: message,
    });
  } catch (e) {
    logger.error({ err: e }, 'Failed to record invalid response');
  }
}
