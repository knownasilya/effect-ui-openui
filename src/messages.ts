import type { ActionEvent, OpenUIError, QuerySnapshot } from '@openuidev/lang-core'
import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import type { Library } from './library.js'
import type { ToolProviderInput } from './toolProvider.js'

/** Legacy `{ type, params }` action shape, still accepted by `Action()` in OpenUI Lang v0.5. */
export interface ActionConfig {
  readonly type?: string
  readonly params?: Record<string, unknown>
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

// ─── Values with no Schema of their own ───────────────────────────────────────
//
// A library holds renderer functions and a tool provider holds handlers, so
// neither encodes. They are declared, which types them and lets the runtime
// log them best effort.

const LibrarySchema = Schema.declare((value: unknown): value is Library => isObject(value) && 'components' in value, {
  identifier: 'OpenUILibrary',
})

const ToolProviderSchema = Schema.declare(
  (value: unknown): value is ToolProviderInput => isObject(value),
  { identifier: 'OpenUIToolProvider' },
)

const QuerySnapshotSchema = Schema.declare(
  (value: unknown): value is QuerySnapshot => isObject(value) && '__openui_loading' in value,
  { identifier: 'OpenUIQuerySnapshot' },
)

const ActionEventSchema = Schema.declare((value: unknown): value is ActionEvent => isObject(value) && 'type' in value, {
  identifier: 'OpenUIActionEvent',
})

const OpenUIErrorSchema = Schema.declare((value: unknown): value is OpenUIError => isObject(value) && 'message' in value, {
  identifier: 'OpenUIError',
})

// ─── Props and Model ──────────────────────────────────────────────────────────

/**
 * What the host passes to `OpenUI`. `response` and `isStreaming` are live:
 * pass the latest text on every render. `toolProvider` is read once, when the
 * instance mounts, and `initialState` only in `init`: to change either, give
 * the `OpenUI` child a new `key`.
 */
export const OpenUIProps = Schema.Struct({
  library: LibrarySchema,
  response: Schema.NullOr(Schema.String),
  isStreaming: Schema.Boolean,
  /** An MCP-like client, or a map of tool name to handler, for `Query()`/`Mutation()` calls. */
  toolProvider: Schema.optional(ToolProviderSchema),
  /** Seeds the `$state` and form-field store when the instance mounts. */
  initialState: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
})
export type OpenUIProps = typeof OpenUIProps.Type

export const StoreStateSchema = Schema.Struct({
  snapshot: Schema.Record(Schema.String, Schema.Unknown),
  pristineKeys: Schema.Record(Schema.String, Schema.Literal(true)),
})

/**
 * Only what `update` changes: the store's writes and the QueryManager's last
 * snapshot. The parse of `response` is derived from props on every read, so
 * the Model never holds a copy of it.
 */
export const OpenUIModel = Schema.Struct({
  store: StoreStateSchema,
  querySnapshot: Schema.NullOr(QuerySnapshotSchema),
})
export type OpenUIModel = typeof OpenUIModel.Type

// ─── Messages and events ──────────────────────────────────────────────────────

/**
 * Every message the `OpenUI` component sends itself. Application code never
 * constructs these: a renderer gets them from `ComponentRenderProps`'
 * `triggerAction`, `setFieldValue` and `stateField`, and binds them with
 * `.on('click', …)`, `.on('input', …)` and the like.
 */
export const OpenUIMessage = UiSchema.TaggedEnum({
  /** A component fired a structured action (a button click, a link, …). */
  TriggeredAction: {
    userMessage: Schema.String,
    formName: Schema.optional(Schema.String),
    action: Schema.optional(Schema.Unknown),
  },
  /** A form field's value changed. */
  ChangedFieldValue: {
    formName: Schema.optional(Schema.String),
    componentType: Schema.optional(Schema.String),
    name: Schema.String,
    value: Schema.Unknown,
    shouldTriggerSaveCallback: Schema.Boolean,
  },
  /** The QueryManager's query/mutation state changed (a fetch started, resolved or failed). */
  ChangedQuerySnapshot: { snapshot: QuerySnapshotSchema },
  /** The parse, evaluation and query errors of the current program changed. */
  ChangedErrors: { errors: Schema.Array(OpenUIErrorSchema) },
})
export type OpenUIMessage = typeof OpenUIMessage.Type

/**
 * What `OpenUI` tells its host. Map them in `onEmit` to continue a
 * conversation, persist form state, follow a link or show errors. Foldkit 0.x
 * called these OutMessages.
 */
export const OpenUIEvents = UiSchema.TaggedEnum({
  /** One or more structured actions fired by a component's `Action([...])` plan. */
  ActionTriggered: { events: Schema.Array(ActionEventSchema) },
  /** The form-field store changed; carries the full snapshot. */
  StateChanged: { state: Schema.Record(Schema.String, Schema.Unknown) },
  /** The structured, LLM-friendly errors of the current program changed: parse, evaluation and query/mutation. */
  ErrorsChanged: { errors: Schema.Array(OpenUIErrorSchema) },
})
export type OpenUIEvents = typeof OpenUIEvents.Type
