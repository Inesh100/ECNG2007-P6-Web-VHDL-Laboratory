/**
 * Back-end and language-service settings, read from the page URL.
 *
 * One switch picks the back end for the whole lab (CR-P6A-01):
 *   (default)          built-in simulators: P6A's language-service simulator
 *                      in a Web Worker, P6B's in-browser GHDL simulator
 *   ?backend=group5    Group 5's P5 backend: P5B gateway (VHDL-LS) for the
 *                      editor, P5A (GHDL) for P6B's runs
 *   ?p5=<http url>     where Group 5's backend runs (default http://127.0.0.1:8000)
 *
 * Finer control, for testing:
 *   ?lsp=ws://host:port/path  any LSP-over-WebSocket server (overrides the back end)
 *   ?lsp=p5                   Group 5's gateway for the editor only
 *   ?lsp=off                  no language service (editor only)
 *   ?lspFault=refuse|timeout|error|crash   fault injection for IT-LSP-02
 *   ?lspTimeout=<ms>          start-up timeout (default 5000)
 *
 * Kept free of browser and Monaco imports so it can be unit-tested.
 */

export type LsTransport = 'worker' | 'websocket' | 'off';
export type LsFault = 'none' | 'refuse' | 'timeout' | 'error' | 'crash';
export type Backend = 'simulators' | 'group5';

export interface LsConfig {
  transport: LsTransport;
  /** WebSocket URL when transport is 'websocket'. */
  url?: string;
  fault: LsFault;
  timeoutMs: number;
  /** True when the WebSocket URL is Group 5's P5B gateway. */
  group5: boolean;
}

export interface BackendConfig {
  backend: Backend;
  /** Group 5's backend, e.g. http://127.0.0.1:8000 (P5A REST). */
  p5Http: string;
  /** Group 5's language-service WebSocket (P5B). */
  p5Ws: string;
}

const FAULTS: readonly LsFault[] = ['none', 'refuse', 'timeout', 'error', 'crash'];
export const DEFAULT_TIMEOUT_MS = 5000;
export const P5_DEFAULT_HTTP = 'http://127.0.0.1:8000';
export const P5_LS_PATH = '/ws/language-service';

/** http://127.0.0.1:8000/ -> ws://127.0.0.1:8000/ws/language-service */
export function p5WebSocketUrl(http: string): string {
  let base = http.trim().replace(/^http/i, 'ws');
  while (base.endsWith('/')) base = base.slice(0, -1);
  return base + P5_LS_PATH;
}

export function parseBackend(search: string): BackendConfig {
  const p = new URLSearchParams(search);
  const raw = (p.get('p5') ?? '').trim();
  const p5Http = /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : P5_DEFAULT_HTTP;
  const backend: Backend = (p.get('backend') ?? '').trim().toLowerCase() === 'group5' ? 'group5' : 'simulators';
  return { backend, p5Http, p5Ws: p5WebSocketUrl(p5Http) };
}

export function parseLsConfig(search: string): LsConfig {
  const p = new URLSearchParams(search);
  const be = parseBackend(search);
  const lsp = (p.get('lsp') ?? '').trim();
  const faultParam = (p.get('lspFault') ?? 'none').trim().toLowerCase() as LsFault;
  const fault = FAULTS.includes(faultParam) ? faultParam : 'none';
  const t = Number(p.get('lspTimeout'));
  const timeoutMs = Number.isFinite(t) && t > 0 ? t : DEFAULT_TIMEOUT_MS;

  if (lsp === 'off') return { transport: 'off', fault: 'none', timeoutMs, group5: false };
  if (/^wss?:\/\//i.test(lsp)) return { transport: 'websocket', url: lsp, fault, timeoutMs, group5: lsp === be.p5Ws };
  if (lsp.toLowerCase() === 'p5' || (lsp === '' && be.backend === 'group5')) {
    return { transport: 'websocket', url: be.p5Ws, fault, timeoutMs, group5: true };
  }
  return { transport: 'worker', fault, timeoutMs, group5: false };
}

/** Human description shown in the status bar tooltip. */
export function describeLsConfig(c: LsConfig): string {
  const where =
    c.transport === 'worker'
      ? 'in-browser language-service simulator (Web Worker)'
      : c.transport === 'websocket'
        ? c.group5
          ? `Group 5 language-service gateway (VHDL-LS) at ${c.url}`
          : `language server at ${c.url}`
        : 'language service turned off';
  return c.fault === 'none' ? where : `${where}, injected fault: ${c.fault}`;
}

/**
 * URL for the P6B Run & Results frame: P6B reads this editor's shared
 * workspace, and uses Group 5's P5A or its own simulator to match the back end.
 */
export function p6bFrameUrl(search: string, pageHref: string, configured = './P6B/index.html'): URL {
  const p = new URLSearchParams(search);
  const url = new URL(p.get('p6b') || configured, pageHref);
  const be = parseBackend(search);
  url.searchParams.set('workspace', 'shared');
  if (be.backend === 'group5') {
    url.searchParams.set('service', 'p5a');
    url.searchParams.set('p5a', be.p5Http);
  } else {
    url.searchParams.set('service', 'embedded');
  }
  return url;
}

/** Page search string for switching the whole lab to another back end. */
export function searchForBackend(search: string, backend: Backend): string {
  const p = new URLSearchParams(search);
  for (const k of ['backend', 'lsp', 'lspFault', 'scenario']) p.delete(k);
  if (backend === 'group5') p.set('backend', 'group5');
  const s = p.toString();
  return s ? `?${s}` : '';
}
