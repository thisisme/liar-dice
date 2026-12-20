# Putting the game online with Coolify

The game runs as one process: it serves the built client, the game connection at `/ws` and a health check at `/health`, all on one port. `Dockerfile` builds it into one container. Publishing a stable GitHub release deploys the release's commit to production with Coolify, through `.github/workflows/deploy-release.yml`. These are the steps for the owner. They assume a server with Coolify already installed ([ADR 0002](adr/0002-upcloud-with-coolify.md)).

## Before you start

- **A deployment or restart ends every Session.** Sessions live only in the server's memory. Every deployment, rollback, restart or crash of the container, and every reboot of the server, ends all Sessions: Games in progress and their scoreboards are gone, and players have to create a new Session. Publish a release, and roll back, when nobody is playing.
- **Run exactly one copy.** Each copy has its own Sessions, so players sent to different copies could not find each other. Do not scale the application above one instance.
- The game keeps nothing on disk, so it needs no volume or database.

## What deploys

| Event | Deploys |
| :-- | :-- |
| Stable release published | Yes, once the tests and the build pass on its commit |
| Prerelease published | No |
| Prerelease later changed to a stable release | No: publish a new release |
| Draft release saved | No |
| Push or merge to `main` | No |
| Tag pushed without a release | No |

- The release must be published by a person, or with a token other than the workflow's own `GITHUB_TOKEN`: GitHub does not start workflows for releases that a workflow publishes with that token.
- The workflow file must exist in the release's commit, so a release of a commit from before this workflow existed does not deploy.
- Coolify must not deploy on its own: see **Auto Deploy** below.

## Set up once

### Coolify

The names of settings below were written in December 2026 without a running Coolify to check them against, so your version may name or place them differently.

1. In your project, add a new resource from this GitHub repository (`thisisme/liar-dice`), branch `main`. A private repository needs Coolify's GitHub App, or a deploy key. The workflow tells Coolify which commit to build, so the branch only says where to find it.
2. Set **Build Pack** to **Dockerfile**. The file is `Dockerfile` at the root of the repository; no build or start commands are needed.
3. Set **Ports Exposes** to `8080`.
4. Under **Domains**, enter the address players will use, with `https://`, for example `https://liar.example.com`. Point the domain's DNS `A` record (and `AAAA` if the server has IPv6) at the server first. Coolify's proxy then gets the HTTPS certificate and passes the game connection through: the page connects with `wss://` to `/ws` on the same address, and nothing else needs setting up for it.
5. Health check: the container reports its own health (`HEALTHCHECK` in `Dockerfile`). If you prefer Coolify's own check, turn it on with path `/health`, the port from **Ports Exposes** (`8080`), and expect status `200`.
6. Environment variables: none are needed. `PORT` changes the port (default `8080`); if you set it, change **Ports Exposes**, and the port of Coolify's own health check if you use it, to match. `HOST` limits the interface it listens on; leave it unset in a container.
7. **Turn off Auto Deploy** for the application. Otherwise Coolify's own webhook deploys every push to `main`, whatever the workflow does, and every merge ends all Sessions.
8. Enable the API (**Settings**, **Advanced** or **API**, depending on the version). If it has an IP allowlist, allow the address the workflow reaches it from. GitHub's runners get a new address each time, so with an allowlist the API is usually reached over a private network, such as Tailscale below.
9. Create an API token (**Keys & Tokens**, **API tokens**) with the `read`, `write` and `deploy` permissions, for the team that owns the application.
10. Note the application's UUID: it is in the application's address in Coolify, and in its **Configuration**.

### GitHub

In the repository's **Settings**, **Environments**, create an environment named `production` and add the settings below to it. Only the deployment job uses this environment, so the tests never see its secrets. If the environment limits which branches and tags may deploy, allow your release **tags** (for example `v*`). You can add required reviewers to `production` to approve each deployment by hand.

| Name | Kind | Value |
| :-- | :-- | :-- |
| `COOLIFY_URL` | Secret | Coolify's address as the workflow reaches it, without `/api/v1`, for example `https://coolify.example.com` |
| `COOLIFY_APP_UUID` | Secret | The application's UUID |
| `COOLIFY_TOKEN` | Secret | The API token |
| `APP_URL` | Variable | The address players use, for example `https://liar.example.com`; the workflow checks its `/health` |
| `TS_TAGS` | Secret, optional | Only if the workflow reaches the Coolify API over Tailscale: the tag or tags its runner joins with, for example `tag:github-deploy` |
| `TS_OAUTH_CLIENT_ID` | Secret, with `TS_TAGS` | Tailscale OAuth client ID |
| `TS_OAUTH_SECRET` | Secret, with `TS_TAGS` | Tailscale OAuth client secret |

The repository is public, and so are its workflow logs. Coolify's address, the application's UUID and the Tailscale tags are therefore secrets rather than variables: GitHub prints the values of variables in the logs and hides those of secrets. The deploy script also keeps the address and the UUIDs out of its messages.

### Tailscale (only with `TS_TAGS`)

- Define the tag from `TS_TAGS` in the tailnet policy.
- Create an OAuth client with the writable `auth_keys` scope and that tag.
- Allow the tag to reach only the Coolify server's API port.

## Release and deploy

