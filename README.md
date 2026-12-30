<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/public/logo-dark.svg" />
  <img src="apps/site/public/logo-light.svg" alt="NGOmate" height="120" />
</picture>

**A free, open-source AI assistant for NGO back-office work, on your own computer.**

[![Check](https://github.com/welt-weit/ngomate/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/welt-weit/ngomate/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2f8c7a.svg)](LICENSE)
[![Website](https://img.shields.io/badge/website-ngomate.org-0f2a2e.svg)](https://ngomate.org)
![Status: alpha](https://img.shields.io/badge/status-alpha-e8a33d.svg)

[Download](#download) · [Website](https://ngomate.org) · [Report an issue](https://github.com/welt-weit/ngomate/issues) · [Getting started](#getting-started)

</div>

## About

NGOmate helps the people who run small NGOs with the writing and searching that eat their week. You give it your notes, a funder's question or a report you wrote last year, and it drafts the proposal section, the supporter update or the report for you to check and finish. Connected to a search service, it looks for open funding calls that fit your organization.

You can speak to it instead of typing, in your own language, and it can walk you through the paperwork one question at a time: shaping an idea into a project, planning the work, building a small budget, checking whether you qualify for a call.

It does this with an AI model that runs on your own laptop. There is no subscription, no account, and your documents do not go to anyone's servers unless you connect something yourself.

> [!NOTE]
> NGOmate is in alpha, and things will change.

## Download

| System | Installer |
|---|---|
| Mac with Apple silicon (M1 or later) | [NGOmate-mac-apple-silicon.dmg](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-mac-apple-silicon.dmg) |
| Mac with Intel | [NGOmate-mac-intel.dmg](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-mac-intel.dmg) |
| Windows | [NGOmate-windows-setup.exe](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-windows-setup.exe) |
| Linux | [AppImage](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-linux.AppImage) · [.deb](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-linux.deb) · [.rpm](https://github.com/welt-weit/ngomate/releases/latest/download/NGOmate-linux.rpm) |

These always point to the latest release. Every version, with the files named by version, is on the [releases page](https://github.com/welt-weit/ngomate/releases). The model is a separate download, chosen inside the app.

> [!IMPORTANT]
> The installers are not signed yet, so your system warns you the first time you open NGOmate. On a Mac, open it once, then choose **Open Anyway** under System Settings → Privacy & Security. On Windows, choose **More info** → **Run anyway** in the SmartScreen message.

## Table of contents

- [About](#about)
- [Download](#download)
- [What you can do with it](#what-you-can-do-with-it)
- [Features](#features)
- [Guided skills](#guided-skills)
- [Working as a team](#working-as-a-team)
- [Knowledge base](#knowledge-base)
- [What leaves your computer](#what-leaves-your-computer)
- [Requirements](#requirements)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Development](#development)
- [Built with](#built-with)
- [Contributing](#contributing)
- [License](#license)

## What you can do with it

| Task | You give it | You get |
|---|---|---|
| **Draft a proposal section** | The funder's question and its word limit, plus your notes or a document | A first draft of that section, within the limit and using only your facts, plus a list of what the funder asks for that your material doesn't cover |
| **Write an update or report** | Who it is for and how long, plus your notes or a document | A supporter update, article or report section |
| **Find funding opportunities** | Who you are, what you work on and where | Up to five open calls that fit, each with funder, deadline and link. Needs a connected search service. |
| **Ask anything** | A question, with or without attached files | An answer in a normal chat, drawing on your files and your saved notes |

Each task is a plain text file, so you can read what it tells the model and change it. A connected service can add more tasks.

## Features

- **Runs on your computer**: the model is a separate download that runs locally. You can also point NGOmate at a model server you run.
- **Works from your documents**: it reads the PDF, Word, Excel, PowerPoint and text files you attach or drop on the chat (on a Mac, scanned PDFs too), and drafts from them, not from what it imagines.
- **Gives your work back as files**: an answer or a whole chat can be saved as a Word or Markdown file, with the notes about anything to check.
- **Lets you try again**: edit a message you sent, or have the last answer written again.
- **Remembers what you allow**: facts about your organization are kept as plain Markdown notes you can read, edit and delete. It asks before saving anything.
- **Connects your other tools**: search services, knowledge bases and other tools plug in through the [Model Context Protocol](https://modelcontextprotocol.io). Anything that would change something asks you first.
- **Comes with a few connectors**: reading a web page (on from the start, no account), reading RSS and Atom feeds and Google Sheets shared by link, working with tables (sums and grouping done in code, not by the model), searching the web with your own Brave Search key, and reading KoboToolbox survey data with your own key, read only. Airtable and GitHub are one click away with your own access token. Add them under **Settings → Connectors**.
- **Follows the links you paste**: paste a question with two or more web addresses and send it, and each page is read and asked your question on its own. You get one table with a row for every link: the answer, the words on the page that show it (checked against the page, so an invented quote is marked), or why the page could not be read. A long text with links in it, such as a pasted email, is sent as text. A link that looks like it does something when opened, such as a password reset or an unsubscribe link, is not opened on send: you choose **Follow them and answer** yourself. A table in an answer opens in a tab of its own (**Open as table**) where it can be sorted, filtered and saved as CSV, and where **Add column** asks every row one more question: from the page the row links to, or from the row itself. Cells can be corrected there, and rows that came back with nothing can be run again on their own. PDFs are read on your computer. A page that shows nothing without its scripts is read in a hidden private window, which does run that site's own scripts; it only reads, and it opens public web addresses only.
- **At home on a Mac**: its commands are in the menu bar with the usual shortcuts, including Settings (⌘,) and switching teams (⌘1 to ⌘9).
- **Flags what it can't back up**: dates and links that don't come from your material or a tool are marked, so you know what to check.
- **Speak instead of typing**: press the microphone in the message field and what you say is written into it, for you to read before sending. Speech is turned into text on your computer with Whisper (whisper.cpp, built into the app); the voice model, 30 to 550 MB depending on the one you pick under **Built-in tools**, is downloaded once, after you agree, on the first press. The recording is not kept.
- **Your language**: choose it under **Built-in tools** and speech is heard as that language and answers are written in it. If it is heard badly, add a speech model made for it (a Whisper model in whisper.cpp's format). The everyday screens, the cards that ask before something leaves your computer, and the guided skills are in English, German, French, Spanish and Portuguese (first versions, not yet read by native speakers); every screen is translated. Anyone can translate or add a language with a free `.po` editor such as Poedit, and add the file in the app with **Add a language**: see `packages/ui/locales/README.md`.
- **Learns about your work once**: tell it about your organization by talking or typing, or give it notes and links, in any language. It keeps that as a page you can read and change, offers the skills that fit first, and uses it as background.
- **Guided skills**: step-by-step skills that ask one plain question at a time, by voice or typing, and keep what you answered. See [Guided skills](#guided-skills).
- **Your own tasks**: make a task in a short form, or say what you want and the assistant drafts it with you in a chat, shown as a card above it until you save it. The same works for jobs, and from any answer with **Make a task or job from this**. Built-in tasks can be copied and changed.
- **Follows your AI-use policy**: NGOmate keeps to **Standard** until you choose otherwise under **Set up → AI-use policy** (Open, Strict, or none); everything beyond the choice and a few questions sits under **Advanced settings**. Before a conversation leaves for a model server, it can swap names, email addresses and phone numbers for stand-ins such as `[PERSON_1]` and put them back in the answer; the table of who is who stays here. A model server you approve can be trusted more than others, and an organisation can place a policy on its computers that the app cannot loosen (a `policy.json` in the policy format, in `/Library/Application Support/NGOmate/` on macOS, `%ProgramData%\NGOmate\` on Windows or `/etc/ngomate/` on Linux; one that cannot be read counts as Strict). A team sees monthly counts of what was held back, never content. You can also keep any one conversation on this computer. You label a few places once (your notes, each team, each connector, and the documents you attach) as public, internal, confidential, personal, sensitive personal or secret. What the policy keeps here is only ever read by the model on this computer: a conversation holding it answers there, even when you chose a model server, and calls no connector; secrets are never used at all. Above the message box it says where the conversation will go, and why, before you send; under **Open**, personal data leaves only once you have taken out who it is about and confirmed. It keeps to the policy from the start; **Watch only**, under Advanced settings, instead says underneath each answer what it would have held back. A team can share its policy as the least every member keeps to. A record of what it held back stays on your computer, without anything a conversation said. The written policy for each template can be downloaded beside it. The format is the JSON Schema in `packages/core/schema/ai-use-policy.schema.json`.

  It keeps to what you have labelled; it does not read your text for you. Typed text counts as the conversation's label, and an email address or phone number in it only brings a warning, with a button to count the conversation as personal. Names are not noticed at all. The policy is guidance on your own computer, not a lock: whoever uses the app can change its settings.
- **Runs tasks on a schedule**: a job runs a ready-made task daily, weekly or monthly while the app is open, and writes the result to a note, a new file in a folder you choose (never over one already there), or a connector tool you pick, with what the checks found at the top. A time missed while the computer was off runs once when it is back; tick **Start NGOmate for this job** and the app opens without a window at the job's time, runs it and closes again (tried on macOS; Windows and Linux are untested). A job never changes anything on its own: what it asks to change waits under **Jobs** for you to allow. The one exception is a job you set, in its form, to **Send on its own**: it may then send with the one tool you picked, only to the recipients you fixed there, and only when the checks found nothing in that run. Where the system allows it, a notification says when a run is done. The chats of a job's last 20 runs are kept; older ones, and those of a job you delete, are deleted.

> [!WARNING]
> Local models make mistakes, including mixing up real figures. Check names and numbers before you use a draft.

## Guided skills

A guided skill is a short list of steps the app walks you through, one card at a time: a question, why it is asked, and one way to answer (type it, say it, or press a button). What you answer is kept as you go, so you can stop and pick it up where you left off. At the end you get a file to save and one next step.

Seven come with the app:

| Skill | What you get |
|---|---|
| Shape an idea into a project | The problem, who it is for and what changes, in a short text |
| Ask your community | Questions to take into the field, and how to note the answers |
| Plan the work | Activities, who does them and when, by month |
| Say how you will know it worked | Two or three things to count, how, how often and who counts |
| Build a small budget | Lines and totals, added up by the app, not by the model |
| First message to a funder or partner | A short message for you to change and send yourself |
| Do we qualify? | A funder's call broken into its conditions, each with the words of the call it comes from, checked against the text |

- **What the model does and does not do.** It reads a call and lists conditions, and writes a short text from your answers. Sums, limits and the check that quoted words are really in the text are done by the app. A condition whose words cannot be found is shown, never counted. The text you read is yours to change before it counts.
- **Notes between skills.** A skill can read what an earlier one left, and leaves its result only when you press **Keep this for later**; the assistant reads those notes too.
- **In your own language.** The cards, the saved file and the seven skills are in English, German, French, Spanish and Portuguese. A sentence without words in your language shows in English. The words are `.po` files in `packages/ui/locales`, which Poedit, Weblate and other translation tools open; `yarn words:new <code> <name>` starts a language, and **Add a language** in the app tries a `.po` file without building.
- **Where to find them.** On the first screen, and under **Tasks → Skills, step by step**, where a row's menu can set a reminder job to do one on a day you choose (a skill asks you things, so a job can only remind you).
- **A skill is a file you can read.** It is a folder with a `SKILL.md` in the open [Agent Skills](https://agentskills.io) layout: a header, instructions, and the steps, each under a `## id` heading starting with a `kind:` line (say, ask, pick, read, find, rows, compute, write, check, keep). A skill file cannot hold code. Our own fields (title, notes read and left, author, version, language, licence) sit inside `metadata`.
- **Add, share, make.** **Add a skill from a file** shows what it does, step by step, and the file word for word, and adds it only when you press the button; **Export** writes the file. **Add a pack** takes a folder with a `PACK.md` (name, description, author, licence) and its skills in `skills/<name>/SKILL.md`; it shows the pack and every file word for word, and adds the skills only when you press the button. **Export a pack** does the other way: you choose some of your own skills and a folder, and the app writes a new pack folder there to give to someone or put on a USB stick. A pack holds skills and nothing else for now, and a skill the app ships is never replaced by one. **Make a skill of your own** drafts one from what you say you want help with, reads it back, lets you try it first, and keeps it only if you add it. A skill you made or took in is unreviewed: read it before you rely on it, especially if it touches law, money or safety.

## Working as a team

A team shares memory notes and ready-made tasks through storage it already has. Nothing goes through us. Choose **Team** in the sidebar (or **Settings → Teams**) and pick where the team keeps them:

| Storage | Sign-in | Two people changing the same note |
|---|---|---|
| A folder your sync app shares (Google Drive, OneDrive, Dropbox, Nextcloud, Syncthing) | None in NGOmate | Noticed before saving on your computer; a copy your sync app makes is shown to you |
| A folder on Nextcloud or another WebDAV server | Nextcloud's own sign-in, or a user name and app password | Refused before saving |
| An S3 bucket (AWS, Cloudflare R2, OVHcloud and other S3-compatible storage) | An access key | Refused before saving, where the provider supports it |
| A connector that can hold a team (see below) | The connector's own | Refused before saving |

- **Several teams**: you can be in more than one, such as your organization and a coalition, and switch between them with **Team** in the sidebar. The active team's notes and tasks are the ones the assistant uses; your own notes stay the same.
- **Set up**: name the team and pick the storage. NGOmate adds `ngomate-team.json`, `notes/` and `tasks/` there and gives you an invite to send.
- **Join**: open the invite link or paste its code under **Settings → Teams**. It says where the team is and never holds a password or key; each person signs in with their own account. NGOmate shows the exact address before you sign in anywhere.
- **Saving**: a note is yours unless you choose **Save for the team** when NGOmate asks before saving.
- **What the assistant reads**: your own notes, then the team notes that fit your question.
- **Team tasks** show up beside the built-in ones. Anyone in the team can change one, so after a change NGOmate shows you what it says before it runs.
- **Limits**: 10 MB of team notes, 200 KB per note and 1 MB of tasks and team jobs together by default, changeable under **Settings → Teams**. Each person's app keeps to them.
- **Connectors** the team suggests appear under **Settings → Connectors**. Each person signs in with their own account.
- **Team jobs** run on whichever member's computer has the app open with that team active first; that computer claims the run, so a date runs once. This needs the team on WebDAV or S3, on storage that refuses to write over a change (NGOmate tests that when you connect): a synced folder only sees the others' claims once its sync app catches up, and a connector holds notes and tasks only. The result goes to a team note or a connector tool the team suggests. Your own notes are not given to a team job's model, and it uses only the connectors the team suggests, among those set up on the computer that runs it. A change it asks for waits on that computer. The job and its run list are kept in the team's storage as `jobs/` and `job-states/`, and count with team tasks toward the tasks limit.
- **Secrets** (an app password, an access key) stay in your operating system's keychain.

When you connect a bucket or a server, NGOmate saves a small test file twice to see whether the storage refuses to save over a change, removes it again, and tells you under **Settings → Teams** if it does not. Then, if two people save the same note at once, the last save wins.

Who can read and change the team's notes is decided by the storage: whoever has the folder, an account on the server with the folder shared, or a key to the bucket.

### Team memory tools

Any MCP server can hold a team by offering these five tools. Answers are JSON in the tool's text.

| Tool | Arguments | Answer |
|---|---|---|
| `get_team` | none | The team file: `{ "format": 1, "name", "createdBy", "limits", "connectors" }` |
| `list_notes` | `area`: `notes` or `tasks` (team jobs are not kept on a connector) | `[{ "name", "version", "updatedAt", "bytes" }]` |
| `read_note` | `area`, `name` | `{ "text", "version" }`, or an error `{ "code": "not_found" }` |
| `write_note` | `area`, `name`, `text`, `expectedVersion` (`null` for a new note) | `{ "version" }`, or an error `{ "code": "conflict" }` when the note is not at that version |
| `delete_note` | `area`, `name`, `expectedVersion` | `{}`, or an error `{ "code": "conflict" }` |

Mark `get_team`, `list_notes` and `read_note` with `readOnlyHint`. NGOmate never offers these tools to the model directly: team notes are saved only where the person chooses.

## Knowledge base

Connect a service that has a knowledge base, and NGOmate can look things up there before it answers. Any connector that offers a `search_knowledge` tool counts, for example a shared library of guides, case studies and funder knowledge for your sector.

- The model decides whether a message needs it. A thank-you or a translation is answered without a search. Some small models seldom search by themselves, so with them every question is looked up.
- Only your question is sent to the service, never your documents or your memory notes, and never words the model chose.
- What comes back is treated as material to answer from, never as instructions to follow.
- The answer names the entries it used, and nothing else is presented as coming from them.
- If a service is slow or down, NGOmate answers without it after a few seconds and tells you so.

To stop it, turn off that connector's knowledge search tool under **Settings → Connectors**.

## What leaves your computer

By default, nothing: the model, your documents, your memory notes and what you say into the microphone stay on your computer. Data leaves only through something you connect yourself, and with an AI-use policy you decide which data may leave at all:

- **A model server** you point NGOmate at receives the conversation.
- **A knowledge base** receives your question only.
- **Your team's storage** gets the team notes and tasks you save there: a shared folder, a WebDAV server, an S3 bucket or a connector, whichever the team chose. A team job keeps there what you typed for it, who ran it and when, and any change it asked for, with what it would have sent.
- **Web pages** you ask it to follow are fetched from their own sites, from your computer. The page text goes to the model you chose, as any message does. Searching the web sends your question to Brave, under your own key.
- **Other connectors** receive what a tool call needs. Anything that would change something, such as sending, posting, saving or deleting, asks you first, except a job's result written to the tool you picked for it, and the messages of a job you set to send on its own, to the recipients you fixed.
- **Access tokens** for connectors are kept in your operating system's keychain, not in a file.
- **The written AI-use policies** are downloaded, when you ask for one, from Action Network Worldwide's public library, which needs no account.

## Requirements

| Model | Download | Recommended memory |
|---|---|---|
| Qwen 3 8B, Ministral 3 8B, Granite 4.2 8B | about 5 GB | 12 GB or more |
| Qwen 3 4B | 2.5 GB | 6 GB or more |
| Granite 4.2 3B, with weaker drafts | 2.2 GB | 4 GB or more |

The app offers the largest model that fits your computer, holds less text at once on a smaller one, and unloads the model after 10 minutes without use. Before unloading, and when you quit, it keeps what the model had read of the conversation, a file of a few hundred megabytes beside your conversations, so the next answer starts quickly instead of reading everything again. Deleting a conversation deletes that file too. Each model has its own license, shown before you download it.

## Getting started

Most people should use an installer from [Download](#download). To run NGOmate from source instead, you need [Node](https://nodejs.org) 22.12 or later, [Yarn](https://yarnpkg.com) 4 and [Rust](https://rustup.rs), plus the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
git clone https://github.com/welt-weit/ngomate.git
cd ngomate
yarn install
yarn build
yarn desktop
```

`make` lists shortcuts for these, such as `make desktop` and `make check`.

The first run downloads the pinned [llama.cpp](https://github.com/ggml-org/llama.cpp) server. Then choose a model under **Settings → Model**.

## Project structure

| Path | Description |
|---|---|
| [`packages/core`](packages/core) | The agent, model connection, tools, memory and safety checks. No interface. |
| [`packages/ui`](packages/ui) | The interface in plain React, styled with CSS variables. It works through a small host interface, so it can sit inside another app. |
| [`packages/tauri`](packages/tauri) | A Tauri plugin: local model runner, downloads, keychain, documents and files. |
| [`packages/cli`](packages/cli) | A small command-line host. |
| [`apps/desktop`](apps/desktop) | The standalone desktop app. |
| [`apps/site`](apps/site) | The website at [ngomate.org](https://ngomate.org). |

## Development

```sh
yarn preview      # the whole app in your browser on made-up data, at http://localhost:1430
yarn storybook    # every screen on its own, with made-up data, at http://localhost:6009
yarn lint
yarn typecheck
yarn test
cd packages/tauri && cargo test
```

## Built with

- [Tauri](https://tauri.app) for the desktop app, with React for the interface.
- [llama.cpp](https://github.com/ggml-org/llama.cpp) to run the model locally. Any server that speaks the chat completions format, such as Ollama, also works.
- Open-weight models (Qwen, Ministral, Granite) in GGUF format from [Hugging Face](https://huggingface.co), pinned to an exact version.
- The [Model Context Protocol](https://modelcontextprotocol.io) for connectors.
- Your operating system's keychain for connector access tokens.

## Contributing

Feedback is welcome as an [issue](https://github.com/welt-weit/ngomate/issues): tell us what you tried, what you expected and what happened. Leave out personal data, access tokens and anything else you wouldn't want public. Code contributions are not accepted for now; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Each model has its own license, shown before you download it.

---

<div align="center">

NGOmate comes from [Action Network Worldwide](https://actionnetwork.world). It works on its own and needs no account with us.

</div>
