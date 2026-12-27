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

import { describe, expect, it } from 'vitest'

import { WorkQueue } from '../src/index.ts'

/** A task that finishes when told to, recording that it started. */
function gate(started: string[], name: string) {
  let open: () => void = () => undefined
  const done = new Promise<void>((resolve) => {
    open = resolve
  })
  return {
    task: async () => {
      started.push(name)
      await done
    },
    open: () => {
      open()
    },
  }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

describe('WorkQueue', () => {
  it('runs at most `concurrency` tasks at once, then the waiting ones in order', async () => {
    const started: string[] = []
    const queue = new WorkQueue({ concurrency: 2, limit: 10, onError: () => undefined })
    const [a, b, c, d] = [gate(started, 'a'), gate(started, 'b'), gate(started, 'c'), gate(started, 'd')]
    for (const g of [a, b, c, d]) expect(queue.push(g.task)).toBe(true)
    await tick()
    expect(started).toEqual(['a', 'b'])
    expect(queue.stats).toMatchObject({ running: 2, waiting: 2 })
    b.open()
    await tick()
    expect(started).toEqual(['a', 'b', 'c'])
    a.open()
    c.open()
    d.open()
    await queue.drained()
    expect(started).toEqual(['a', 'b', 'c', 'd'])
    expect(queue.stats).toMatchObject({ running: 0, waiting: 0, done: 4, failed: 0, dropped: 0 })
  })

  it('drops and counts tasks once `limit` are waiting', async () => {
    const started: string[] = []
    const queue = new WorkQueue({ concurrency: 1, limit: 1, onError: () => undefined })
    const running = gate(started, 'running')
    const waiting = gate(started, 'waiting')
    expect(queue.push(running.task)).toBe(true)
    expect(queue.push(waiting.task)).toBe(true)
    expect(queue.push(() => Promise.resolve())).toBe(false)
    expect(queue.push(() => Promise.resolve())).toBe(false)
    expect(queue.stats).toMatchObject({ running: 1, waiting: 1, dropped: 2 })
    running.open()
    waiting.open()
    await queue.drained()
    // Room again
    expect(queue.push(() => Promise.resolve())).toBe(true)
    await queue.drained()
    expect(queue.stats).toMatchObject({ running: 0, waiting: 0, done: 3, failed: 0, dropped: 2 })
  })

  it('keeps the most that waited at once (the high-water mark), and when it was reached', async () => {
    const started: string[] = []
    const queue = new WorkQueue({ concurrency: 1, limit: 5, onError: () => undefined })
    expect(queue.stats).toMatchObject({ maxWaiting: 0, maxWaitingAt: null })
    const gates = ['a', 'b', 'c', 'd'].map((name) => gate(started, name))
    for (const g of gates) queue.push(g.task)
    const { maxWaiting, maxWaitingAt } = queue.stats
    expect(maxWaiting).toBe(3)
    expect(Date.parse(maxWaitingAt ?? '')).toBeLessThanOrEqual(Date.now())
    for (const g of gates) g.open()
    await queue.drained()
    // Lower backlogs later don't move it
    queue.push(() => Promise.resolve())
    queue.push(() => Promise.resolve())
    await queue.drained()
    expect(queue.stats).toMatchObject({ waiting: 0, maxWaiting: 3, maxWaitingAt })
  })

  it('reports failures, counts them, and carries on', async () => {
    const errors: unknown[] = []
    const queue = new WorkQueue({ concurrency: 1, limit: 5, onError: (err) => errors.push(err) })
    queue.push(() => Promise.reject(new Error('rejected')))
    queue.push(() => {
      throw new Error('thrown')
    })
    queue.push(() => Promise.resolve())
    await queue.drained()
    expect(errors.map((err) => (err as Error).message)).toEqual(['rejected', 'thrown'])
    expect(queue.stats).toMatchObject({ done: 1, failed: 2 })
  })

  it('drained waits for tasks pushed while draining, and resolves at once when idle', async () => {
    const queue = new WorkQueue({ concurrency: 1, limit: 5, onError: () => undefined })
    await queue.drained()
    let second = false
    queue.push(async () => {
      await tick()
      queue.push(async () => {
        await tick()
        second = true
      })
    })
    await queue.drained()
    expect(second).toBe(true)
  })

  it('refuses nonsense settings', () => {
    expect(() => new WorkQueue({ concurrency: 0, limit: 1, onError: () => undefined })).toThrow(RangeError)
    expect(() => new WorkQueue({ concurrency: 1, limit: -1, onError: () => undefined })).toThrow(RangeError)
  })
})
