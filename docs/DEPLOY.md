# Deploying TripMate: learn Docker and the cloud

This guide takes TripMate from your laptop to a real server on the internet with HTTPS.
Do it in order. Each part ends with a checkpoint: if you can answer those questions,
you've understood the part, not just copied commands.

- **Part 1:** Docker on your laptop (about 1–2 hours, free)
- **Part 2:** one cloud server with your own domain and HTTPS (about 2–3 hours, a few dollars a month or free credits)
- **Part 3:** managed cloud services and automatic deploys (later)

---

## The big picture

Right now `npm run dev` runs three programs straight on Windows, and the database is a file.
Docker packages each program with everything it needs, so it runs the same way on any machine.

| Word | What it means | In TripMate |
|---|---|---|
| **Image** | A frozen, read-only package: an operating system base + your code + its libraries. Built from a `Dockerfile`. | `server/Dockerfile`, `ai/Dockerfile`, `client/Dockerfile` |
| **Container** | A running copy of an image. You can delete it and start a fresh one any time. | `api`, `ai`, `web`, `db` |
| **Compose** | A file that describes several containers and how they connect, so one command starts them all. | `docker-compose.yml` |
| **Network** | Compose puts all containers on a private network where they find each other by name. | The API reaches the database at `db:5432`, not `localhost` |
| **Volume** | Storage that survives when a container is deleted. | `pgdata` (the database), `models` (the AI search models) |
| **Port mapping** | Opens a container's port on your machine. Anything not mapped is only reachable inside the network. | `8080:80` means "localhost:8080 → the web container's port 80" |

How a request flows once it's running:

```
Browser ──► web (nginx: serves React, forwards /api) ──► api (Express) ──► db (Postgres + pgvector)
                                                              └─────────► ai (FastAPI)
```

On the server, Caddy sits in front of `web` and adds HTTPS.

---

## Part 1: Docker on your laptop

### 1.1 Turn on WSL 2

Docker Desktop on Windows runs Linux containers inside a small Linux virtual machine (WSL 2).
On this laptop WSL says *"WSL 2 is not supported with your current machine configuration"*,
which means a Windows feature or the BIOS setting for virtualization is off.

1. Open **PowerShell as Administrator** (Start → type PowerShell → right-click → Run as administrator).
2. Run:
   ```powershell
   dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart
   dism.exe /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart
   ```
3. **Restart the laptop.**
4. In a normal PowerShell, check:
   ```powershell
   wsl --status
   ```
   The "not supported" message should be gone.

**If it's still there:** virtualization is off in the BIOS. Restart and enter the BIOS setup
(usually F2, F10 or Del while the logo shows, depending on the laptop brand). Find **Intel Virtualization Technology (VT-x)**,
set it to **Enabled**, save and restart. In Task Manager → Performance → CPU, "Virtualization" should now say **Enabled**.

### 1.2 Install Docker Desktop

1. Download **Docker Desktop for Windows** from docker.com and install it with the WSL 2 option ticked.
   It's free for personal and education use.
2. Start Docker Desktop and wait until it says "Engine running".
3. Test it:
   ```powershell
   docker run hello-world
   ```
   Docker downloads a tiny image, starts a container, prints a message and exits.
   That's the whole cycle: **pull image → create container → run → exit**.

### 1.3 Run TripMate in Docker

Stop `npm run dev` first if it's running.

```powershell
cd D:\TripMate\TripMate
docker compose up --build
```

What happens, in order:
1. **Build:** Docker reads each `Dockerfile` and builds the `api`, `ai` and `web` images.
   The first build takes several minutes (it downloads Node, Python and their libraries).
2. **Pull:** it downloads the ready-made `pgvector/pgvector` Postgres image.
3. **Start:** `db` starts first. The API waits until the database's health check passes
   (`depends_on: condition: service_healthy`), then applies the migrations in `db/`.

