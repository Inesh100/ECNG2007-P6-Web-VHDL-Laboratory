/**
 * Conversion between P6B's working model of HDL Service Contract v1
 * (JobRequest / JobResult, src/contracts/hdlService.ts) and Group 5's P5A GHDL
 * Execution Service (HDL Service Contract v1.1, Group-5A
 * docs/hdl-service-contract-v1.md):
 *
 *   P6B JobRequest  ->  POST /simulate {files: [{name, content}], top, stop_time}
 *   P5A Result      ->  P6B JobResult  (status, stage, failure category, logs,
 *                                       diagnostics, reports, VCD artefact)
 *
 * Pure functions, so the whole mapping is unit-tested without a server.
 * See docs/change-log.md CR-P6B-05.
 */
import type {
  Artefact,
  FailureCategory,
  JobRequest,
  JobResult,
  JobResultInfo,
  JobStage,
  LogEntry,
  ToolDiagnostic,
} from '../contracts/hdlService';

export const P5_CONTRACT_VERSION = '1.1';
export const P5_DEFAULT_URL = 'http://127.0.0.1:8000';

/** POST /simulate body (P5A contract "Request"). */
export interface P5ARequest {
  files: { name: string; content: string }[];
  top: string;
  stop_time: string;
}

/** One entry of P5A Result.stages. */
export interface P5AStage {
  stage: string;
  command: string;
  exit_code: number | null;
  output: string;
  duration_s: number;
  timed_out: boolean;
  oom_killed: boolean;
}

/** P5A Result (every reply from /simulate, success or failure). */
export interface P5AResult {
  job_id: string | null;
  status: 'success' | 'failed';
  stage: string;
  error: string | null;
  message: string;
  stages: P5AStage[];
  vcd: string | null;
}

/** "src/counter.vhd" -> "counter.vhd" (P5 accepts flat names only). */
export function flatName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/** Builds the P5A request, or explains why the file set cannot be sent. */
export function toP5ARequest(req: JobRequest): { ok: true; body: P5ARequest } | { ok: false; message: string } {
  const seen = new Map<string, string>();
  const files: P5ARequest['files'] = [];
  for (const f of req.files) {
    const name = flatName(f.path);
    const key = name.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined) {
      return { ok: false, message: `"${f.path}" and "${other}" have the same file name; Group 5's service needs unique flat file names.` };
    }
    seen.set(key, f.path);
    files.push({ name, content: f.content });
  }
  return { ok: true, body: { files, top: req.top, stop_time: req.options.stopTime.replace(/\s+/g, '') } };
}

/** Structural check of a P5A Result. */
export function isP5AResult(value: unknown): value is P5AResult {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (v.status === 'success' || v.status === 'failed') && typeof v.stage === 'string' && typeof v.message === 'string' && Array.isArray(v.stages);
}

const RUN_STAGES = ['analysis', 'elaboration', 'simulation'] as const;
type RunStage = (typeof RUN_STAGES)[number];
const isRunStage = (s: string): s is RunStage => (RUN_STAGES as readonly string[]).includes(s);

/** "200ns" / "1.5us" / "10 ns" -> "200 ns" (P6B's display format). */
export function formatTime(t: string): string {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(fs|ps|ns|us|ms|sec)\s*$/i.exec(t);
  return m ? `${m[1]} ${m[2].toLowerCase()}` : t.trim();
}

const LOCATED = /^([\w.\-]+\.vhdl?):(\d+):(\d+):\s*(.*)$/i;
const SIM_MESSAGE = /^@([^:]+):\((assertion|report) (note|warning|error|failure)\):\s*(.*)$/i;

interface ParsedLine {
  file?: string;
  line?: number;
  column?: number;
  kind: 'diagnostic' | 'report' | 'other';
  severity: 'note' | 'warning' | 'error' | 'failure';
  message: string;
  time?: string;
}

/** Parses one line of GHDL output. */
export function parseGhdlLine(text: string): ParsedLine {
  const loc = LOCATED.exec(text.trim());
  if (!loc) {
    const lower = text.toLowerCase();
    const isError = /\berror\b/.test(lower);
    return { kind: isError ? 'diagnostic' : 'other', severity: isError ? 'error' : 'note', message: text.replace(/^ghdl(?:\.exe)?:\s*(?:error:\s*)?/i, '').trim() };
  }
  const [, file, line, column, rest] = loc;
  const sim = SIM_MESSAGE.exec(rest);
  if (sim) {
    return {
      file,
      line: Number(line),
      column: Number(column),
      kind: 'report',
      severity: sim[3].toLowerCase() as ParsedLine['severity'],
      message: sim[4].trim(),
      time: formatTime(sim[1]),
    };
  }
  const sev = /^(error|warning|note):\s*/i.exec(rest);
  const severity = (sev?.[1].toLowerCase() ?? 'error') as ParsedLine['severity'];
  return { file, line: Number(line), column: Number(column), kind: 'diagnostic', severity, message: rest.slice(sev?.[0].length ?? 0).trim() };
}

function workspacePath(flat: string | undefined, req: JobRequest): string | undefined {
  if (!flat) return undefined;
  return req.files.find((f) => flatName(f.path).toLowerCase() === flat.toLowerCase())?.path ?? flat;
}

