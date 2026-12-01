import {
  createParser,
  evaluateElementProps,
  type ElementNode,
  type EvalContext,
  type EvaluationContext,
  type OpenUIError,
  type ParseResult,
  type QuerySnapshot,
} from '@openuidev/lang-core'
import type { Library } from './library.js'
import type { OpenUIModel, OpenUIProps } from './messages.js'
import * as Store from './store.js'
import type { StoreState } from './store.js'

// ─── Parsing ──────────────────────────────────────────────────────────────────
//
// OpenUI Lang's grammar tolerates partial input by design, so a plain one-shot
// parse of the whole response is as correct as an incremental one. The view,
// `update` and `subscriptions` all read the parse, and a chat renders many
// responses with one library, so parses are cached per library and response.

const PARSE_CACHE_SIZE = 64
const parseCache = new WeakMap<Library, Map<string, ParseResult>>()

/** Parses `response` against `library`. Pure, and cached: safe to call on every render. */
export function parse(library: Library, response: string | null): ParseResult | null {
  if (!response) return null
  let cache = parseCache.get(library)
  if (!cache) {
    cache = new Map()
    parseCache.set(library, cache)
  }
  const cached = cache.get(response)
  if (cached) return cached
  const result = createParser(library.toJSONSchema(), library.root).parse(response)
  if (cache.size >= PARSE_CACHE_SIZE) {
    const oldest = cache.keys().next()
    if (!oldest.done) cache.delete(oldest.value)
  }
  cache.set(response, result)
  return result
}

// ─── The state every reader works from ──────────────────────────────────────────

/** The current program, derived from props and the Model: what the view, `update` and `subscriptions` read. */
export interface OpenUIState {
  readonly library: Library
  readonly isStreaming: boolean
  readonly parseResult: ParseResult | null
  /** The Model's store with the program's `$state` defaults merged in. */
  readonly store: StoreState
  readonly querySnapshot: QuerySnapshot | null
}

/**
 * Merges the program's declared `$state` defaults into the Model's store. A
 * default fills a key that is absent or still pristine; a key the user (or an
 * action's `Set` step) wrote keeps its value when a later parse declares a new
 * default.
 */
export function deriveState(props: OpenUIProps, model: OpenUIModel): OpenUIState {
  const parseResult = parse(props.library, props.response)
  return {
    library: props.library,
    isStreaming: props.isStreaming,
    parseResult,
    store: Store.applyStateDeclarations(model.store, parseResult?.stateDeclarations ?? {}),
    querySnapshot: model.querySnapshot,
  }
}

/** The store `init` starts from: empty, or seeded with `initialState`. */
export function initialStore(initialState: Record<string, unknown> | undefined): StoreState {
  return initialState ? { snapshot: { ...initialState }, pristineKeys: {} } : Store.emptyStore
}

export function toEvaluationContext(state: OpenUIState, store: StoreState = state.store): EvaluationContext {
  return {
    getState: (name) => Store.get(store, name),
    resolveRef: (name) => state.querySnapshot?.[name] ?? null,
  }
}

// ─── Selectors ────────────────────────────────────────────────────────────────

/** The evaluated root element, ready to render, plus any errors raised while evaluating it. */
export interface EvaluatedRoot {
  readonly root: ElementNode | null
  readonly errors: ReadonlyArray<OpenUIError>
}

/** Evaluates the parsed root's props against the current store and query/mutation results. Pure. */
export function selectEvaluatedRoot(state: OpenUIState): EvaluatedRoot {
  const parsedRoot = state.parseResult?.root ?? null
  if (!parsedRoot) return { root: null, errors: [] }
  const errors: OpenUIError[] = []
  const evalCtx: EvalContext = {
    ctx: toEvaluationContext(state),
    library: state.library,
    store: null,
    errors,
  }
  const root = evaluateElementProps(parsedRoot, evalCtx)
  return { root, errors }
}

/** Whether any `Query()` is currently fetching. */
export function selectIsQueryLoading(state: OpenUIState): boolean {
  return (state.querySnapshot?.__openui_loading.length ?? 0) > 0
}

/** All structured, LLM-friendly errors for the current program: parse, evaluation and query/mutation. */
export function selectErrors(state: OpenUIState): ReadonlyArray<OpenUIError> {
  const parseErrors = state.parseResult?.meta.errors ?? []
  const parserErrors: OpenUIError[] = parseErrors.map((error) => {
    const parserError: OpenUIError = {
      source: 'parser',
      code: error.code,
      message: error.message,
    }
    if (error.component !== undefined) parserError.component = error.component
    if (error.path) parserError.path = error.path
    if (error.statementId !== undefined) parserError.statementId = error.statementId
    return parserError
  })
  const { errors: runtimeErrors } = selectEvaluatedRoot(state)
  const queryErrors = state.querySnapshot?.__openui_errors ?? []
  return [...parserErrors, ...runtimeErrors, ...queryErrors]
}
