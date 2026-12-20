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
import express from 'express'

import { FDevIDs } from '../fdevids.ts'
import { HttpError } from '../modules/utilities/http_error.ts'

export const router = express.Router()

router.get('/all', cors(), (_req, res) => {
  res.send(FDevIDs)
})

router.get('/:entity', cors(), (req, res, next) => {
  // Own keys only: names such as "constructor" must not reach Object.prototype
  if (!Object.hasOwn(FDevIDs, req.params.entity)) {
    next(new HttpError(404, 'Not Found'))
    return
  }
  res.send(FDevIDs[req.params.entity])
})
