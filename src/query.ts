import { evaluate, type MutationNode, type QueryNode } from '@openuidev/lang-core'
import { toEvaluationContext, type OpenUIState } from './state.js'
import * as Store from './store.js'

/** Evaluates every `Query()` statement's tool name, args, defaults and deps against the current store. Pure. */
export function buildQueryNodes(state: OpenUIState): ReadonlyArray<QueryNode> {
  const statements = state.parseResult?.queryStatements ?? []
  if (statements.length === 0) return []
  const ctx = toEvaluationContext(state)
  return statements.map((statement) => {
    const deps: Record<string, unknown> = {}
    if (statement.deps) {
      for (const refName of statement.deps) deps[refName] = Store.get(state.store, refName)
    }
    const node: QueryNode = {
      statementId: statement.statementId,
      toolName: statement.toolAST ? (evaluate(statement.toolAST, ctx) as string) : '',
      args: statement.argsAST ? evaluate(statement.argsAST, ctx) : null,
      defaults: statement.defaultsAST ? evaluate(statement.defaultsAST, ctx) : null,
      deps: Object.keys(deps).length > 0 ? deps : undefined,
      complete: statement.complete,
    }
    if (statement.refreshAST) node.refreshInterval = evaluate(statement.refreshAST, ctx) as number
    return node
  })
}

/** Evaluates every `Mutation()` statement's tool name against the current store. Pure. */
export function buildMutationNodes(state: OpenUIState): ReadonlyArray<MutationNode> {
  const statements = state.parseResult?.mutationStatements ?? []
  if (statements.length === 0) return []
  const ctx = toEvaluationContext(state)
  return statements.map((statement) => ({
    statementId: statement.statementId,
    toolName: statement.toolAST ? (evaluate(statement.toolAST, ctx) as string) : '',
  }))
}
