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
import { sparkline, sparklineSummary } from './sparkline'

const BOX = { timeMin: 0, timeMax: 100, width: 100, height: 24 }

describe('sparkline', () => {
  it('draws the line across the window, highest at the top, and runs the last value to the end', () => {
    const line = sparkline(
      [
        [0, 40],
        [50, 50],
      ],
      BOX,
    )!
    // 40 is the bottom and 50 the top of the range, with 2px inside the box at each edge
    expect(line.path).toBe('M0 22 L50 2 L100 2')
    expect(line.end).toEqual({ x: 100, y: 2 })
    expect([line.first, line.last]).toEqual([40, 50])
  })

  it('doesn’t magnify small moves: the range is at least 5 points', () => {
    const line = sparkline(
      [
        [0, 20],
        [100, 20.5],
      ],
      BOX,
    )!
    const ys = line.path.split(' L').map((p) => Number(p.split(' ')[1]))
    expect(Math.abs(ys[0]! - ys[1]!)).toBeLessThan(2.5)
  })

  it('leaves a gap where the faction left the system, and doesn’t run on after it left', () => {
    const line = sparkline(
      [
        [0, 10],
        [30, null],
        [60, 12],
        [80, null],
      ],
      BOX,
    )!
    expect(line.path.match(/M/g)).toHaveLength(2)
    expect(line.path).not.toContain('L100')
    expect(line.end.x).toBe(60)
  })

  it('has nothing to draw without a value', () => {
    expect(sparkline([[0, null]], BOX)).toBeNull()
    expect(sparkline([], BOX)).toBeNull()
  })
})

describe('sparklineSummary', () => {
  it('says the direction, the start and the end', () => {
    expect(sparklineSummary({ first: 40, last: 42.19 }, 'over the last 10 days')).toBe(
      'Up from 40.0% to 42.2% over the last 10 days',
    )
    expect(sparklineSummary({ first: 14.13, last: 12 }, 'over the last 10 days')).toBe(
      'Down from 14.1% to 12.0% over the last 10 days',
    )
    expect(sparklineSummary({ first: 13.93, last: 13.93 }, 'over the last 7 days')).toBe(
      'Steady at 13.9% over the last 7 days',
    )
  })
})
