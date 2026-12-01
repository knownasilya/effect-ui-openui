import { HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { describe } from 'vitest'
import { OpenUI } from '../OpenUI.js'
import { testLibrary } from './fixtures.js'

describe('Query() through a real QueryManager', () => {
  it.effect('fetches a query from the tool provider and renders its result', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OpenUI, {
        library: testLibrary,
        response: ['greeting = Query("get_name", {}, "nobody")', 'root = Greeting(greeting)'].join('\n'),
        isStreaming: false,
        toolProvider: { get_name: async () => 'Ada' },
      })
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 20)))
      yield* play.expect(Locator.text('Hello, Ada!')).toExist()
    }).pipe(Effect.provide(TestHost.layer())))
})
