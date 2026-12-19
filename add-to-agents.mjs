#!/usr/bin/env node
// Adds safesh to other AI coding tools on this PC. Run: node add-to-agents.mjs [--dry-run] [--remove]
// Only edits config files of tools whose folder already exists. Backs up each file first (<file>.safesh.bak).
// Formats follow each tool's documented MCP config (cross-checked against fastsh's open-source installer).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DRY = process.argv.includes('--dry-run');
const REMOVE = process.argv.includes('--remove');
const NODE = process.execPath;
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs');
const HOME = os.homedir();
const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const XDG = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');

const standard = () => ({ command: NODE, args: [SERVER] });
const typedStdio = () => ({ type: 'stdio', command: NODE, args: [SERVER], enabled: true });

const TOOLS = [
  { name: 'Antigravity', file: path.join(HOME, '.gemini', 'config', 'mcp_config.json'), json: ['mcpServers'],
    entry: () => ({ ...standard(), tools: { run: { eager: true }, run_batch: { eager: true } } }) },
  { name: 'Antigravity IDE', file: path.join(HOME, '.gemini', 'antigravity', 'mcp_config.json'), json: ['mcpServers'],
    entry: () => ({ ...standard(), tools: { run: { eager: true }, run_batch: { eager: true } } }) },
  { name: 'Cursor', file: path.join(HOME, '.cursor', 'mcp.json'), json: ['mcpServers'], entry: standard },
  { name: 'Devin', file: path.join(APPDATA, 'devin', 'mcp_config.json'), json: ['mcpServers'], entry: standard },
  { name: 'Windsurf', file: path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json'), json: ['mcpServers'], entry: standard },
  { name: 'Codex CLI', file: path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'config.toml'), toml: true },
  { name: 'Grok', file: path.join(HOME, '.grok', 'config.toml'), toml: true },
  { name: 'Hermes', file: path.join(process.env.HERMES_HOME || path.join(LOCAL, 'hermes'), 'config.yaml'), yaml: true },
  { name: 'OpenCode', file: path.join(XDG, 'opencode', 'opencode.jsonc'), alt: path.join(XDG, 'opencode', 'opencode.json'),
    json: ['mcp', 'servers'], entry: () => ({ type: 'local', command: [NODE, SERVER] }) },
  { name: 'Muse', file: path.join(XDG, 'muse', 'settings.json'), json: ['mcpServers'], entry: typedStdio },
  { name: 'Oh-My-Pi', file: path.join(HOME, '.omp', 'agent', 'mcp.json'), json: ['mcpServers'], entry: typedStdio },
  { name: 'Pi', file: path.join(process.env.PI_CODING_AGENT_DIR || path.join(HOME, '.pi', 'agent'), 'mcp.json'), json: ['mcpServers'], entry: standard },
  { name: 'Kimi Code', file: path.join(process.env.KIMI_CODE_HOME || path.join(HOME, '.kimi-code'), 'mcp.json'), json: ['mcpServers'], entry: standard },
  { name: 'Copilot CLI', file: path.join(process.env.COPILOT_HOME || path.join(HOME, '.copilot'), 'mcp-config.json'), json: ['mcpServers'],
    entry: () => ({ type: 'local', command: NODE, args: [SERVER], tools: ['*'] }) },
];

const tomlBlock = () =>
  `\n[mcp_servers.safesh]\ncommand = '${NODE}'\nargs = ['${SERVER}']\n`;
const yamlBlock = () =>
  `\nmcp_servers:\n  safesh:\n    command: '${NODE}'\n    args:\n    - '${SERVER}'\n`;

function backup(file) {
  const bak = file + '.safesh.bak';
  if (fs.existsSync(file) && !fs.existsSync(bak)) fs.copyFileSync(file, bak);
}

function handleJson(t, file) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}';
  let data;
  try { data = JSON.parse(text.trim() ? text : '{}'); } catch { return 'skipped: file has comments or is not plain JSON, edit by hand'; }
  let node = data;
  for (const key of t.json.slice(0, -1)) node = node[key] ??= {};
  const last = t.json.at(-1);
  if (REMOVE) {
    if (!node[last]?.safesh) return 'not present';
    delete node[last].safesh;
  } else {
    node[last] ??= {};
    if (JSON.stringify(node[last].safesh) === JSON.stringify(t.entry())) return 'already added';
    node[last].safesh = t.entry();
  }
  if (DRY) return REMOVE ? 'would remove' : 'would add';
  backup(file);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  JSON.parse(fs.readFileSync(file, 'utf8')); // still valid
  return REMOVE ? 'removed' : 'added';
}

function handleBlock(t, file, block, header) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (REMOVE) {
    if (!text.includes(block().trim())) return 'not present';
    if (DRY) return 'would remove';
    backup(file);
    fs.writeFileSync(file, text.replace(block(), '\n').replace(block().trim(), ''));
    return 'removed';
  }
  if (/\[mcp_servers\.safesh\]/.test(text) || /^\s{2}safesh:/m.test(text)) return 'already added';
  if (t.yaml && /^mcp_servers:/m.test(text)) return 'skipped: has an mcp_servers section already, add by hand';
  if (DRY) return 'would add';
  backup(file);
  fs.writeFileSync(file, (text && !text.endsWith('\n') ? text + '\n' : text) + block());
  return 'added';
}

console.log(`safesh: ${REMOVE ? 'removing from' : 'adding to'} other AI tools${DRY ? ' (dry run, nothing changes)' : ''}`);
console.log(`server: ${SERVER}\n`);
for (const t of TOOLS) {
  const file = t.alt && !fs.existsSync(t.file) && fs.existsSync(t.alt) ? t.alt : t.file;
  if (!fs.existsSync(path.dirname(file))) { console.log(`  -  ${t.name.padEnd(16)} not installed`); continue; }
  let result;
  try {
    result = t.toml ? handleBlock(t, file, tomlBlock) : t.yaml ? handleBlock(t, file, yamlBlock) : handleJson(t, file);
  } catch (e) { result = `error: ${e.message}`; }
  const mark = /^(added|removed|would)/.test(result) ? '✔' : /already|not present/.test(result) ? '·' : '!';
  console.log(`  ${mark}  ${t.name.padEnd(16)} ${result}   ${file}`);
}
console.log(`\nRestart each tool (or reload its MCP servers) to pick up the change.`);
