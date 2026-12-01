import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { describe, expect } from 'vitest'
import { OpenUIEvents } from '../messages.js'
import { OpenUI } from '../OpenUI.js'
import { RunSteps } from '../queryManager.js'
import { propsFor, testLibrary } from './fixtures.js'

describe('reactive() props', () => {
  it('shows a reactive prop as $binding in the prompt', () => {
    expect(testLibrary.prompt()).toContain('BoundInput(name: string, value?: $binding<string>)')
  })

  it.effect('reads a $variable default and writes typed text back to it', () =>
    Effect.gen(function* () {
      const input = HtmlLocator.role('textbox', { name: 'title' })
      const s = yield* HtmlScene.make(
        OpenUI,
        propsFor('$title = "Hi"\nroot = Card("Edit", [field, echo])\nfield = BoundInput("title", $title)\necho = Greeting($title)'),
      )
      s.expect(input).toHaveValue('Hi')
        .expect(Locator.text('Hello, Hi!')).toExist()
        .type(input, 'Ada')
        .emitted(OpenUIEvents.StateChanged({ state: { $title: { value: 'Ada', componentType: 'BoundInput' } } }))
        .expect(input).toHaveValue('Ada')
        .expect(Locator.text('Hello, Ada!')).toExist()
    }))

  it.effect('falls back to the named form field when no $variable is bound', () =>
    Effect.gen(function* () {
      const input = HtmlLocator.role('textbox', { name: 'note' })
      const s = yield* HtmlScene.make(OpenUI, propsFor('root = BoundInput("note")'))
      s.type(input, 'draft')
        .emitted(OpenUIEvents.StateChanged({ state: { note: { value: 'draft', componentType: 'BoundInput' } } }))
        .expect(input).toHaveValue('draft')
    }))

  it.effect('writes the new value before running the action, so a Mutation sees it', () =>
    Effect.gen(function* () {
      const toggle = HtmlLocator.role('checkbox', { name: 'Done' })
      const source = [
        '$done = false',
        'root = BoundToggle("Done", $done, Action([@Run(save)]))',
        'save = Mutation("save_task", {done: $done})',
      ].join('\n')
      const s = yield* HtmlScene.make(OpenUI, propsFor(source))
      s.click(toggle).expectExact(RunSteps)
      expect(s.pending[0]?.command.args).toEqual({
        steps: [{ statementId: 'save', refType: 'mutation', args: { done: true } }],
      })
      s.resolve(RunSteps, undefined).expect(toggle).toBeChecked()
    }))
})
