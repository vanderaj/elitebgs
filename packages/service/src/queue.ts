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

// A bounded work queue: at most `concurrency` tasks run at once and at most `limit` wait. A task
// pushed while the queue is full is dropped and counted, so a burst (or a slow database) can't
// grow memory without bound. For lossy feeds such as EDDN, where the same data comes again.

export interface WorkQueueOptions {
  /** Tasks run at once */
  concurrency: number
  /** Tasks that may wait for a free slot; more are dropped */
  limit: number
  /** Called with a task's error (the queue carries on) */
  onError: (err: unknown) => void
}

export interface WorkQueueStats {
  running: number
  waiting: number
  /** Totals since start */
  done: number
  failed: number
  dropped: number
  /** The most that have waited at once since start (the high-water mark), and when it was first reached */
  maxWaiting: number
  maxWaitingAt: string | null
}

type Task = () => Promise<unknown>

export class WorkQueue {
  readonly #concurrency: number
  readonly #limit: number
  readonly #onError: (err: unknown) => void
  readonly #waiting: Task[] = []
  #running = 0
  #done = 0
  #failed = 0
  #dropped = 0
  #maxWaiting = 0
  #maxWaitingAt: string | null = null
  #idle: (() => void)[] = []

  constructor({ concurrency, limit, onError }: WorkQueueOptions) {
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new RangeError('concurrency must be at least 1')
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError('limit must be 0 or more')
    this.#concurrency = concurrency
    this.#limit = limit
    this.#onError = onError
  }

  /** Run `task` now, or when a slot frees up. Returns false when the queue is full and the task was dropped. */
  push(task: Task): boolean {
    if (this.#running < this.#concurrency) {
      this.#run(task)
      return true
    }
    if (this.#waiting.length >= this.#limit) {
      this.#dropped++
      return false
    }
    this.#waiting.push(task)
    if (this.#waiting.length > this.#maxWaiting) {
      this.#maxWaiting = this.#waiting.length
      this.#maxWaitingAt = new Date().toISOString()
    }
    return true
  }

  get stats(): WorkQueueStats {
    return {
      running: this.#running,
      waiting: this.#waiting.length,
      done: this.#done,
      failed: this.#failed,
      dropped: this.#dropped,
      maxWaiting: this.#maxWaiting,
      maxWaitingAt: this.#maxWaitingAt,
    }
  }

  /** Resolves when nothing is running or waiting (tasks pushed meanwhile are waited for too). */
  drained(): Promise<void> {
    if (this.#running === 0 && this.#waiting.length === 0) return Promise.resolve()
    return new Promise((resolve) => this.#idle.push(resolve))
  }

  #run(task: Task): void {
    this.#running++
    // A task that throws before returning its promise counts as failed, like a rejection
    void (async () => {
      try {
        await task()
        this.#done++
      } catch (err) {
        this.#failed++
        this.#onError(err)
      } finally {
        this.#running--
        this.#next()
      }
    })()
  }

  #next(): void {
    const task = this.#waiting.shift()
    if (task) {
      this.#run(task)
      return
    }
    if (this.#running === 0) {
      const idle = this.#idle
      this.#idle = []
      for (const resolve of idle) resolve()
    }
  }
}
