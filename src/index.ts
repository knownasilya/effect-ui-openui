// ─── The renderer component ───────────────────────────────────────────────────

export { interpretAction, OpenUI, OpenUINoDeps } from './OpenUI.js'
export { OpenUIEvents, OpenUIMessage, OpenUIModel, OpenUIProps } from './messages.js'
export type { ActionConfig } from './messages.js'

// ─── Component definition ────────────────────────────────────────────────────

export { tagSchemaId } from '@openuidev/lang-core'
export { createLibrary, defineComponent, reactive } from './library.js'
export type {
  ComponentGroup,
  ComponentRenderer,
  ComponentRenderProps,
  DefinedComponent,
  Library,
  LibraryDefinition,
  PromptOptions,
  RenderNode,
  RenderResult,
  StateField,
  SubComponentOf,
} from './library.js'

// ─── Derived state and selectors ───────────────────────────────────────────────

export { deriveState, parse, selectErrors, selectEvaluatedRoot, selectIsQueryLoading } from './state.js'
export type { EvaluatedRoot, OpenUIState } from './state.js'

// ─── Tool provider (Query()/Mutation() support) ────────────────────────────────

export { normalizeToolProvider } from './toolProvider.js'
export type { ToolProviderInput } from './toolProvider.js'
export { OpenUIQueryManager, RunStep, RunSteps } from './queryManager.js'
export { buildMutationNodes, buildQueryNodes } from './query.js'

// ─── Rendering (for advanced/manual use) ───────────────────────────────────────

export { asChildren, renderElementNode, renderNode } from './render.js'

// ─── Re-exports from lang-core (parser, evaluation, types) ────────────────────

export { BuiltinActionType, createLibrary as createCoreLibrary, createParser, evaluate, evaluateElementProps, mergeStatements } from '@openuidev/lang-core'
export type {
  ActionEvent,
  ActionPlan,
  ElementNode,
  EvaluationContext,
  LibraryJSONSchema,
  McpClientLike,
  MutationNode,
  MutationResult,
  OpenUIError,
  ParseResult,
  QueryNode,
  QuerySnapshot,
  ToolProvider,
  ValidationError,
} from '@openuidev/lang-core'
