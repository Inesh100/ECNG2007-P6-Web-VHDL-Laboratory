# P6A Test Documentation

Covers P6A's unit and integration tests and the browser system tests. It also lists P6A's part of the System Integration Test Specification v1.0 (IT-SEAM-02, IT-SEAM-03, IT-LSP-01, IT-LSP-02), which was blocked there because DE-A-04, DE-A-05 and DE-A-06 did not exist yet.

## 1. Environment

| Item | Baseline |
|---|---|
| Runtime | Node.js 22, npm 10 |
| Unit / integration | Vitest 5, Node environment (`npm test`) |
| Language service | P6A language-service simulator (Worker in the browser, Node WebSocket via `npm run lsp-server`) |
| Seam reader | Recording BroadcastChannel reader; P6B's real `SharedWorkspace` adapter (read-only import) |
| Browser | Current Chromium, Firefox or Edge; `npm run build:lab` + `npm run preview` |

## 2. Automated tests (`npm test`)

| File | Tests | What it checks | Requirements |
|---|---|---|---|
| `tests/unit/analyzer.test.ts` | UT-LS-01..06 | Lexer; reference files are clean; each check (`;`, blocks, names, undeclared, parens, case-insensitivity); symbol table | P6A-FR-4, P6A-FR-5 |
| `tests/unit/scenarios.test.ts` | IT-LSP-01 (fixture level) | Every approved scenario LSP-01..12 gives exactly its approved diagnostics / completions / hover | P6-AC1.2, P6A-FR-4 |
| `tests/unit/completion.test.ts` | UT-LS-07..09 | Ranking, snippets, `all` after a package, hover on ports and library names | P6-StR1.2, P6A-UR-2 |
| `tests/unit/workspaceStore.test.ts` | UT-WSA-01..05 | Snapshot shape, `revision + 1` per edit, diagnostics with the same revision, fixed file model, both transports, readers cannot write (R1) | P6A-FR-6, P6A-IR-1 |
| `tests/unit/lspSupport.test.ts` | UT-LSC-01..06 | URL settings, status model and Retry, timeout helper, Problems ordering; Group 5 back-end switch and P6B frame URL; server-reported fatal errors (VHDL-LS died/hung, session closed) switch to unavailable | P6A-FR-7, CR-P6A-01 |
| `tests/integration/languageServer.test.ts` | IT-LSP-01 / IT-LSP-02 (server side) | LSP capabilities; publishes each scenario after `didChange` within 1.0 s; completion/hover requests; unopened files; `didClose`; `timeout`, `error` and `crash` faults | P6A-FR-5, P6A-FR-7, P6A-PR-1 |
| `tests/integration/seam.test.ts` | IT-SEAM-02; IT-SEAM-03 (code level) | Recording reader procedure from SIT §3.2; P6A writer with P6B's real reader, same page and BroadcastChannel only (`?workspace=shared`) | P6A-FR-6, P6B-FR-03/18, P6-StR4.1 |
| `tests/unit/flatNames.test.ts` | UT-FN-01..02 | Flat names for Group 5: mapping both ways, uniqueness, Group 5's name rule | CR-P6A-01 |
| `tests/integration/p6bFixtures.test.ts` | IT-AGREE-01 | P6A shows errors for exactly the P6B HDL cases that fail at analysis (HDL-02, HDL-03), and none for HDL-01, 04-08 | P6-StR4.1 |

## 3. System tests (browser)

