# Bobot

**Your own agent, on your own computer.** It learns how you work and write, drafts your Microsoft Teams replies in your style, and gets your Jira issues solved by coding agents: from the issue to a tested pull request, a checked deployment and a reply that carries the proof. You decide what is sent, merged and posted.

![The Overview page: what waits for you, and every unfinished issue step by step from the agent to your reply](docs/images/overview.png)

<sub>All pictures show invented people, chats and issues. `uv run python docs/demo.py` starts this demo, which reaches nobody.</sub>

## What it does

**Solves your Jira issues**

- **Hands each issue to a coding agent** through [agent-agent](https://github.com/Scicom-AI-Enterprise-Organization/Agent-Agent). You choose the dates. One step by hand, or by itself once you turn that on: a few at a time, each on its own branch.
- **Checks the agents' work.** It reads every finished result against your rules and sends back what is missing, tells an agent when its pull request conflicts or fails its checks, and reminds one that stopped half-way.
- **Follows the code, not the agent's word.** Branch, pull request, checks and what production runs are looked up from GitHub and from the running service every few minutes.
- **Writes the Jira reply with the proof:** the pull request, how it was tested, the live commit. Written only from a result that was checked, and written again when the code moves on. You read it and press Post, for one or for all.
- **Talk to Bobot, not to each agent.** On an issue's page you tell Bobot what you want. What is meant for the agent that has the issue, Bobot passes on at once, with your own words quoted. For a new idea, Bobot writes the work down, and your click hands it to a running agent or starts a new one through agent-agent.
- **Moves the issue in Jira,** when you press Move or, if you want, by itself once the fix is live and your reply is posted.

**Answers Teams like you**

- **An inbox of replies:** every chat once, with what is unread, what waits for you and what was sent.
- **Your style:** learnt from the messages you wrote. You can read it, change it, and try it in a playground that sends nothing.
- **You choose who it answers:** ignore, draft or automatic, for each chat.
- **A swarm for every reply:** a planner, several researchers side by side, a writer and a checker.

**Shows you everything**

- **One list of what waits for you:** an agent that waits for your answer, a decision, a pull request that is ready, replies to post. Everything else goes on by itself.
- **Every unfinished issue, step by step:** agent, fix, pull request, checks, live, reply.
- **News from your issues:** what other people changed or said in Jira, with what exactly changed in a description. The same news Jira sends to Teams, kept where the work is. A changed description also goes to the agent that has the issue.
- **Who works for it,** since when and for how long. When an agent needs a command from you, its page has a Run button.
- **Hear what an agent made.** A sound file an agent names is played on its page as a waveform: press or drag to move in it, go back and forward, slow it down.
- **Your work in numbers:** when you are active, who asks the most, how long issues take.

**Under it**

- **Three knowledge bases, kept apart:** this computer, Teams and Jira, each in its own file.
- **Your rules** go to every agent with its work, and into every reply.
- **Claude Code or Codex,** with your own sign-in. It starts with Claude Opus; change the engine or the model in Settings. Chrome is always driven by Claude.

## From an issue to a posted reply

| | |
| --- | --- |
| ![Jira](docs/images/jira.png) **1. Your issues.** Choose the dates, and let agents start. Each row shows the six steps of an issue. The charts are one click away. | ![One issue](docs/images/issue.png) **2. One issue.** The first screen shows how far it is, the six steps with their links, what Bobot found when it checked the agent's result, the talk with Bobot and the reply that waits. The code, the history, Jira's own text and the sound are tabs. |
| ![Jira replies](docs/images/jira-replies.png) **3. The reply.** Written in your style, with the links and the numbers. Change it if you like. | ![Post all](docs/images/post-all.png) **4. Post.** One reply, or all of them after you read them in one list. Nothing goes out without that click. |

| | |
| --- | --- |
| ![An issue whose fix is live: every step done, and its history a page at a time](docs/images/issue-live.png) **History:** every step of a finished issue, a page at a time | ![The branch, the pull request, its checks and what production runs](docs/images/issue-code.png) **Code and deployment:** the branch, the pull request, its checks, and what production runs, asked of the running service |
| ![How far all issues are, and how long each part takes](docs/images/jira-charts.png) **Charts:** how far all issues are, how long each part takes, and every issue over time | ![News from your issues](docs/images/news.png) **News:** what other people changed or said in Jira, each piece marked as read on its own |

![Thinking an idea through with Bobot, and the work it wrote down, ready to start a new agent](docs/images/talk.png)

**An idea, and no agent for it yet?** Talk it through on the issue's page. Bobot writes the work down, and you choose who does it: a running agent, or a new one in its own folder.

**5. Done.** Once the fix is live, the page shows the commit production runs and how that was checked, your posted reply, the status Bobot moved the issue to, and everything that happened on the way.

**Less clicking, if you want it.** In Settings, Bobot can post a reply by itself ten minutes after writing it, but only when an agent finished the work, Bobot found the result complete against your rules, and nothing is left for you. It is off until you turn it on.

## Teams

| | |
| --- | --- |
| ![Replies](docs/images/replies.png) **Replies:** every chat once, with the reply Bobot wrote and what it looked up for it | ![People and chats](docs/images/people.png) **People and chats:** ignore, draft or automatic, for each chat |
| ![Your style](docs/images/style.png) **Your style:** how you write, and a playground to try it | ![Insights](docs/images/insights.png) **Insights:** when you are active, who asks the most, how long issues take |

## Agents and rules

| | |
| --- | --- |
| ![Agents](docs/images/agents.png) **Agents:** who works for Bobot, and for how long | ![An agent's work](docs/images/agent.png) **An agent's work:** what it says, the sound it made as a waveform you can move in, a Run button when it needs a command from you, and a box to write to it |
| ![Rules](docs/images/rules.png) **Rules:** what you always want, for agents, for replies or for both | ![Activity](docs/images/activity.png) **Activity:** every run of Bobot itself, and what it used |

## What it knows, and its settings

| | |
| --- | --- |
| ![Knowledge](docs/images/knowledge.png) **Knowledge:** what it learnt, apart for this computer, Teams and Jira | ![Settings](docs/images/settings.png) **Settings:** the engine, working hours, what runs by itself |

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
- **A new agent starts only from your click,** with the brief you read. Whether it may run commands without asking each time is a box you tick there.
- **Only real sound files are played:** ones the agent itself named, inside your home folder, not in a hidden or private folder, and checked by their first bytes.
- **Bobot itself never merges, deploys or posts in Jira.** Agents do what your rules allow them, and a Jira reply goes out only when you press Post. An issue's status changes only when you press Move, or by itself after you turned that on in Settings: then each issue is moved once, so when someone moves it back, that stands.
- **Another Jira site starts empty.** A key such as OPS-1 names another issue there. So when you connect Jira to another site, Bobot forgets the issues, replies and history of the one before, and no old draft can be posted to the wrong issue.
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
| `bobot/chat.py`, `bobot/sound.py` | Thinking an issue through and starting an agent from it; the sound files an agent names |
| `bobot/pilot.py`, `bobot/needs.py` | What Bobot does by itself between agents and you, and the list of what waits for you |
| `web/` | The dashboard |
| `docs/demo.py` | A Bobot with invented data that reaches nobody, for trying a page |

```bash
uv run pytest -q                          # tests: no Claude, Teams or Jira needed
bobot serve & cd web && npm run dev       # dashboard with live reload on port 7789
node docs/shots.mjs                       # takes the pictures above again, from the demo
```
