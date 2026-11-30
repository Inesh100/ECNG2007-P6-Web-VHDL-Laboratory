/**
 * UT-LSC-01..04: language-client settings, status indicator model (DE-A-05)
 * and the Problems list.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMEOUT_MS, describeLsConfig, p6bFrameUrl, parseBackend, parseLsConfig, searchForBackend } from '../../src/lsp/config';
import { STATUS_OFF, connecting, fatalLanguageServiceError, ready, reasonOf, unavailable, withTimeout } from '../../src/lsp/status';
import { MARKER_SEVERITY, severityFromMarker, sortProblems, summarize, type ProblemItem } from '../../src/editor/problems';

describe('parseLsConfig (UT-LSC-01)', () => {
  it('defaults to the in-browser worker simulator', () => {
    expect(parseLsConfig('')).toEqual({ transport: 'worker', fault: 'none', timeoutMs: DEFAULT_TIMEOUT_MS, group5: false });
  });
  it('accepts a WebSocket language server, faults and a timeout', () => {
    expect(parseLsConfig('?lsp=ws://localhost:8790/vhdl&lspFault=crash&lspTimeout=1500')).toEqual({
      transport: 'websocket',
      url: 'ws://localhost:8790/vhdl',
      fault: 'crash',
      timeoutMs: 1500,
      group5: false,
    });
    expect(parseLsConfig('?lspFault=bogus').fault).toBe('none');
    expect(parseLsConfig('?lsp=off&lspFault=error')).toEqual({ transport: 'off', fault: 'none', timeoutMs: DEFAULT_TIMEOUT_MS, group5: false });
  });
  it('describes the connection for the status tooltip', () => {
    expect(describeLsConfig(parseLsConfig(''))).toContain('Web Worker');
    expect(describeLsConfig(parseLsConfig('?lsp=wss://p5.example/ls&lspFault=timeout'))).toBe('language server at wss://p5.example/ls, injected fault: timeout');
  });
});

describe('Group 5 back end (UT-LSC-05, CR-P6A-01)', () => {
  it('?backend=group5 points the editor at Group 5 gateway on 127.0.0.1:8000', () => {
    expect(parseBackend('')).toEqual({ backend: 'simulators', p5Http: 'http://127.0.0.1:8000', p5Ws: 'ws://127.0.0.1:8000/ws/language-service' });
    const c = parseLsConfig('?backend=group5');
    expect(c).toMatchObject({ transport: 'websocket', url: 'ws://127.0.0.1:8000/ws/language-service', group5: true });
    expect(describeLsConfig(c)).toContain('Group 5 language-service gateway');
    expect(parseLsConfig('?lsp=p5&p5=http://10.0.0.5:9000/')).toMatchObject({ url: 'ws://10.0.0.5:9000/ws/language-service', group5: true });
    expect(parseLsConfig('?backend=group5&lsp=off').transport).toBe('off'); // explicit lsp wins
  });

  it('the P6B frame follows the back end', () => {
    const sim = p6bFrameUrl('', 'http://localhost:5174/');
    expect(sim.href).toBe('http://localhost:5174/P6B/index.html?workspace=shared&service=embedded');
    const g5 = p6bFrameUrl('?backend=group5&p5=https://p5.example.org', 'http://localhost:5174/');
    expect(g5.searchParams.get('service')).toBe('p5a');
    expect(g5.searchParams.get('p5a')).toBe('https://p5.example.org');
    expect(g5.searchParams.get('workspace')).toBe('shared');
  });

  it('switching back end keeps unrelated parameters and drops per-back-end ones', () => {
    expect(searchForBackend('?run=0&lsp=p5&scenario=LSP-02', 'group5')).toBe('?run=0&backend=group5');
    expect(searchForBackend('?backend=group5&p5=http://x', 'simulators')).toBe('?p5=http%3A%2F%2Fx');
    expect(searchForBackend('?backend=group5', 'simulators')).toBe('');
  });
});

describe('status (UT-LSC-02, DE-A-05)', () => {
  it('only the unavailable state offers Retry, and it says editing still works', () => {
    for (const s of [STATUS_OFF, connecting('x'), ready('x')]) expect(s.canRetry).toBe(false);
    const u = unavailable('The connection was refused');
    expect(u).toMatchObject({ state: 'unavailable', canRetry: true });
    expect(u.detail).toContain('Editing still works');
  });
  it('turns thrown values into readable reasons', () => {
    expect(reasonOf(new Error('boom'))).toBe('boom');
    expect(reasonOf('plain')).toBe('plain');
    expect(reasonOf({ message: 'obj' })).toBe('obj');
    expect(reasonOf(undefined)).toBe('Unknown language-service error');
  });
  it('withTimeout rejects slow promises and passes fast ones (UT-LSC-03)', async () => {
    expect(await withTimeout(Promise.resolve(7), 50, "slow")).toBe(7);
    let msg = '';
    await withTimeout(new Promise(() => undefined), 10, 'timed out').catch((e: Error) => (msg = e.message));
    expect(msg).toBe('timed out');
  });
});

describe('fatal server errors (UT-LSC-06, P6A-FR-7, CR-P6A-01)', () => {
  // Shapes and texts from Group-5B gateway/connection.py and its contract's "Errors" table.
  const err = (code: number, message: string, category: string, detail: string, id: number | null = null) => ({
    jsonrpc: '2.0',
    id,
    error: { code, message, data: { status: 'failed', category, stage: 'language_service', detail } },
  });
  const NEW_SESSION = 'Send initialize to start a new session.';

  it('VHDL-LS died, hung, or the session was closed: unavailable', () => {
    expect(fatalLanguageServiceError(err(-32603, 'VHDL-LS process terminated unexpectedly', 'language_server_failure', NEW_SESSION))).toContain('stopped working');
    expect(fatalLanguageServiceError(err(-32603, 'VHDL-LS stopped responding and the process was terminated', 'language_server_failure', NEW_SESSION, 7))).toContain('stopped responding');
    expect(fatalLanguageServiceError(err(-32603, 'VHDL-LS process terminated unexpectedly', 'language_server_failure', 'The VHDL-LS process is no longer running. ' + NEW_SESSION, 9))).toBeDefined();
    expect(fatalLanguageServiceError(err(-32603, 'Session closed after being idle', 'session_error', NEW_SESSION))).toContain('closed by the server');
  });

  it('one refused request, ordinary errors, results and notifications: not fatal', () => {
    expect(fatalLanguageServiceError(err(-32603, 'VHDL-LS could not answer the request', 'language_server_failure', 'invalid position', 4))).toBeUndefined();
    expect(fatalLanguageServiceError(err(-32601, 'Method not supported: textDocument/hover', 'unsupported_method', 'hover is not approved', 3))).toBeUndefined();
    expect(fatalLanguageServiceError(err(-32602, 'Invalid params', 'invalid_params', 'File not open', 5))).toBeUndefined();
    expect(fatalLanguageServiceError({ jsonrpc: '2.0', id: 2, result: { isIncomplete: false, items: [] } })).toBeUndefined();
    expect(fatalLanguageServiceError({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: {} })).toBeUndefined();
    expect(fatalLanguageServiceError(undefined)).toBeUndefined();
  });
});

describe('problems (UT-LSC-04)', () => {
  const p = (path: string, line: number, severity: ProblemItem['severity']): ProblemItem => ({ path, line, column: 1, severity, message: 'm' });
  it('maps Monaco marker severities', () => {
    expect(severityFromMarker(MARKER_SEVERITY.Error)).toBe('error');
    expect(severityFromMarker(MARKER_SEVERITY.Warning)).toBe('warning');
    expect(severityFromMarker(MARKER_SEVERITY.Info)).toBe('info');
  });
  it('counts and orders like VS Code', () => {
    const items = [p('tb/tb_counter.vhd', 1, 'error'), p('src/counter.vhd', 9, 'warning'), p('src/counter.vhd', 2, 'error')];
    expect(summarize(items)).toEqual({ errors: 2, warnings: 1 });
    expect(sortProblems(items, ['src/counter.vhd', 'tb/tb_counter.vhd']).map((i) => `${i.path}:${i.line}`)).toEqual([
      'src/counter.vhd:2',
      'src/counter.vhd:9',
      'tb/tb_counter.vhd:1',
    ]);
  });
});