Run on `npm run build:lab && npm run preview` (http://localhost:4174), unless a different URL is given.

| ID | Procedure | Expected result | Requirements |
|---|---|---|---|
| SYS-A-01 | Open the page | Explorer lists `src/counter.vhd` and `tb/tb_counter.vhd`. Both tabs open. VHDL is highlighted. The status bar shows **ready**. `ⓧ 0 ⚠ 0` | P6A-FR-1, FR-2, P6-AC1.1 |
| SYS-A-02 | Type, select, cut/paste, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+/` in both files; switch tabs | All work as in VS Code. Undo history is kept per file across tab switches. `rev` in the status bar goes up by one per edit, and not on a tab switch | P6A-FR-3, P6A-UR-1 |
| SYS-A-03 | Scenarios ▾ → LSP-02 … LSP-08 | Squiggle on the approved line. Hover shows the approved message. PROBLEMS lists it. APPROVED SCENARIO shows **✔ matches** | P6-AC1.2, P6A-FR-4 |
| SYS-A-04 | Scenarios ▾ → LSP-09, LSP-10, LSP-11 | The completion popup opens with the approved items | P6-AC1.2 |
| SYS-A-05 | Scenarios ▾ → LSP-12 | The hover shows `signal count_r : unsigned(WIDTH - 1 downto 0)` | P6-AC1.2 |
| SYS-A-06 | Delete a `;`, stop typing, time it | The squiggle appears within 1.0 s after a 500 ms pause | P6A-PR-1 |
| SYS-A-07 | Open with `?lspFault=refuse`, then `timeout`, `error`, `crash` | The editor stays editable. The banner and status bar say **unavailable** with the reason (`crash`: after about 3 s). **Retry** on a normal URL clears it | P6A-FR-7, IT-LSP-02 |
| SYS-A-08 | `npm run lsp-server`, open `?lsp=ws://localhost:8790/vhdl`, repeat SYS-A-03; stop the server | Same results over WebSocket. Stopping the server gives **unavailable** | P6A-FR-5, P6A-DC-02 |

## 4. P6A part of the System Integration Test Specification v1.0

| SIT test | P6A coverage | How to run |
|---|---|---|
| IT-SEAM-02 | Automated: `tests/integration/seam.test.ts` (recording reader on `p6-workspace-v1`: initial snapshot, one character, undo, tab switch, request-snapshot) | `npm test` |
| IT-SEAM-03 | Automated at code level (P6A writer → P6B `SharedWorkspace`). End to end in the browser: open the lab, remove the `;` at `src/counter.vhd` line 32 (or load LSP-02), press **Simulate ▶** in the P6B panel → **Analysis failure** on line 32, with P6B showing P6A's revision. **Reset files**, Simulate → **Succeeded**. Open the Surfer tab → reference waveform | `npm run build:lab && npm run preview` |
| IT-LSP-01 | Automated at fixture and protocol level; browser: SYS-A-03..06 | `npm test`; browser |
| IT-LSP-02 | Automated server side (timeout, error, crash); browser: SYS-A-07 (all four faults incl. refuse) | `npm test`; browser |

Open item R-02 (file model mismatch) is closed: P6A now uses `src/counter.vhd`, `tb/tb_counter.vhd`, top `tb_counter`, as in IF-P6-WS-01.

## 4a. Joint tests with Group 5 (CR-P6A-01, CR-P6B-05)

Procedures: [group5-integration.md](group5-integration.md) §6. P6B's adapter also has its own unit tests UT-P5A-01..08 (`P6B/tests/unit/p5a.test.ts`).

**Environment:** Windows 11 laptop, one machine. Group 5 combined backend (Group-5A + Group-5B `parent_main.py`, `uvicorn` on port 8000) with Docker Desktop (image `p5a-ghdl`) and VHDL-LS v0.88.0. P6 branch `p5-integration` at commit `2dec549`, `npm run dev` (P6A at http://localhost:5174/?backend=group5, P6B embedded at `/P6B/`). Microsoft Edge.

**Tester:** Rhys Samsundar (P6A). **Date:** 29–30 Nov 2026.

| ID | Requirement(s) | Observed result | Verdict |
|---|---|---|---|
| IT-P5-01 | P6A-FR-5, DC-02; P6B-IR-03 | Back end "Group 5 server (VHDL-LS + GHDL)", status **ready**, P6B pill **Group 5 GHDL · http://127.0.0.1:8000**. Group 5's server log shows `WebSocket /ws/language-service [accepted]`, `connection open`, `OPTIONS /simulate 200`, `POST /simulate 200` | Pass |
| IT-P5-02 | P6A-FR-4 | Reference files: PROBLEMS "No problems have been detected", `ⓧ 0 ⚠ 0` | Pass |
| IT-P5-03 | P6A-FR-4, PR-1, UR-1/2 | Missing `;`: squiggle on line 32; PROBLEMS *"Expected ';' or 'when'"*, source `vhdl ls`, `src/counter.vhd` Ln 32, Col 37 | Pass |
| IT-P5-04 | P6B-FR-04, FR-06, FR-11; P6-AC4.1 | P6B **ANALYSIS FAILURE**, GHDL *"';' expected at end of signal assignment"* at `src/counter.vhd:32:37` (same position as VHDL-LS). Console: `$ ghdl -a --std=08 counter.vhd tb_counter.vhd` (flat names, VHDL-2008) | Pass |
| IT-P5-05 | P6B-FR-10, FR-12, FR-13; P6-AC4.1 | After Reset: Analysis ✓ Elaboration ✓ Simulation ✓ Done, **SUCCEEDED** "Simulation completed (Group 5 GHDL service)", ~9 s, Std VHDL-2008. Surfer: `rst` high 0–20 ns, `en` high ~20–180 ns, `count`/`count_r` 0→f→0, ends at 250 ns, including internal `dut.*` signals | Pass |
| IT-P5-06 | P6A-FR-4, UR-1/2 | `cou` + Ctrl+Space: VHDL-LS offers `count` ("port 'count' : out"), `count_r`, `tb_counter` instantiation template | Pass |
| IT-P5-07 | P6A-FR-7 | `Get-Process vhdl_ls` Id 10532, `Stop-Process -Name vhdl_ls`: status bar red **VHDL language service unavailable**, banner *"The language server stopped working (VHDL-LS process terminated unexpectedly). Editing still works …"*, editor editable, P6B result unaffected. **Retry**: **ready**; new VHDL-LS process Id 6648 | Pass |
| IT-P5-08 | P6A-FR-7, P6B-FR-09 | Not run (optional: whole backend stopped) | Not Run |

**Screenshot evidence** (kept by the tester, named by date and time; times are local, UTC−4):

| # | Time | Shows | Supports |
|---|---|---|---|
| S-01 | 29 Nov 23:23 | `docker build -t p5a-ghdl ./docker` finished (`naming to docker.io/library/p5a-ghdl`) | Environment |
| S-02 | 30 Nov 00:15 | http://127.0.0.1:8000/health: `{"status":"ok","docker":"ok","image":"present"}` | Environment |
| S-03 | 30 Nov 00:16 | http://127.0.0.1:8000/language-service/health: `{"status":"ok","sessions":1}` | Environment, P6A-DC-05 |
| S-04 | 30 Nov 00:17 | `git log --oneline -1`: `2dec549 (HEAD -> p5-integration, origin/p5-integration)` | Version under test |
| S-05 | 29 Nov 23:45 | Lab on Group 5 back end: status **ready**, P6B pill Group 5 GHDL, **SUCCEEDED**, Std VHDL-2008, no problems | IT-P5-01, 02, 05 |
| S-06 | 30 Nov 00:07 | Group 5 server log: `WebSocket /ws/language-service [accepted]`, `POST /simulate 200` | IT-P5-01 |
| S-07 | 30 Nov 00:13 | VHDL-LS error Ln 32, Col 37 and P6B **ANALYSIS FAILURE** at `src/counter.vhd:32:37` | IT-P5-03, 04 |
| S-08 | 30 Nov 00:15 | P6B Console: `$ ghdl -a --std=08 counter.vhd tb_counter.vhd` and GHDL's error with `^` marker | IT-P5-04 |
| S-09 | 30 Nov 00:12 | Surfer: `clk`, `rst`, `en`, `count` 0→f→0 over 250 ns | IT-P5-05 |
| S-10 | 29 Nov 23:57 | Completion popup: `count`, `count_r`, `tb_counter` template | IT-P5-06 |
| S-11 | 30 Nov 00:10 | PowerShell: `Get-Process vhdl_ls` (Id 10532), `Stop-Process`, new process (Id 6648) | IT-P5-07 |
| S-12 | 29 Nov 23:55 | Red status **unavailable** and banner with reason, editor usable | IT-P5-07 |
| S-13 | 29 Nov 23:56 | **ready** again after Retry | IT-P5-07 |

S-12 and S-13 are from the first run of the same branch (29 Nov); S-11 repeats the stop/restart on 30 Nov.

## 5. Execution record

| Run | Date | Result |
|---|---|---|
| Unit + integration (8 files) | 25 Nov 2026 | 68/68 passed. Executed offline with the Node 22 test runner and TypeScript 7.0.2, because npm packages could not be installed in the authoring environment. CI runs the same files with Vitest on every push |
| TypeScript (core modules and tests) | 25 Nov 2026 | 0 errors (`tsc` 7.0.2, strict) |
| Browser system tests SYS-A-01..08, IT-SEAM-03 (browser) | — | **Not Run**: to be run by the P6A team after `npm install` (see §3) |
| Unit + integration after Group 5 changes (CR-P6A-01) | 29 Nov 2026 | 73/73 passed (offline Node runner); P6B UT-P5A-01..08: 11/11 passed |
| Joint tests with Group 5, IT-P5-01..08 | 29–30 Nov 2026 | IT-P5-01..07 **passed** against Group 5's real backend (VHDL-LS + GHDL); IT-P5-08 not run. Evidence: §4a, screenshots S-01..S-13 |

## 6. Regression scope

| If this changes | Rerun |
|---|---|
| Reference files or scenarios | `scenarios.test.ts`, `languageServer.test.ts`, `p6bFixtures.test.ts`, SYS-A-03..05 |
| IF-P6-WS-01 fields or rules | `workspaceStore.test.ts`, `seam.test.ts`, IT-SEAM-03 |
| monaco-languageclient / Monaco versions | `npm run build`, SYS-A-01..08 |
| Language-service checks | `analyzer.test.ts`, `p6bFixtures.test.ts` |
