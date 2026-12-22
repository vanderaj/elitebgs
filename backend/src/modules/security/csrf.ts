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

// Protection for the cookie-authenticated routes (/auth, /frontend) against cross-site request
// forgery, without tokens. Browsers say where a request comes from: Sec-Fetch-Site (Fetch
// Metadata, in every current browser) and Origin (older browsers). A state-changing request is
// accepted only from the site itself. This follows the OWASP CSRF Prevention Cheat Sheet's Fetch
// Metadata defence with its Origin fallback, in the order of Go's http.CrossOriginProtection:
// https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
// The SameSite=Lax session cookie is a second layer.

import { ForbiddenError, OperationalError } from '@elitebgs/service'
import type { RequestHandler } from 'express'

/** Methods that never change anything here, so any site may send them */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** What the decision needs from a request */
export interface RequestSource {
  method: string
  /** The Origin header */
  origin?: string | undefined
  /** The Sec-Fetch-Site header */
  secFetchSite?: string | undefined
  /** The Host header */
  host?: string | undefined
}

/**
 * Whether a request may change state: safe methods always; otherwise only from a trusted origin,
 * from the same origin by Fetch Metadata, from a client that is not a browser (neither header),
 * or, in browsers without Fetch Metadata, from an Origin whose host is the request's own.
 */
export function isSameOriginRequest(req: RequestSource, trustedOrigins: ReadonlySet<string>): boolean {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return true
  if (req.origin !== undefined && trustedOrigins.has(req.origin)) return true
  if (req.secFetchSite !== undefined) {
    // "none" is a request the user started themselves (typed or bookmarked); "same-site" is a
    // sibling subdomain, which is another site as far as accounts go
    return req.secFetchSite === 'same-origin' || req.secFetchSite === 'none'
  }
  // Neither header: not a browser, so there is no ambient cookie for another site to use
  if (req.origin === undefined) return true
  // "null" (sandboxed frames, some redirects) and anything unparsable are cross-origin
  try {
    return req.host !== undefined && new URL(req.origin).host === req.host
  } catch {
    return false
  }
}

/** Refuses (403) state-changing requests that come from another site. */
export function csrfProtection(trustedOrigins: readonly string[]): RequestHandler {
  const trusted = new Set(trustedOrigins)
  return (req, _res, next) => {
    const source = {
      method: req.method,
      origin: req.get('origin'),
      secFetchSite: req.get('sec-fetch-site'),
      host: req.get('host'),
    }
    next(isSameOriginRequest(source, trusted) ? undefined : new ForbiddenError('Cross-site request refused'))
  }
}

/**
 * Refuses (415) a state-changing request whose body is not JSON. The routes read only JSON, and
 * HTML forms can send only form and plain-text bodies, which never need a CORS preflight.
 */
export const jsonBodiesOnly: RequestHandler = (req, _res, next) => {
  // An empty body (Content-Length: 0, as browsers send for a POST without one) has no type to check
  const empty = req.get('content-length') === '0' || (!req.get('content-length') && !req.get('transfer-encoding'))
  const refused = !SAFE_METHODS.has(req.method.toUpperCase()) && !empty && !req.is('application/json')
  next(refused ? new OperationalError(415, 'Request bodies must be JSON') : undefined)
}
