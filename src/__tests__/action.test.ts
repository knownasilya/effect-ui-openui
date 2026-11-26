import type { ActionPlan, ASTNode } from '@openuidev/lang-core'
import { describe, expect, it } from 'vitest'
import { interpretAction } from '../OpenUI.js'
import { stateFor, stateWithParseResult } from './fixtures.js'

describe('interpretAction', () => {
  it('interprets an ActionPlan: Set then ToAssistant and OpenUrl, as events in order', () => {
    const plan: ActionPlan = {
      steps: [
        { type: 'set', target: '$count', valueAST: { k: 'Num', v: 1 } },
        { type: 'continue_conversation', message: 'Incremented' },
        { type: 'open_url', url: 'https://example.com' },
      ],
    }
    const outcome = interpretAction(stateFor('root = Greeting("World")'), 'Go', undefined, plan)
    expect(outcome.store.snapshot.$count).toBe(1)
    // formState reflects the store as of each step — the Set step already ran
    // by the time ToAssistant/OpenUrl capture it, same as the reference renderers.
    expect(outcome.events).toEqual([
      { type: 'continue_conversation', params: {}, humanFriendlyMessage: 'Incremented', formState: { $count: 1 } },
      { type: 'open_url', params: { url: 'https://example.com' }, humanFriendlyMessage: '', formState: { $count: 1 } },
    ])
    expect(outcome.steps).toEqual([])
  })

  it('resets targets to their declared $state defaults', () => {
    const declared = stateFor('$count = 0\nroot = Greeting("World")')
    const bumped = interpretAction(declared, 'bump', undefined, {
      steps: [{ type: 'set', target: '$count', valueAST: { k: 'Num', v: 5 } }],
    })
    expect(bumped.store.snapshot.$count).toBe(5)

    const reset = interpretAction({ ...declared, store: bumped.store }, 'reset', undefined, {
      steps: [{ type: 'reset', targets: ['$count'] }],
    })
    expect(reset.store.snapshot.$count).toBe(0)
  })

  it('collects a mutation step with args evaluated from its Mutation() statement', () => {
    const state = stateWithParseResult(
      {
        mutationStatements: [
          {
            statementId: 'createItem',
            toolAST: { k: 'Str', v: 'create_item' },
            argsAST: { k: 'Obj', entries: [['name', { k: 'StateRef', n: '$name' }]] as [string, ASTNode][] },
          },
        ],
      },
      { snapshot: { $name: 'Widget' }, pristineKeys: {} },
    )
    const outcome = interpretAction(state, 'Create', undefined, {
      steps: [{ type: 'run', statementId: 'createItem', refType: 'mutation' }],
    })
    expect(outcome.steps).toEqual([{ statementId: 'createItem', refType: 'mutation', args: { name: 'Widget' } }])
    expect(outcome.events).toEqual([])
  })

  it('keeps a mutation and a later query refetch in source order, for one sequenced RunSteps', () => {
    const state = stateWithParseResult({
      mutationStatements: [{ statementId: 'createItem', toolAST: { k: 'Str', v: 'create_item' }, argsAST: null }],
    })
    const outcome = interpretAction(state, 'Create', undefined, {
      steps: [
        { type: 'run', statementId: 'createItem', refType: 'mutation' },
        { type: 'run', statementId: 'items', refType: 'query' },
      ],
    })
    expect(outcome.steps).toEqual([
      { statementId: 'createItem', refType: 'mutation', args: {} },
      { statementId: 'items', refType: 'query' },
    ])
  })

  it('reports a ContinueConversation event when there is no action at all', () => {
    const outcome = interpretAction(stateFor('root = Greeting("World")'), 'Hi', 'contact', undefined)
    expect(outcome.events).toEqual([
      { type: 'continue_conversation', params: {}, humanFriendlyMessage: 'Hi', formState: {}, formName: 'contact' },
    ])
  })
})
