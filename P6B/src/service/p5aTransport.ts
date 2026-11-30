/**
 * P5A transport: lets P6B's unchanged HdlServiceClient run jobs on Group 5's
 * P5A GHDL Execution Service (CR-P6B-05).
 *
 * The client speaks P6B's working contract (POST /api/v1/jobs, then GET
 * /api/v1/jobs/{id}). P5A has one synchronous call, POST /simulate, that
 * replies when all stages are done. This transport sits in between:
 *
 *   client POST /api/v1/jobs     -> starts POST {p5}/simulate, answers 202 at once
 *   client GET  /api/v1/jobs/{id} -> "running" until P5A replies, then the
 *                                   converted JobResult (see p5aMapping.ts)
 *   client GET  /api/v1/health   -> GET {p5}/health
 *   WebSocket                    -> not offered, so the client polls
 *
 * The network call is injectable so the transport is unit-tested without a server.
 */
import type { JobRequest, JobResult } from '../contracts/hdlService';
import { P5_CONTRACT_VERSION, fromP5AResult, isP5AResult, serviceFailureResult, toP5ARequest } from './p5aMapping';
import type { FetchLike, SocketLike, Transport } from './transport';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** How long P6B waits for Group 5 (P5A queues jobs when busy; allow ~2 min). */
export const P5A_CLIENT_TIMEOUT_MS = 150_000;

export class P5ATransport implements Transport {
  readonly kind = 'p5a' as const;
  private readonly jobs = new Map<string, JobResult>();
  private counter = 0;
  private readonly realFetch: FetchLike;

  constructor(
    readonly baseUrl: string,
    realFetch?: FetchLike,
  ) {
    this.realFetch = realFetch ?? ((input, init) => fetch(input, init));
  }

  private p5(path: string): string {
    let base = this.baseUrl;
    while (base.endsWith('/')) base = base.slice(0, -1);
    return base + path;
  }

  fetch: FetchLike = async (input, init) => {
    const path = new URL(input).pathname.replace(/\/+$/, '');
    const method = (init?.method ?? 'GET').toUpperCase();
    if (path.endsWith('/api/v1/health') && method === 'GET') return this.health();
    if (path.endsWith('/api/v1/jobs') && method === 'POST') return this.submit(String(init?.body ?? ''));
    const m = /\/api\/v1\/jobs\/([^/]+)$/.exec(path);
    if (m && method === 'GET') {
      const job = this.jobs.get(decodeURIComponent(m[1]));
      return job ? json(200, job) : json(404, { error: { code: 'NOT_FOUND', message: `No job ${m[1]}` } });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: `${method} ${path} is not supported by the Group 5 adapter` } });
  };

  openSocket(_url: string): SocketLike | undefined {
    return undefined; // P5A has no job events: the client polls this transport
  }

  private async health(): Promise<Response> {
    try {
      const res = await this.realFetch(this.p5('/health'), { method: 'GET' });
      const body = (await res.json()) as { status?: string; docker?: string; image?: string };
      const ready = res.ok && body.status === 'ok' && (body.docker ?? 'ok') === 'ok' && (body.image ?? 'present') === 'present';
      return json(200, {
        status: ready ? 'ok' : 'degraded',
        contractVersion: P5_CONTRACT_VERSION,
        implementation: `Group 5 P5A GHDL service (docker: ${body.docker ?? '?'}, image: ${body.image ?? '?'})`,
      });
    } catch (e) {
      return json(503, { error: { code: 'UNREACHABLE', message: `Group 5 service not reachable at ${this.baseUrl} (${(e as Error).message})` } });
    }
  }

  private submit(raw: string): Response {
    let req: JobRequest;
    try {
      req = JSON.parse(raw) as JobRequest;
    } catch {
      return json(400, { error: { code: 'BAD_REQUEST', message: 'Request body is not valid JSON' } });
    }
    const jobId = `p5a-${++this.counter}`;
    const mapped = toP5ARequest(req);
    if (!mapped.ok) {
      this.jobs.set(jobId, serviceFailureResult(req, jobId, mapped.message));
      return json(202, { jobId, status: 'failed', stage: 'queued' });
    }
    this.jobs.set(jobId, {
      contractVersion: req.contractVersion,
      jobId,
      status: 'running',
      stage: 'queued',
      logs: [{ stage: 'service', stream: 'stdout', text: `Sent to Group 5 GHDL service at ${this.p5('/simulate')}; it replies when all stages have finished.` }],
      artefacts: [],
    });
    void this.run(req, jobId, mapped.body);
    return json(202, { jobId, status: 'running', stage: 'queued' });
  }

  private async run(req: JobRequest, jobId: string, body: unknown): Promise<void> {
    let result: JobResult;
    try {
      const res = await this.realFetch(this.p5('/simulate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      let reply: unknown;
      try {
        reply = await res.json();
      } catch {
        reply = undefined;
      }
      result = isP5AResult(reply)
        ? fromP5AResult(reply, req, jobId)
        : serviceFailureResult(req, jobId, `Group 5 service returned an unexpected reply (HTTP ${res.status})`);
    } catch (e) {
      result = serviceFailureResult(req, jobId, `Could not reach Group 5's service at ${this.baseUrl} (${(e as Error).message}). Is the P5 backend running?`);
    }
    this.jobs.set(jobId, result);
  }
}
