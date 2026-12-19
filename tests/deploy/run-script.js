import { spawn } from 'node:child_process'
import { once } from 'node:events'

// Runs a script of the release workflow as the workflow runs it, with only `env` and PATH
// in its environment. Resolves with its exit code and all its output.
export async function runScript (script, env) {
  const child = spawn(process.execPath, [script], {
    env: { PATH: process.env.PATH, ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', data => { output += data })
  child.stderr.setEncoding('utf8').on('data', data => { output += data })
  // After 'close', not 'exit', all the output has arrived.
  const [code] = await once(child, 'close')
  return { code, output }
}
