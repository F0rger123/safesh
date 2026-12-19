# AGENTS.md: guide for AI assistants

If someone pasted this repo link and asked for help, start here.

## 0. What this project is, in plain words

safesh is a small add-on for **Claude Code on Windows**. Claude Code normally opens a new PowerShell window behind the scenes for every command, which takes about a third of a second each time. safesh keeps a few PowerShell windows open in the background, so commands start almost instantly, and it lets Claude run several separate checks in one go. It also trims long output so less text ends up in the chat, which saves tokens.

It is one JavaScript file (`server.mjs`) with no dependencies and no network code.

## 1. Questions to ask the person first

1. Are you on Windows, and do you use Claude Code (the app's Code tab or the `claude` command)?
2. Do you have Node.js 18 or newer? (They can check with `node --version`.)
3. Where do you keep projects? (Default: `$HOME\Projects`.)
4. Do you want safesh in every Claude Code project (user scope, recommended) or one project only?

## 2. Set it up

Run each in PowerShell and show the person the result:

```powershell
git clone https://github.com/F0rger123/safesh "$HOME\Projects\safesh"
node "$HOME\Projects\safesh\test\smoke.mjs"
claude mcp add --scope user safesh -- node "$HOME\Projects\safesh\server.mjs"
```

For one project only, run the last command inside that project with `--scope project` instead.

If they also use other AI coding tools (Cursor, Codex CLI, Copilot CLI, Antigravity and others), show them the preview first, then run it only after they say yes:

```powershell
node "$HOME\Projects\safesh\add-to-agents.mjs" --dry-run
node "$HOME\Projects\safesh\add-to-agents.mjs"
```

## 3. Check it worked

```powershell
claude mcp get safesh
```

Success looks like `Status: √ Connected`. The smoke test must end with `All checks passed`. Then tell the person to start a **new** Claude Code chat; chats that were already open do not see new tools until restarted.

## 4. How to use it

Nothing to learn. Claude sees two new tools, `run` and `run_batch`, and a short note telling it when to use them. The person can nudge it: "use safesh run_batch for the lookups".

To remove it: `claude mcp remove safesh -s user`.

## 5. Never do these

- Never print, copy or send secrets (API keys, tokens, passwords, `.env` files) while helping.
- Never spend money or sign up for anything on the person's behalf.
- Never add a Windows Defender exclusion, turn off antivirus, or weaken security settings to make anything install.
- Never remove or loosen safesh's never-run list (`BLOCKED` in `server.mjs`) without the person clearly saying yes after you explain what it protects.
- Never touch production systems or other people's machines without a clear yes.
- Never run unknown `.exe` files from the internet as part of setup. safesh needs none.

## 6. For developers

- All logic is in `server.mjs`: shell pool, guard list, output tidying, MCP over stdio.
- Run `node test/smoke.mjs` after any change. Guard tests only use samples that are harmless even if the guard fails (`-WhatIf`, missing drive letters). Keep it that way.
- Keep zero dependencies and zero network code. That is the point of the project.
