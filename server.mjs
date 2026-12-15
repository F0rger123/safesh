#!/usr/bin/env node
// safesh: a small MCP server that runs PowerShell commands in warm, reusable shells.
// One file, no dependencies, no network code, no telemetry. Read it top to bottom.

import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import readline from 'node:readline';

const VERSION = '0.1.0';
const SHELL = process.env.SAFESH_SHELL || 'powershell.exe';
const POOL_SIZE = clamp(Number(process.env.SAFESH_POOL_SIZE) || 3, 1, 8);
const PREWARM = Math.min(2, POOL_SIZE);
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 600_000;
const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_CWD = process.cwd();

// Guard rails, not a sandbox: commands matching these never run through safesh.
// Claude can still use its normal PowerShell tool, which asks you first.
const BLOCKED = [
  { why: 'formats a drive', re: /\bformat(-volume)?\s+(-\w+\s+)*['"]?[a-z]:|\b(diskpart|clear-disk|initialize-disk)\b/i },
  { why: 'shuts down or restarts the computer', re: /\b(stop-computer|restart-computer|shutdown(\.exe)?\s+[\/-][srpgh])\b/i },
  { why: 'changes Windows Defender settings', re: /\b(add|set|remove)-mppreference\b/i },
  { why: 'changes boot settings', re: /\bbcdedit\b/i },
  { why: 'deletes shadow copies or event logs', re: /\b(vssadmin\b.*\bdelete|wevtutil\s+cl|clear-eventlog)\b/i },
  { why: 'wipes free space', re: /\bcipher(\.exe)?\s+\/w/i },
  { why: 'deletes a whole drive', re: /\b(remove-item|rm|del|erase|rd|rmdir|ri)\b[^;|\n]*\s['"]?[a-z]:\\?\*?['"]?(\s|$)/i },
];

// ---------- warm shell pool ----------

class Shell {
  constructor() {
    this.busy = false;
    this.dead = false;
    this.buf = '';
    this.job = null;
    this.proc = spawn(SHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stderr.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => this.onData(d));
    this.proc.stderr.on('data', (d) => { if (this.job) this.job.stderr += d; });
    this.proc.on('exit', () => this.onExit());
    this.proc.on('error', () => this.onExit());
    this.proc.stdin.on('error', () => {});
    this.proc.stdin.write(
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'\n",
    );
  }

  run(command, cwd, timeoutMs) {
    const token = randomUUID().replace(/-/g, '');
    const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
    const dec = (s) => `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${s}'))`;
    // One line per job. The command travels as base64, so quotes and newlines cannot break out.
    const line =
      `$global:LASTEXITCODE = 0; $__f = $false; ` +
      `$__o = try { Set-Location -LiteralPath (${dec(b64(cwd))}); ` +
      `& ([ScriptBlock]::Create(${dec(b64(command))})) *>&1 | ForEach-Object { ` +
      `if ($_ -is [Management.Automation.ErrorRecord]) { $_.ToString() } ` +
      `elseif ($_ -is [Management.Automation.WarningRecord]) { 'WARNING: ' + $_.Message } ` +
      `else { $_ } } | Out-String -Width 220 } catch { $__f = $true; 'ERROR: ' + $_.ToString() }; ` +
      `$__c = if ($global:LASTEXITCODE) { $global:LASTEXITCODE } elseif ($__f) { 1 } else { 0 }; ` +
      `[Console]::Out.Write($__o); [Console]::Out.WriteLine(''); ` +
      `[Console]::Out.WriteLine('<<SAFESH-END-${token}-' + $__c + '>>'); [Console]::Out.Flush()\n`;

    return new Promise((resolve) => {
      const started = Date.now();
      this.busy = true;
      this.buf = '';
      this.job = {
        token, stderr: '', started,
        done: (out, code, note) => {
          clearTimeout(this.job.timer);
          this.job = null;
          this.busy = false;
          resolve({ out, code, note, ms: Date.now() - started });
        },
      };
      this.job.timer = setTimeout(() => {
        const partial = this.buf;
        this.kill();
        this.job?.done(partial, 124, `timed out after ${Math.round(timeoutMs / 1000)}s; shell was stopped and will be replaced`);
      }, timeoutMs);
      this.proc.stdin.write(line);
    });
  }

  onData(d) {
    if (!this.job) return;
    this.buf += d;
    const m = this.buf.match(new RegExp(`<<SAFESH-END-${this.job.token}-(-?\\d+)>>`));
    if (m) this.job.done(this.buf.slice(0, m.index), Number(m[1]));
  }

  onExit() {
    if (this.dead) return;
    this.dead = true;
    if (this.job) this.job.done(this.buf + this.job.stderr, 1, 'shell exited unexpectedly; it will be replaced');
  }

  kill() {
    if (this.dead) return;
    this.dead = true;
    // Stop the shell and everything it started.
    execFile('taskkill.exe', ['/PID', String(this.proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }
}

const pool = [];
const waiting = [];

function acquire() {
  for (let i = pool.length - 1; i >= 0; i--) if (pool[i].dead) pool.splice(i, 1);
  const idle = pool.find((s) => !s.busy);
  if (idle) { idle.busy = true; return Promise.resolve(idle); }
  if (pool.length < POOL_SIZE) { const s = new Shell(); s.busy = true; pool.push(s); return Promise.resolve(s); }
  return new Promise((r) => waiting.push(r));
}

function release(shell) {
  shell.busy = false;
  if (shell.dead) {
    const i = pool.indexOf(shell);
    if (i >= 0) pool.splice(i, 1);
  }
  const next = waiting.shift();
  if (next) acquire().then(next);
}

for (let i = 0; i < PREWARM; i++) pool.push(new Shell());

// ---------- running one command ----------

async function runOne(command, opts) {
  const rule = BLOCKED.find((b) => b.re.test(command));
  if (rule) {
    return {
      text: `safesh blocked this command because it ${rule.why}. ` +
        `If it is really needed, use the normal PowerShell tool so the user is asked first.`,
      code: 126, ms: 0, blocked: true,
    };
  }
  const shell = await acquire();
  try {
    const r = await shell.run(command, opts.cwd, opts.timeoutMs);
    let text = tidy(r.out);
    if (r.note) text += `\n[safesh: ${r.note}]`;
    return { text: cap(text, opts.maxChars), code: r.code, ms: r.ms };
  } finally {
    release(shell);
  }
}

// Fewer tokens: strip colour codes and trailing spaces, squeeze blank runs, cap long output.
function tidy(s) {
  return s
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cap(s, max) {
  if (s.length <= max) return s;
  const half = Math.floor(max / 2);
  const cut = s.length - 2 * half;
  return `${s.slice(0, half)}\n\n[... ${cut} characters cut by safesh; narrow the command or raise max_output_chars ...]\n\n${s.slice(-half)}`;
}

function options(args, fallbackCwd) {
  return {
    cwd: typeof args.cwd === 'string' && args.cwd ? args.cwd : fallbackCwd,
    timeoutMs: clamp(Number(args.timeout_ms) || DEFAULT_TIMEOUT_MS, 1_000, MAX_TIMEOUT_MS),
    maxChars: clamp(Number(args.max_output_chars) || DEFAULT_MAX_CHARS, 500, 200_000),
  };
}

// ---------- MCP tools ----------

const TOOLS = [
  {
    name: 'run',
    description:
      'Run one PowerShell command in a warm, already-started shell (no startup delay). ' +
      'Each call starts in `cwd` (default: the session folder). Output is cleaned and capped. ' +
      'Not for interactive programs or commands that wait for keyboard input.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'PowerShell command or script. Multi-line is fine.' },
        cwd: { type: 'string', description: 'Folder to run in. Default: the session folder.' },
        timeout_ms: { type: 'number', description: 'Stop after this many ms. Default 60000, max 600000.' },
        max_output_chars: { type: 'number', description: 'Cap on returned text. Default 12000.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'run_batch',
    description:
      'Run several independent PowerShell commands at once, in parallel warm shells, and get every result ' +
      'in one reply. Use it instead of many separate calls for lookups such as git status + listing files + ' +
      'reading a config. Commands must not depend on each other.',
    inputSchema: {
      type: 'object',
      properties: {
        commands: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: { command: { type: 'string' }, cwd: { type: 'string' } },
                required: ['command'],
              },
            ],
          },
        },
        cwd: { type: 'string', description: 'Default folder for every command.' },
        timeout_ms: { type: 'number', description: 'Per-command limit. Default 60000, max 600000.' },
        max_output_chars: { type: 'number', description: 'Per-command cap on returned text. Default 12000.' },
      },
      required: ['commands'],
    },
  },
];

async function callTool(name, args = {}) {
  if (name === 'run') {
    if (typeof args.command !== 'string' || !args.command.trim()) return toolError('`command` is required.');
    const r = await runOne(args.command, options(args, DEFAULT_CWD));
    return { content: [{ type: 'text', text: `${r.text}\n[exit ${r.code} · ${r.ms} ms]` }], isError: r.code !== 0 };
  }
  if (name === 'run_batch') {
    if (!Array.isArray(args.commands) || args.commands.length === 0) return toolError('`commands` must be a non-empty list.');
    const base = options(args, DEFAULT_CWD);
    const jobs = args.commands.slice(0, 20).map((c) => (typeof c === 'string' ? { command: c } : c));
    const results = await Promise.all(
      jobs.map((j) => runOne(String(j.command ?? ''), { ...base, cwd: j.cwd || base.cwd })),
    );
    const text = results
      .map((r, i) => `### [${i + 1}] ${oneLine(jobs[i].command)}  (exit ${r.code} · ${r.ms} ms)\n${r.text || '(no output)'}`)
      .join('\n\n');
    return { content: [{ type: 'text', text }], isError: results.some((r) => r.code !== 0) };
  }
  return toolError(`Unknown tool: ${name}`);
}

function toolError(text) {
  return { content: [{ type: 'text', text }], isError: true };
}

const INSTRUCTIONS =
  'safesh runs PowerShell in warm shells that are already started, so commands skip the ~0.3 s PowerShell startup. ' +
  'Prefer `run_batch` when you need several independent read-only lookups: one call, one reply, fewer round trips. ' +
  'Output is cleaned and capped; pass `max_output_chars` if you truly need more. ' +
  'Use the normal PowerShell or Bash tool for interactive programs, long-running servers, and anything safesh blocks.';

// ---------- MCP over stdio (newline-delimited JSON-RPC) ----------

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notifications need no reply
  try {
    if (method === 'initialize') {
      return send({
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'safesh', version: VERSION },
          instructions: INSTRUCTIONS,
        },
      });
    }
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    if (method === 'tools/call') {
      const result = await callTool(params?.name, params?.arguments);
      return send({ jsonrpc: '2.0', id, result });
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (err) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(err?.message || err) } });
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  handle(msg);
});
rl.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function shutdown() {
  for (const s of pool) s.kill();
  setTimeout(() => process.exit(0), 200);
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function oneLine(s) {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > 80 ? t.slice(0, 77) + '...' : t;
}
