import { createQueryManager, type MutationNode, type QueryManager, type QueryNode } from '@openuidev/lang-core'
import { Command } from '@effect/ui'
import { Context, Effect, Layer, Queue, Schema, Stream } from 'effect'
import { OpenUIMessage } from './messages.js'
import { normalizeToolProvider, type ToolProviderInput } from './toolProvider.js'

/**
 * The `QueryManager` an `OpenUI` instance runs its `Query()` and `Mutation()`
 * statements through, or `null` when the host passed no `toolProvider`. Each
 * instance builds its own when it mounts and disposes of it when it unmounts.
 */
export class OpenUIQueryManager extends Context.Service<
  OpenUIQueryManager,
  { readonly queryManager: QueryManager | null }
>()('effect-ui-openui/OpenUIQueryManager') {
  static readonly layer = (toolProvider: ToolProviderInput | undefined): Layer.Layer<OpenUIQueryManager> =>
    toolProvider === undefined
      ? Layer.succeed(OpenUIQueryManager, { queryManager: null })
      : Layer.effect(
          OpenUIQueryManager,
          Effect.acquireRelease(
            Effect.sync(() => {
              const queryManager = createQueryManager(normalizeToolProvider(toolProvider))
              queryManager.activate()
              return { queryManager }
            }),
            ({ queryManager }) => Effect.sync(() => queryManager.dispose()),
          ),
        )
}

/** One `@Run` step within an `Action([...])` plan, in source order. */
export const RunStep = Schema.Struct({
  statementId: Schema.String,
  refType: Schema.Literals(['mutation', 'query']),
  args: Schema.optional(Schema.Unknown),
})
export type RunStep = typeof RunStep.Type

/**
 * Runs every `@Run` step of a single `Action([...])` plan **in order**, each
 * one waited on before the next starts — a mutation's write must land before
 * a later `@Run` on a query re-fetches it, or the refetch races the write and
 * reads stale data. Per OpenUI Lang's own semantics, a failed mutation halts
 * the remaining steps. Its results surface through the QueryManager's
 * snapshot, so the Command itself reports nothing.
 */
export class RunSteps extends Command.Service<RunSteps>()('effect-ui-openui/RunSteps', {
  args: { steps: Schema.Array(RunStep) },
  success: Schema.Void,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { queryManager } = yield* OpenUIQueryManager
      return ({ steps }) =>
        Effect.gen(function* () {
          if (!queryManager) return
          for (const step of steps) {
            if (step.refType === 'mutation') {
              const succeeded = yield* Effect.promise(() =>
                queryManager
                  .fireMutation(step.statementId, (step.args ?? {}) as Record<string, unknown>)
                  .catch(() => false),
              )
              if (!succeeded) return
            } else {
              queryManager.invalidate([step.statementId])
            }
          }
        })
    }),
  )
}

/** Bridges the QueryManager's `subscribe` callback — fired on every fetch start, resolve and error — into a message carrying the fresh snapshot. */
export const querySnapshots: Stream.Stream<OpenUIMessage, never, OpenUIQueryManager> = Stream.unwrap(
  Effect.gen(function* () {
    const { queryManager } = yield* OpenUIQueryManager
    return queryManager === null
      ? Stream.empty
      : Stream.callback<OpenUIMessage>((queue) =>
          Effect.acquireRelease(
            Effect.sync(() =>
              queryManager.subscribe(() => {
                Queue.offerUnsafe(queue, OpenUIMessage.ChangedQuerySnapshot({ snapshot: queryManager.getSnapshot() }))
              }),
            ),
            (unsubscribe) => Effect.sync(unsubscribe),
          ).pipe(Effect.flatMap(() => Effect.never)),
        )
  }),
)

/** Hands the program's current `Query()`/`Mutation()` statements to the QueryManager. Emits nothing. */
export const syncStatements = (
  queryNodes: ReadonlyArray<QueryNode>,
  mutationNodes: ReadonlyArray<MutationNode>,
): Stream.Stream<never, never, OpenUIQueryManager> =>
  Stream.fromEffect(
    Effect.gen(function* () {
      const { queryManager } = yield* OpenUIQueryManager
      queryManager?.evaluateQueries([...queryNodes])
      queryManager?.registerMutations([...mutationNodes])
    }),
  ).pipe(Stream.drain)
