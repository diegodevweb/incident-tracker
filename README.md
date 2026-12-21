# Incident Tracker

Incident Tracker is a centralized platform for monitoring, managing, and analyzing application errors and customer-reported incidents.

It enables real-time ingestion of error logs from external systems and provides a structured workflow for tracking, investigating, and resolving issues, improving system reliability and operational visibility.

---

## Overview

Modern applications often rely on multiple systems and integrations, making it difficult to track failures and maintain visibility over incidents.

Incident Tracker solves this by:

* Centralizing error logs from different sources
* Allowing teams to manage incidents in a structured way
* Providing historical data for analysis and reporting
* Enabling better communication between technical teams and stakeholders

---

## Architecture

The platform is built using a modular and scalable backend architecture:

```
External Systems (Laravel, APIs)
            ↓
      Incident Tracker API (NestJS)
            ↓
        Prisma ORM
            ↓
         MySQL Database
```

---

## Tech Stack

### Backend

* NestJS
* Prisma ORM
* MySQL
* DTO validation with class-validator

### Infrastructure

* Docker (local development and production images)
* Caddy (HTTPS) in front of a single server, S3-compatible storage (Cloudflare R2 in production)

---

## Core Features

### Error Log Ingestion

* Receive error logs via API (`POST /incidents/error-logs`), authenticated by a per-client webhook key
* Structured storage of logs with metadata
* Support for multiple sources (systems, services, integrations)

---

### Incident Management

* Register and manage incidents linked to system errors
* Track status (open, in progress, resolved)
* Associate logs, metadata, and contextual information

---

### Data Structuring

Each error log includes:

* Message
* Severity level
* Environment (production, staging, etc.)
* Source system
* Timestamp
* Structured metadata (JSON)

---

### Observability

* Centralized visibility of system failures
* Foundation for dashboards and reporting
* Historical tracking of incidents

---

## API Example

### Create Error Log

**POST** `/incidents/error-logs`

Header `x-api-key: <webhook key of the company>`. The incident is created for the client company that owns the key, always with status `OPEN` and source `WEBHOOK`; sending `companyId`, `source` or `status` in the body returns 400.

```json
{
  "title": "NFe rejeitada",
  "description": "Rejeição na autorização da nota",
  "message": "cStat 696",
  "level": "WARNING",
  "priority": "ERROR",
  "environment": "production",
  "occurredAt": "2026-04-24T16:21:53.000Z",
  "metadata": {
    "cStat": "696",
    "xMotivo": "Rejeição exemplo"
  }
}
```

`GET /incidents/error-logs` and `GET /incidents/error-log/:id` use the same header and only return logs of the key's company.

### Webhook keys (admin only)

Each client company gets its own keys, managed on the company page (**Integrações**) or through the API. Only a SHA-256 hash is stored; the full key is shown once, in the creation response. To rotate a key, create a new one, update the integration and revoke the old one.

* **POST** `/companies/:companyId/webhook-keys` with `{ "name": "ERP produção" }`: creates a key and returns it in `key`
* **GET** `/companies/:companyId/webhook-keys`: lists the keys (prefix, name, creation, last use, revocation), never the key itself
* **DELETE** `/companies/:companyId/webhook-keys/:keyId`: revokes the key

Keys of a disabled company stop working until the company is enabled again.

### Client companies and accounts

