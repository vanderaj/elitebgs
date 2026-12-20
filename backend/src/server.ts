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

import { MongoStore } from 'connect-mongo'
import cors from 'cors'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import session from 'express-session'
import logger from 'morgan'
import passport from 'passport'
import { type Profile, Strategy as DiscordStrategy } from 'passport-discord'
import swaggerUi from 'swagger-ui-express'

import { bugsnagClient, reportError } from './bugsnag.ts'
import { config } from './config.ts'
import { databaseIsUp, sessionStoreClient } from './data/sessions.ts'
import { type NewUser, type UserProfile, createUser, findUserByDiscordId, updateUserProfile } from './data/users.ts'
import { connectDb } from './db.ts'
import * as openapi from './modules/openapi/index.ts'
import { notifyGuildBot } from './modules/utilities/guild_bot.ts'
import { createCache, setObjCache } from './modules/utilities/rediscache.ts'
import { router as authCheck } from './routes/auth/auth_check.ts'
import { router as authUser } from './routes/auth/auth_user.ts'
import { router as authDiscord } from './routes/auth/discord.ts'
import { router as authLogout } from './routes/auth/logout.ts'
import { router as chartGenerator } from './routes/chart_generator.ts'
import { router as ebgsFactions } from './routes/elite_bgs_api/v6/factions.ts'
import { router as ebgsStations } from './routes/elite_bgs_api/v6/stations.ts'
import { router as ebgsSystems } from './routes/elite_bgs_api/v6/systems.ts'
import { router as tickTimes } from './routes/elite_bgs_api/v6/tick_times.ts'
import { router as frontEnd } from './routes/front_end.ts'
import { router as ingameIds } from './routes/ingame_ids.ts'

export const app = express()
app.set('trust proxy', config.trustProxy)

void connectDb()
const objCache = createCache()
objCache.connect()
setObjCache(objCache)

const bugsnagMiddleware = bugsnagClient?.getPlugin('express')
if (bugsnagMiddleware) {
  app.use(bugsnagMiddleware.requestHandler)
}
// JSON only: the frontend never posts forms, and accepting form bodies would let a
// cross-site HTML form drive the cookie-authenticated routes (CSRF).
app.use(express.json())
app.use(
  session({
    name: 'EliteBGS',
    secret: config.sessionSecret,
    // SameSite=Lax keeps the session cookie off cross-site POST/PUT/DELETE requests (CSRF).
    // secure: 'auto' marks it Secure whenever the request came over HTTPS (through the trusted
    // proxy, see trust proxy above), and leaves plain-HTTP development working.
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: 'auto' },
    // Share Mongoose's client (one connection pool) instead of opening another
    store: MongoStore.create({ client: sessionStoreClient() }),
    resave: true,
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
// 503 when MongoDB can't be reached; Redis is only a cache, so it is reported but not required.
app.get('/health', async (_req, res) => {
  const mongo = (await databaseIsUp()) ? 'up' : 'down'
  res.set('Cache-Control', 'no-store')
  res.status(mongo === 'up' ? 200 : 503).json({ mongo, redis: objCache.status() })
})

app.use('/auth/check', accountLimiter, authCheck)
app.use('/auth/discord', accountLimiter, authDiscord)
app.use('/auth/logout', accountLimiter, authLogout)
app.use('/auth/user', accountLimiter, authUser)
app.use('/frontend', accountLimiter, frontEnd)

if (app.get('env') === 'development') {
  app.use(cors())
}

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

const { validateQuery } = openapi
app.use(`${v}/factions`, validateQuery('listFactions'), ebgsFactions)
app.use(`${v}/systems`, validateQuery('listSystems'), ebgsSystems)
app.use(`${v}/stations`, validateQuery('listStations'), ebgsStations)
app.use(`${v}/ticks`, validateQuery('listTicks'), tickTimes)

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

// development error handler
// will print stacktrace
if (app.get('env') === 'development') {
  app.use(logger('dev'))
  const developmentErrors: ErrorRequestHandler = (err: ErrorFields, _req, res, _next) => {
    res.status(statusOf(err.status))
    res.send({
      message: err.message,
      error: err,
    })
    console.log(err)
  }
  app.use(developmentErrors)
}

// production error handler
// no stacktraces leaked to user
if (app.get('env') === 'production') {
  app.use(logger('combined'))
  const productionErrors: ErrorRequestHandler = (err: ErrorFields, _req, res, _next) => {
    const status = statusOf(err.status, err.statusCode)
    res.status(status)
    // Client errors say what was wrong; server errors keep their details in the log.
    if (status >= 500) console.error(err)
    res.send({
      message: status < 500 && err.expose !== false ? err.message : 'Internal Server Error',
      error: {},
    })
  }
  app.use(productionErrors)
}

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
      }
      if (user.avatar || user.avatar === null) {
        updatedUser.avatar = profile.avatar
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
    },
    (accessToken, refreshToken, profile, done) => {
      void onAuthentication(accessToken, refreshToken, profile, done as Done)
    },
  ),
)
