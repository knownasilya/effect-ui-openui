import {
  ACTION_STEPS,
  evaluate,
  isReactiveAssign,
  type ActionPlan,
  type ASTNode,
  type ElementNode,
} from '@openuidev/lang-core'
import type { Html } from '@effect/ui/html'
import type { ComponentRenderProps, RenderNode, RenderResult, StateField } from './library.js'
import { OpenUIMessage, type ActionConfig } from './messages.js'
import { selectIsQueryLoading, toEvaluationContext, type OpenUIState } from './state.js'
import * as Store from './store.js'

type H = Html.H<OpenUIMessage>

/** `@openuidev/lang-core` 0.4.x has no exported type guard for `ElementNode`; this mirrors the reference renderers' own inline check. */
function isElementNode(value: unknown): value is ElementNode {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'element'
}

/**
 * Renders any parsed/evaluated value: an `ElementNode` becomes its
 * component's output, an array is flattened recursively, primitives
 * stringify, and `null`/`undefined` render nothing.
 */
export function renderNode(value: unknown, state: OpenUIState, h: H): RenderResult {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    return value.flatMap((item) => asChildren(renderNode(item, state, h)))
  }
  if (isElementNode(value)) return renderElementNode(value, state, h)
  return null
}

function buildRenderProps<P>(node: ElementNode, props: P, state: OpenUIState, h: H): ComponentRenderProps<P> {
  const renderProps: ComponentRenderProps<P> = {
    props,
    h,
    isStreaming: state.isStreaming,
    isQueryLoading: selectIsQueryLoading(state),
    renderNode: (value) => renderNode(value, state, h),
    getFieldValue: (formName, name) => Store.getFieldValue(state.store, formName, name),
    triggerAction: (userMessage, formName, action) =>
      OpenUIMessage.TriggeredAction({ userMessage, formName, action: action as ActionConfig | ActionPlan | undefined }),
    setFieldValue: (formName, componentType, name, value, shouldTriggerSaveCallback = true) =>
      OpenUIMessage.ChangedFieldValue({ formName, componentType, name, value, shouldTriggerSaveCallback }),
    stateField: (name, bindingValue, componentType) => resolveStateField(state, name, bindingValue, componentType),
  }
  return node.statementId === undefined ? renderProps : { ...renderProps, statementId: node.statementId }
}

/** A plain JS value as a literal AST node, so it can ride in a `Set` step. */
function toLiteralAST(value: unknown): ASTNode {
  if (typeof value === 'string') return { k: 'Str', v: value }
  if (typeof value === 'number') return { k: 'Num', v: value }
  if (typeof value === 'boolean') return { k: 'Bool', v: value }
  if (Array.isArray(value)) return { k: 'Arr', els: value.map(toLiteralAST) }
  if (value !== null && typeof value === 'object') {
    return { k: 'Obj', entries: Object.entries(value).map(([key, entry]): [string, ASTNode] => [key, toLiteralAST(entry)]) }
  }
  return { k: 'Null' }
}

/**
 * One message that writes `value` to `target`, then runs `then`'s steps.
 * Without a `then` plan it is a plain `ChangedFieldValue`, which also reports
 * `StateChanged` like any other field edit.
 */
function writeThen(
  target: string,
  value: unknown,
  componentType: string | undefined,
  then: ActionConfig | ActionPlan | undefined,
): OpenUIMessage {
  const steps = then && 'steps' in then ? then.steps : undefined
  if (!steps) {
    return OpenUIMessage.ChangedFieldValue({
      formName: undefined,
      componentType,
      name: target,
      value,
      shouldTriggerSaveCallback: true,
    })
  }
  const plan: ActionPlan = { steps: [{ type: ACTION_STEPS.Set, target, valueAST: toLiteralAST(value) }, ...steps] }
  return OpenUIMessage.TriggeredAction({ userMessage: '', formName: undefined, action: plan })
}

function resolveStateField<T>(
  state: OpenUIState,
  name: string,
  bindingValue: unknown,
  componentType: string | undefined,
): StateField<T> {
  if (isReactiveAssign(bindingValue)) {
    const { target, expr } = bindingValue
    const context = toEvaluationContext(state)
    return {
      name,
      value: Store.get(state.store, target) as T | undefined,
      // `expr` is `$value` for a plain `$var` argument, or the right-hand
      // side of an inline `$var = <expr>` assignment.
      setValue: (value, then) =>
        writeThen(target, evaluate(expr, { ...context, extraScope: { $value: value } }), componentType, then),
      isReactive: true,
    }
  }
  const stored = Store.getFieldValue(state.store, undefined, name)
  return {
    name,
    value: (stored ?? bindingValue) as T | undefined,
    setValue: (value, then) => writeThen(name, value, componentType, then),
    isReactive: false,
  }
}

// `Array.isArray` cannot narrow a `ReadonlyArray<T>` union member out of the
// non-array branch (a readonly array isn't a subtype of its `any[]` guard
// type), so a custom predicate — typed as `ReadonlyArray<T>` itself — stands
// in for it here.
function isRenderResultList(value: RenderResult): value is ReadonlyArray<RenderNode | string | null> {
  return Array.isArray(value)
}

/**
 * Flattens any `renderNode`/`props.children` result into a plain children
 * array, for a container component to pass to its own element:
 *
 * ```ts
 * h.div.class('card').children(h.h2(props.title), asChildren(renderNode(props.children)))
 * ```
 */
export function asChildren(result: RenderResult): ReadonlyArray<RenderNode | string> {
  if (result === null) return []
  if (isRenderResultList(result)) {
    return result.filter((item): item is RenderNode | string => item !== null)
  }
  return [result]
}

/** Looks up an `ElementNode`'s component in the library and calls its renderer. */
export function renderElementNode(node: ElementNode, state: OpenUIState, h: H): RenderResult {
  const componentDef = state.library.components[node.typeName]
  if (!componentDef) {
    console.warn(`[effect-ui-openui] Unknown component "${node.typeName}" (statement "${node.statementId}")`)
    return null
  }
  try {
    return componentDef.component(buildRenderProps(node, node.props, state, h))
  } catch (error) {
    console.error(`[effect-ui-openui] "${node.typeName}" failed to render:`, error)
    return null
  }
}