function logsFor(stages: P5AStage[]): LogEntry[] {
  const logs: LogEntry[] = [];
  for (const s of stages) {
    const stage: LogEntry['stage'] = isRunStage(s.stage) ? s.stage : 'service';
    logs.push({ stage, stream: 'stdout', text: `$ ${s.command}` });
    for (const line of s.output.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      logs.push({ stage, stream: /error|failure|assertion/i.test(line) ? 'stderr' : 'stdout', text: line });
    }
    if (s.timed_out) logs.push({ stage, stream: 'stderr', text: 'Group 5 service: stage stopped at its time limit' });
    if (s.oom_killed) logs.push({ stage, stream: 'stderr', text: 'Group 5 service: stage stopped at its memory limit' });
  }
  return logs;
}

function category(r: P5AResult): FailureCategory {
  switch (r.error) {
    case 'analysis_error':
      return 'analysis';
    case 'elaboration_error':
      return 'elaboration';
    case 'runtime_error':
      return 'simulation';
    case 'timeout':
    case 'memory_limit':
      return isRunStage(r.stage) ? r.stage : 'service';
    default:
      return 'service'; // validation_error, internal_error, anything unknown
  }
}

function failureMessage(r: P5AResult, cat: FailureCategory): string {
  const where = cat === 'service' ? 'the service' : `${cat}`;
  switch (r.error) {
    case 'timeout':
      return `Stopped during ${where}: it ran longer than Group 5's time limit per stage. ${r.message}`.trim();
    case 'memory_limit':
      return `Stopped during ${where}: it used more memory than Group 5's limit. ${r.message}`.trim();
    case 'validation_error':
      return `Group 5's service rejected the request: ${r.message}`;
    case 'internal_error':
      return `Group 5's service could not run the job: ${r.message}`;
    default:
      return r.message;
  }
}

/** Converts a P5A Result into P6B's JobResult. */
export function fromP5AResult(r: P5AResult, req: JobRequest, jobId: string): JobResult {
  const logs = logsFor(r.stages);
  const lastStage = r.stages[r.stages.length - 1];
  const durationMs = Math.round(r.stages.reduce((t, s) => t + (s.duration_s || 0), 0) * 1000);

  const simOutput = r.stages.filter((s) => s.stage === 'simulation').map((s) => s.output).join('\n');
  const reports: NonNullable<JobResultInfo['reports']> = [];
  for (const line of simOutput.split(/\r?\n/)) {
    const p = parseGhdlLine(line);
    if (p.kind === 'report') reports.push({ severity: p.severity, message: p.message, time: p.time });
  }

  if (r.status === 'success') {
    const artefacts: Artefact[] = [];
    if (r.vcd && req.options.waveform === 'vcd') {
      artefacts.push({ kind: 'vcd', name: `${req.top}.vcd`, content: r.vcd, sizeBytes: r.vcd.length });
    }
    const errors = reports.filter((x) => x.severity === 'error').length;
    return {
      contractVersion: req.contractVersion,
      jobId,
      status: 'succeeded',
      stage: 'completed',
      result: {
        exitCode: lastStage?.exit_code ?? 0,
        durationMs,
        simulatedTime: formatTime(req.options.stopTime),
        summary: errors ? `Simulation completed with ${errors} assertion error(s)` : 'Simulation completed (Group 5 GHDL service)',
        reports,
      },
      logs,
      artefacts,
    };
  }

  const cat = category(r);
  const stage: JobStage = isRunStage(r.stage) ? r.stage : lastStage && isRunStage(lastStage.stage) ? lastStage.stage : 'queued';
  const diagnostics: ToolDiagnostic[] = [];
  if (cat !== 'service') {
    const failing = r.stages.filter((s) => s.stage === r.stage || (cat === 'simulation' && s.stage === 'simulation'));
    for (const s of failing) {
      for (const line of s.output.split(/\r?\n/)) {
        if (line.trim() === '') continue;
        const p = parseGhdlLine(line);
        const relevant =
          (p.kind === 'diagnostic' && (p.severity === 'error' || p.severity === 'warning')) ||
          (p.kind === 'report' && (p.severity === 'error' || p.severity === 'failure'));
        if (!relevant) continue;
        diagnostics.push({
          file: workspacePath(p.file, req),
          line: p.line,
          column: p.column,
          severity: p.severity === 'failure' ? 'error' : (p.severity as ToolDiagnostic['severity']),
          message: p.kind === 'report' ? `assertion ${p.severity}: ${p.message}` : p.message,
        });
      }
    }
  }
  if (logs.length === 0) logs.push({ stage: 'service', stream: 'stderr', text: `Group 5 service: ${r.message}` });

  return {
    contractVersion: req.contractVersion,
    jobId,
    status: 'failed',
    stage,
    failure: { category: cat, message: failureMessage(r, cat), diagnostics },
    result: { exitCode: lastStage?.exit_code ?? 1, durationMs, summary: r.message, reports: reports.length ? reports : undefined },
    logs,
    artefacts: [],
  };
}

/** A service failure (network down, unexpected reply) in P6B's shape. */
export function serviceFailureResult(req: JobRequest, jobId: string, message: string): JobResult {
  return {
    contractVersion: req.contractVersion,
    jobId,
    status: 'failed',
    stage: 'queued',
    failure: { category: 'service', message, diagnostics: [] },
    result: { exitCode: 1, durationMs: 0, summary: message },
    logs: [{ stage: 'service', stream: 'stderr', text: message }],
    artefacts: [],
  };
}
