import { describe, expect, it } from 'vitest'
import { buildMutationNodes, buildQueryNodes } from '../query.js'
import { stateWithParseResult } from './fixtures.js'

describe('buildQueryNodes', () => {
  it('evaluates the tool name, args, and declared deps from the current store', () => {
    const state = stateWithParseResult(
      {
        queryStatements: [
          {
            statementId: 'users',
            toolAST: { k: 'Str', v: 'get_users' },
            argsAST: { k: 'Obj', entries: [['page', { k: 'StateRef', n: '$page' }]] },
            defaultsAST: { k: 'Arr', els: [] },
            refreshAST: { k: 'Num', v: 30 },
            deps: ['$page'],
            complete: true,
          },
        ],
      },
      { snapshot: { $page: 2 }, pristineKeys: {} },
    )

    expect(buildQueryNodes(state)).toEqual([
      {
        statementId: 'users',
        toolName: 'get_users',
        args: { page: 2 },
        defaults: [],
        refreshInterval: 30,
        deps: { $page: 2 },
        complete: true,
      },
    ])
  })

  it('returns an empty list when there are no Query() statements', () => {
    expect(buildQueryNodes(stateWithParseResult({}))).toEqual([])
  })
})

describe('buildMutationNodes', () => {
  it('evaluates the tool name', () => {
    const state = stateWithParseResult({
      mutationStatements: [{ statementId: 'createItem', toolAST: { k: 'Str', v: 'create_item' }, argsAST: null }],
    })
    expect(buildMutationNodes(state)).toEqual([{ statementId: 'createItem', toolName: 'create_item' }])
  })
})
