/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createLogger, InFlight, Lifecycle } from '../src/index.ts'

// A test that fails or times out mustn't leave its service running (with no one reading its output)
const running = new Set<ChildProcess>()
afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
})

/** A stand-in for process signals, crashes and exit, recording what the lifecycle does. */
function harness({ reportMs = 0 } = {}) {
  const handlers = new Map<string, (value: unknown) => void>()
  const exits: number[] = []
  const reported: unknown[] = []
  const events = {
    on: (event: string, handler: (value: unknown) => void) => {
      handlers.set(event, handler)
      return events
    },
    off: (event: string) => {
      handlers.delete(event)
      return events
    },
  } as unknown as Pick<NodeJS.EventEmitter, 'on' | 'off'>
  const lifecycle = new Lifecycle({
    logger: createLogger({ service: 'test', version: '0.0.0', level: 'silent' }),
    reportError: async (err) => {
      if (reportMs > 0) await new Promise((resolve) => setTimeout(resolve, reportMs))
      reported.push(err)
    },
    exit: (code) => exits.push(code),
    events,
    deadlineMs: 200,
    crashDeadlineMs: 100,
  })
  const send = (event: string, value: unknown = event) => handlers.get(event)?.(value)
  return { lifecycle, exits, reported, send, handlers }
}

describe('Lifecycle', () => {
  it('runs shutdown steps newest first on SIGTERM, then exits 0', async () => {
    const { lifecycle, exits, send } = harness()
    const order: string[] = []
    await lifecycle.start(() => {
      lifecycle.onShutdown('database', () => {
        order.push('database')
      })
      lifecycle.onShutdown('listener', async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        order.push('listener')
      })
    })
    send('SIGTERM')
    await lifecycle.shutdown()
    expect(order).toEqual(['listener', 'database'])
    expect(exits).toEqual([0])
  })

  it('handles SIGINT the same way', async () => {
    const { lifecycle, exits, send } = harness()
    await lifecycle.start(() => undefined)
    send('SIGINT')
    await lifecycle.shutdown()
    expect(exits).toEqual([0])
  })

  it('exits 1 when start-up fails, after running the steps registered so far', async () => {
    const { lifecycle, exits, reported } = harness()
    const closed = vi.fn()
    await lifecycle.start(() => {
      lifecycle.onShutdown('database', closed)
      throw new Error('pending migrations: 0003_x')
    })
    expect(closed).toHaveBeenCalledOnce()
    expect(reported).toHaveLength(1)
    expect(exits).toEqual([1])
  })

  it('keeps going when a step fails, and exits 1', async () => {
    const { lifecycle, exits, reported } = harness()
    const later = vi.fn()
    await lifecycle.start(() => {
      lifecycle.onShutdown('database', later)
      lifecycle.onShutdown('listener', () => {
        throw new Error('socket already closed')
      })
    })
    await lifecycle.shutdown()
    expect(later).toHaveBeenCalledOnce()
    expect(reported).toHaveLength(1)
    expect(exits).toEqual([1])
  })

  it('exits 1 when the steps outlast the deadline', async () => {
    const { lifecycle, exits } = harness()
    await lifecycle.start(() => {
      lifecycle.onShutdown('stuck', () => new Promise<void>(() => undefined))
    })
    await lifecycle.shutdown()
    expect(exits).toEqual([1])
  })

  it('shuts down with exit 1 on an uncaught exception, after reporting it', async () => {
    const { lifecycle, exits, reported, send } = harness()
    const closed = vi.fn()
    await lifecycle.start(() => {
      lifecycle.onShutdown('database', closed)
    })
    const error = new Error('broken invariant')
    send('uncaughtException', error)
    await lifecycle.shutdown()
    expect(reported).toEqual([error])
    expect(closed).toHaveBeenCalledOnce()
    expect(exits).toEqual([1])
  })

  it('treats an unhandled rejection the same way', async () => {
    const { lifecycle, exits, reported, send } = harness()
    await lifecycle.start(() => undefined)
    send('unhandledRejection', 'not an Error')
    await lifecycle.shutdown()
    expect(reported).toEqual(['not an Error'])
    expect(exits).toEqual([1])
  })

  it("doesn't wait long for a crash report", async () => {
    const { lifecycle, exits, reported, send } = harness({ reportMs: 1000 })
    await lifecycle.start(() => undefined)
    const started = Date.now()
    send('uncaughtException', new Error('broken'))
    await lifecycle.shutdown()
    expect(Date.now() - started).toBeLessThan(500)
    expect(reported).toHaveLength(0)
    expect(exits).toEqual([1])
  })

  it('stops handling signals and crashes once shut down', async () => {
    const { lifecycle, handlers } = harness()
    await lifecycle.start(() => undefined)
    expect([...handlers.keys()].sort()).toEqual(['SIGINT', 'SIGTERM', 'uncaughtException', 'unhandledRejection'])
    await lifecycle.shutdown()
    expect(handlers.size).toBe(0)
  })

  it('exits at once on a second signal', async () => {
    const { lifecycle, exits, send } = harness()
    await lifecycle.start(() => {
      lifecycle.onShutdown('slow', () => new Promise((resolve) => setTimeout(resolve, 100)))
    })
    send('SIGTERM')
    send('SIGTERM')
    expect(exits).toEqual([1])
    expect(lifecycle.stopping).toBe(true)
    await lifecycle.shutdown()
  })

  it('runs the shutdown once however often it is asked', async () => {
    const { lifecycle, exits } = harness()
    const step = vi.fn()
    await lifecycle.start(() => {
      lifecycle.onShutdown('once', step)
    })
    await Promise.all([lifecycle.shutdown(), lifecycle.shutdown()])
    expect(step).toHaveBeenCalledOnce()
    expect(exits).toEqual([0])
  })
})

