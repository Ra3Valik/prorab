<div align="center">

<img src="build/icon.png" width="112" alt="">

# Prorab

**A desktop dashboard for all your projects: where they live, how to run them, and whether they are up.**

[![CI](https://github.com/Ra3Valik/prorab/actions/workflows/ci.yml/badge.svg)](https://github.com/Ra3Valik/prorab/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Ra3Valik/prorab?color=1793D1)](https://github.com/Ra3Valik/prorab/releases)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-333333)
[![License](https://img.shields.io/badge/license-MIT-333333)](LICENSE)

[Features](#features) • [Installation](#installation) • [Development](#development) • [Roadmap](#roadmap) • [Security](#security)

</div>

![Prorab running a project](docs/project.png)

## Why

Once you have more than a handful of projects, some live in Windows, some in WSL and some on a server, and each one starts differently. Prorab keeps them in one window. It never scans your disk: you decide which projects to add.

*Prorab* (прораб) is Russian for a construction site foreman.

## Features

- **Run and stop.** Commands are detected from `package.json`, Composer, Artisan, Django, Python entry points, Go, Cargo and Docker Compose. You can add your own.
- **Live output.** Every command has its own log, exit status and a link to the local server once it is listening.
- **Tests** in one click.
- **Unfinished work at a glance.** The list shows which projects have uncommitted changes or commits you have not pushed.
- **Tasks** with due dates in every project, and one list for all projects. Sort by date or name, search, and hide completed ones.
- **Asana.** Link a project to Asana, and its open tasks appear next to your own. Completing one here completes it in Asana, unless you turn that off. You can remove a task from Prorab only. Claude can draft a comment for a task, and you send it.
- **Project ideas.** Write down a description, key features and tasks before there is any code. When you are ready, Prorab creates the folder, the README and a GitHub or GitLab repository. An idea can also start from a repository you already have.
- **Local pipelines.** Run GitHub Actions and GitLab CI in Docker on your own computer. Prorab downloads [act](https://github.com/nektos/act) when you first need it and skips deployment, steps with secrets and steps that use Docker. Image builds can be tried without pushing them.
- **Claude Code in a project.** Write a prompt, choose whether Claude may only read, edit files or also run commands, and follow the work. When Claude needs to run a command, Prorab shows it and asks you. The same conversation can be continued in a terminal. Requires [Claude Code](https://claude.com/claude-code).
- **Project pictures.** Use the logo from the project, your own file, or let Claude draw one in colour or with text characters in place of the crane.
- **Suggestions from Claude.** Translate project descriptions, draft a README, get a list of next tasks or develop an idea. Works through Claude Code or with your own Claude API key.
- **Sync between devices.** Projects, folders, ideas, tasks and groups follow you to every computer through your own free [Supabase](https://supabase.com) project. On a new computer one button clones a project and shows what its README says about installation.
- **Links between projects.** Group the parts of one system, start them together and get a diagram of what depends on what. Prorab finds links in `.env.example`, Compose files and packages, and Claude Code can add the rest.
- **Dependencies.** See whether Docker, OSPanel or any other program a project needs is running, and start it from the project card.
- **Git accounts.** Connect several GitHub and GitLab accounts, including self-hosted GitLab, and add a project straight from the list of your repositories.
- **SSH.** Servers come from your `~/.ssh/config`. Check that you can log in, add a server or create a key.
- **Git health.** See the git version and identity in Windows and every WSL distribution. Change the identity, and test that commits and pushes work in each of them without sending anything.
- **WSL.** Projects under `\\wsl.localhost` run inside their own distribution.
- **Server overview.** Open a server from `~/.ssh/config` to see its load, memory, disk, containers and services, read logs and restart what is stuck. Alwaysdata hosting is supported too: logs over SSH, sites through its API.
- **Staging on your own server.** Pick a server with Docker and Prorab deploys the last commit there: from your Compose file, a Dockerfile, `package.json` or plain HTML. Only one port is opened, databases stay closed. An idea without code gets a page with its description. Update or delete the staging with one button.
- **Find a running copy.** Prorab lists the sites of a server from Docker, open ports, nginx, Apache, Caddy or Alwaysdata, checks them from your computer and saves the right address to the project.
- **Claude on a server.** Let Claude look at a server while it works on a project, or allow it to run commands there.
- **Address checks.** See whether the project responds locally and on its server, and how fast. The local address is taken from the log. For Docker Compose projects Prorab lists every web page the containers expose, such as the site and the RabbitMQ dashboard.
- **Telegram bots and Mini Apps.** Links are picked up from the README or `.env.example`, so you can open the bot or its Mini App straight from the project.
- **README viewer.** If a README is missing or very short, Prorab offers a draft. Nothing is written until you save it.
- **Setup hints** when dependencies are not installed or `.env` is missing.
- **Folders, tags and search** to keep everything organised. Drag projects to reorder them and pin the important ones, separately for each folder.
- **Your layout.** Resize or maximize any part of the window, shrink the project list to icons or hide it. Prorab remembers this on all your devices and can stay in the tray.

The interface is inspired by Arch Linux tiling setups: folders act as workspaces, panels are tiles, and the project card resembles fastfetch. It is available in English and Russian, with a switch in the settings.

![Prorab offering to extend a short README](docs/list.png)

![Claude Code fixing a failing test in a project](docs/claude.png)

![Diagram of what depends on what in a group of projects](docs/links.png)

![Git accounts, servers and SSH keys](docs/connections.png)

### What staging needs

- A server from `~/.ssh/config` that accepts your key, with Docker and Compose 2.24 or newer. If only Compose is missing, Prorab offers to install it.
- A project in git with at least one commit. Uncommitted files are not deployed.

Everything lives in `~/prorab/<name>` on the server. The site is served over plain HTTP on its own port. If you need a domain and HTTPS, point your reverse proxy at that port.

### Setting up sync

1. Create a free project at [supabase.com](https://supabase.com/dashboard/projects).
2. Run [`supabase/schema.sql`](supabase/schema.sql) once in its SQL Editor. Prorab can copy it for you.
3. In Prorab open **Connections → Cloud**, enter the project address and its public key (`sb_publishable_…` or `anon`), and create an account.
4. On your other devices log in with the same address, key, email and password.

Supabase pauses free projects that nobody uses for a week. To prevent that, press **Set up** next to **Keep the database awake** in Connections. Prorab can add a daily request to cron on one of your servers, or give you the text of a scheduled task for Claude. The request itself looks like this:

```bash
curl -fsS -X POST "$SUPABASE_URL/rest/v1/rpc/prorab_ping" -H "apikey: $SUPABASE_KEY"
```

### Keyboard shortcuts

| Key | Action |
|---|---|
| `j` / `k` or arrows | Next or previous project |
| `/` | Search, `Esc` clears it |
| `Alt+↑` / `Alt+↓` | Move the project up or down |
| `n` | Add a project |
| `Ctrl+B` | Shrink the list to icons, hide it, show it again |
| `Alt+1` | All projects |
| `Alt+2` … `Alt+9` | Folders, in order |

## Installation

Download the file for your system from [Releases](https://github.com/Ra3Valik/prorab/releases):

| System | File |
|---|---|
| Windows | `Prorab-Setup-<version>.exe` |
| Linux | `Prorab-<version>-x86_64.AppImage`, or the `.deb` for Debian and Ubuntu |
| macOS | `Prorab-<version>-arm64.dmg` for Apple silicon, `x64` for Intel |

The builds are not code-signed yet. Windows SmartScreen may show a warning: choose **More info → Run anyway**. On macOS allow the app in **System Settings → Privacy & Security** after the first attempt to open it.

Prorab is developed on Windows. The Linux and macOS versions are new and less tested; Claude Code cannot be opened in a terminal from them yet.

When a new version is out, a button appears in the title bar. You can also check in the settings. On Windows and in the AppImage it downloads and installs the update, elsewhere it opens the release page.

## Development

You need [Node.js](https://nodejs.org) 24 and [pnpm](https://pnpm.io) 10.

```bash
git clone https://github.com/Ra3Valik/prorab.git
cd prorab
pnpm install
pnpm dev
```

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the app with hot reload |
| `pnpm check` | Type-checks and runs the tests |
| `pnpm build` | Builds the code into `out/` |
| `pnpm dist` | Builds the installer into `dist/` |

### Project layout

```text
src/main       window, file system, storage, process runner
src/preload    bridge between the window and the main process
src/renderer   React interface
src/shared     shared types and helpers
tests          node:test suite
```

Your data is stored in `prorab.json` inside the app data folder (`%APPDATA%\prorab` on Windows).

### Releases

GitHub Actions builds a release for every version tag. The tag must match the version in `package.json`, and `CHANGELOG.md` must have a section for it: that section becomes the release description.

```bash
pnpm version minor
git push --follow-tags
```

## Roadmap

- [x] **Workspace:** folders, tags, project card, README
- [x] **Running:** start and stop, logs, tests, address checks, WSL
- [x] **Dependencies:** start Docker Desktop, OSPanel and other tools a project needs
- [x] **Git and SSH:** multiple GitHub and GitLab accounts, self-hosted GitLab, SSH keys, servers
- [x] **Local pipelines:** run GitHub Actions on your own machine
- [x] **GitLab CI** on your own machine
- [x] **Account:** sync between devices, install a project from the cloud
- [x] **Tasks and groups:** due dates, progress, running related services together
- [x] **Project ideas:** start with just a description, key features and tasks, no folder needed. When it is time to build, create the repository right from the idea
- [x] **Links:** groups of related projects and a dependency diagram, from code or with Claude Code
- [x] **Claude Code in projects:** send a prompt to a local project from Prorab and follow the work
- [x] **Your servers:** see and control a VPS or shared hosting from Prorab
- [x] **AI:** ideas, project analysis, README drafts and translation of project descriptions via Claude Code CLI or the Claude API
- [x] **Staging:** create staging environments on your own servers, also right from an idea
- [x] **Distribution:** auto-updates, macOS and Linux builds
- [x] **Asana** integration

## Security

- Commands run with your user's permissions, so Prorab asks for confirmation before the first run in each project.
- The interface is sandboxed and can only call a fixed set of actions.
- Access tokens are encrypted by the operating system and stored only on your computer. They are never written to a repository's git config. Private SSH keys are never read.
- Sync sends project names, descriptions, tags, addresses, tasks, commands and repository links to your Supabase project, where row level security keeps them readable only by your account. Folder paths, tokens, keys and permissions to run commands stay on the computer, and a command that arrives from another device needs your confirmation before it runs.
- A staging deployment stops if the project would open any port other than the one you chose. Its `.env` is stored only on the server. Prorab never touches a server folder that it did not create for the same project.
- With view-only access to a server Claude gets three ready-made actions: overview, logs and reading files. Files that usually hold secrets are refused. This list cannot cover every case, so do not give access to a server whose files Claude must not see. In the mode that allows running commands, Claude Code acts as you on your own computer.
- Updates come only from this repository's releases over HTTPS and are verified by checksum before they are installed.
- Local pipelines run in containers without access to Docker, your GitHub token or files listed in `.gitignore`. The download of act is verified by checksum.
- Prompts in a project go to Claude Code with your own account. It can read the project's files and applies your Claude Code settings. What it may change depends on the mode you choose, and Prorab shows you every action that needs a confirmation. "Always in this project" adds a rule to the project's `.claude/settings.local.json`.
- Opening a server only reads its state. Nothing is restarted without your confirmation. The Alwaysdata API key is encrypted and stays on your computer.
- When you ask Claude to analyze links, write a README or suggest tasks, it gets README excerpts, file and package names, variable names, server addresses and your tasks. Code, `.env` files and variable values are not passed. Without an API key the request goes through Claude Code, with a key it goes to the Claude API and is billed to your account. The key is encrypted like other tokens.
- When Claude draws a picture, it gets the project's name, description, features, tags and logo. For an Asana comment it gets the task, your draft and the subjects of the last 15 commits. Nothing is posted until you press Send.
- The daily request for Supabase stores the project address and its public key in crontab on the server you choose. Other cron jobs are not changed.
- HTML inside a README is not rendered.
- Credentials embedded in a git remote URL are never shown, and `.env` files are never read.
- A corrupted data file is kept as a copy instead of being overwritten.

Found a vulnerability? Please report it through [Security Advisories](https://github.com/Ra3Valik/prorab/security/advisories/new) rather than a public issue.

## License

[MIT](LICENSE)
