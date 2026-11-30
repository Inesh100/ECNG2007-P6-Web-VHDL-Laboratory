/**
 * UT-P5A-01..08: P6B <-> Group 5 P5A GHDL service (CR-P6B-05).
 * GHDL output lines are in the formats Group-5A's own tests and contract use.
 */
import { describe, expect, it } from 'vitest';
import type { JobRequest } from '../../src/contracts/hdlService';
import { fromP5AResult, parseGhdlLine, toP5ARequest, type P5AResult, type P5AStage } from '../../src/service/p5aMapping';
import { P5ATransport } from '../../src/service/p5aTransport';
import { HdlServiceClient } from '../../src/service/hdlServiceClient';
import { referenceFiles } from '../../src/simulator/referenceFiles';

const req: JobRequest = {
  contractVersion: '1.0',
  sessionId: 's',
  revision: 3,
  top: 'tb_counter',
  files: referenceFiles(),
  options: { vhdlStandard: '08', stopTime: '250ns', waveform: 'vcd' },
};

const stage = (name: string, exit: number | null, output = '', extra: Partial<P5AStage> = {}): P5AStage => ({
  stage: name,
  command: `ghdl ${name === 'analysis' ? '-a' : name === 'elaboration' ? '-e' : '-r'} --std=08 x`,
  exit_code: exit,
  output,
  duration_s: 0.5,
  timed_out: false,
  oom_killed: false,
  ...extra,
});

const result = (r: Partial<P5AResult>): P5AResult => ({ job_id: 'p5-job', status: 'failed', stage: 'analysis', error: null, message: 'm', stages: [], vcd: null, ...r });

describe('toP5ARequest (UT-P5A-01)', () => {
  it('flattens the prescribed paths and keeps top and stop time', () => {
    const m = toP5ARequest(req);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.body.files.map((f) => f.name)).toEqual(['counter.vhd', 'tb_counter.vhd']);
    expect(m.body.files[0].content).toBe(referenceFiles()[0].content);
    expect(m.body).toMatchObject({ top: 'tb_counter', stop_time: '250ns' });
  });

  it('refuses two files that would get the same flat name', () => {
    const files = [referenceFiles()[0], { ...referenceFiles()[0], path: 'tb/counter.vhd' }];
    const m = toP5ARequest({ ...req, files });
    expect(m.ok).toBe(false);
  });
});

describe('parseGhdlLine (UT-P5A-02)', () => {
  it('reads analysis errors with and without the severity word', () => {
    expect(parseGhdlLine("invalid_syntax.vhd:13:11:error: ';' expected at end of signal assignment")).toMatchObject({ file: 'invalid_syntax.vhd', line: 13, column: 11, kind: 'diagnostic', severity: 'error', message: "';' expected at end of signal assignment" });
    expect(parseGhdlLine("and_gate.vhd:11:16: ';' expected")).toMatchObject({ line: 11, severity: 'error', message: "';' expected" });
  });
  it('reads assertions and reports with their simulation time', () => {
    expect(parseGhdlLine('tb_counter.vhd:30:5:@200ns:(report note): tb_counter finished')).toMatchObject({ kind: 'report', severity: 'note', message: 'tb_counter finished', time: '200 ns' });
    expect(parseGhdlLine('simulation_failure_tb.vhd:8:9:@0ms:(assertion failure): Intentional simulation failure')).toMatchObject({ kind: 'report', severity: 'failure', line: 8 });
  });
  it('treats a bare ghdl error as a diagnostic without location', () => {
    expect(parseGhdlLine('ghdl:error: cannot find entity or configuration tb_x')).toMatchObject({ kind: 'diagnostic', severity: 'error', message: 'cannot find entity or configuration tb_x' });
  });
});