describe('InFlight', () => {
  it('waits for work started before and during the wait', async () => {
    const work = new InFlight()
    const done: string[] = []
    const later = (name: string, ms: number) =>
      work.run(
        new Promise<void>((resolve) =>
          setTimeout(() => {
            done.push(name)
            resolve()
          }, ms),
        ),
      )
    void later('first', 20)
    const drained = work.drained()
    void later('second', 40)
    await drained
    expect(done).toEqual(['first', 'second'])
    expect(work.size).toBe(0)
  })

  it('counts failed work as finished, and passes results through', async () => {
    const work = new InFlight()
    await expect(work.run(Promise.reject(new Error('rejected')))).rejects.toThrow('rejected')
    await expect(work.run(Promise.resolve(42))).resolves.toBe(42)
    await work.drained()
    expect(work.size).toBe(0)
  })
})

/** Run the fixture service; resolves with its exit code and output once it exits. */
function runFixture(env: Record<string, string>, onOutput?: (text: string, child: ChildProcess) => void) {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, 'fixtures', 'service.ts')], {
    env: { ...process.env, ...env },
  })
  running.add(child)
  child.on('exit', () => running.delete(child))
  let output = ''
  const collect = (chunk: Buffer) => {
    output += chunk.toString()
    onOutput?.(output, child)
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    child.on('exit', (code) => {
      resolve({ code, output })
    })
  })
}

describe('a service process', () => {
  it('finishes the request in progress on SIGTERM, then exits 0', async () => {
    let requested = false
    const result = await runFixture({ WORK_MS: '300' }, (output, child) => {
      const port = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]
      if (port && !requested) {
        requested = true
        // Start a slow request, then stop the service while it is running
        void fetch(`http://127.0.0.1:${port}/`).then(async (res) => {
          expect(await res.text()).toBe('done')
        })
        setTimeout(() => child.kill('SIGTERM'), 100)
      }
    })
    expect(result.output).toContain('SIGTERM: shutting down')
    expect(result.output.indexOf('slow work finished')).toBeLessThan(result.output.indexOf('resource closed'))
    expect(result.output).toContain('shut down cleanly')
    expect(result.code).toBe(0)
  })

  it('exits 1 when start-up fails', async () => {
    const result = await runFixture({ FAIL_START: 'true' })
    expect(result.output).toContain('start-up failed: database unreachable')
    expect(result.code).toBe(1)
  })

  it('logs, reports and exits 1 on an uncaught exception, closing what it opened', async () => {
    const result = await runFixture({ CRASH: 'true' })
    const fatal = result.output
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as { level: string; msg: string })
      .find((entry) => entry.level === 'fatal')
    expect(fatal?.msg).toBe('uncaught error: shutting down (broken invariant)')
    expect(result.output).toContain('reported broken invariant')
    expect(result.output).toContain('resource closed')
    expect(result.code).toBe(1)
  })

  it('exits 1 when a shutdown outlasts its deadline', async () => {
    let signalled = false
    const result = await runFixture({ WORK_MS: '5000', DEADLINE_MS: '300' }, (output, child) => {
      const port = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]
      if (port && !signalled) {
        signalled = true
        void fetch(`http://127.0.0.1:${port}/`).catch(() => undefined)
        setTimeout(() => child.kill('SIGTERM'), 100)
      }
    })
    expect(result.output).toContain('shutdown took longer than 300 ms')
    expect(result.code).toBe(1)
  })
})
