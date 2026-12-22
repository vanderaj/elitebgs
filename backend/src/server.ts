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

import cors from 'cors'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import session from 'express-session'
import passport from 'passport'
import { type Profile, Strategy as DiscordStrategy } from 'passport-discord'
import swaggerUi from 'swagger-ui-express'

import { accessLog } from '@elitebgs/service'

import { bugsnagClient, reportError } from './bugsnag.ts'
import { config } from './config.ts'
import { createSessionStore, databaseIsUp } from './data/sessions.ts'
import { type NewUser, type UserProfile, createUser, findUserByDiscordId, updateUserProfile } from './data/users.ts'
import { logger } from './log.ts'
import * as openapi from './modules/openapi/index.ts'
import { notifyGuildBot } from './modules/utilities/guild_bot.ts'
import { csrfProtection, jsonBodiesOnly } from './modules/security/csrf.ts'
import { createCache, setObjCache } from './modules/utilities/rediscache.ts'
import { router as authCheck } from './routes/auth/auth_check.ts'
import { router as authUser } from './routes/auth/auth_user.ts'
import { router as authDiscord } from './routes/auth/discord.ts'
import { router as authLogout } from './routes/auth/logout.ts'
import { router as chartGenerator } from './routes/chart_generator.ts'
import { router as ebgsApi } from './routes/elite_bgs_api/v6/index.ts'
import { router as frontEnd } from './routes/front_end.ts'
import { router as ingameIds } from './routes/ingame_ids.ts'

export const app = express()
app.set('trust proxy', config.trustProxy)

/** The API response cache (Redis when enabled). The entry point connects and closes it. */
export const cache = createCache()
setObjCache(cache)

const bugsnagMiddleware = bugsnagClient?.getPlugin('express')
if (bugsnagMiddleware) {
  app.use(bugsnagMiddleware.requestHandler)
}
// The access log comes before every route, so each request is logged once it finishes
app.use(accessLog(logger))
// The cookie-authenticated routes accept changes only from the site itself, and only as JSON
// (CSRF; see modules/security/csrf.ts). They send no CORS headers, so other sites can't read them.
app.use(['/auth', '/frontend'], csrfProtection([config.origin]), jsonBodiesOnly)
// JSON only: the frontend never posts forms
app.use(express.json())
app.use(
  session({
    name: config.sessionCookie.name,
    secret: config.sessionSecret,
    // SameSite=Lax keeps the session cookie off cross-site POST/PUT/DELETE requests (CSRF), a
    // second layer under csrfProtection. On an https site it is always Secure: the request must
    // reach the backend marked as HTTPS by the trusted proxy (see trust proxy above), or no cookie
    // is set. Plain-HTTP development gets a plain cookie.
    cookie: {
      maxAge: 7 * 24 * 60 * 60 * 1000,
      httpOnly: true,
      sameSite: 'lax',
      secure: config.sessionCookie.secure,
      path: '/',
    },
    // In PostgreSQL, on the backend's own connection pool
    store: createSessionStore(),
    // Save only a changed session (the store's touch extends the expiry of the others).
    // Resaving every request could bring back a session that logout destroyed while another
    // request was still in flight.
    resave: false,
    saveUninitialized: false,
  }),
)
app.use(passport.initialize())
app.use(passport.session())

// Login, account and admin routes touch the session store and user records on every
// request; limit them per client IP. The public API gets its own limits later.
const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.accountRateLimit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

// For systemd and monitoring, from the host only: the reverse proxy doesn't pass /health on.
// 503 when PostgreSQL can't be reached; Redis is only a cache, so it is reported but not required.
app.get('/health', async (_req, res) => {
  const database = (await databaseIsUp()) ? 'up' : 'down'
  res.set('Cache-Control', 'no-store')
  res.status(database === 'up' ? 200 : 503).json({ database, redis: cache.status() })
})

app.use('/auth/check', accountLimiter, authCheck)
app.use('/auth/discord', accountLimiter, authDiscord)
app.use('/auth/logout', accountLimiter, authLogout)
app.use('/auth/user', accountLimiter, authUser)
app.use('/frontend', accountLimiter, frontEnd)

