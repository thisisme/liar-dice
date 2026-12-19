// Deploys one commit to a Coolify application and waits until Coolify has finished
// deploying exactly that commit. The release workflow runs it
// (.github/workflows/deploy-release.yml); docs/deployment.md explains the settings.
//
// Settings, from the environment:
//   COOLIFY_URL             Coolify's address, without /api/v1
//   COOLIFY_APP_UUID        the application's UUID
//   COOLIFY_TOKEN           an API token with read, write and deploy permissions
//   RELEASE_SHA             the full 40-character commit to deploy
//   DEPLOY_TIMEOUT_SECONDS  how long to wait for the deployment to end (1800 by default)
//   POLL_INTERVAL_SECONDS   how often to ask how it is going (10 by default)
//
// The workflow logs of a public repository are public, so no message names Coolify's
// address or a UUID, and in GitHub Actions they are masked as well.
import { appendFileSync } from 'node:fs'

const inActions = process.env.GITHUB_ACTIONS === 'true'
// Statuses after which a deployment does not continue on its own.
const failedStatuses = new Set(['failed', 'cancelled', 'cancelled-by-user'])
// Status requests that may fail in a row, for example while the network blinks.
const allowedPollFailures = 3

class DeployError extends Error {}

function readSettings (env) {
  const missing = ['COOLIFY_URL', 'COOLIFY_APP_UUID', 'COOLIFY_TOKEN', 'RELEASE_SHA'].filter(name => !env[name])
  if (missing.length) throw new DeployError(`Missing settings: ${missing.join(', ')}.`)

  let base
  try {
    base = new URL(env.COOLIFY_URL)
  } catch {
    throw new DeployError('COOLIFY_URL is not a valid address.')
  }
  if (inActions) {
    for (const value of [env.COOLIFY_URL, base.origin, base.host, base.hostname, env.COOLIFY_APP_UUID]) {
      console.log(`::add-mask::${value}`)
    }
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'

  if (!/^[0-9a-f]{40}$/i.test(env.RELEASE_SHA)) {
    throw new DeployError('RELEASE_SHA must be a full 40-character commit SHA.')
  }
  const seconds = (name, fallback) => {
    const value = Number(env[name] ?? fallback)
    if (!(value > 0)) throw new DeployError(`${name} must be a number of seconds above 0.`)
    return value
  }
  return {
    base,
    appUuid: env.COOLIFY_APP_UUID,
    token: env.COOLIFY_TOKEN,
    sha: env.RELEASE_SHA.toLowerCase(),
    timeout: seconds('DEPLOY_TIMEOUT_SECONDS', 1800) * 1000,
    interval: seconds('POLL_INTERVAL_SECONDS', 10) * 1000
  }
}

// One request to the Coolify API. Errors say what failed without the address.
async function coolify (settings, what, method, path, body) {
  let response
  try {
    response = await fetch(new URL(`api/v1/${path}`, settings.base), {
      method,
      headers: {
        authorization: `Bearer ${settings.token}`,
        accept: 'application/json',
        ...(body && { 'content-type': 'application/json' })
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000)
    })
  } catch (error) {
    throw new DeployError(`${what}: could not reach the Coolify API (${error.cause?.code ?? error.name}).`)
  }
  if (!response.ok) throw new DeployError(`${what}: the Coolify API answered ${response.status}.`)
  try {
    return await response.json()
  } catch {
    throw new DeployError(`${what}: the Coolify API did not answer with JSON.`)
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function deploy (settings) {
  console.log(`Setting the application to commit ${settings.sha}.`)
  await coolify(settings, 'Setting the commit', 'PATCH', `applications/${encodeURIComponent(settings.appUuid)}`, { git_commit_sha: settings.sha })

  console.log('Requesting a deployment.')
  const queued = await coolify(settings, 'Requesting the deployment', 'GET', `deploy?uuid=${encodeURIComponent(settings.appUuid)}&force=false`)
  const deploymentUuid = queued?.deployments?.[0]?.deployment_uuid
  if (!deploymentUuid) throw new DeployError('Requesting the deployment: Coolify did not say which deployment it queued.')
  if (inActions) console.log(`::add-mask::${deploymentUuid}`)

  const deadline = Date.now() + settings.timeout
  let lastStatus
  let failures = 0
  for (;;) {
    let deployment
    try {
      deployment = await coolify(settings, 'Checking the deployment', 'GET', `deployments/${encodeURIComponent(deploymentUuid)}`)
      failures = 0
    } catch (error) {
      if (!(error instanceof DeployError) || ++failures >= allowedPollFailures) throw error
      console.log(`${error.message} Trying again.`)
    }
    if (deployment) {
      const status = String(deployment.status)
      if (status !== lastStatus) console.log(`Deployment status: ${status}.`)
      lastStatus = status
      if (status === 'finished') {
        const commit = String(deployment.commit ?? '').toLowerCase()
        if (commit !== settings.sha) {
          throw new DeployError(`Coolify finished a deployment of commit ${commit || '(none)'}, not of the release commit ${settings.sha}.`)
        }
        return
      }
      if (failedStatuses.has(status)) throw new DeployError(`The deployment of commit ${settings.sha} ended as ${status}. Its log is in Coolify.`)
    }
    if (Date.now() >= deadline) {
      throw new DeployError(`The deployment of commit ${settings.sha} did not end within ${settings.timeout / 1000} seconds. It may still be running in Coolify: check there before deploying again.`)
    }
    await sleep(settings.interval)
  }
}

try {
  const settings = readSettings(process.env)
  await deploy(settings)
  const done = `Coolify finished deploying commit ${settings.sha}.`
  console.log(done)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${done}\n`)
} catch (error) {
  if (!(error instanceof DeployError)) throw error
  console.error(inActions ? `::error::${error.message}` : error.message)
  process.exitCode = 1
}
