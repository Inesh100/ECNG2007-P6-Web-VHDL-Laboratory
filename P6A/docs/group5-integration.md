# P6 ↔ Group 5 integration (HDL Service Contract v1.1)

How the P6 Web VHDL Laboratory (Group 6: P6A editor, P6B run/results) works with Group 5's Cloud VHDL Services backend (P5A GHDL Execution Service, P5B VHDL Language-Service Gateway). Change records: **CR-P6A-01** (this document) and **CR-P6B-05** (`P6B/docs/change-log.md`).

Group 5's sources, which were read but not changed: [Group-5A](https://github.com/ECNG2007-3023/Group-5A) (`docs/hdl-service-contract-v1.md`) and [Group-5B](https://github.com/ECNG2007-3023/Group-5B) (`docs/language-service-contract.md`, `parent_main.py`).

## 1. How the parts connect

```
 P6A editor ── WebSocket, JSON-RPC 2.0 (LSP) ──▶ P5B  ws://127.0.0.1:8000/ws/language-service ──▶ VHDL-LS
     │ IF-P6-WS-01 shared workspace (unchanged)
 P6B run ───── HTTP POST {files, top, stop_time} ─▶ P5A  http://127.0.0.1:8000/simulate ──▶ GHDL in Docker
```

Group 5 runs both services in one FastAPI app (`parent_main.py`) on one port.

## 2. Agreed data standards

