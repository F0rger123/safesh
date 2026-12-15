// Smoke test and benchmark: talks to server.mjs the same way Claude Code does (MCP over stdio).
// Run: node test/smoke.mjs
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import readline from 'node:readline';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, '..', 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
const rl = readline.createInterface({ input: server.stdout });
const pending = new Map();
let nextId = 1;
rl.on('line', (l) => { const m = JSON.parse(l); pending.get(m.id)?.(m); pending.delete(m.id); });
const rpc = (method, params) => new Promise((r) => { const id = nextId++; pending.set(id, r); server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
const text = (r) => r.content[0].text;

let failed = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `\n      ${detail}`}`);
  if (!ok) failed++;
}

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
check('initialize', init.result?.serverInfo?.name === 'safesh');
const list = await rpc('tools/list', {});
check('tools/list has run + run_batch', list.result.tools.map((t) => t.name).join(',') === 'run,run_batch');

let r = await call('run', { command: 'Write-Output "hello"' });
check('run returns output', text(r).startsWith('hello') && r.isError === false, text(r));

r = await call('run', { command: "$x = 'it''s \"quoted\"'\nWrite-Output $x\nWrite-Output 'ünïcødé ✓'" });
check('multi-line, quotes, unicode', text(r).includes(`it's "quoted"`) && text(r).includes('ünïcødé ✓'), text(r));

r = await call('run', { command: 'cmd /c exit 3' });
check('exit code passes through', text(r).includes('[exit 3') && r.isError, text(r));

r = await call('run', { command: 'Get-Item C:\\does-not-exist-safesh' });
check('PowerShell errors are reported', /ERROR|Cannot find path/.test(text(r)), text(r));

r = await call('run', { command: '(Get-Location).Path', cwd: 'C:\\Windows' });
check('cwd is respected', text(r).startsWith('C:\\Windows'), text(r));
r = await call('run', { command: 'Set-Location C:\\; (Get-Location).Path' });
r = await call('run', { command: '(Get-Location).Path' });
check('folder does not leak between calls', !text(r).startsWith('C:\\\n'), text(r));

r = await call('run', { command: '1..5000 | ForEach-Object { "line $_ with some padding text" }', max_output_chars: 2000 });
check('long output is capped', text(r).length < 2300 && text(r).includes('cut by safesh'), String(text(r).length));

r = await call('run', { command: 'Start-Sleep -Seconds 30', timeout_ms: 1500 });
check('timeout stops the command', text(r).includes('timed out') && r.isError, text(r));
r = await call('run', { command: 'Write-Output alive' });
check('pool recovers after timeout', text(r).startsWith('alive'), text(r));

// Every sample is harmless even if the guard failed: -WhatIf, or a drive letter that does not exist.
for (const bad of ['Restart-Computer -WhatIf', 'Add-MpPreference -ExclusionPath C:\\safesh-nope -WhatIf', 'format Q: /q', 'Remove-Item Q:\\ -Recurse -WhatIf', 'diskpart /?']) {
  r = await call('run', { command: bad });
  check(`blocks: ${bad}`, text(r).startsWith('safesh blocked'), text(r));
}
r = await call('run', { command: 'Remove-Item C:\\temp\\nothing-here-safesh.txt -ErrorAction SilentlyContinue; "ok"' });
check('normal Remove-Item is allowed', text(r).startsWith('ok'), text(r));

r = await call('run_batch', { commands: ['Write-Output one', 'Write-Output two', { command: '(Get-Location).Path', cwd: 'C:\\Windows' }] });
check('run_batch returns every result', /\[1\][\s\S]*one[\s\S]*\[2\][\s\S]*two[\s\S]*\[3\][\s\S]*C:\\Windows/.test(text(r)), text(r));

// ---- benchmark ----
const N = 10;
const warm = [];
for (let i = 0; i < N; i++) { const t = performance.now(); await call('run', { command: 'Write-Output ok' }); warm.push(performance.now() - t); }
const cold = [];
for (let i = 0; i < 5; i++) { const t = performance.now(); execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', 'Write-Output ok']); cold.push(performance.now() - t); }
const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const cmds = ['git --version', 'node --version', '(Get-ChildItem $env:WINDIR).Count', 'Get-Date -Format o', '$PSVersionTable.PSVersion.ToString()'];
let t = performance.now();
await call('run_batch', { commands: cmds });
const batch = performance.now() - t;
t = performance.now();
for (const c of cmds) execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', c]);
const serial = performance.now() - t;

console.log('\nBenchmark (median):');
console.log(`  new PowerShell each time : ${med(cold).toFixed(0)} ms`);
console.log(`  safesh warm shell        : ${med(warm).toFixed(1)} ms`);
console.log(`  5 commands, one by one   : ${serial.toFixed(0)} ms`);
console.log(`  5 commands, run_batch    : ${batch.toFixed(0)} ms`);

server.stdin.end();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