describe('fromP5AResult (UT-P5A-03..06)', () => {
  it('UT-P5A-03 success: completed, VCD artefact, reports, logs per stage', () => {
    const job = fromP5AResult(
      result({
        status: 'success',
        stage: 'done',
        message: 'Simulation finished.',
        stages: [stage('analysis', 0), stage('elaboration', 0), stage('simulation', 0, 'tb_counter.vhd:33:5:@200ns:(report note): tb_counter finished')],
        vcd: '$timescale 1 fs $end\n$enddefinitions $end\n',
      }),
      req,
      'p5a-1',
    );
    expect(job).toMatchObject({ jobId: 'p5a-1', status: 'succeeded', stage: 'completed' });
    const vcd = '$timescale 1 fs $end\n$enddefinitions $end\n';
    expect(job.artefacts).toEqual([{ kind: 'vcd', name: 'tb_counter.vcd', content: vcd, sizeBytes: vcd.length }]);
    expect(job.result?.reports).toEqual([{ severity: 'note', message: 'tb_counter finished', time: '200 ns' }]);
    expect(job.result?.durationMs).toBe(1500);
    expect(job.logs.filter((l) => l.text.startsWith('$ ')).map((l) => l.stage)).toEqual(['analysis', 'elaboration', 'simulation']);
  });

  it('UT-P5A-04 analysis error: category analysis, diagnostic mapped back to src/counter.vhd', () => {
    const job = fromP5AResult(
      result({ error: 'analysis_error', stage: 'analysis', message: 'Analysis failed (exit code 1). See the stage output.', stages: [stage('analysis', 1, "counter.vhd:32:38:error: ';' is expected here\nghdl:error: compilation error")] }),
      req,
      'p5a-2',
    );
    expect(job).toMatchObject({ status: 'failed', stage: 'analysis', failure: { category: 'analysis' } });
    expect(job.failure?.diagnostics[0]).toEqual({ file: 'src/counter.vhd', line: 32, column: 38, severity: 'error', message: "';' is expected here" });
  });

  it('UT-P5A-05 elaboration, runtime, timeout and memory map to P6B categories', () => {
    const cat = (r: Partial<P5AResult>) => fromP5AResult(result(r), req, 'j').failure?.category;
    expect(cat({ error: 'elaboration_error', stage: 'elaboration' })).toBe('elaboration');
    expect(cat({ error: 'runtime_error', stage: 'simulation' })).toBe('simulation');
    expect(cat({ error: 'timeout', stage: 'simulation' })).toBe('simulation');
    expect(cat({ error: 'memory_limit', stage: 'elaboration' })).toBe('elaboration');
    expect(cat({ error: 'validation_error', stage: 'validation' })).toBe('service');
    expect(cat({ error: 'internal_error', stage: 'service' })).toBe('service');

    const rt = fromP5AResult(
      result({ error: 'runtime_error', stage: 'simulation', stages: [stage('analysis', 0), stage('elaboration', 0), stage('simulation', 1, 'tb_counter.vhd:31:5:@180ns:(assertion error): counter did not wrap to zero')] }),
      req,
      'j',
    );
    expect(rt.failure?.diagnostics[0]).toMatchObject({ file: 'tb/tb_counter.vhd', line: 31, severity: 'error' });
    const to = fromP5AResult(result({ error: 'timeout', stage: 'simulation', stages: [stage('simulation', null, '', { timed_out: true })] }), req, 'j');
    expect(to.failure?.message).toContain('time limit');
    expect(to.logs.some((l) => l.text.includes('time limit'))).toBe(true);
  });

  it('UT-P5A-06 validation and service failures stay in stage queued with a readable message', () => {
    const v = fromP5AResult(result({ error: 'validation_error', stage: 'validation', message: "Invalid file name 'src/counter.vhd'." }), req, 'j');
    expect(v).toMatchObject({ stage: 'queued', failure: { category: 'service' } });
    expect(v.failure?.message).toContain('rejected');
    expect(v.logs.length).toBeGreaterThan(0);
  });
});

describe('P5ATransport with the real HdlServiceClient (UT-P5A-07..08)', () => {
  const okResult = result({ status: 'success', stage: 'done', message: 'Simulation finished.', stages: [stage('analysis', 0)], vcd: '$enddefinitions $end' });

  it('UT-P5A-07 sends POST /simulate with flat names and returns the converted job', async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const transport = new P5ATransport('http://127.0.0.1:8000/', async (url, init) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(okResult), { status: 200 });
    });
    const client = new HdlServiceClient(transport, { pollIntervalMs: 5, timeoutMs: 2000 });
    const job = await client.run(req);
    expect(job.status).toBe('succeeded');
    expect(job.artefacts[0].name).toBe('tb_counter.vcd');
    expect(calls[0].url).toBe('http://127.0.0.1:8000/simulate');
    expect((calls[0].body as { files: { name: string }[] }).files.map((f) => f.name)).toEqual(['counter.vhd', 'tb_counter.vhd']);
  });

  it('UT-P5A-08 network failure and unexpected replies become service failures; health maps', async () => {
    const down = new HdlServiceClient(new P5ATransport('http://127.0.0.1:8000', async () => { throw new Error('connection refused'); }), { pollIntervalMs: 5, timeoutMs: 2000 });
    const j1 = await down.run(req);
    expect(j1).toMatchObject({ status: 'failed', failure: { category: 'service' } });
    expect(j1.failure?.message).toContain('Is the P5 backend running?');
    await expect(down.health()).rejects.toThrow(/not reachable/);

    const odd = new HdlServiceClient(new P5ATransport('http://x', async () => new Response('<html>', { status: 502 })), { pollIntervalMs: 5, timeoutMs: 2000 });
    expect((await odd.run(req)).failure?.message).toContain('HTTP 502');

    const healthy = new HdlServiceClient(new P5ATransport('http://x', async () => new Response(JSON.stringify({ status: 'ok', docker: 'ok', image: 'present' }), { status: 200 })));
    expect(await healthy.health()).toMatchObject({ status: 'ok', contractVersion: '1.1' });
  });
});
