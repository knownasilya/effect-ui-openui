import { Locator } from '@effect/ui/testing'
import { HtmlScene } from '@effect/ui/html/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { describe, expect } from 'vitest'
import { OpenUI } from '../OpenUI.js'
import { selectEvaluatedRoot } from '../state.js'
import { propsFor, stateFor } from './fixtures.js'

describe('rendering', () => {
  it.effect('renders a simple component tree', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(OpenUI, propsFor('root = Greeting("World")'))
      s.expect(Locator.text('Hello, World!')).toExist()
    }))

  it.effect('renders a Card with nested children', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        OpenUI,
        propsFor(['header = Greeting("World")', 'root = Card("My Card", [header])'].join('\n')),
      )
      s.expect(Locator.text('My Card')).toExist()
        .expect(Locator.text('Hello, World!')).toExist()
        .expect(Locator.tag('section')).toExist()
    }))

  it('evaluates to no root for an empty response', () => {
    expect(selectEvaluatedRoot(stateFor('')).root).toBeNull()
  })
})
