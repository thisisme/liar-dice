// Deploys one commit to a Coolify application and waits until Coolify has finished
// deploying exactly that commit. The release workflow runs it
// (.github/workflows/deploy-release.yml); docs/deployment.md explains the settings.
//
// Settings, from the environment:
//   COOLIFY_URL             Coolify's address, without /api/v1
//   COOLIFY_APP_UUID        the application's UUID
//   COOLIFY_TOKEN           an API token with read, write and deploy permissions
//   RELEASE_SHA             the full 40-character commit to deploy
//   DEPLOY_TIMEOUT_SECONDS  how long to wait for an earlier deployment of the application
//                           to end, and then for this one (1800 by default, each)
//   POLL_INTERVAL_SECONDS   how often to ask how it is going (10 by default)
//
// The workflow logs of a public repository are public, so no message names Coolify's
// address or a UUID, and in GitHub Actions they are masked as well.
import { appendFileSync } from 'node:fs'

const inActions = process.env.GITHUB_ACTIONS === 'true'
// Statuses of a deployment that has not ended yet.
const activeStatuses = new Set(['queued', 'in_progress'])
// Statuses after which a deployment does not continue on its own.
const failedStatuses = new Set(['failed', 'cancelled', 'cancelled-by-user'])
const endedStatuses = new Set(['finished', ...failedStatuses])
// Deployments asked for per page when listing the application's deployments, and the
// most pages read before giving up.
const pageSize = 50
const maxPages = 100
// Status requests that may fail in a row, for example while the network blinks.
const allowedPollFailures = 3

// `retry` marks a failure that asking again may get past: no answer, or a server error.
class DeployError extends Error {
  constructor (message, { retry = false } = {}) {
    super(message)
    this.retry = retry
  }
}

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

// One request to the Coolify API, given up after `timeout` milliseconds. Errors say what
// failed without the address.
async function coolify (settings, what, method, path, { body, timeout = 30_000 } = {}) {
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
      signal: AbortSignal.timeout(timeout)
    })
  } catch (error) {
    throw new DeployError(`${what}: could not reach the Coolify API (${error.cause?.code ?? error.name}).`, { retry: true })
  }
  if (!response.ok) {
    throw new DeployError(`${what}: the Coolify API answered ${response.status}.`, { retry: response.status >= 500 || response.status === 429 })
  }
  try {
    return await response.json()
  } catch {
    throw new DeployError(`${what}: the Coolify API did not answer with JSON.`, { retry: true })
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Calls `check` until it returns something other than undefined, and returns that. `check`
// gets the time left, which bounds its request. Fails with `timeoutMessage` once the
// timeout has passed, or after `allowedPollFailures` failed requests in a row.
async function poll (settings, check, timeoutMessage) {
  const deadline = Date.now() + settings.timeout
  let failures = 0
  for (let first = true; ; first = false) {
    const left = deadline - Date.now()
    if (!first && left <= 0) throw new DeployError(timeoutMessage)
    try {
      const result = await check(Math.min(30_000, Math.max(left, 1)))
      failures = 0
      if (result !== undefined) return result
    } catch (error) {
      if (!(error instanceof DeployError) || !error.retry || ++failures >= allowedPollFailures) throw error
      console.log(`${error.message} Trying again.`)
    }
    await sleep(Math.max(0, Math.min(settings.interval, deadline - Date.now())))
  }
}

// Every deployment of the application that Coolify lists, page by page, with no request
// outlasting `timeout` milliseconds from now. Each page starts after the deployments
// already received, as Coolify may send fewer than asked.
async function listDeployments (settings, what, timeout) {
  const until = Date.now() + timeout
  const all = []
  for (let page = 0; page < maxPages; page++) {
    const answer = await coolify(settings, what, 'GET', `deployments/applications/${encodeURIComponent(settings.appUuid)}?skip=${all.length}&take=${pageSize}`, { timeout: Math.max(until - Date.now(), 1) })
    const deployments = Array.isArray(answer) ? answer : answer?.deployments
    if (!Array.isArray(deployments)) throw new DeployError(`${what}: Coolify did not answer with a list of deployments.`)
    all.push(...deployments)
    const count = Number.isInteger(answer?.count) ? answer.count : undefined
    if (count === undefined) {
      // Without a count, a page shorter than asked is the last, and a longer one means
      // that Coolify ignored the paging and sent them all.
      if (deployments.length !== pageSize) return all
    } else if (all.length >= count) {
      return all
    } else if (deployments.length === 0) {
      throw new DeployError(`${what}: Coolify counts ${count} deployments of the application but listed only ${all.length}.`)
    }
  }
  throw new DeployError(`${what}: the application has more than ${all.length} deployments, too many to look through.`)
}

// Waits until no deployment of the application is queued or in progress, such as one
// that a timed-out or cancelled run left behind, so that this one does not change the
// application under it. A deployment whose status is missing or unknown might not have
// ended, so it stops the deployment without changing anything.
async function waitForEarlierDeployments (settings) {
  const what = 'Checking for earlier deployments'
  let lastStatus
  await poll(settings, async timeout => {
    let active
    for (const deployment of await listDeployments(settings, what, timeout)) {
      const status = deployment?.status
      if (activeStatuses.has(status)) {
        active ??= status
      } else if (!endedStatuses.has(status)) {
        const described = status === undefined || status === null ? 'no status' : `the unknown status ${JSON.stringify(String(status).slice(0, 40))}`
        throw new DeployError(`${what}: Coolify lists a deployment with ${described}, so whether it has ended is unknown. Check the application's deployments in Coolify.`)
      }
    }
    if (!active) return true
    if (active !== lastStatus) console.log(`An earlier deployment of the application is still ${active}: waiting for it to end.`)
    lastStatus = active
  }, `An earlier deployment of the application did not end within ${settings.timeout / 1000} seconds. It may be stuck in Coolify: check there before deploying again.`)
}

async function deploy (settings) {
  await waitForEarlierDeployments(settings)

  console.log(`Setting the application to commit ${settings.sha}.`)
  await coolify(settings, 'Setting the commit', 'PATCH', `applications/${encodeURIComponent(settings.appUuid)}`, { body: { git_commit_sha: settings.sha } })

  console.log('Requesting a deployment.')
  const queued = await coolify(settings, 'Requesting the deployment', 'POST', `deploy?uuid=${encodeURIComponent(settings.appUuid)}&force=false`)
  const deploymentUuid = queued?.deployments?.[0]?.deployment_uuid
  if (!deploymentUuid) throw new DeployError('Requesting the deployment: Coolify did not say which deployment it queued.')
  if (inActions) console.log(`::add-mask::${deploymentUuid}`)

  let lastStatus
  await poll(settings, async timeout => {
    const deployment = await coolify(settings, 'Checking the deployment', 'GET', `deployments/${encodeURIComponent(deploymentUuid)}`, { timeout })
    const status = String(deployment?.status)
    if (status !== lastStatus) console.log(`Deployment status: ${status}.`)
    lastStatus = status
    if (status === 'finished') {
      const commit = String(deployment.commit ?? '').toLowerCase()
      if (commit !== settings.sha) {
        throw new DeployError(`Coolify finished a deployment of commit ${commit || '(none)'}, not of the release commit ${settings.sha}.`)
      }
      return true
    }
    if (failedStatuses.has(status)) throw new DeployError(`The deployment of commit ${settings.sha} ended as ${status}. Its log is in Coolify.`)
  }, `The deployment of commit ${settings.sha} did not end within ${settings.timeout / 1000} seconds. It may still be running in Coolify: check there before deploying again.`)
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
