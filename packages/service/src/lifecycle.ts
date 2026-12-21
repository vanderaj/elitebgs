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
// the service stops taking work before it closes what that work needs.

export interface LifecycleOptions {
  /** The service's name, for log lines */
  service: string
  /** Reports a failed start-up or shutdown step */
  reportError: (err: unknown) => void
  /** The longest a shutdown may take before the process exits anyway (within systemd's 30 s) */
  deadlineMs?: number
  /** Ends the process; tests replace it */
  exit?: (code: number) => void
  /** Where signals come from; tests replace it */
  signals?: Pick<NodeJS.Process, 'on' | 'off'>
}

type Step = () => Promise<void> | void

export class Lifecycle {
  readonly #service: string
  readonly #reportError: (err: unknown) => void
  readonly #deadlineMs: number
  readonly #exit: (code: number) => void
  readonly #signals: Pick<NodeJS.Process, 'on' | 'off'>
  readonly #steps: { name: string; step: Step }[] = []
  #stopping: Promise<void> | null = null

  constructor({ service, reportError, deadlineMs = 20000, exit, signals = process }: LifecycleOptions) {
    this.#service = service
    this.#reportError = reportError
    this.#deadlineMs = deadlineMs
    this.#exit =
      exit ??
      ((code) => {
        process.exit(code)
      })
    this.#signals = signals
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
   * Run start-up. Signal handling begins first, so a stop during start-up still runs the
   * steps registered so far. If start-up throws, the error is reported and the service shuts
   * down with exit code 1.
   */
  async start(startup: () => Promise<void> | void): Promise<void> {
    this.#signals.on('SIGTERM', this.#onSignal)
    this.#signals.on('SIGINT', this.#onSignal)
    try {
      await startup()
      if (!this.stopping) console.log(`[${this.#service}] started`)
    } catch (err) {
      console.error(`[${this.#service}] start-up failed: ${err instanceof Error ? err.message : String(err)}`)
      this.#reportError(err)
      await this.shutdown(1)
    }
  }

  /**
   * Run the shutdown steps, newest first, then exit with `code`, or 1 if a step failed or the
   * deadline passed. Calling it again returns the shutdown already under way.
   */
  shutdown(code = 0): Promise<void> {
    this.#stopping ??= this.#runShutdown(code)
    return this.#stopping
  }

  readonly #onSignal = (signal: NodeJS.Signals): void => {
    if (this.stopping) {
      console.error(`[${this.#service}] ${signal} again: exiting now`)
      this.#exit(1)
      return
    }
    console.log(`[${this.#service}] ${signal}: shutting down`)
    void this.shutdown(0)
  }

  async #runShutdown(code: number): Promise<void> {
    let exitCode = code
    const deadline = new Promise<'deadline'>((resolve) => {
      setTimeout(resolve, this.#deadlineMs, 'deadline').unref()
    })
    const steps = (async () => {
      for (const { name, step } of [...this.#steps].reverse()) {
        try {
          await step()
        } catch (err) {
          console.error(`[${this.#service}] shutdown step "${name}" failed`)
          this.#reportError(err)
          exitCode = 1
        }
      }
    })()
    if ((await Promise.race([steps, deadline])) === 'deadline') {
      console.error(`[${this.#service}] shutdown took longer than ${String(this.#deadlineMs)} ms: exiting`)
      exitCode = 1
    } else {
      console.log(`[${this.#service}] shut down${exitCode === 0 ? ' cleanly' : ''}`)
    }
    this.#signals.off('SIGTERM', this.#onSignal)
    this.#signals.off('SIGINT', this.#onSignal)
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
