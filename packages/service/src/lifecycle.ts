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

// A service's start and stop. Start-up either completes or the process exits non-zero, so
// systemd restarts it (RestartSec=5) and a deploy's health check sees the failure. On SIGTERM
// (systemd's stop) or SIGINT (Ctrl+C), the registered shutdown steps run, newest first, so
// the service stops taking work before it closes what that work needs. An uncaught exception or
// unhandled rejection is a programmer error: it is logged and reported, and the service shuts
// down with exit code 1 within a short deadline.

import type { Logger } from './log.ts'

export interface LifecycleOptions {
  logger: Logger
  /** Reports a failed start-up, a failed shutdown step or a crash */
  reportError: (err: unknown) => Promise<void>
  /** The longest a shutdown may take before the process exits anyway (within systemd's 30 s) */
  deadlineMs?: number
  /** The same, after a crash: the process may be in a bad state, so don't wait long */
  crashDeadlineMs?: number
  /** Ends the process; tests replace it */
  exit?: (code: number) => void
  /** Where signals and crashes are reported; tests replace it */
  events?: Pick<NodeJS.EventEmitter, 'on' | 'off'>
}

type Step = () => Promise<void> | void

export class Lifecycle {
  readonly #logger: Logger
  readonly #reportError: (err: unknown) => Promise<void>
  readonly #deadlineMs: number
  readonly #crashDeadlineMs: number
  readonly #exit: (code: number) => void
  readonly #events: Pick<NodeJS.EventEmitter, 'on' | 'off'>
  readonly #steps: { name: string; step: Step }[] = []
  #stopping: Promise<void> | null = null

  constructor({
    logger,
    reportError,
    deadlineMs = 20000,
    crashDeadlineMs = 5000,
    exit,
    events = process,
  }: LifecycleOptions) {
    this.#logger = logger
    this.#reportError = reportError
    this.#deadlineMs = deadlineMs
    this.#crashDeadlineMs = crashDeadlineMs
    this.#exit =
      exit ??
      ((code) => {
        process.exit(code)
      })
    this.#events = events
  }

  /** Whether a shutdown has begun: work in progress should finish, new work shouldn't start. */
  get stopping(): boolean {
    return this.#stopping !== null
  }

  /**
   * Add a shutdown step. Steps run in reverse order of registration: register what a later
   * step depends on (the database) before it (the listener that writes to it).
   */
  onShutdown(name: string, step: Step): void {
    this.#steps.push({ name, step })
  }

  /**
   * Run start-up. Signal and crash handling begin first, so a stop during start-up still runs
   * the steps registered so far. If start-up throws, the error is reported and the service
   * shuts down with exit code 1.
   */
  async start(startup: () => Promise<void> | void): Promise<void> {
    this.#events.on('SIGTERM', this.#onSignal)
    this.#events.on('SIGINT', this.#onSignal)
    this.#events.on('uncaughtException', this.#onCrash)
    this.#events.on('unhandledRejection', this.#onCrash)
    try {
      await startup()
      if (!this.stopping) this.#logger.info('started')
    } catch (err) {
      // The reporter logs the error itself, with its stack
      this.#logger.fatal(`start-up failed: ${err instanceof Error ? err.message : String(err)}`)
      void this.#reportError(err)
      await this.shutdown(1)
    }
  }

  /**
   * Run the shutdown steps, newest first, then exit with `code`, or 1 if a step failed or the
   * deadline passed. Calling it again returns the shutdown already under way.
   */
  shutdown(code = 0): Promise<void> {
    this.#stopping ??= this.#runShutdown(code, this.#deadlineMs)
    return this.#stopping
  }

  readonly #onSignal = (signal: NodeJS.Signals): void => {
    if (this.stopping) {
      this.#logger.warn(`${signal} again: exiting now`)
      this.#exit(1)
      return
    }
    this.#logger.info(`${signal}: shutting down`)
    void this.shutdown(0)
  }

  // A programmer error nothing caught: log it, report it (waiting for the report, briefly), and
  // shut down so systemd starts a clean process.
  readonly #onCrash = (reason: unknown): void => {
    this.#logger.fatal(`uncaught error: shutting down (${reason instanceof Error ? reason.message : String(reason)})`)
    if (this.stopping) return
    this.#stopping = (async () => {
      const deadline = new Promise<void>((resolve) => {
        setTimeout(resolve, this.#crashDeadlineMs).unref()
      })
      await Promise.race([this.#reportError(reason), deadline])
      await this.#runShutdown(1, this.#crashDeadlineMs)
    })()
  }

  async #runShutdown(code: number, deadlineMs: number): Promise<void> {
    let exitCode = code
    const deadline = new Promise<'deadline'>((resolve) => {
      setTimeout(resolve, deadlineMs, 'deadline').unref()
    })
    const steps = (async () => {
      for (const { name, step } of [...this.#steps].reverse()) {
        try {
          await step()
        } catch (err) {
          this.#logger.error({ step: name }, `shutdown step "${name}" failed`)
          void this.#reportError(err)
          exitCode = 1
        }
      }
    })()
    if ((await Promise.race([steps, deadline])) === 'deadline') {
      this.#logger.error(`shutdown took longer than ${String(deadlineMs)} ms: exiting`)
      exitCode = 1
    } else {
      this.#logger.info(`shut down${exitCode === 0 ? ' cleanly' : ''}`)
    }
    this.#events.off('SIGTERM', this.#onSignal)
    this.#events.off('SIGINT', this.#onSignal)
    this.#events.off('uncaughtException', this.#onCrash)
    this.#events.off('unhandledRejection', this.#onCrash)
    this.#exit(exitCode)
  }
}

/**
 * Track work in progress so a shutdown can wait for it: `run` wraps each piece of work, and
 * `drained` resolves when none is left.
 */
export class InFlight {
  readonly #running = new Set<Promise<unknown>>()

  get size(): number {
    return this.#running.size
  }

  /** Start tracking a piece of work. Its result is passed through. */
  run<T>(work: Promise<T>): Promise<T> {
    this.#running.add(work)
    const forget = () => this.#running.delete(work)
    work.then(forget, forget)
    return work
  }

  /** Resolves when every piece of work started so far has settled. */
  async drained(): Promise<void> {
    while (this.#running.size > 0) await Promise.allSettled([...this.#running])
  }
}
