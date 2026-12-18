# Putting the game online with Coolify

The game runs as one process: it serves the built client, the game connection at `/ws` and a health check at `/health`, all on one port. `Dockerfile` builds it into one container. These are the steps for the owner. They assume an UpCloud server with Coolify already installed and reachable ([ADR 0002](adr/0002-upcloud-with-coolify.md)).

## Before you start

- **A restart ends every Session.** Sessions live only in the server's memory. Every deploy, restart or crash of the container, and every reboot of the server, ends all Sessions: Games in progress and their scoreboards are gone, and players have to create a new Session. Deploy when nobody is playing.
- **Run exactly one copy.** Each copy has its own Sessions, so players sent to different copies could not find each other. Do not scale the application above one instance.
- The game keeps nothing on disk, so it needs no volume or database.

## Steps in Coolify

The names of settings below were written in December 2026 without a running Coolify to check them against, so your version may name or place them differently.

1. In your project, add a new resource from this GitHub repository (`thisisme/liar-dice`), branch `main`. A private repository needs Coolify's GitHub App, or a deploy key.
2. Set **Build Pack** to **Dockerfile**. The file is `Dockerfile` at the root of the repository; no build or start commands are needed.
3. Set **Ports Exposes** to `8080`.
4. Under **Domains**, enter the address players will use, with `https://`, for example `https://liar.example.com`. Point the domain's DNS `A` record (and `AAAA` if the server has IPv6) at the server first. Coolify's proxy then gets the HTTPS certificate and passes the game connection through: the page connects with `wss://` to `/ws` on the same address, and nothing else needs setting up for it.
5. Health check: the container reports its own health (`HEALTHCHECK` in `Dockerfile`). If you prefer Coolify's own check, turn it on with path `/health`, the port from **Ports Exposes** (`8080`), and expect status `200`.
6. Environment variables: none are needed. `PORT` changes the port (default `8080`); if you set it, change **Ports Exposes**, and the port of Coolify's own health check if you use it, to match. `HOST` limits the interface it listens on; leave it unset in a container.
7. Decide about automatic deploys. If Coolify deploys on every push to `main`, every merge ends all Sessions. Turning automatic deploys off and pressing **Deploy** by hand lets you choose a quiet moment.
8. Press **Deploy** and watch the build log. The build installs everything, builds the client, and then makes a smaller image with only what the server needs.

## Check that it works

1. Open `https://<your domain>/health`: it shows `ok`.
2. Open `https://<your domain>/`, create a Session, and open its link on a second device (or a private window): it shows the Join form for that code.
3. Play the Session described in [Verification step 5 of AGENTS.md](../AGENTS.md#verification). Each player needs a browser of their own: a separate phone, browser profile or private window, plus one more for the late Join that is refused.

## Running it yourself

Without a container:

```
npm ci
npm run build
npm start          # http://localhost:8080, or PORT=3000 npm start
```

With Docker:

```
docker build -t liar-dice .
docker run --rm -p 8080:8080 liar-dice
```

Stopping the process (Ctrl+C, `docker stop`, or Coolify stopping the container) closes every connection and ends all Sessions.