1. Choose a quiet moment: the deployment ends every Session.
2. On GitHub, draft a new release of the commit you want, usually the tip of `main`, with a new tag such as `v1.2.0`. Leave **Set as a pre-release** unticked and publish it.
3. Follow the run in **Actions**, under **Deploy release**:
   1. **Test and build the release commit** checks out the commit the tag points to, and stops if the tag has been moved since the release was published. It runs `npm ci`, `npx eslint .`, `npm run build` and `npm test` (with the browser tests), then builds the container from `Dockerfile` and checks that it answers `/health` and that Docker reports it as healthy.
   2. **Deploy the release commit to production** starts only if all of that passed. It connects to Tailscale if `TS_TAGS` is set. It looks through all of the application's deployments in Coolify: if one is still queued or running, it waits up to 30 minutes for it to end, and changes nothing until then. It then sets the Coolify application to the release's commit, requests a deployment, and asks Coolify every 10 seconds how it is going. It fails if the deployment ends in any other way than finished, if Coolify finished another commit, or if it has not ended after 30 minutes. Then it waits up to 5 minutes for `APP_URL/health` to answer `ok`.
4. A failure shows as a red run in **Actions**, with the reason as an error on the run's page. By default, GitHub also notifies whoever published the release.

Only one deployment runs at a time, and a running one is never cancelled. GitHub keeps one more run waiting: if more releases are published while one deploys, a newer one replaces the one waiting, which shows as cancelled. GitHub does not promise to keep them in order, so publish one release at a time and wait for it. The release that deploys last is the one that stays. If a run timed out or was cancelled while Coolify was still deploying, the next run waits for that deployment to end before it changes the application.

## Check that it works

1. In the run's summary, the deploy job says: "Coolify finished deploying commit …". Check that this is the release's commit: `git rev-parse 'v1.2.0^{commit}'`. In Coolify, the application's latest deployment shows **Finished** with the same commit. The commit in the application's Git settings is only the one requested, not proof that it runs.
2. Open `https://<your domain>/health`: it shows `ok`.
3. Open `https://<your domain>/`, create a Session, and open its link on a second device (or a private window): it shows the Join form for that code.
4. Play the Session described in [Verification step 5 of AGENTS.md](../AGENTS.md#verification). Each player needs a browser of their own: a separate phone, browser profile or private window, plus one more for the late Join that is refused.

## When a deployment fails

| The run says | What to check |
| :-- | :-- |
| A test, lint, build or container step fails | The same failure is on the release's commit: fix it on `main` and publish a new release. Nothing was deployed. |
| The tag now points to another commit | Someone moved the tag after publishing. Publish a new release with a new tag. |
| `Missing settings` | The `production` environment lacks one of the secrets in the table. |
| `could not reach the Coolify API` | `COOLIFY_URL`, the Tailscale settings, or Coolify's API allowlist. |
| `the Coolify API answered 401` or `403` | The token, its permissions, or whether the API is enabled. |
| `the Coolify API answered 404` | The application's UUID, or a team the token does not belong to. If it is `Checking for earlier deployments` that fails, Coolify may be too old to list an application's deployments (`/api/v1/deployments/applications/…`): update it. |
| `ended as failed` | The deployment's log in Coolify, usually a build that fails there but not on GitHub, or Coolify unable to fetch the commit. |
| `Coolify finished a deployment of commit …, not of the release commit` | Something else deployed meanwhile, such as Auto Deploy or a deployment started by hand. Turn those off and re-run the failed job. |
| `did not end within 1800 seconds` | The deployment may still be running in Coolify. Wait until it ends there before you re-run the job or publish again. |
| `An earlier deployment of the application did not end` | A deployment in Coolify has been queued or running for over 30 minutes. Nothing was changed. Let it end, or cancel it in Coolify, then re-run the failed job. |
| `Coolify lists a deployment with no status` or `with the unknown status` | Coolify's list of the application's deployments has one the script cannot tell has ended, perhaps from a newer Coolify version. Nothing was changed. Check the deployments in Coolify; once none is running, you can set the commit and deploy there by hand (see **Roll back**), and report the status so the script can learn it. |
| `Coolify counts … deployments of the application but listed only …` | Coolify's list of deployments ended early, so the script cannot tell that none is running. Nothing was changed. Re-run the failed job; if it happens again, check the deployments in Coolify as in the row above. |
| `did not answer ok` after a finished deployment | The domain, the proxy and the container's log in Coolify. |

To try again after fixing a setting, open the failed run and choose **Re-run failed jobs**. A run that times out or is cancelled on GitHub does not stop a deployment already running in Coolify; the next run waits for it.

## Roll back

Rolling back is a deployment too: it ends every Session.

- **From GitHub (preferred):** open the **Deploy release** run of the earlier release that worked and choose **Re-run all jobs**. It tests and deploys that release's commit again, with the same checks. GitHub allows this for 30 days after the run.
- **From Coolify, when GitHub cannot:** in the application's Git settings, set the commit SHA to the earlier release's commit (`git rev-parse 'v1.1.0^{commit}'`), save, and press **Deploy**. Check `https://<your domain>/health` afterwards. The next release published sets the commit again.

Do not delete a release or its tag to roll back: that deploys nothing. Fix forward with a new release once the cause is found.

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
