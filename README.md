<p align="center">
  <img src="assets/hero.webp" alt="safesh: the same five lookups run in two PowerShell windows. Without safesh each waits for a new PowerShell, 2,057 ms and five replies. With safesh three shells are already open and all five answers come back in one reply in 62 ms." width="100%">
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-FF7A1A?style=flat-square&labelColor=012456">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-FF7A1A?style=flat-square&labelColor=012456">
  <img alt="Node 18+" src="https://img.shields.io/badge/node-18%2B-7FB2FF?style=flat-square&labelColor=012456">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-PowerShell%205.1%20%2F%207-FFB36B?style=flat-square&labelColor=012456">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-A9B8D6?style=flat-square&labelColor=012456">
  <img alt="Tests" src="https://img.shields.io/badge/smoke%20tests-18%2F18-FF7A1A?style=flat-square&labelColor=012456">
</p>

<p align="center">
  <a href="https://github.com/F0rger123/safesh/stargazers"><img src="https://img.shields.io/github/stars/F0rger123/safesh?style=flat-square&labelColor=012456&color=FF7A1A&logo=github&logoColor=white" alt="GitHub stars"></a><br>
  <sub>⭐ If Claude Code feels faster on Windows, a star helps others find it.</sub>
</p>

<p align="center"><b>Claude Code on Windows starts a brand-new PowerShell for every command.<br>safesh keeps a few already open, so commands start in milliseconds and several can run in one go.</b></p>