// The public API: any origin may read it (no cookies are involved), and each client IP
// gets a quota. The limits and headers are documented in the OpenAPI spec.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.apiRateLimit,
  identifier: 'api',
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})
// Browsers may read these response headers (CORS hides all but a few by default)
const apiCors = cors({ exposedHeaders: ['API-Version', 'RateLimit', 'RateLimit-Policy', 'Retry-After'] })
// The full Semantic Version (info.version in the spec); only its major is in the path
const apiVersion: RequestHandler = (_req, res, next) => {
  res.set('API-Version', openapi.version)
  next()
}
app.use('/api', apiCors, apiLimiter, apiVersion)

// The original API (v5) is not served: this fork's API is v6 (see openapi/CHANGELOG.md)
const major = String(openapi.major)
app.use('/api/ebgs/v5', (_req, res) => {
  res.status(410).json({
    message: `Version 5 of the Elite BGS API is not served. Use /api/ebgs/v${major}: see /api/ebgs/v${major}/docs`,
  })
})

const v = `/api/ebgs/v${major}`
// The spec names elitebgs.app; serve it with this installation's own address instead
const servedSpec = {
  ...openapi.spec,
  info: { ...openapi.spec.info, termsOfService: `${config.publicUrl}/about/termsandconditions` },
  servers: [{ url: `${config.publicUrl}/api`, description: 'This installation' }],
}
app.get(`${v}/openapi.json`, (_req, res) => {
  res.json(servedSpec)
})
app.use(`${v}/docs`, swaggerUi.serve, swaggerUi.setup(servedSpec))

app.use(v, ebgsApi)

app.use('/api/chartgenerator', chartGenerator)
app.use('/api/ingameids', ingameIds)

// error handlers
if (bugsnagMiddleware) {
  app.use(bugsnagMiddleware.errorHandler)
}

/** The first status set and not 0, or 500: what an error's status fields say to answer. */
function statusOf(...codes: (number | undefined)[]): number {
  return codes.find((code) => code !== undefined && code !== 0) ?? 500
}

/** What an error passed to next() may carry. */
interface ErrorFields {
  status?: number
  statusCode?: number
  expose?: boolean
  message?: string
}

// The error handler. Client errors say what was wrong (and are in the access log); server
// errors are faults: logged in full, and in production answered with no details.
const development = app.get('env') === 'development'
const errorHandler: ErrorRequestHandler = (err: ErrorFields, _req, res, _next) => {
  const status = statusOf(err.status, err.statusCode)
  if (status >= 500) logger.error({ err }, err.message ?? 'request failed')
  res.status(status)
  if (development) {
    res.send({ message: err.message, error: err })
    return
  }
  res.send({
    message: status < 500 && err.expose !== false ? err.message : 'Internal Server Error',
    error: {},
  })
}
app.use(errorHandler)

passport.serializeUser((user, done) => {
  done(null, user.id)
})
async function loadUser(id: string, done: (err: unknown, user?: Express.User | null) => void) {
  try {
    done(null, await findUserByDiscordId(id))
  } catch (err) {
    reportError(err)
    done(err)
  }
}
passport.deserializeUser((id: string, done) => {
  void loadUser(id, done)
})

type Done = (err: unknown, user?: Express.User | NewUser | false) => void

async function onAuthentication(_accessToken: string, _refreshToken: string, profile: Profile, done: Done) {
  try {
    const user = await findUserByDiscordId(profile.id)
    if (user) {
      const updatedUser: UserProfile = {
        id: profile.id,
        username: profile.username,
        discriminator: profile.discriminator,
        avatar: profile.avatar,
      }
      try {
        await updateUserProfile(profile.id, updatedUser)
        done(null, user)
      } catch (err) {
        reportError(err)
        done(err)
      }
    } else {
      const newUser: NewUser = {
        id: profile.id,
        username: profile.username,
        avatar: profile.avatar,
        discriminator: profile.discriminator,
        access: 'NORMAL',
      }
      await createUser(newUser)
      if (config.guildBot.enabled) {
        await notifyGuildBot(profile.id)
      }
      done(null, newUser)
    }
  } catch (err) {
    reportError(err)
    done(err)
  }
}

passport.use(
  'discord',
  new DiscordStrategy(
    {
      clientID: config.discord.clientId,
      clientSecret: config.discord.clientSecret,
      callbackURL: `${config.publicUrl}/auth/discord/callback`,
      scope: ['identify'],
      // A random state kept in the session and checked on the callback, so another site can't
      // finish a login of its own choosing in a visitor's browser (login CSRF)
      state: true,
    },
    (accessToken, refreshToken, profile, done) => {
      void onAuthentication(accessToken, refreshToken, profile, done as Done)
    },
  ),
)
