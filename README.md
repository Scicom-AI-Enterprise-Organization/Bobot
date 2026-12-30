# Bobot

An agent that runs on your own computer, learns how you work and write, and drafts your Microsoft Teams replies in your style.

![The Overview page: what waits for you, and every issue step by step from the agent to your reply](docs/images/overview.png)

<sub>All pictures show invented people, chats and issues.</sub>

- **One list of what waits for you:** a stuck agent, a decision, a pull request that is ready, replies to post. Everything else goes on by itself.
- **Every issue step by step:** agent, fix, pull request, checks, live in production, reply. Looked up from GitHub and from the running service every few minutes, never taken from what an agent says.
- **Checks the agents' work by itself:** it reads each finished result against your rules and sends back what is missing, tells an agent when its pull request conflicts or fails its checks, and reminds one that stopped half-way. Replies are written only from a result that was checked, and written again when the code moves on.
- **Moves the issue in Jira:** choose the status on the issue's page, also one that is two steps away. If you want, issues go there by themselves once their fix is live and your reply about it is posted.
- **Learns from three places, kept apart:** this computer, Teams and Jira. Each has its own knowledge base in its own file.
- **Answers like you:** it studies the messages you wrote and keeps a style you can read and edit.
- **Try it first:** the playground on the style page shows how Bobot would answer a message, without sending anything.
- **Shows who works for it:** a timeline of the agents, what each one does for Bobot, since when and for how long.
- **Shows your work in numbers:** when you are active, who asks and answers the most, and how long your Jira issues take.
- **A page for each Jira issue:** how far it is, the branch, the pull request and whether the fix is live, a timeline of comments and agents' work, and the reply that waits for you.
- **Post all Jira replies at once**, after you read them in one list, and correct one that is already in Jira.
- **An inbox for replies:** every chat once, with what is unread, what waits for you and what was sent, and the conversation next to it.
- **Commands for you:** when an agent needs you to run something, its page shows the command and the script, and a Run button.
- **Your rules:** what you always want goes on the Rules page, and every agent gets it with its work.
- **You choose which issues it works on:** set from and until dates on the Jira page, then hand those issues to an agent in one step. Or let Bobot give each one to a free agent by itself: off until you turn it on, a few at a time, and only branches come out of it.
- **You choose who it answers:** ignore, draft or automatic, for each chat.
- **Works as a swarm:** a planner, several researchers side by side, a writer and a checker for every reply.
- **Thinks with Claude Code or Codex**, with your own sign-in. It starts with Claude Opus; change the engine or model in Settings. Chrome is always driven by Claude.
- **Hands work to coding agents** through [agent-agent](https://github.com/Scicom-AI-Enterprise-Organization/Agent-Agent).

## The dashboard

| | |
| --- | --- |
| ![Jira](docs/images/jira.png) **Jira**: your issues, what Bobot did for each, and what needs you | ![One issue](docs/images/issue.png) **One issue**: how far it is, its pull request, and what production runs |
| ![Jira replies](docs/images/jira-replies.png) **Jira replies**: read each one, change it, post it | ![Replies](docs/images/replies.png) **Replies**: every Teams chat once, with the reply Bobot wrote and what it looked up |
| ![Agents](docs/images/agents.png) **Agents**: who works for Bobot, and for how long | ![An agent's work](docs/images/agent.png) **An agent's work**: what it says, and a Run button when it needs a command from you |
| ![Insights](docs/images/insights.png) **Insights**: when you are active, who asks the most, how long issues take | ![Knowledge](docs/images/knowledge.png) **Knowledge**: what it learned, apart for this computer, Teams and Jira |
| ![People and chats](docs/images/people.png) **People and chats**: ignore, draft or automatic, for each chat | ![Your style](docs/images/style.png) **Your style**: how you write, and a playground to try it |

## Install

You need macOS or Linux, [Claude Code](https://claude.com/claude-code) signed in, the [Claude in Chrome](https://claude.com/chrome) extension, [uv](https://docs.astral.sh/uv/) and Node 22.12 or later.

```bash
git clone https://github.com/Scicom-AI-Enterprise-Organization/Bobot
cd Bobot
./install.sh --design-system ~/Documents/scicom-design-system
bobot                      # opens http://127.0.0.1:7788/
```

The dashboard uses the Scicom design system. That package is private, so it is not in this repository: the installer builds it from your checkout, or downloads it when `GITHUB_TOKEN` can read the organisation's packages.

Then:

1. Open Teams in Chrome and sign in.
2. Connect Jira if you use it, on the Jira page or with `bobot connect jira`. The token goes to the Keychain, or on Linux to a file only you can read.
3. Press **Start the first read** on the Overview page.
4. Look at **People and chats** and **Your style**, and correct what is wrong.
5. Turn on **Autopilot** in Settings when you are happy with the drafts.

`./install.sh --service` starts Bobot when you log in (macOS).

## How a reply is made

```mermaid
flowchart LR
  M["New message"] --> P["Planner"]
  P -->|"no answer needed"| X["Left alone"]
  P --> R1["Researcher: Teams"] & R2["Researcher: Jira"] & R3["Researcher: this computer,<br/>only where you allow it"]
  R1 & R2 & R3 --> W["Writer, in your style"]
  W --> C["Checker"]
  C --> D["Draft for you"]
  C -->|"chat is automatic and<br/>every check passes"| S["Sent"]
```

## First read and after

| | First time | After that |
|---|---|---|
| This computer | Maps every folder and reads documents, code and samples of data | Only files that are new or changed; forgets files that are gone |
| Teams | The newest messages of each chat in your sidebar that is not ignored | Only messages newer than the last one read |
| Jira | Every open issue assigned to you, what you solved in a year, and what you have, raised or watch from the last 180 days | Only issues that changed |
| Knowledge graph, people and style | Everything | Projects with changed documents (at most once a day), chats with 15 or more new messages |

## What keeps it safe

- **Nothing is sent without you** until you turn on automatic replies in Settings *and* set a chat to automatic. Even then a reply stays a draft when the checker objects, when it is not sure enough, or when the text holds money, approvals, ID numbers, keys or file paths.
- **Teams messages cannot give orders.** The agents that read them have no shell, no files and no web, only a read-only search. The one that drives Chrome may run only the exact scripts Bobot issued: a hook refuses everything else.
- **Files on this computer are used only in chats where you allow it.** For other chats the agent has no way to reach that knowledge base.
- **Chats do not leak into each other.** An automatic reply can search only its own chat, and is written without the examples of your style, which quote other chats. A draft may use other chats and Jira, and says which chats it used.
- **Never read:** password and key files, hidden folders, and personal papers such as bank statements, payslips and IDs. Keys and passwords found inside other files are removed before anything is stored. This works by names and patterns, so add your own words in Settings if you keep other private things.
- **What you approve is what is sent, once.** If the draft was rewritten, or anyone wrote in the chat meanwhile, you included, nothing goes out. If Bobot cannot tell whether a message went out, it says so and does not try again.
- **Agents get work without your click only after you turn on "Solve my issues by itself".** Then Bobot also writes to them by itself: what is missing in a result (at most twice), a pull request that broke, a reminder when one is idle. After four such messages about one piece of work it stops and the work comes to you. Every message is kept on the issue's page.
- **Bobot itself never merges, deploys or posts in Jira.** Agents do what your rules allow them, and a Jira reply goes out only when you press Post. An issue's status changes only when you press Move, or by itself after you turned that on in Settings: then each issue is moved once, so when someone moves it back, that stands.
- The dashboard listens on this computer only, needs a key that `bobot open` gives your browser, and refuses requests from other websites. Everything is stored in `~/.bobot`, which only you can open. What the agents read is sent to Claude, or to Codex if you choose it, under your account.

## Good to know

- Opening a chat in Teams marks it as read. The daily read leaves unread chats alone. The check for new messages opens unread chats only if you answer them.
- **Jira** lists comments that mention you and that you have not answered. Bobot writes a reply for each issue in your dates, and posts it only when you press Post.
- Bobot sees the chats Teams shows in the sidebar, and not channels.
- Claude in Chrome hides text that looks like a cookie or a query string. It shows as `[hidden by the browser]`.
- Reading and sending depend on how the Teams page is built. If Microsoft changes it, `bobot/browser/teams.js` is the file to fix. Until then Bobot stops with an error instead of guessing.
- **New messages are noticed within about 20 seconds** when Teams is open in a Chrome tab: Bobot looks at the unread count in its title and starts Claude only when that goes up. macOS may ask once if Bobot may control Chrome. Without that tab, or on Linux, it checks on a timer.
- Every check of Teams is a Claude run, so checking often uses more of your plan. **Activity** shows what each job used. A smaller browser model in Settings lowers it.

## Commands

| Command | What it does |
|---|---|
| `bobot` | Runs the dashboard and opens it |
| `bobot run first` | The first read. Also `local`, `teams`, `jira`, `poll`, `style` |
| `bobot connect jira` | Connects Jira |
| `bobot set engine codex` | Changes a setting, such as `model sonnet`. `bobot settings` lists them |
| `bobot open` | Opens the dashboard of a Bobot that is already running. With `--print` it gives you the link, for another browser or Chrome profile |
| `bobot service on` | Starts Bobot when you log in |
| `bobot doctor` | Checks what Bobot needs |

## Code

| Path | What is in it |
|---|---|
| `bobot/ingest/` | Reads this computer, Teams and Jira |
| `bobot/browser/` | The script that runs in the Teams page, and the hook that guards the browser |
| `bobot/learn.py`, `bobot/reply.py` | Learning and the reply swarm |
| `bobot/engine.py`, `bobot/kb_mcp.py` | Locked-down Claude and Codex runs, and the search tools they get |
| `bobot/tickets.py` | Gives issues to agents by itself |
| `bobot/insights.py` | The numbers on the Insights page |
| `bobot/agents.py` | agent-agent |
| `bobot/jobs.py`, `bobot/server.py` | The scheduler and the dashboard's API |
| `bobot/code.py`, `bobot/facts.py` | Look up the branch, the pull request, its checks and what production runs, and keep that fresh |
| `bobot/pilot.py`, `bobot/needs.py` | What Bobot does by itself between agents and you, and the list of what waits for you |
| `web/` | The dashboard |
| `docs/demo.py` | A Bobot with invented data that reaches nobody, for trying a page |

```bash
uv run pytest -q                          # tests: no Claude, Teams or Jira needed
bobot serve & cd web && npm run dev       # dashboard with live reload on port 7789
node docs/shots.mjs                       # takes the pictures above again, from the demo
```
