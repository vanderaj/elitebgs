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

import express from 'express'

export const router = express.Router()

// POST, so another site can't log a user out with a link or an image (csrfProtection refuses a
// cross-site POST). Answers true; the website then reloads what depends on the user.
router.post('/', (req, res, next) => {
  // Passport 0.6+ logs out asynchronously and regenerates the session
  req.logout((err) => {
    if (err) {
      next(err)
      return
    }
    res.send(true)
  })
})
