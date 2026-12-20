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

'use strict'

const express = require('express')
const { rateLimit } = require('express-rate-limit')
const mongoose = require('mongoose')
const cors = require('cors')
const swaggerUi = require('swagger-ui-express')
const logger = require('morgan')
const session = require('express-session')
const { MongoStore } = require('connect-mongo')
const passport = require('passport')
const DiscordStrategy = require('passport-discord').Strategy
const config = require('./config')
const openapi = require('./modules/openapi')
const bugsnagCaller = require('./bugsnag').bugsnagCaller
const { notifyGuildBot } = require('./modules/utilities/guild_bot')

const authCheck = require('./routes/auth/auth_check')
const authDiscord = require('./routes/auth/discord')
const authLogout = require('./routes/auth/logout')
const authUser = require('./routes/auth/auth_user')
const frontEnd = require('./routes/front_end')

const redisCache = require('./modules/utilities/rediscache')

const ebgsFactions = require('./routes/elite_bgs_api/v6/factions')
const ebgsSystems = require('./routes/elite_bgs_api/v6/systems')
const ebgsStations = require('./routes/elite_bgs_api/v6/stations')
const tickTimes = require('./routes/elite_bgs_api/v6/tick_times')

const chartGenerator = require('./routes/chart_generator')
const ingameIds = require('./routes/ingame_ids')

const bugsnagClient = require('./bugsnag').bugsnagClient

const app = express()
app.set('trust proxy', config.trustProxy)

require('./db')
let objCache = new redisCache.CacheFactory()
objCache.connect()
redisCache.setObjCache(objCache)

let bugsnagClientMiddleware = {}

if (config.bugsnag.enabled) {
  bugsnagClientMiddleware = bugsnagClient.getPlugin('express')
  app.use(bugsnagClientMiddleware.requestHandler)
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
    store: MongoStore.create({ client: mongoose.connection.getClient() }),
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
app.get('/health', async (req, res) => {
  let mongo = 'down'
  if (mongoose.connection.readyState === 1) {
    try {
      await Promise.race([
        mongoose.connection.db.admin().ping(),
        new Promise((resolve, reject) => setTimeout(() => reject(new Error('timeout')), 2000).unref()),
      ])
      mongo = 'up'
    } catch {
      mongo = 'down'
    }
  }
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
const apiVersion = (req, res, next) => {
  res.set('API-Version', openapi.version)
  next()
}
app.use('/api', apiCors, apiLimiter, apiVersion)

// The original API (v5) is not served: this fork's API is v6 (see openapi/CHANGELOG.md)
app.use('/api/ebgs/v5', (req, res) => {
  res.status(410).json({
    message: `Version 5 of the Elite BGS API is not served. Use /api/ebgs/v${openapi.major}: see /api/ebgs/v${openapi.major}/docs`,
  })
})

const v = `/api/ebgs/v${openapi.major}`
// The spec names elitebgs.app; serve it with this installation's own address instead
const servedSpec = {
  ...openapi.spec,
  info: { ...openapi.spec.info, termsOfService: `${config.publicUrl}/about/termsandconditions` },
  servers: [{ url: `${config.publicUrl}/api`, description: 'This installation' }],
}
app.get(`${v}/openapi.json`, (req, res) => {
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
if (config.bugsnag.enabled) {
  app.use(bugsnagClientMiddleware.errorHandler)
}

// development error handler
// will print stacktrace
if (app.get('env') === 'development') {
  app.use(logger('dev'))
  // eslint-disable-next-line no-unused-vars
  app.use(function (err, req, res, next) {
    res.status(err.status || 500)
    res.send({
      message: err.message,
      error: err,
    })
    console.log(err)
  })
}

// production error handler
// no stacktraces leaked to user
if (app.get('env') === 'production') {
  app.use(logger('combined'))
  // eslint-disable-next-line no-unused-vars
  app.use(function (err, req, res, next) {
    const status = err.status || err.statusCode || 500
    res.status(status)
    // Client errors say what was wrong; server errors keep their details in the log.
    if (status >= 500) console.error(err)
    res.send({
      message: status < 500 && err.expose !== false ? err.message : 'Internal Server Error',
      error: {},
    })
  })
}

passport.serializeUser(function (user, done) {
  done(null, user.id)
})
passport.deserializeUser(async (id, done) => {
  try {
    let model = require('./models/ebgs_users')
    let user = await model.findOne({ id: id })
    done(null, user)
  } catch (err) {
    bugsnagCaller(err)
    done(err)
  }
})

let onAuthentication = async (accessToken, refreshToken, profile, done) => {
  try {
    let model = require('./models/ebgs_users')
    let user = await model.findOne({ id: profile.id }).lean()
    if (user) {
      let updatedUser = {
        id: profile.id,
        username: profile.username,
        discriminator: profile.discriminator,
      }
      if (user.avatar || user.avatar === null) {
        updatedUser.avatar = profile.avatar
      }
      try {
        await model.findOneAndUpdate({ id: profile.id }, updatedUser, {
          upsert: false,
          runValidators: true,
        })
        done(null, user)
      } catch (err) {
        bugsnagCaller(err)
        done(err)
      }
    } else {
      let user = {
        id: profile.id,
        username: profile.username,
        avatar: profile.avatar,
        discriminator: profile.discriminator,
        access: 'NORMAL',
      }
      await model.findOneAndUpdate({ id: profile.id }, user, {
        upsert: true,
        runValidators: true,
      })
      if (config.guildBot.enabled) {
        await notifyGuildBot(profile.id)
      }
      done(null, user)
    }
  } catch (err) {
    bugsnagCaller(err)
    done(err)
  }
}

let onAuthenticationIdentify = (accessToken, refreshToken, profile, done) => {
  onAuthentication(accessToken, refreshToken, profile, done, 'identify')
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
    onAuthenticationIdentify,
  ),
)

module.exports = app