| Standard | Value | Where P6 handles it |
|---|---|---|
| Contract | HDL Service Contract **v1.1** (Group 5's texts) | P6B adapter reports `1.1`; P6B's internal working model stays `1.0` (CR-P6B-05) |
| File names | **Flat** names: letters, digits, `_ . -`, ending `.vhd`/`.vhdl`, no folders, unique | Shared workspace keeps `src/counter.vhd`, `tb/tb_counter.vhd`; P6A and P6B send `counter.vhd`, `tb_counter.vhd` (`flatNames.ts`, `p5aMapping.ts`) |
| Editor URIs | `file:///<name>`, e.g. `file:///counter.vhd` | `P6A/src/editor/monacoSetup.ts` (`fileUri`) |
| VHDL standard | **VHDL-2008** only | P6B's VHDL-93 option removed |
| Top entity | `tb_counter` (VHDL identifier) | unchanged |
| Stop time | number + `fs ps ns us ms sec`, e.g. `250ns` | unchanged |
| Positions | LSP: 0-based line/character (GHDL output: 1-based lines) | Monaco/LSP and P6B's GHDL parser |
| Language-service methods | initialize, initialized, didOpen, didChange (full text), didClose, completion, shutdown, exit. Others get `-32601` | The language client only uses what the server advertises; hover is simply not offered |
| Failure categories | P5A `analysis_error`→analysis, `elaboration_error`→elaboration, `runtime_error`→simulation, `timeout`/`memory_limit`→the stage where it stopped, `validation_error`/`internal_error`→service | `P6B/src/service/p5aMapping.ts` |

## 3. What changed in P6

**P6A (CR-P6A-01)**
- Editor files are `file:///counter.vhd` and `file:///tb_counter.vhd`. The built-in simulator maps both flat and older `/workspace/` URIs.
- **Back end** switch in the title bar: *Built-in simulators (offline)* or *Group 5 server (VHDL-LS + GHDL)*. It sets `?backend=group5`, which points the editor at P5B and the embedded P6B at P5A. `?p5=<url>` selects another backend address.
- The APPROVED SCENARIO tab explains that the ✔ checks are written for the built-in simulator. With Group 5, the scenario edit still loads, and the PROBLEMS panel shows VHDL-LS's own messages.

**P6B (CR-P6B-05)**
- `P5ATransport` + `p5aMapping`: P6B's existing client runs jobs on P5A's `POST /simulate` and converts the reply, covering the category, per-stage logs, clickable `file:line:col` problems, reports and the VCD in Surfer.
- Service settings has a new **Group 5 GHDL service (P5A)** option, and the start-up URL accepts `?service=p5a[&p5a=<url>]` and `?service=embedded`.
- VHDL-93 removed.

**Group 5:** nothing.

## 4. Known limits while connected to Group 5

| P6A with P5B | P6B with P5A |
|---|---|
| No hover (rejected by the contract) | No live stage-by-stage progress: one reply at the end, with every stage's output |
| No automatic completion after `.`; use Ctrl+Space | Up to ~2 min per run when P5A is busy (P6B waits 150 s) |
| Approved-scenario ✔ checks only with the built-in simulator | Fault injection only with the built-in simulator |
| Session closes after 5 min idle: press **Retry** | VHDL-2008 only |
| At most 8 sessions at once | Needs Docker Desktop running |

If the P6 site is ever served over `https`, the browser blocks `ws://` and `http://` calls, so Group 5 would need `wss://`/`https`. Running everything locally avoids this.

## 5. Run everything on one Windows machine

You need **Git**, **Node.js 22+**, **Python 3.12**, **Docker Desktop** and **VHDL-LS v0.88.0**. Use plain **Windows PowerShell** (not as administrator). Where `npm` is blocked by PowerShell's script policy, type `npm.cmd`.

### 5.1 One-time set-up

1. **Install the tools**
   - Python 3.12 from https://www.python.org/downloads/. Tick **Add python.exe to PATH**.
   - Docker Desktop from https://www.docker.com/products/docker-desktop/. Start it and wait until it says *Engine running*.
   - VHDL-LS: download `vhdl_ls-x86_64-pc-windows-msvc.zip` from https://github.com/VHDL-LS/rust_hdl/releases/tag/v0.88.0 and unzip it to `C:\tools`. Keep the `vhdl_libraries` folder next to `bin`.
   - Close and reopen PowerShell afterwards.

2. **Download Group 5's backend.** The two repositories must sit side by side:
   ```
   cd $HOME
   mkdir p5
   cd p5
   git clone https://github.com/ECNG2007-3023/Group-5A
   git clone https://github.com/ECNG2007-3023/Group-5B
   ```

3. **Build the GHDL image** (Docker Desktop must be running; takes a few minutes):
   ```
   cd $HOME\p5\Group-5A
   docker build -t p5a-ghdl ./docker
   ```

4. **Create the Python environment in Group-5B.** This uses the venv's Python directly, so PowerShell's script policy doesn't matter:
   ```
   cd $HOME\p5\Group-5B
   python -m venv venv
   .\venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

5. **Download our P6 branch:**
   ```
   cd $HOME
   git clone https://github.com/RhysesPieces123/ECNG2007-P6-Web-VHDL-Laboratory p6-group5
   cd p6-group5
   git checkout p5-integration
   cd P6B
   npm.cmd install
   npm.cmd run build
   cd ..\P6A
   npm.cmd install
   ```

### 5.2 Every time: start Group 5's backend (window 1)

```
cd $HOME\p5\Group-5B
$env:P5B_VHDL_LS_PATH = "C:\tools\vhdl_ls-x86_64-pc-windows-msvc\bin\vhdl_ls.exe"
.\venv\Scripts\python.exe -m uvicorn parent_main:app --port 8000
```

Leave it running. Check it in the browser:
- http://127.0.0.1:8000/health should show `{"status":"ok","docker":"ok","image":"present"}`
- http://127.0.0.1:8000/language-service/health should show `{"status":"ok","sessions":0}`

### 5.3 Every time: start P6 (window 2)

```
cd $HOME\p6-group5\P6A
npm.cmd run dev
```

Open **http://localhost:5174/?backend=group5**, or open http://localhost:5174/ and set **Back end → Group 5 server**.

If the dev server is slow loading Monaco, use `npm.cmd run build` then `npm.cmd run preview`, and open **http://localhost:4174/?backend=group5**.

## 6. Joint test checklist (IT-P5-01..08)

Results and screenshot evidence: [test-documentation-P6A.md](test-documentation-P6A.md) §4a.

| ID | Do | Expect |
|---|---|---|
| IT-P5-01 | Open `?backend=group5` | Status bar: **VHDL language service: ready** (tooltip: Group 5 language-service gateway). P6B's service pill: **Group 5 GHDL · http://127.0.0.1:8000**. Window 1 logs `WebSocket /ws/language-service [accepted]`, and `POST /simulate 200` after a run |
| IT-P5-02 | Reference files unchanged | PROBLEMS: no errors (VHDL-LS warnings allowed) |
| IT-P5-03 | Delete the `;` at the end of line 32 of `counter.vhd` (or **Scenarios → LSP-02**) | Red squiggle on line 32 from VHDL-LS (e.g. "Expected ';' or 'when'") |
| IT-P5-04 | With the `;` still missing, press **▶ Run** in P6B | Failure **analysis**, the problem points at `src/counter.vhd` line 32 (±1, per Group 5's SRS). The Console shows Group 5's `ghdl -a --std=08 counter.vhd tb_counter.vhd` and GHDL's error |
| IT-P5-05 | **Reset files**, then **▶ Run** | **Succeeded**. The waveform shows in P6B's preview and in Surfer; the run bar shows **Std: VHDL-2008** |
| IT-P5-06 | Type `cou` on a new line in the architecture and press **Ctrl+Space** | Completion list from VHDL-LS (includes `count`, `count_r`) |
| IT-P5-07 | Stop only VHDL-LS: `Stop-Process -Name vhdl_ls` (third PowerShell window). Then **Retry** | Within about 1 s: status **unavailable**, banner *"The language server stopped working (VHDL-LS process terminated unexpectedly)"*, editor still editable (P6A-FR-7). **Retry** returns to **ready**; `Get-Process vhdl_ls` shows a new process Id |
| IT-P5-08 | Stop window 1 (Ctrl+C) | Editor stays editable. Status: **unavailable** (connection closed). P6B **▶ Run**: failure **service**, "Could not reach Group 5's service … Is the P5 backend running?". Restart window 1, press **Retry**: ready again |

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| `/health` shows `"docker": "unavailable"` or `"image": "missing"` | Start Docker Desktop. Build the image (step 3). Restart window 1 |
| Language service **unavailable** right away, window 1 says *language_server_failure* | `P5B_VHDL_LS_PATH` is wrong or VHDL-LS isn't unzipped. Check the path, restart window 1, press **Retry** |
| `P5A (the Group-5A repository) was not found` | Group-5A and Group-5B must be in the same folder (`$HOME\p5`) |
| Squiggles appear but P6B shows the built-in simulator | Reload with `?backend=group5`, or choose **Group 5 GHDL service (P5A)** in P6B's service pill |
| Run waits a long time | P5A runs at most 4 jobs at once and has a 10 s limit per stage. Wait, or check window 1 |
| Status **unavailable** after a break | Group 5 closes idle sessions after 5 minutes. Press **Retry** |