A client is a company with any number of users. Every user of a company sees all of its incidents (opened by any of them or by the webhook), and each incident shows who opened it. Admins manage companies and their users on the **Clientes** page (or the API below). There is no self sign-up. Admins themselves are managed on the **Admins** page (see [Admin accounts](#admin-accounts)).

* **POST** `/companies` with `{ "name", "cnpj"? }`: creates a company. The CNPJ is optional, unique, accepted with or without punctuation and validated by its check digits, numeric or alphanumeric
* **GET** `/companies?page=&pageSize=&q=&status=active|disabled`: lists companies (search by name or CNPJ) with their user count and open incidents
* **GET** `/companies/:id` and **PATCH** `/companies/:id`: read or change name and CNPJ (`"cnpj": null` removes it)
* **POST** `/companies/:id/disable` and `/enable`: none of its users can log in, their sessions end and its webhook keys stop working. Companies are disabled, never deleted
* **GET** `/companies/:id/users` and **POST** `/companies/:id/users` with `{ "name", "email" }`: lists users, or creates one with a random temporary password returned once in `temporaryPassword`
* **PATCH** `/companies/:id/users/:userId`: changes name or e-mail
* **POST** `/companies/:id/users/:userId/password-reset`: issues a new temporary password and ends the user's sessions
* **POST** `/companies/:id/users/:userId/disable` and `/enable`: a disabled user cannot log in and loses its sessions. Users are disabled, never deleted

An admin opening an incident must send `companyId`; a client user always opens it in their own company.

With a temporary password, the only things a user can do are read `GET /account`, change the password at `POST /account/password` (current and new password; the new one follows `src/auth/password-policy.ts`) and log out. Changing the password ends the user's other sessions. `PATCH /account` changes the user's own name.

### Admin accounts

Any admin manages the other admins on the **Admins** page, with the same rules as client users: the panel issues a temporary password, shown once, that must be changed at the first login, and admins are disabled, never deleted. Nobody changes their own account here; that is done on **Meu perfil**. Since the one acting is an active admin who cannot disable themselves, the panel always keeps an active admin; only two admins disabling each other at the same moment could lock everyone out, and the command below creates a new admin in that case. The first admin of a new database still comes from the command in [Creating admins](#creating-admins).

* **GET** `/admins` and **POST** `/admins` with `{ "name", "email" }`: lists admins, or creates one with a random temporary password returned once in `temporaryPassword`
* **PATCH** `/admins/:userId`: changes name or e-mail
* **POST** `/admins/:userId/password-reset`: issues a new temporary password and ends the admin's sessions
* **POST** `/admins/:userId/disable` and `/enable`: a disabled admin cannot log in and loses its sessions

Any of these on the admin's own id answers `403`, and a client user's id answers `404`.

### Working on an incident

Both sides see the same incident page: status, corrective action, timeline, attachments and a conversation.

| Action | Client user | Admin |
| --- | --- | --- |
| Change the status (**PATCH** `/incidents/:id` with `{ "status" }`) | Only to mark it `RESOLVED` or to reopen a resolved one (`RESOLVED` → `OPEN`) | Any status |
| Corrective action text and corrective prints (same PATCH, `correctiveActions` and the `correctiveAttachments` files) | No (403) | Yes |
| Attach evidence after opening (**POST** `/incidents/:id/attachments`, multipart `attachments`, up to 5 PNG/JPEG of 10 MB) | Yes | Yes |
| Write in the conversation (**POST** `/incidents/:id/comments` with `{ "message" }`, up to 10,000 characters) | After the first message written by an admin (403 before that) | Any time |

Every status change and attachment goes to the timeline with who did it. Messages cannot be edited or deleted, and each one shows its author's name and side; the client never sees an admin's e-mail.

### New incident alerts (Telegram)

The API can send a Telegram message to the team when a new incident arrives: one opened by a client user on the panel or one created by the webhook. Incidents opened by an admin do not send one. The message has the number, title, company, criticality with its response target, environment, who opened it and a link to the incident; it never carries the description or the attachments.

The first incident of a burst is sent right away; the ones that arrive in the next 5 seconds go together in one message, most critical first. A failed delivery never blocks the incident: it only logs a `WARN` in the `api` logs.

To turn it on (no phone number is involved: the bot talks to the chat you start with it):

1. In Telegram, talk to **@BotFather**, send `/newbot` and pick a name and a username ending in `bot`. It answers with the bot token (`123456789:AA...`). Treat it as a password: whoever has it can post as the bot
2. Open your bot (`t.me/<username>`) and press **Start**. A bot cannot write to someone who never wrote to it. For a team group, add the bot to the group and send any message there
3. Find the chat id. This asks for the token without leaving it in the shell history and prints the id of every chat that wrote to the bot (a group's id is negative):

   ```bash
   read -rs TELEGRAM_BOT_TOKEN && curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getUpdates" | grep -o '"chat":{"id":-\?[0-9]*'
   ```

4. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` (several chats: ids separated by commas) and run `docker compose -f docker-compose.prod.yml up -d`. In production the link uses `DOMAIN`; locally, set `PANEL_URL` (for example `http://localhost:3000`) in `backend/.env`
5. The `api` log says `Avisos de chamado novo no Telegram ligados (1 conversa)` on start. Open an incident as a client user to see the message

To turn it off, empty both variables and run `up -d` again.

### Triage agent (Claude Code)

A Claude Code scheduled task can read every new incident, classify it, look for similar resolved incidents, investigate the code when the product's repository is attached, and leave a **triage** for the team: a summary with the probable cause, what it already did, what it proposes, questions for the team and a draft reply to the client. When it finds a bug it can fix, it also prepares the **fix** without committing it: the diff waits for an admin's approval on the incident page, and only then does the agent commit it on a branch and open the pull request. Merging and deploying stay with the team. It runs on the Claude subscription of whoever owns the task (no API key), and only when something arrives: the API fires the task when a client opens an incident or reopens a resolved one, and when an admin approves a fix or asks for changes.

What the agent can and cannot do:

* It reads incidents of every company and writes triages. It cannot write in the conversation, change the status, the criticality or N1, and its triage does **not** stop the SLA clock: the first response is still the team's
* The triage shows only to admins, in an **Agent triage** card on the incident page, and goes to the team's Telegram (when the alerts are on). The client never sees it. **Use as reply** puts the draft in the conversation box, for the admin to review and send
* One triage per response deadline: a reopened incident gets a new one. Two runs at the same time never duplicate it (the second gets `409`)
* A fix never reaches a repository without approval. The agent sends the diff with the triage (no commit, no push); an admin approves it, asks for changes (with a note the agent follows to send a new version) or discards it. After the approval the agent applies exactly that diff on a `claude/chamado-<id>-correcao-<fix>` branch, commits, opens the pull request and records its link; if the diff no longer applies, it reports the failure instead of editing it, and the admin can try again or ask for changes. It never merges, approves its own pull request or deploys
* Webhook incidents stay out unless `AGENT_TRIAGE_WEBHOOK=true`, because the webhook sends bursts and every triage uses the subscription's usage limits
* The API waits 60 seconds after an incident or a review, so a burst goes in one run, and never fires the task more than once every 5 minutes (a task accepts 30 fires per hour, an account 100). Every run starts from what is waiting (approved fixes, fixes with changes requested, then the triage queue), so work left over from a failed fire is picked up by the next one

The agent's instructions are in [`agent/triage-prompt.md`](agent/triage-prompt.md). The task's own prompt only points to that file, so changing how the agent works is a commit, not an edit in claude.ai.

| Route (header `Authorization: Bearer <AGENT_API_TOKEN>`) | What it does |
| --- | --- |
| **GET** `/agent/queue?limit=10` | Incidents waiting for the team's response and without a triage for the current deadline, the closest deadline first |
| **GET** `/agent/incidents/:id` | The whole incident: description, signed print URLs, the latest 20 logs, the conversation and earlier triages |
| **GET** `/agent/incidents?q=&status=&companyId=&page=&pageSize=` | Search in title, description and corrective action, resolved incidents included (up to 20 per page) |
| **GET** `/agent/sla-rules` | The criticality rules with examples, the same the client sees |
| **POST** `/agent/incidents/:id/triage` | Saves the triage (`category` and `summary` required; `suggestedPriority`, `suggestedN1`, `actionsTaken`, `nextSteps`, `questions`, `draftReply`, `sessionUrl` optional), and optionally the proposed `fix` (`repository` as `owner/name`, `summary` and `patch`, the `git diff` output up to 60,000 characters, required; `baseCommit` and `testsRun` optional) |
| **GET** `/agent/fixes?status=APPROVED\|CHANGES_REQUESTED` | The fixes waiting for the agent, oldest first: approved ones to open the pull request, or with changes requested (the admin's note in `reviewNote`) |
| **POST** `/agent/fixes/:id/versions` | A new version of a fix with changes requested (same body as `fix`); `409` if the team no longer waits for it |
| **POST** `/agent/fixes/:id/result` | What happened to an approved fix: `{"outcome": "PR_OPENED", "pullRequestUrl": ...}` (a pull request of the fix's repository) or `{"outcome": "FAILED", "failureReason": ...}` |

Admins review a fix on the incident page, in the **Proposed fix** card: the diff, what the agent changed and how it validated it, with **Approve and open PR**, **Ask for changes** and **Discard** (the route is `POST /incidents/:id/fixes/:fixId/review` with `decision` `APPROVE`, `REQUEST_CHANGES` with a `note`, or `DISCARD`). A failed fix offers **Try again**. The client never sees fixes. Telegram says when a triage comes with a fix, when there is a new version to review, and when the pull request is open or could not be opened.

To turn it on:

1. Generate the agent's token on the server with `openssl rand -hex 32`, set it as `AGENT_API_TOKEN` in `.env` and run `docker compose -f docker-compose.prod.yml up -d`. The `api` log says `Rotas do agente de triagem ligadas, sem acionamento automático (falta o gatilho)`
2. In Claude Code on the web ([claude.ai/code](https://claude.ai/code)), create a cloud environment for the agent (the environment menu, then add one). Leave the network access **Limited** and add a **network secret** for your `DOMAIN` with the `AGENT_API_TOKEN` value (bearer token). The secret also allows that host, and the environment adds it to every request to it, so the token never shows in the prompt or in the agent's commands
3. Create the scheduled task (**Scheduled** / routines, at `claude.ai/code/routines`): pick the repositories (`incident-tracker`, plus the repositories of the product your clients use, so the agent can investigate the code and open pull requests of approved fixes; it pushes only `claude/` branches, which routines allow by default), the environment from step 2 and the model. Use this prompt, with your domain:

   ```text
   Você é o agente de triagem do Incident Tracker. O painel fica em https://SEU_DOMINIO (é o API citado nas instruções).
   Siga as instruções do arquivo agent/triage-prompt.md do repositório incident-tracker.
   Se houver um bloco routine-fire-payload, ele traz os números dos chamados e das correções que esperam o agente: use só como dica de por onde começar.
   ```

4. In the task's **Trigger** row, add an **API** trigger and **Generate token**. Copy the URL (`https://api.anthropic.com/v1/claude_code/routines/trig_.../fire`) and the token (`sk-ant-oat01-...`, shown only once) to `CLAUDE_TRIGGER_URL` and `CLAUDE_TRIGGER_TOKEN` in `.env`, and run `up -d` again. The log now says `Agente de triagem ligado: chamados novos e reabertos acionam a tarefa do Claude Code`
5. Open an incident as a client user. About a minute later the `api` log says `Agente acionado (1 chamado para triagem): https://claude.ai/code/session_...` (the run, where you can follow what the agent is doing), and the triage shows up on the incident page and in Telegram a few minutes after that

Optionally, add a **Schedule** trigger to the same task too (for example, weekdays before 9:00) as a safety net: the run starts from the queue and only triages what is left.

To rotate the agent's token, change `AGENT_API_TOKEN` and the environment's network secret. Generating a new trigger token in claude.ai revokes the old one, so update `CLAUDE_TRIGGER_TOKEN` too. To turn the agent off, empty the variables (or pause the task) and run `up -d`.

### Creating admins

The development seed never runs with `NODE_ENV=production`, so a new production database has no users at all, and the **Admins** page needs an admin to sign in first. The first admin is created with a command that talks straight to the database (`DATABASE_URL` is required) and runs from the built code. After that, admins are usually added on the **Admins** page, but the command keeps working:

```bash
node dist/cli/run-create-admin --name "Your Name" --email you@company.com
```

During development, after `npm run build`, the same thing is `npm run create-admin -- --name ... --email ...`.

* The password is asked in the terminal (hidden, twice) and must follow `src/auth/password-policy.ts`. Without a terminal, such as in a deploy script, set `CREATE_ADMIN_PASSWORD` in the environment of that one command and do not save it in `.env`. `--password` is refused on purpose, so the password never ends up in the shell history or the process list
* Missing `--name` or `--email` are asked in the terminal too
* The admin chooses the password, so there is no forced change at the first login
* An e-mail that already exists is refused and the existing user is left untouched

### Health check

**GET** `/health` answers `200 {"status":"ok"}` when the database responds and `503 {"status":"error"}` when it does not. It needs no token and is not rate limited, so container and proxy health checks can poll it. Storage is not checked: without it only attachments fail.

---

## Running Locally

### 1. Start services

```bash
docker compose up -d
```

### 2. Install dependencies

```bash
cd backend
npm install
```

### 3. Run migrations

```bash
npx prisma migrate dev
```

### 4. Start application

```bash
npm run start:dev
```

### 5. Tests

```bash
npm test
```

Unit tests need no database. The e2e suite (`npm run test:e2e`) boots the whole API against a real MySQL and S3 and writes to the database, so it refuses to run unless the database name contains `e2e` or `test`. Create one (e.g. `incident_tracker_e2e`, as root in the compose MySQL), point `DATABASE_URL` to it, run `npx prisma migrate deploy` and then `npm run test:e2e`. The other variables come from `backend/.env`.

### Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

* **Backend:** lint, type check (tests included), unit tests and build
* **Backend e2e:** applies every migration from scratch on MySQL 8, checks that the migrations match `schema.prisma`, then runs the e2e suite with SeaweedFS as S3
* **Frontend:** lint and production build

`.github/workflows/deploy.yml` then deploys each push to `main` that passed CI (see [Automatic deploys](#automatic-deploys)).

---

## Deployment

Production runs on a single server with Docker Compose (`docker-compose.prod.yml`):

```
Internet ──► Caddy (HTTPS, ports 80/443) ──► web (Next.js panel) ──► api (NestJS) ──► MySQL
                         │                                              │
                         └── only the 3 webhook routes and /agent/* ────►┘      └──► S3-compatible storage
```

* Caddy is the only service with published ports. It gets the certificate for `DOMAIN` automatically and sends just `POST /incidents/error-logs`, `GET /incidents/error-logs` and `GET /incidents/error-log/:id` to the API (they are authenticated by webhook keys), plus the triage agent's `/agent/*` routes (authenticated by `AGENT_API_TOKEN`, and `401` while it is not set); everything else goes to the panel, which talks to the API over the internal network. Caddy also overwrites `X-Real-IP`, which the login rate limit depends on
* MySQL sits on a network without internet access. The API and the panel run as an unprivileged user, with a read-only root filesystem and no extra capabilities
* The migrations (`prisma migrate deploy`) run by themselves, in a one-off container, before the API starts
* Files go to an S3-compatible bucket you create beforehand (Cloudflare R2 in production); the API does not run a storage server of its own
* The login rate limit lives in the API's memory, so run a single API instance

The step-by-step guide below covers everything from the DNS to updates and rollbacks.

### Deploy guide

All commands run from the repository root on the server, and are written out in full so they can be pasted as they are.

**What you need**

* A Linux server (a VPS) with Docker Engine and the compose plugin ([install guide](https://docs.docker.com/engine/install/)), SSH by key, and ports 22 (SSH), 80 and 443 reachable (443 also over UDP, for HTTP/3). Docker publishes ports around `ufw`, which is fine here because the only published ports are Caddy's 80 and 443
* A domain whose DNS you control
* A Cloudflare account with R2 enabled (it asks for a payment method, even to use the free tier)

**1. Point the DNS**

Create an `A` record (and an `AAAA` one if the server has IPv6) for the domain you will use, pointing to the server. If the DNS is on Cloudflare, keep the record **DNS only** (grey cloud): Caddy assumes the browser connects straight to it, and behind Cloudflare's proxy every visitor would share one IP in the login rate limit. Wait until the name resolves to the server before the first start, because Caddy asks Let's Encrypt for the certificate as soon as it starts, and repeated failed attempts are rate limited.

**2. Create the storage bucket (R2)**

1. In the Cloudflare dashboard, create an R2 bucket and leave public access off. In production the API never creates the bucket: on start it only checks it and logs a warning if it cannot, so the bucket has to exist beforehand. Attachments are served through short-lived signed URLs, and no CORS rule is needed because they are plain links
2. Create an R2 API token with the **Object Read & Write** permission, limited to that bucket. Copy the Access Key ID and the Secret Access Key (the secret is shown once) and the account's S3 endpoint, `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
3. Optional, if you want to keep database backups in R2: use a separate bucket with its own token (the backups hold every user's data and should not share credentials with the application)

**3. Configure**

```bash
git clone https://github.com/diegodevweb/incident-tracker.git && cd incident-tracker
cp .env.production.example .env && chmod 600 .env
```

Fill in `.env` (the file says how to generate each secret): `DOMAIN`, `ACME_EMAIL`, the two MySQL passwords (`openssl rand -hex 24`), `JWT_SECRET` (`openssl rand -base64 48`) and the `STORAGE_*` values from the R2 step (`STORAGE_REGION` stays `auto`). Avoid `$` in values. `TELEGRAM_*` are optional: see [New incident alerts](#new-incident-alerts-telegram). `docker compose -f docker-compose.prod.yml config --quiet` refuses to continue and names the variable when a required one is empty.

**4. First start**

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
```

The first build takes a few minutes. Afterwards `mysql`, `api` and `web` should be `healthy`, `caddy` should be up, and `migrate` should have exited with code 0 (it applies the database migrations and is not meant to keep running). Look for `certificate obtained successfully` in `docker compose -f docker-compose.prod.yml logs caddy`.

**5. Create the first admin**

```bash
docker compose -f docker-compose.prod.yml run --rm api node dist/cli/run-create-admin --name "Your Name" --email you@company.com
```

It asks for the password in the terminal (see [Creating admins](#creating-admins)). Then open `https://<your domain>/login` and sign in.

**6. Set up the clients**

1. On **Clientes**, create each client company and add its users. Each user gets a temporary password, shown once, that must be changed at the first login
2. Open the company page and, under **Integrações**, create a webhook key. It is shown once; store it where the integration is configured
3. Point each integration at `POST https://<your domain>/incidents/error-logs`, sending the key in the `x-api-key` header and no `companyId`, `source` or `status` in the body (see [Create Error Log](#create-error-log)). Integrations that used the old global key stop working until this is done

**7. Check that it works**

* The certificate is valid and `http://` redirects to `https://`
* You can sign in, open an incident with a PNG attachment and see the attachment
* The webhook answers `201` with a company key and `401` without it
* `https://<your domain>/health` shows the panel's "not found" page: the API itself is not reachable from the internet, only the three webhook routes and the `/agent/*` routes are

**8. Turn on automatic deploys**

1. On the server, as the user that owns the clone (not root), run once:

   ```bash
   deploy/setup-auto-deploy.sh <your domain>
   ```

   It creates an SSH key that can only run `deploy/deploy.sh` (no shell, no forwarding) and prints the values for GitHub. If SSH listens on another port, pass it as a second argument
2. On GitHub, under **Settings → Environments**, create the `production` environment and add each printed value as an environment secret with the same name: `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_SSH_KEY` (with its `BEGIN` and `END` lines) and, if printed, `DEPLOY_PORT`. Then clear the server's terminal
3. Run **Actions → Deploy → Run workflow** once and check that it ends green

#### Automatic deploys

`.github/workflows/deploy.yml` runs after CI passes on a push to `main` and calls `deploy/deploy.sh` on the server with that commit (see Update below for what the script does). A deploy that fails rolls back by itself and turns the run red, and GitHub e-mails whoever merged. Deploys never run at the same time, and an older commit is never deployed over a newer one when merges land close together. **Actions → Deploy → Run workflow** deploys the latest `main` on demand.

Until the `DEPLOY_*` secrets exist, the workflow only logs a notice and does nothing. Running `deploy/setup-auto-deploy.sh` again replaces the key (update `DEPLOY_SSH_KEY` afterwards); deleting the `DEPLOY_HOST` secret turns automatic deploys off.

#### Day to day

**Status and logs.** `docker compose -f docker-compose.prod.yml ps` shows the state, and `docker compose -f docker-compose.prod.yml logs -f --tail=100 api` follows a service (`web`, `caddy` and `mysql` work the same way). Docker keeps three 10 MB log files per service.

**Backup.** Every deploy makes one first (see Update). For one at any other time, run this and copy the file off the server:

```bash
docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysqldump -uroot --single-transaction --routines "$MYSQL_DATABASE"' | gzip > backup-$(date +%F).sql.gz
```

It covers the whole database, and it does not hold the R2 bucket, which is separate. The compose does not schedule backups yet, so run it by hand or schedule it yourself. A backup you have never restored is a hope, not a backup: try the restore below on another machine now and then.

**Restore.** Data created after the backup is lost, because the dump replaces the tables:

```bash
docker compose -f docker-compose.prod.yml stop api web
gunzip -c backup-2026-01-31.sql.gz | docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysql -uroot "$MYSQL_DATABASE"'
docker compose -f docker-compose.prod.yml up -d
```

On a new server, bring up only the database first (`docker compose -f docker-compose.prod.yml up -d mysql`), restore with the second command, then run `up -d --build` for the rest. The migrations are in the backup, so `migrate` finds nothing left to apply.

**Update.** Merging into `main` deploys by itself once CI passes (see [Automatic deploys](#automatic-deploys)). By hand, on the server:

```bash
deploy/deploy.sh
```

Without an argument it deploys the latest `main` from GitHub; `deploy/deploy.sh <full commit SHA>` deploys a given commit of `main`. The script:

1. Refuses to run if the server has local changes to tracked files, if `.env` is incomplete, or if another deploy is running (it waits up to 30 minutes for it)
2. Backs up the database to `~/backups/pre-deploy-<date>-<commit>.sql.gz` and keeps the last 10 of these (`DEPLOY_BACKUP_DIR` and `DEPLOY_KEEP_BACKUPS` change that)
3. Keeps the running images as `previous`, if they are healthy
4. Checks out the commit, builds with `--pull`, runs `up -d` and waits up to 5 minutes (`DEPLOY_WAIT_TIMEOUT`) for the health checks. New migrations are applied on the way
5. Recreates Caddy when `deploy/Caddyfile` changed. The file is mounted on its own, so after the checkout Caddy would keep reading the old one, and `up -d` does not recreate it. The site is down for a few seconds then
6. If the new version does not come up healthy (Caddy included), puts the previous code, images and Caddyfile back, prints `ps` and the logs, and exits with an error

The API and the panel are down for a few seconds while they are recreated. It does not go back to an older commit than the one running (with `DEPLOY_ALLOW_OLDER=1` it does). `--pull` refreshes the base images of the API and the panel so they get their security fixes; run `deploy/deploy.sh` now and then even without a new version. The `mysql` and `caddy` images are not built here: `docker compose -f docker-compose.prod.yml pull` fetches newer ones and `up -d` applies them (back up first, since a MySQL update runs on start).

**Roll back.** A deploy that fails rolls back by itself. To leave a version that came up healthy but misbehaves, deploy the earlier commit (`DEPLOY_ALLOW_OLDER=1 deploy/deploy.sh <commit>`), or put the previous images back and restart without building:

```bash
for s in api web migrate; do docker tag incident-tracker-prod-$s:previous incident-tracker-prod-$s:latest; done
docker compose -f docker-compose.prod.yml up -d --no-build
```

Migrations only move forward. If the failed version applied a new one, the old code may not work with the new tables: restore the backup taken before the update (see above) or fix forward. Without the `previous` images, check out the earlier commit with `git checkout <commit>` and run `up -d --build`.

**Secrets.**

* `JWT_SECRET`: change it in `.env` and run `up -d`; everyone has to sign in again
* `STORAGE_*`: change them in `.env`, run `up -d`, and revoke the old token in Cloudflare
* `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`: the MySQL image only reads them to create an empty database, so editing `.env` later changes nothing by itself. Change the password inside MySQL first (`ALTER USER 'incident'@'%' IDENTIFIED BY '...'`, run through `docker compose -f docker-compose.prod.yml exec mysql mysql -uroot -p`), then update `.env` and run `up -d`
* Webhook keys: revoke and recreate them on the company page
* `TELEGRAM_BOT_TOKEN`: send `/revoke` to @BotFather, put the new token in `.env` and run `up -d`

**Careful with.** `docker compose -f docker-compose.prod.yml down -v` deletes the database and the certificates; plain `down` keeps them. The panel sends `Strict-Transport-Security` with `includeSubDomains`, so once a browser has visited the domain, none of its subdomains works without HTTPS.

**Troubleshooting**

| Symptom | What to check |
|---|---|
| Browser shows a certificate error, or Caddy logs a failed challenge | The DNS record resolves to this server, ports 80 and 443 are open, and `DOMAIN` in `.env` is spelled exactly like the record |
| `502`/`503` from the site | `docker compose -f docker-compose.prod.yml ps`: `web` and `api` must be `healthy`; read their logs |
| `api` restarts in a loop | Its logs name the cause (the database or `JWT_SECRET`, for example). A storage problem does not stop the API: it only logs a `WARN` about the bucket on start |
| Opening an incident with an attachment fails with `500`, and the `api` log has a bucket `WARN` on start | `STORAGE_ENDPOINT`, `STORAGE_BUCKET` and the keys in `.env`. The bucket must exist, and the token must be able to read and write objects in it |
| `migrate` exits with an error | Its logs show the migration or the database error. A password that no longer matches the database (see Secrets) shows up here |
| Logins are refused with `429` for everyone | The panel is not seeing client IPs: the DNS is proxied by Cloudflare, or another proxy sits in front of Caddy |
| No Telegram message for a new incident | The `api` log on start: without the `ligados` line, a `WARN` names the missing or malformed variable. Delivery failures log a `WARN` with Telegram's answer: `chat not found` means the chat id is wrong or nobody pressed Start on the bot; `Unauthorized` means the token is wrong or was revoked. Incidents opened by an admin never send one |
| Webhook answers `401` | The key is wrong, was revoked, or the company is disabled; keys are created on the company page |

---

## Use Cases

* Centralized error tracking for distributed systems
* Incident management for production environments
* Monitoring integrations with external services
* Supporting operational workflows for development teams

---

## Roadmap

* Dashboard with filters and metrics
* Customer ticket system
* File uploads and attachments
* Notifications and alerts
* Authentication and authorization
* Background job processing (queues)
* Scheduled database backups

---

## Author

Developed by Diego Rodrigues 