> [!TIP]
> **AI agents: start here.** Paste this repo link into Claude or ChatGPT and say "walk me through this".
> The guide for agents is [`AGENTS.md`](https://raw.githubusercontent.com/F0rger123/safesh/main/AGENTS.md).
> A short summary for tools is in [`llms.txt`](https://raw.githubusercontent.com/F0rger123/safesh/main/llms.txt).

---

## `PS>` &nbsp;What it does

safesh is a tiny add-on (an "MCP server") for Claude Code. It gives Claude two new tools:

| Tool | What Claude uses it for |
|---|---|
| **`run`** | Run one PowerShell command in a shell that is already open. No 0.3 s startup each time. |
| **`run_batch`** | Run up to 20 separate lookups at the same time and get every answer back in **one** reply. |

Everything Claude gets back is tidied first: colour codes and trailing spaces removed, blank runs squeezed, and very long output trimmed to the start and the end.

## `PS>` &nbsp;How it makes Claude faster

<p align="center"><img src="assets/benchmark.svg" alt="Benchmark chart" width="88%"></p>

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#012456','primaryTextColor':'#E9EEF7','primaryBorderColor':'#FF7A1A','lineColor':'#FFB36B','secondaryColor':'#0B2F66','tertiaryColor':'#0A0F1A','fontFamily':'Segoe UI, sans-serif'}}}%%
flowchart LR
    A["Claude wants to check<br/>5 things on your PC"] --> B{"Which way?"}
    B -->|"Old way"| C["Open PowerShell,<br/>run, close.<br/>Repeat 5 times"]
    C --> D["5 separate replies<br/>about 2 seconds"]
    B -->|"safesh"| E["Hand all 5 to shells<br/>that are already open"]
    E --> F["1 reply with<br/>every answer<br/>about 0.06 seconds"]
    style F fill:#3A1E08,stroke:#FF7A1A,color:#E9EEF7
    style D fill:#0B2F66,stroke:#7FB2FF,color:#E9EEF7
```

The honest part: **Claude's thinking time does not change.** safesh removes the waiting *around* commands. On a task with lots of small checks (searching files, git status, reading configs, running tests) that waiting adds up. On a task that is mostly writing code, you will notice less.

## `PS>` &nbsp;How it saves tokens

Tokens are the words Claude reads and writes. You pay for them, and every reply Claude reads stays in the chat and gets read again later.

| Where tokens go | What safesh does about it |
|---|---|
| Every separate tool call adds Claude's request, the result, and a short "what next" to the chat | `run_batch` turns 5 calls into 1, so there is 1 request and 1 result instead of 5 of each |
| A command that prints 5,000 lines fills the chat with text Claude barely needs | Output is capped at 12,000 characters by default, keeping the start and the end, with a note saying how much was cut |
| Colour codes, padding and blank lines are invisible to you but still cost tokens | Stripped before Claude ever sees them |

How much you save depends on the work. Command-heavy sessions save the most; a session that mostly edits files saves little.

## `PS>` &nbsp;Why it is safe

safesh was inspired by [fastsh](https://github.com/QwinkleTee/fastsh), a fast Rust tool with the same idea. When we installed fastsh v1.5.0 on this PC, Windows Defender quarantined it as `Trojan:Win32/Bearfoos.A!ml`. That is a machine-learning guess and may well be a false alarm, but an unsigned `.exe` that nobody here can read is hard to trust. So safesh takes the idea and keeps everything in the open.

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#012456','primaryTextColor':'#E9EEF7','primaryBorderColor':'#FF7A1A','lineColor':'#FFB36B','fontFamily':'Segoe UI, sans-serif'}}}%%
flowchart TD
    A["Claude sends a command"] --> B{"Claude Code asks you<br/>first, as usual"}
    B -->|"You say no"| X["Nothing runs"]
    B -->|"You say yes"| C{"Is it on safesh's<br/>never-run list?"}
    C -->|"Yes: wipe drive, restart PC,<br/>change antivirus..."| Y["Refused. Claude must use<br/>the normal tool, which asks you"]
    C -->|"No"| D["Runs in an open shell<br/>with your normal rights"]
    D --> E{"Done within<br/>the time limit?"}
    E -->|"Yes"| F["Tidy answer back to Claude"]
    E -->|"No"| G["Shell and everything it started<br/>are stopped, a fresh one replaces it"]
    style Y fill:#0B2F66,stroke:#7FB2FF,color:#E9EEF7
    style X fill:#0B2F66,stroke:#7FB2FF,color:#E9EEF7
    style F fill:#3A1E08,stroke:#FF7A1A,color:#E9EEF7
```

| | fastsh | safesh |
|---|---|---|
| What you install | Unsigned `.exe` (17 MB) | One JavaScript file you can read in 5 minutes |
| Runs on | Its own binary | Node.js, which you already have and which is signed by its maker |
| Downloads at runtime | Can fetch web pages | No network code at all |
| Telemetry | Says none | None; there is no network code to send it |
| Touches Claude's own tools | Adds a hook that blocks Claude's built-in Bash/PowerShell | Changes nothing; Claude keeps its normal tools |
| Edits other apps | Writes configs, rules and blocking hooks for up to 23 AI tools | Adds only an MCP entry, and only if you run `add-to-agents.mjs` (backs up first, `--dry-run` to preview) |
| Dangerous commands | Runs them | Refuses a short list (format, diskpart, restart, Defender changes, whole-drive delete...) |
| Runaway commands | Time limit | Time limit, then the whole process tree is stopped |

**What safesh is not:** a sandbox. A command it runs has the same rights as you, exactly like Claude's normal PowerShell tool. The never-run list is a seatbelt, not a cage. Claude Code still asks your permission for safesh's tools unless you choose to allow them.

## `PS>` &nbsp;Install (about a minute)

You need Windows, [Node.js 18+](https://nodejs.org) and Claude Code.

```powershell
git clone https://github.com/F0rger123/safesh "$HOME\Projects\safesh"
```

```powershell
node "$HOME\Projects\safesh\test\smoke.mjs"
```

You should see `All checks passed` and the benchmark. Then add it to Claude Code for every project:

```powershell
claude mcp add --scope user safesh -- node "$HOME\Projects\safesh\server.mjs"
```

```powershell
claude mcp get safesh
```

`Status: √ Connected` means it worked. New Claude Code chats pick it up; chats that were already open need to be restarted.

**Remove it:**

```powershell
claude mcp remove safesh -s user
```

### Other AI tools

One script adds safesh to every other AI coding tool it finds on your PC: Cursor, Codex CLI, Copilot CLI, Antigravity, Devin, Windsurf, Grok, Hermes, OpenCode, Muse, Pi, Oh-My-Pi and Kimi Code. It only touches tools whose folder already exists and saves a `.safesh.bak` copy of each file first.

```powershell
node "$HOME\Projects\safesh\add-to-agents.mjs" --dry-run
```

```powershell
node "$HOME\Projects\safesh\add-to-agents.mjs"
```

Restart each tool afterwards. To take it back out, run the same script with `--remove`.

## `PS>` &nbsp;Settings

| Environment variable | Default | Meaning |
|---|---|---|
| `SAFESH_POOL_SIZE` | `3` | How many shells to keep open (1 to 8). Each uses about 60 MB of memory. |
| `SAFESH_SHELL` | `powershell.exe` | Set to `pwsh.exe` to use PowerShell 7. |

Per call, Claude can pass `cwd`, `timeout_ms` (default 60 s, max 10 min) and `max_output_chars` (default 12,000).

## `PS>` &nbsp;Good to know

- Each command starts in the chat's folder (or the `cwd` it asks for), so one command's `cd` never leaks into the next.
- Not for interactive programs, live servers or anything waiting for typing. Claude should use its normal tool for those.
- Variables set with `$env:` inside a command can stay in that shell for later commands. Set them in the same command that needs them.

## `PS>` &nbsp;Files

```
server.mjs        the whole server, about 300 lines, no dependencies
add-to-agents.mjs adds or removes safesh in other AI tools' configs
test/smoke.mjs    18 checks plus the benchmark
assets/           hero image and chart
AGENTS.md         step-by-step guide for AI assistants
llms.txt          short summary for AI tools
```

<p align="center"><sub>MIT licensed · built with Claude Code · idea credit: <a href="https://github.com/QwinkleTee/fastsh">fastsh</a></sub></p>