Open **http://localhost:8080**. This is the production build of the site (nginx serving the built React files),
not the Vite dev server, so it's a little different from `localhost:5173`:
no hot reload, and it uses a fresh, empty Postgres database (your PGlite trips aren't copied over).

Press **Ctrl+C** to stop.

### 1.4 Look around (this is where you learn)

Run these in a second terminal while it's running:

```powershell
docker compose ps                  # what's running, and health status
docker compose logs -f api         # follow one service's logs (Ctrl+C to stop following)
docker images                      # the images you built, and their sizes
docker volume ls                   # the volumes holding your data
docker compose exec db psql -U tripmate -c "\dt"     # open Postgres and list the tables
docker compose exec api sh         # a shell inside the API container (type exit to leave)
```

Inside that API shell, try `whoami` (it says `node`, not `root`; see 1.6) and `ls` (only `src`,
`node_modules` and `package.json`: no tests, no `.env`, because `.dockerignore` keeps them out).

Starting and stopping:

```powershell
docker compose up -d --build   # start in the background (-d = detached)
docker compose stop            # stop, keep containers
docker compose down            # remove containers; volumes (your data) stay
docker compose down -v         # ALSO deletes volumes = deletes the database. Be careful.
```

### 1.5 Experiments

1. **Layer caching.** Change a word in `server/src/app.js`, run `docker compose up --build` again and watch the build output.
   `npm ci` shows `CACHED` and only the `COPY src` step reruns. Now change `server/package.json`: `npm ci` reruns.
   That's why the Dockerfile copies `package*.json` before the code.
2. **Data survives containers.** Sign up, create a trip, then `docker compose down` and `docker compose up -d`.
   The trip is still there, because it lives in the `pgdata` volume. Then try `down -v` and see it gone.
3. **Self-healing.** Run `docker compose kill ai`, then use the planner on the site. The rest of the site keeps working
   (the API and AI service are separate on purpose). Start it again with `docker compose up -d ai`.
4. **Health checks.** `docker compose ps` shows `(healthy)`. Read the `HEALTHCHECK` lines in `server/Dockerfile` and `ai/Dockerfile`:
   Docker calls `/api/health` and `/health` every 15 seconds.

### 1.6 Read the files

Open each file and match it to what you saw. The comments explain each line.

- `server/Dockerfile`: dependencies before code (caching), `USER node` (if someone breaks into the app, they aren't root), health check.
- `ai/Dockerfile`: extra Linux libraries the photo reader needs, its own non-root user.
- `client/Dockerfile`: a **multi-stage build**. Stage 1 uses Node to build the React site; stage 2 copies only the
  built files into a small nginx image. Node isn't in the final image at all.
- `client/nginx.conf`: serves the site and forwards `/api` and `/socket.io` to the `api` container.
- `*/.dockerignore`: what's never sent to Docker (secrets, local databases, `node_modules`).

**Checkpoint:**
- What's the difference between an image and a container?
- Why does the API connect to `db:5432` and not `localhost:5432`?
- What does `docker compose down -v` delete that `down` doesn't?
- Why is `npm ci` cached when you only change code?

---

## Part 2: one cloud server with HTTPS

The plan: rent one Linux server, install Docker on it, copy the project, and run the same compose file
plus `docker-compose.prod.yml`, which adds HTTPS and closes everything except the website.

### 2.1 What you need

- **A server (a "VM" or "droplet"):** Ubuntu 24.04, **2 vCPU and at least 4 GB RAM**
  (the AI service's search and photo models use about 1.5 GB). Any provider works:
  DigitalOcean, AWS Lightsail or EC2, Azure, Google Cloud, Hetzner.
  As a student, look at the **GitHub Student Developer Pack** and **Azure for Students** for free credits.
  Check the current offer before you sign up.
- **A domain name.** HTTPS certificates need a name, not a bare IP address. Either buy a cheap one,
  or use a free subdomain from **DuckDNS** (like `yourtrip.duckdns.org`).
- **Your code on GitHub** (a private repo is fine). Commit the project first.

> **Money safety:** set a **billing alert** in the provider's console on day one,
> and **delete the server** when you're done experimenting. A stopped server can still cost money; a deleted one doesn't.

### 2.2 Create an SSH key and the server

SSH is how you log into a remote Linux machine. A key pair is safer than a password:
the private key stays on your laptop, the public key goes on the server.

```powershell
ssh-keygen -t ed25519 -C "tripmate-server"     # press Enter to accept the default location; set a passphrase
Get-Content $HOME\.ssh\id_ed25519.pub          # this public key is what you paste into the provider
```

Create the server in the provider's console: Ubuntu 24.04, 4 GB RAM, and paste the **public** key.
Note the server's public IP address, then connect:

```powershell
ssh root@YOUR_SERVER_IP          # some providers use "ubuntu" or "azureuser" instead of root
```

### 2.3 Firewall: only 22, 80 and 443

In the provider's console, create a firewall (it may be called "security group" or "network security group") that allows **inbound**:

| Port | Why |
|---|---|
| 22 | SSH, so you can log in. Better: allow only your own IP. |
| 80 | HTTP. Caddy needs it to get the certificate, then redirects to HTTPS. |
| 443 | HTTPS, the website. |

Everything else is blocked, including Postgres (5432).

> **Gotcha worth knowing for interviews:** on Linux, ports that Docker publishes **skip the `ufw` firewall**,
> because Docker writes its own iptables rules. So `ufw deny 5432` would *not* protect a published database.
> That's why `docker-compose.prod.yml` doesn't publish the database port at all (`ports: !reset []`),
> and why we rely on the provider's firewall, which sits outside the server.

### 2.4 Install Docker on the server

On the server (over SSH), follow Docker's official guide **"Install Docker Engine on Ubuntu"**
on docs.docker.com, using the `apt` repository method. Then check:

```bash
docker run hello-world
docker compose version      # needs v2.24 or newer for the !reset lines in docker-compose.prod.yml
```

**Optional but recommended on a 4 GB server:** add 2 GB of swap, so a build doesn't run out of memory.

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### 2.5 Point your domain at the server

In your domain's DNS settings (or on DuckDNS), create an **A record**: your domain → the server's IP.
Check it from your laptop (it can take a few minutes):

```powershell
nslookup yourtrip.duckdns.org      # should print your server's IP
```

### 2.6 Get the code and set the secrets

On the server:

```bash
git clone https://github.com/YOUR_NAME/tripmate.git
cd tripmate
cp .env.example .env
openssl rand -hex 32      # run 3 times; paste one value each into POSTGRES_PASSWORD, JWT_SECRET, AI_INTERNAL_KEY
nano .env                 # set DOMAIN and the three secrets; Ctrl+O to save, Ctrl+X to exit
```

Why each secret matters:
- `JWT_SECRET` signs login tokens. Anyone who knows it can log in as any user.
- `POSTGRES_PASSWORD` protects the database. It's only applied the **first** time the database volume is created;
  changing it later in `.env` doesn't change the real password.
- `AI_INTERNAL_KEY` stops anyone except the API from calling the AI service.

`.env` is in `.gitignore`, so it never goes to GitHub. The production file refuses to start
if any of these are missing (that's what `${JWT_SECRET:?...}` means).

### 2.7 Start it

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f caddy
```

The two `-f` files are merged: the second one adds and overrides settings. Look at the result with:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml config
```

In the Caddy logs, wait for a line saying the certificate was obtained. Then open **https://your-domain** on your phone.
The padlock means HTTPS works. Caddy renews the certificate by itself.

> Tired of typing both `-f` flags? Put `COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml` in `.env`
> on the server, and plain `docker compose ...` uses both.

### 2.8 Running it day to day

```bash
# Deploy a new version
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# Back up the database to a file, then copy it to your laptop
docker compose exec -T db pg_dump -U tripmate tripmate | gzip > backup-$(date +%F).sql.gz
#   (on your laptop)  scp root@YOUR_SERVER_IP:~/tripmate/backup-*.sql.gz .

# Disk space: old images pile up after many builds
docker system df
docker image prune -f
```

`restart: unless-stopped` in the production file means the containers start again by themselves
if they crash or the server reboots.

### 2.9 When something goes wrong

| What you see | Likely cause | What to do |
|---|---|---|
| `Set JWT_SECRET in .env` (or another name) | That secret is missing from `.env` | Fill it in and run the command again |
| Caddy logs show certificate errors | DNS doesn't point to the server yet, or port 80 is blocked | Check `nslookup` and the provider firewall |
| `api` keeps restarting | It can't reach the database, or the password doesn't match the volume | `docker compose logs api` |
| Build is killed or freezes | Out of memory | Add swap (2.4) or use a bigger server |
| Site loads, but logging in fails | API not ready yet | `docker compose ps` and wait for `(healthy)` |
| First document upload is slow | The AI service downloads about 200 MB of models once | Wait; later uploads are fast |

**Checkpoint:**
- Which containers can someone on the internet reach, and why only those?
- Why does Caddy need port 80 open even though the site uses HTTPS?
- Where do the secrets live, and why aren't they in Git or in the image?
- If the server dies, what do you lose, and how would the backup help?

---

## Part 3: managed services and automatic deploys (later)

Once Part 2 works, the next steps teach what larger teams do:

1. **CI with GitHub Actions:** on every push, run the API and AI tests and build the images. A red cross on GitHub means don't deploy.
2. **Container registry:** CI pushes the built images to GitHub Container Registry, so the server pulls ready images instead of building them.
3. **Managed Postgres:** move the database to a provider-managed Postgres with the pgvector extension. Backups and updates become the provider's job.
4. **A container service** (Cloud Run, AWS ECS or Azure Container Apps) instead of one server you maintain yourself.

Each step removes a job from you and adds a new idea to learn.
Ask for Part 3 when Part 2 is running, and we'll set up the GitHub Actions file first.

---

## What to say in an interview

- *"Each service has its own image. The React app uses a multi-stage build, so the final image is just nginx and static files."*
- *"Containers run as non-root users and have health checks; the API only starts once Postgres reports healthy."*
- *"In production only Caddy is published. Postgres isn't published at all, because Docker-published ports bypass ufw."*
- *"Secrets come from an `.env` file that never enters Git or the image, and the production compose file refuses to start without them."*
- *"Caddy handles HTTPS with automatic Let's Encrypt certificates, including WebSockets for live voting."*
