// The release workflow's deploy step (scripts/deploy-coolify.mjs), run as the workflow
// runs it, against a fake Coolify API that records what it was asked.
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'
import { runScript } from './run-script.js'

const script = fileURLToPath(new URL('../../scripts/deploy-coolify.mjs', import.meta.url))

const releaseSha = '0123456789abcdef0123456789abcdef01234567'
const appUuid = 'app-uuid-kept-out-of-logs'
const deploymentUuid = 'deployment-uuid-kept-out-of-logs'
const token = 'token-kept-out-of-logs'

let servers = []
afterEach(async () => {
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))))
  servers = []
})

// A fake Coolify API. `statuses` are the deployment's statuses, one per status request,
// the last one repeated; `commit` is the commit Coolify reports for the deployment.
// `earlier` are the statuses of an earlier deployment of the application in the same way,
// one per listing of the application's deployments (null: one without a status), and
// `newer` is how many finished deployments the listing shows before it. A page holds at
// most `pageLimit` deployments, whatever was asked, and `hidden` more are counted but
// never listed.
async function fakeCoolify ({ statuses = ['queued', 'in_progress', 'finished'], commit = releaseSha, earlier = ['finished'], newer = 0, pageLimit = Infinity, hidden = 0, answer } = {}) {
  const requests = []
  const application = { git_commit_sha: 'HEAD' }
  let statusRequests = 0
  let listRequests = 0
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization, body: body ? JSON.parse(body) : undefined })
    const send = (status, json) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(json))
    }
    const custom = answer?.(request)
    if (custom) return send(...custom)
    if (request.headers.authorization !== `Bearer ${token}`) return send(401, { message: 'Unauthenticated.' })
    const url = new URL(request.url, 'http://coolify')
    if (request.method === 'GET' && url.pathname === `/api/v1/deployments/applications/${appUuid}`) {
      const skip = Number(url.searchParams.get('skip'))
      const take = Number(url.searchParams.get('take'))
      if (skip === 0) listRequests++
      const status = earlier[Math.min(listRequests - 1, earlier.length - 1)]
      const older = { deployment_uuid: 'earlier-deployment', commit: 'fedcba9876543210fedcba9876543210fedcba98', ...(status !== null && { status }) }
      const all = [...Array.from({ length: newer }, (_, i) => ({ deployment_uuid: `newer-${i}`, status: 'finished', commit: releaseSha })), older]
      return send(200, { count: all.length + hidden, deployments: all.slice(skip, skip + Math.min(take, pageLimit)) })
    }
    if (request.method === 'PATCH' && url.pathname === `/api/v1/applications/${appUuid}`) {
      Object.assign(application, JSON.parse(body))
      return send(200, { uuid: appUuid })
    }
    if (request.method === 'POST' && url.pathname === '/api/v1/deploy' && url.searchParams.get('uuid') === appUuid) {
      return send(200, { deployments: [{ message: 'Deployment request queued.', resource_uuid: appUuid, deployment_uuid: deploymentUuid }] })
    }
    if (request.method === 'GET' && url.pathname === `/api/v1/deployments/${deploymentUuid}`) {
      const status = statuses[Math.min(statusRequests++, statuses.length - 1)]
      return send(200, { deployment_uuid: deploymentUuid, status, commit: commit ?? application.git_commit_sha })
    }
    send(404, { message: 'Not found.' })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  servers.push(server)
  return { url: `http://127.0.0.1:${server.address().port}`, requests, application }
}

// Runs the deploy step with these settings; resolves with its exit code and output.
function deploy (env) {
  return runScript(script, {
    COOLIFY_APP_UUID: appUuid,
    COOLIFY_TOKEN: token,
    RELEASE_SHA: releaseSha,
    POLL_INTERVAL_SECONDS: '0.01',
    ...env
  })
}

