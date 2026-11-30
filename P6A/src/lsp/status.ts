/**
 * Language-service status shown by the status indicator, DE-A-05 (P6A-FR-7).
 *
 * The editor never depends on this state: whatever it says, the Monaco editor
 * stays editable and keeps publishing the workspace. Only diagnostics,
 * completion and hover depend on the language service.
 */

export type LsState = 'off' | 'connecting' | 'ready' | 'unavailable';

export interface LsStatus {
  state: LsState;
  /** Short text for the status bar. */
  text: string;
  /** Longer explanation for the tooltip / banner. */
  detail?: string;
  /** Can the user press Retry? */
  canRetry: boolean;
}

export const STATUS_OFF: LsStatus = { state: 'off', text: 'VHDL language service: off', canRetry: false };

export function connecting(where: string): LsStatus {
  return { state: 'connecting', text: 'VHDL language service: connecting…', detail: where, canRetry: false };
}

export function ready(where: string): LsStatus {
  return { state: 'ready', text: 'VHDL language service: ready', detail: where, canRetry: false };
}

export function unavailable(reason: string): LsStatus {
  return {
    state: 'unavailable',
    text: 'VHDL language service unavailable',
    detail: `${reason}. Editing still works; diagnostics and completion are paused until the service is back.`,
    canRetry: true,
  };
}

/** Turns any thrown value into a short reason sentence. */
export function reasonOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'Unknown language-service error';
}

/**
 * P6A-FR-7 with Group 5's gateway (CR-P6A-01): when VHDL-LS dies or hangs, or
 * the gateway closes the session, the gateway sends a JSON-RPC error (often
 * with "id": null) but may keep the WebSocket open. The connection then looks
 * alive while diagnostics have stopped, so incoming messages are checked here.
 *
 * Returns a reason when the message says the session is over, otherwise
 * undefined. A single refused request (the session carries on) and ordinary
 * errors such as an unsupported method or bad params are NOT fatal.
 *
 * Group 5 texts (Group-5B gateway/connection.py, contract "Errors"):
 *   -32603 language_server_failure "VHDL-LS process terminated unexpectedly"
 *   -32603 language_server_failure "VHDL-LS stopped responding and the process was terminated"
 *   -32603 session_error           "Session closed after being idle"
 *   detail of all three: "... Send initialize to start a new session."
 */
export function fatalLanguageServiceError(message: unknown): string | undefined {
  if (typeof message !== 'object' || message === null) return undefined;
  const error = (message as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return undefined;
  const e = error as { code?: unknown; message?: unknown; data?: unknown };
  if (e.code !== -32603) return undefined;
  const text = typeof e.message === 'string' ? e.message : '';
  const data = (typeof e.data === 'object' && e.data !== null ? e.data : {}) as { category?: unknown; detail?: unknown };
  const category = typeof data.category === 'string' ? data.category : '';
  const detail = typeof data.detail === 'string' ? data.detail : '';
  if (category !== 'language_server_failure' && category !== 'session_error') return undefined;

  const sessionOver = /send initialize/i.test(detail) || /terminated|stopped responding|closed after being idle|no longer running/i.test(text);
  if (!sessionOver) return undefined;
  return category === 'session_error'
    ? `The language-service session was closed by the server (${text || 'session ended'})`
    : `The language server stopped working (${text || 'VHDL-LS failure'})`;
}

/** Rejects after `ms` with `message` unless `p` settles first. */
export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
