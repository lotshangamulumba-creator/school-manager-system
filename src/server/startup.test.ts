import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

async function reservePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to allocate a test port.');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

test('server starts with isolated databases and answers the health check', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-startup-'));
  const databaseFile = path.join(directory, 'school.json');
  const financeDatabaseFile = path.join(directory, 'finance.sqlite');
  const port = await reservePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_FILE: databaseFile,
      FINANCE_DATABASE_FILE: financeDatabaseFile,
      JWT_SECRET: 'startup-smoke-test-secret-at-least-32-characters',
      NODE_ENV: 'development',
      PORT: String(port),
      SEED_ADMIN_EMAIL: 'startup-admin@example.test',
      SEED_ADMIN_PASSWORD: 'StartupSmokeTestPassword42',
      SEED_DEMO_DATA: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });

  context.after(async () => {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      const stopped = await Promise.race([exited.then(() => true), delay(5000).then(() => false)]);
      if (!stopped) {
        child.kill('SIGKILL');
        await Promise.race([once(child, 'exit'), delay(5000)]);
      }
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });

  let response: Response | undefined;
  let lastConnectionError: unknown;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(1000),
      });
      break;
    } catch (error) {
      lastConnectionError = error;
      await delay(100);
    }
  }

  assert.ok(
    response,
    `Server failed to start. Last connection error: ${String(lastConnectionError)}\nstdout:\n${stdout}\nstderr:\n${stderr}`
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
  assert.equal(fs.existsSync(databaseFile), true);
  assert.equal(fs.existsSync(financeDatabaseFile), true);
});
