import {
  ACTION_STEPS,
  BuiltinActionType,
  evaluate,
  type ActionEvent,
  type ActionPlan,
} from '@openuidev/lang-core'
import { Command, Component, Subscription, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Layer, Stream } from 'effect'
import type { RenderResult } from './library.js'
import {
  OpenUIEvents,
  OpenUIMessage,
  OpenUIModel,
  OpenUIProps,
  type ActionConfig,
} from './messages.js'
import { buildMutationNodes, buildQueryNodes } from './query.js'
import { OpenUIQueryManager, querySnapshots, RunSteps, syncStatements, type RunStep } from './queryManager.js'
import { asChildren, renderNode } from './render.js'
import {
  deriveState,
  initialStore,
  selectErrors,
  selectEvaluatedRoot,
  toEvaluationContext,
  type OpenUIState,
} from './state.js'
import * as Store from './store.js'
import type { StoreState } from './store.js'

// ─── Actions ──────────────────────────────────────────────────────────────────

interface ActionOutcome {
  readonly store: StoreState
  readonly events: ReadonlyArray<ActionEvent>
  readonly steps: ReadonlyArray<RunStep>
}

/**
 * Interprets one fired action against the current program: `Set`/`Reset`
 * steps write the store, `ToAssistant`/`OpenUrl` steps become events for the
 * host, and `@Run` steps are collected, in order, for `RunSteps`.
 */
export function interpretAction(
  state: OpenUIState,
  userMessage: string,
  formName: string | undefined,
  action: ActionConfig | ActionPlan | undefined,
): ActionOutcome {
  // `formName` is optional on `ActionEvent`, so it is left off rather than set to `undefined`.
  const event = (
    type: string,
    params: Record<string, unknown>,
    humanFriendlyMessage: string,
    store: StoreState,
  ): ActionEvent => {
    const base: ActionEvent = { type, params, humanFriendlyMessage, formState: Store.getFormPayload(store, formName) }
    return formName === undefined ? base : { ...base, formName }
  }

  // Legacy `{ type?, params? }` config (OpenUI Lang v0.1 compat).
  if (action && !('steps' in action)) {
    return {
      store: state.store,
      steps: [],
      events: [
        event(action.type ?? BuiltinActionType.ContinueConversation, { ...(action.params ?? {}) }, userMessage, state.store),
      ],
    }
  }

  if (!action?.steps) {
    return {
      store: state.store,
      steps: [],
      events: [
        event(BuiltinActionType.ContinueConversation, {}, userMessage, state.store),
      ],
    }
  }

  let store = state.store
  const events: ActionEvent[] = []
  const steps: RunStep[] = []

  for (const step of action.steps) {
    switch (step.type) {
      case ACTION_STEPS.Run: {
        if (step.refType === 'mutation') {
          const mutationStatement = state.parseResult?.mutationStatements.find(
            (statement) => statement.statementId === step.statementId,
          )
          const args = mutationStatement?.argsAST
            ? (evaluate(mutationStatement.argsAST, toEvaluationContext(state, store)) as Record<string, unknown>)
            : {}
          steps.push({ statementId: step.statementId, refType: 'mutation', args })
        } else {
          steps.push({ statementId: step.statementId, refType: 'query' })
        }
        break
      }
      case ACTION_STEPS.ToAssistant:
        events.push(
          event(BuiltinActionType.ContinueConversation, step.context ? { context: step.context } : {}, step.message, store),
        )
        break
      case ACTION_STEPS.OpenUrl:
        events.push(event(BuiltinActionType.OpenUrl, { url: step.url }, '', store))
        break
      case ACTION_STEPS.Set: {
        const value = evaluate(step.valueAST, toEvaluationContext(state, store))
        store = Store.set(store, step.target, value)
        break
      }
      case ACTION_STEPS.Reset: {
        const declarations = state.parseResult?.stateDeclarations ?? {}
        for (const target of step.targets) {
          store = Store.set(store, target, declarations[target] ?? null)
        }
        break
      }
    }
  }

  return { store, events, steps }
}

// ─── View ─────────────────────────────────────────────────────────────────────

/** A cheap, stable key for a Subscription's deps: the whole JSON would make a long key. */
function fingerprint(value: unknown): string {
  const json = JSON.stringify(value) ?? ''
  let hash = 5381
  for (let index = 0; index < json.length; index++) hash = ((hash << 5) + hash + json.charCodeAt(index)) | 0
  return `${json.length}:${(hash >>> 0).toString(36)}`
}