test('sets the release commit on the application, deploys it and waits until Coolify has finished that commit', async () => {
  const coolify = await fakeCoolify()

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code, output).toBe(0)
  expect(coolify.application.git_commit_sha).toBe(releaseSha)
  const [earlier, setCommit, request, ...polls] = coolify.requests
  expect(earlier).toMatchObject({ method: 'GET', url: `/api/v1/deployments/applications/${appUuid}?skip=0&take=50` })
  expect(setCommit).toMatchObject({ method: 'PATCH', body: { git_commit_sha: releaseSha } })
  expect(request).toMatchObject({ method: 'POST', url: `/api/v1/deploy?uuid=${appUuid}&force=false` })
  expect(polls.length).toBe(3)
  expect(coolify.requests.every(r => r.authorization === `Bearer ${token}`)).toBe(true)
  expect(output).toContain(releaseSha)
  expect(output).toMatch(/finished/)
})

// Nothing that identifies the Coolify server or the application may reach a public log.
function expectNothingPrivate (output, coolify) {
  for (const secret of [coolify.url, new URL(coolify.url).host, appUuid, deploymentUuid, token]) {
    expect(output).not.toContain(secret)
  }
}

test.each([
  ['failed'],
  ['cancelled-by-user']
])('fails when the deployment ends as %s', async status => {
  const coolify = await fakeCoolify({ statuses: ['queued', status] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toContain(`ended as ${status}`)
  expectNothingPrivate(output, coolify)
})

test('fails when Coolify finished a deployment of another commit', async () => {
  const coolify = await fakeCoolify({ commit: 'fedcba9876543210fedcba9876543210fedcba98' })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toContain('fedcba9876543210fedcba9876543210fedcba98')
  expect(output).toContain(`not of the release commit ${releaseSha}`)
})

test('fails when the deployment does not end in time, and says it may still be running', async () => {
  const coolify = await fakeCoolify({ statuses: ['in_progress'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url, DEPLOY_TIMEOUT_SECONDS: '0.2' })

  expect(code).toBe(1)
  expect(output).toMatch(/did not end within 0\.2 seconds/)
  expect(output).toMatch(/may still be running/)
})

test('keeps waiting through a status request that fails once', async () => {
  let failed = false
  const coolify = await fakeCoolify({
    answer: request => {
      if (!failed && request.url === `/api/v1/deployments/${deploymentUuid}`) {
        failed = true
        return [502, { message: 'Bad gateway' }]
      }
    }
  })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code, output).toBe(0)
  expect(output).toContain('Checking the deployment: the Coolify API answered 502. Trying again.')
  expect(output).toContain(`Coolify finished deploying commit ${releaseSha}.`)
})

test('fails, naming the answer but not the address, when the token is refused', async () => {
  const coolify = await fakeCoolify()

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url, COOLIFY_TOKEN: 'wrong' })

  expect(code).toBe(1)
  expect(output).toContain('Checking for earlier deployments: the Coolify API answered 401.')
  expect(coolify.requests).toHaveLength(1)
  expectNothingPrivate(output, coolify)
})

test('fails without naming the address when Coolify cannot be reached', async () => {
  const coolify = await fakeCoolify()
  await new Promise(resolve => servers.pop().close(resolve))

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toMatch(/Checking for earlier deployments: could not reach the Coolify API \(\w+\)\./)
  expectNothingPrivate(output, coolify)
})

test('refuses a commit that is not a full SHA, without asking Coolify', async () => {
  const coolify = await fakeCoolify()

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url, RELEASE_SHA: releaseSha.slice(0, 7) })

  expect(code).toBe(1)
  expect(output).toContain('RELEASE_SHA must be a full 40-character commit SHA.')
  expect(coolify.requests).toHaveLength(0)
})

