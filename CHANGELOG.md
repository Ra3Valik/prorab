# Changelog

## 0.16.4

- The compact project list shows pictures drawn with text characters too, not only image files. Projects without a picture keep their two letters.
- Prorab itself has its crane icon in the compact list.

## 0.16.3

- Find on server now sees sites served by Caddy, nginx or Apache running in Docker, including Caddy domains taken from environment variables and caddy-docker-proxy labels.

## 0.16.2

- The Check for updates button in the settings no longer disappears once an update is found, so you can look for an even newer version.

## 0.16.1

- Hide projects that live on another device from the list with one switch. Prorab remembers the choice.

## 0.16.0

- Every action now answers: a short message in the corner after saving, completing a task, cloning, connecting a service and so on. Errors stay until you close them.
- A thin running bar under the title bar while something is in progress, and a spinner on the button you pressed.
- A message when a command finishes or fails and when Claude is done, whatever page is open.
- The update window shows how much has been downloaded.

## 0.15.0

- Add a project right from your GitHub or GitLab: Add project now offers a folder, your repositories or a new idea.
- An idea can have a repository from the start: create a new one or take one you already have, and download it later.
- Tasks: sort by date or by name, search, and show or hide completed ones. Completed tasks are always last, the most recent first.
- Remove a single Asana task from Prorab only. It stays in Asana and does not come back after a refresh.
- Claude can draw the project picture with text characters, like the crane.
- When a staging deployment fails, hand it to Claude with one button. Claude gets the output and read-only access to the server.
- Check for updates and update from the settings. Prorab now checks every hour instead of every six.
- Back from a server page leads to Connections, not to the projects.
- Finding a site on Alwaysdata offers to connect the API key first, and a server without sites says so.
- Fixed crooked icons of pinned projects in the compact list.

## 0.14.0

- Replace the crane on a project card: take the logo from the project, choose a file or let Claude draw one.
- Find out where a project already runs: Prorab lists the sites on a server and checks each address from your computer.
- Check that this computer can log in to the server of a staging.
- Asana: a clear window with search over projects and tasks, an option to leave tasks open in Asana, and comments that Claude can draft for you.
- Keep a free Supabase project awake: Prorab adds a daily request to cron on your server or gives you a ready task for Claude.
- The Alwaysdata API key can be connected right from the list of servers.

## 0.13.0

- Claude asks before it runs a command: allow once, always allow in this project, or deny.
- Hand a task, a failed command or the weak spots Claude has found over to Claude with one button. If a program is missing, Claude can install it.
- Resize, maximize and hide parts of the window. The project list can shrink to icons. The layout is synced with your profile.
- Closing the window keeps Prorab in the tray. You can turn this off in the settings.
- Choose which folder opens at start. Ideas get a folder of their own.
- Projects that live in containers start with Docker Compose, also when the Compose file is in a parent folder. Before a group starts you choose a command for every project.
- GitLab CI: all stages are visible, and the image build can be tried without pushing it.
- Staging: Prorab says what exactly is missing on the server and can install Docker Compose there.
- Expired tokens and keys are marked in Connections.
- Descriptions remember their translation, so switching the language back does not call Claude again.

## 0.12.0

- Prorab tells you about a new version and installs it with one button.
- First builds for Linux (AppImage, deb) and macOS (dmg).
- Asana: link a project, see its open tasks next to your own and complete them from Prorab.

## 0.11.0

- Create a staging on your own server over SSH: Prorab deploys the last commit with Docker, opens a single port and shows the progress. Works for Compose, Dockerfile, Node.js, static sites and ideas without code.
- Update or delete the staging from the project card.
- Claude can look at a server or run commands on it, if you allow it in the chat.

## 0.10.0

- Sync projects, folders, ideas, tasks and groups between devices through your own free Supabase project. Changes made on two devices at once are merged.
- Install a project that you added on another computer: Prorab clones it and shows the installation part of its README.
- A default folder for projects in the settings.

## 0.9.0

- Claude can translate project descriptions, write a README draft, suggest tasks and develop an idea. Nothing is saved until you accept it.
- These suggestions use Claude Code with your subscription, or the Claude API if you connect a key.
- Ready-made prompts to explain a project or find its weak spots.
- Creating a repository now asks for a commit email instead of letting git invent one.

## 0.8.1

- Uncommitted changes and unpushed commits are shown in the project list and on the project card.
- Tasks with due dates in every project, one list across all projects and progress.
- Project ideas without a folder: description, key features and tasks. When it is time to build, Prorab creates the folder, the README and a repository in GitHub or GitLab.
- Start all projects of a group at once, dependencies first.
- GitLab CI jobs run on your own computer in Docker, like GitHub Actions already did.

## 0.7.1

- The app version and a link to its changes are shown in the settings.
- Command results are colored: green for success, red for errors.
- Clearer note about the steps a local pipeline does not run.

## 0.7.0

- Open a server to see its load, memory, disk, containers and services, read logs and restart them after a confirmation.
- Alwaysdata hosting: disk usage and logs over SSH, sites and their restart with an API key.

## 0.6.0

- Send prompts to Claude Code from a project's new Claude tab. Choose whether it may only read, edit files or also run commands, and get a notification when it finishes.
- Continue the same conversation in a terminal.

## 0.5.0

- Group related projects and see a diagram of what depends on what. Links are found in example configs, Compose files and packages, and Claude Code can add the rest.
- Add several projects at once from one folder.

## 0.4.1

- Drag projects to reorder them, and pin them separately in the full list and in each folder.
- Stopping a Docker Compose project now stops its containers. Containers started from a terminal can be stopped too.
- The stack is detected in subfolders as well.
- Fixed the commit check failing on Windows with a permission error.

## 0.4.0

- Run GitHub Actions on your own computer in Docker with [act](https://github.com/nektos/act). Deployment, steps with secrets and steps with Docker are skipped, and your tokens are not passed on.
- Change the name and email for commits separately in Windows and every WSL distribution.

## 0.3.1

- Docker projects list every web page they expose, such as the site and the RabbitMQ dashboard, with page titles.
- New commit and push check for git in Windows and every WSL distribution. Nothing is sent to the server.
- Language moved to the new settings window. Default folders and tags are translated along with it.

## 0.3.0

- Connect several GitHub and GitLab accounts, including self-hosted GitLab, and clone repositories into Prorab.
- Servers from `~/.ssh/config`: check the login, add a server, create an SSH key.
- See the git version and identity in Windows and WSL.
- English interface.

## 0.2.0

- Run and stop projects, with live output and one-click tests. Works inside WSL too.
- See whether Docker, OSPanel and other required programs are running, and start them.
- Check that a project responds locally and on its server.
- Open Telegram bots and Mini Apps from the project card.
- Custom title bar.

## 0.1.0

- First release: folders, tags, search, project card with the detected stack, README viewer and drafts.