const OpenUIDef = Html.component({
  name: 'OpenUI',
  props: OpenUIProps,
  model: OpenUIModel,
  message: OpenUIMessage,
  events: OpenUIEvents,
})

const openUIView = OpenUIDef.view((h, model) => {
  const state = deriveState(h.props, model)
  const { root } = selectEvaluatedRoot(state)
  // Renderers get `Html.H`, which can't declare child components, so what
  // they return needs no services. Its builders type that as `any`; narrow it
  // here so the component's requirements stay exact.
  const children = (root ? asChildren(renderNode(root, state, h) satisfies RenderResult) : []) as ReadonlyArray<
    View.Content<OpenUIMessage> | string
  >
  const [only] = children
  if (children.length === 1 && only !== undefined && typeof only !== 'string') return only
  return h.div.class('openui-root').children(children)
})

/**
 * The OpenUI renderer without its Layers, for a test that provides its own
 * `RunSteps` and `OpenUIQueryManager`. Apps use {@link OpenUI}.
 */
export const OpenUINoDeps = OpenUIDef.make({
  init: ($) => ({ store: initialStore($.props.initialState), querySnapshot: null }),
  update: {
    ChangedFieldValue: ($, { formName, componentType, name, value, shouldTriggerSaveCallback }) => {
      const { store: current } = deriveState($.props, $.model)
      const store = Store.setFieldValue(current, formName, componentType, name, value)
      return shouldTriggerSaveCallback
        ? $.evolve({ store }).emit(OpenUIEvents.StateChanged({ state: store.snapshot }))
        : $.evolve({ store })
    },
    TriggeredAction: ($, { userMessage, formName, action }) => {
      const outcome = interpretAction(
        deriveState($.props, $.model),
        userMessage,
        formName,
        action as ActionConfig | ActionPlan | undefined,
      )
      const evolved = $.evolve({ store: outcome.store })
      const ran = outcome.steps.length > 0
        ? evolved.run(RunSteps.make({ steps: outcome.steps }).pipe(Command.asNoop))
        : evolved
      return outcome.events.length > 0 ? ran.emit(OpenUIEvents.ActionTriggered({ events: outcome.events })) : ran
    },
    ChangedQuerySnapshot: ($, { snapshot }) => $.evolve({ querySnapshot: snapshot }),
    ChangedErrors: ($, { errors }) => $.emit(OpenUIEvents.ErrorsChanged({ errors })),
  },
  subscriptions: ({ model, props }) => {
    const state = deriveState(props, model)
    const errors = selectErrors(state)
    const hasToolProvider = props.toolProvider !== undefined
    const queryNodes = hasToolProvider ? buildQueryNodes(state) : []
    const mutationNodes = hasToolProvider ? buildMutationNodes(state) : []
    return [
      // Reports each new set of errors once: the key changes with them.
      Subscription.make('errors', fingerprint(errors), () =>
        Stream.make(OpenUIMessage.ChangedErrors({ errors }))),
      hasToolProvider && Subscription.make('querySnapshots', querySnapshots),
      // Re-evaluates the program's statements whenever their tool names, args
      // or deps change, once the response has finished streaming.
      hasToolProvider && !props.isStreaming &&
        Subscription.make('statements', fingerprint([queryNodes, mutationNodes]), () =>
          syncStatements(queryNodes, mutationNodes)),
    ]
  },
  view: openUIView,
})

/**
 * Renders a streamed OpenUI Lang response as Effect UI elements. Call it in a
 * host view like any child component:
 *
 * ```ts
 * OpenUI(h, {
 *   key: message.id,
 *   props: { library, response: message.text, isStreaming: message.isStreaming, toolProvider },
 *   onEmit: {
 *     ActionTriggered: ({ events }) => ChatMessage.TriggeredOpenUIAction({ events }),
 *   },
 * })
 * ```
 *
 * Each instance builds its own QueryManager from `toolProvider` when it
 * mounts and disposes of it when it unmounts.
 */
export const OpenUI = OpenUINoDeps.pipe(
  Component.provide((props: OpenUIProps) =>
    RunSteps.layer.pipe(Layer.provideMerge(OpenUIQueryManager.layer(props.toolProvider))),
  ),
)
