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

// Operational errors: expected failures (bad input, nothing found, a dependency down) that are
// answered, logged and carried on from. Anything else that reaches a handler is a programmer
// error: logged, reported, and in the process-level handlers, the end of the process.

export class OperationalError extends Error {
  /** The HTTP status that answers it */
  readonly status: number
  /** Whether the message may be shown to the caller (production hides 5xx messages) */
  readonly expose: boolean

  constructor(status: number, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = new.target.name
    this.status = status
    this.expose = status < 500
  }
}

/** The request asked for something the API doesn't accept (400). */
export class BadRequestError extends OperationalError {
  constructor(message: string, options?: ErrorOptions) {
    super(400, message, options)
  }
}

/** The request is understood but refused, such as a cross-site request to an account route (403). */
export class ForbiddenError extends OperationalError {
  constructor(message = 'Forbidden', options?: ErrorOptions) {
    super(403, message, options)
  }
}

/** Nothing matches (404). */
export class NotFoundError extends OperationalError {
  constructor(message = 'Not Found', options?: ErrorOptions) {
    super(404, message, options)
  }
}

/** A dependency or resource is busy or down: try again later (503). */
export class UnavailableError extends OperationalError {
  constructor(message: string, options?: ErrorOptions) {
    super(503, message, options)
  }
}

export function isOperational(err: unknown): err is OperationalError {
  return err instanceof OperationalError
}