test('in GitHub Actions, masks the address and the UUIDs, and reports failures as errors', async () => {
  const coolify = await fakeCoolify({ statuses: ['failed'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url, GITHUB_ACTIONS: 'true' })

  expect(code).toBe(1)
  const masked = output.split('\n').filter(line => line.startsWith('::add-mask::')).map(line => line.slice('::add-mask::'.length))
  expect(masked).toEqual(expect.arrayContaining([coolify.url, new URL(coolify.url).host, appUuid, deploymentUuid]))
  expect(output).toMatch(/^::error::The deployment of commit \w+ ended as failed\./m)
})

test('waits for an earlier deployment of the application to end before setting the commit', async () => {
  const coolify = await fakeCoolify({ earlier: ['in_progress', 'queued', 'in_progress', 'failed'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code, output).toBe(0)
  const firstChange = coolify.requests.findIndex(r => r.method === 'PATCH')
  expect(firstChange).toBe(4)
  expect(output).toContain('An earlier deployment of the application is still in_progress: waiting for it to end.')
  expectNothingPrivate(output, coolify)
})

test('fails without changing the application when an earlier deployment does not end in time', async () => {
  const coolify = await fakeCoolify({ earlier: ['in_progress'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url, DEPLOY_TIMEOUT_SECONDS: '0.2' })

  expect(code).toBe(1)
  expect(output).toContain('An earlier deployment of the application did not end within 0.2 seconds')
  expect(coolify.requests.filter(r => r.method !== 'GET' || !r.url.startsWith('/api/v1/deployments/applications/'))).toEqual([])
})

test('fails without changing the application when its deployments cannot be listed', async () => {
  const coolify = await fakeCoolify({
    answer: request => request.url.startsWith('/api/v1/deployments/applications/') && [500, { message: 'Server error' }]
  })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toContain('Checking for earlier deployments: the Coolify API answered 500.')
  expect(coolify.requests).toHaveLength(3)
  expect(coolify.requests.every(r => r.method === 'GET' && r.url.startsWith('/api/v1/deployments/applications/'))).toBe(true)
})

test('looks through every page of deployments for an earlier one still running', async () => {
  const coolify = await fakeCoolify({ newer: 120, earlier: ['in_progress', 'finished'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code, output).toBe(0)
  const lists = coolify.requests.slice(0, coolify.requests.findIndex(r => r.method === 'PATCH')).map(r => r.url)
  expect(lists).toEqual([0, 50, 100, 0, 50, 100].map(skip => `/api/v1/deployments/applications/${appUuid}?skip=${skip}&take=50`))
  expect(output).toContain('An earlier deployment of the application is still in_progress: waiting for it to end.')
})

test.each([
  [null, 'no status'],
  ['paused', 'the unknown status "paused"']
])('fails without changing the application when an earlier deployment has status %j', async (status, described) => {
  const coolify = await fakeCoolify({ newer: 3, earlier: [status] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toContain(`Checking for earlier deployments: Coolify lists a deployment with ${described}`)
  expect(coolify.requests.every(r => r.method === 'GET' && r.url.startsWith('/api/v1/deployments/applications/'))).toBe(true)
})

test('keeps listing until it has as many deployments as Coolify counts, when pages are shorter than asked', async () => {
  const coolify = await fakeCoolify({ newer: 25, pageLimit: 10, earlier: ['in_progress', 'finished'] })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code, output).toBe(0)
  const lists = coolify.requests.slice(0, coolify.requests.findIndex(r => r.method === 'PATCH')).map(r => r.url)
  expect(lists).toEqual([0, 10, 20, 0, 10, 20].map(skip => `/api/v1/deployments/applications/${appUuid}?skip=${skip}&take=50`))
  expect(output).toContain('An earlier deployment of the application is still in_progress: waiting for it to end.')
})

test('fails without changing the application when the listing ends before the count Coolify gives', async () => {
  const coolify = await fakeCoolify({ newer: 9, hidden: 1 })

  const { code, output } = await deploy({ COOLIFY_URL: coolify.url })

  expect(code).toBe(1)
  expect(output).toContain('Checking for earlier deployments: Coolify counts 11 deployments of the application but listed only 10.')
  expect(coolify.requests.every(r => r.method === 'GET' && r.url.startsWith('/api/v1/deployments/applications/'))).toBe(true)
})
