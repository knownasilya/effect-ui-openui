import { Story } from '@effect/ui/testing'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { describe, expect } from 'vitest'
import { OpenUIEvents, OpenUIMessage } from '../messages.js'
import { OpenUI } from '../OpenUI.js'
import { RunSteps } from '../queryManager.js'
import { propsFor } from './fixtures.js'

describe('update', () => {
  it.effect('fires a legacy-config action with the clicked button label', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(OpenUI, propsFor('root = Button("Say hi", {type: "continue_conversation"})'))
      s.click(HtmlLocator.role('button', { name: 'Say hi' })).emitted(
        OpenUIEvents.ActionTriggered({
          events: [{ type: 'continue_conversation', params: {}, humanFriendlyMessage: 'Say hi', formState: {} }],
        }),
      )
    }))

  it.effect('writes and reads back a form field, and reports StateChanged', () =>
    Effect.gen(function* () {
      const input = HtmlLocator.role('textbox', { name: 'email' })
      const s = yield* HtmlScene.make(OpenUI, propsFor('root = TextInput("email")'))
      s.type(input, 'a@example.com')
        .emitted(OpenUIEvents.StateChanged({ state: { email: { value: 'a@example.com', componentType: 'TextInput' } } }))
        .expect(input).toHaveValue('a@example.com')
    }))

  it.effect('does not emit StateChanged when shouldTriggerSaveCallback is false', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(OpenUI, propsFor('root = TextInput("email")'))
      s.send(OpenUIMessage.ChangedFieldValue({ name: 'email', value: 'typing...', shouldTriggerSaveCallback: false }))
      expect(s.model.store.snapshot.email).toEqual({ value: 'typing...' })
    }))

  it.effect('runs a TriggeredAction with @Run steps as one RunSteps command', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(OpenUI, propsFor('root = Greeting("World")'))
      s.send(
        OpenUIMessage.TriggeredAction({
          userMessage: 'Refresh',
          action: { steps: [{ type: 'run', statementId: 'users', refType: 'query' }] },
        }),
      ).expectExact(RunSteps)
      expect(s.pending[0]?.command.args).toEqual({ steps: [{ statementId: 'users', refType: 'query' }] })
      s.resolve(RunSteps, undefined)
    }))

  it.effect('stores the query snapshot on ChangedQuerySnapshot', () =>
    Effect.gen(function* () {
      const snapshot = { __openui_loading: [], __openui_refetching: [], __openui_errors: [], users: [1, 2, 3] }
      const s = yield* Story.make(OpenUI, propsFor('root = Greeting("World")'))
      s.send(OpenUIMessage.ChangedQuerySnapshot({ snapshot }))
      expect(s.model.querySnapshot).toEqual(snapshot)
    }))

  it.effect('reports the program errors to the host', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(OpenUI, propsFor('root = Greeting("World")'))
      s.send(OpenUIMessage.ChangedErrors({ errors: [] })).emitted(OpenUIEvents.ErrorsChanged({ errors: [] }))
    }))
})
