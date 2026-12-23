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

import { describe, expect, it } from 'vitest'
import { ethosesOf, likelyConflict } from './ethos'

describe('ethosesOf', () => {
  it('maps every government to its ethos', () => {
    expect(ethosesOf('anarchy')).toEqual(['criminal'])
    for (const g of ['dictatorship', 'feudal', 'patronage', 'prisoncolony']) expect(ethosesOf(g)).toEqual(['autocrat'])
    expect(ethosesOf('corporate')).toEqual(['corporate'])
    for (const g of ['communism', 'confederacy', 'cooperative', 'democracy']) expect(ethosesOf(g)).toEqual(['social'])
    expect(ethosesOf('theocracy')).toEqual(['autocrat', 'social'])
  })

  it('accepts the journal symbol and any case', () => {
    expect(ethosesOf('$government_Democracy;')).toEqual(['social'])
    expect(ethosesOf('Corporate')).toEqual(['corporate'])
  })

  it('knows nothing of other values', () => {
    expect(ethosesOf(undefined)).toEqual([])
    expect(ethosesOf('engineer')).toEqual([])
  })
})

describe('likelyConflict', () => {
  it('holds an election between factions of one ethos', () => {
    expect(likelyConflict('democracy', 'cooperative')).toEqual({ kind: 'election', reason: 'both Social' })
    expect(likelyConflict('corporate', 'corporate')).toEqual({ kind: 'election', reason: 'both Corporate' })
  })

  it('goes to war between different ethoses', () => {
    expect(likelyConflict('corporate', 'feudal')).toEqual({ kind: 'war', reason: 'Corporate against Autocrat' })
  })

  it('always goes to war with a Criminal faction, even against another', () => {
    expect(likelyConflict('anarchy', 'anarchy')).toEqual({ kind: 'war', reason: 'Criminal factions always go to war' })
    expect(likelyConflict('democracy', 'anarchy').kind).toBe('war')
  })

  it('can go either way with a Theocracy whose ethos could match', () => {
    expect(likelyConflict('theocracy', 'democracy').kind).toBe('either')
    expect(likelyConflict('theocracy', 'theocracy').kind).toBe('either')
  })

  it('is a war when a Theocracy could match neither way', () => {
    expect(likelyConflict('theocracy', 'corporate')).toEqual({
      kind: 'war',
      reason: 'Autocrat or Social against Corporate',
    })
  })

  it("doesn't guess for an unknown government", () => {
    expect(likelyConflict('democracy', undefined)).toEqual({ kind: 'unknown' })
  })
})
