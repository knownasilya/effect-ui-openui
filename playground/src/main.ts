import { Command, Subscription, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Layer, Schema } from 'effect'
import {
  deriveState,
  mergeStatements,
  OpenUI,
  selectErrors,
  type OpenUIError,
} from 'effect-ui-openui'
import { tokenizeJson, tokenizeOpenUI, type Token } from './highlight.js'
import { playgroundLibrary } from './library.js'
import { PRESETS } from './presets.js'
import { toolProvider, toolSpecs } from './tools.js'
import * as WebMcp from './webmcp.js'

/** One line of the action log. The body is highlighted as `language`. */
const LogEntry = Schema.Struct({
  origin: Schema.Literals(['preview', 'agent']),
  label: Schema.String,
  body: Schema.String,
  language: Schema.Literals(['json', 'openui']),
})
type LogEntry = typeof LogEntry.Type

const PlaygroundMessage = UiSchema.TaggedEnum({
  SelectedPreset: { index: Schema.Number },
  EditedSource: { value: Schema.String },
  TriggeredPreviewAction: { events: Schema.Unknown },
  ChangedPreviewState: { state: Schema.Unknown },
  ChangedPreviewErrors: { errors: Schema.Array(Schema.Unknown) },
  /** An AI agent called one of the playground's WebMCP tools (see webmcp.ts). */
  CalledAgentTool: { call: Schema.Any },
})

const PlaygroundModel = Schema.Struct({
  presetIndex: Schema.Number,
  source: Schema.String,
  /**
   * Names the preview's `OpenUI` instance. A new program bumps it, so the
   * preview mounts fresh: its `$state` and form fields start over and the
   * program's declared defaults apply, instead of values left over from the
   * last preset.
   */
  program: Schema.Number,
  /** The preview's latest reported errors: parse, evaluation and query/mutation. */
  errors: Schema.Array(Schema.Unknown),
  log: Schema.Array(LogEntry),
  webMcpAvailable: Schema.Boolean,
})
type PlaygroundModel = typeof PlaygroundModel.Type

// The system prompt an agent reads (via the get_openui_lang_reference tool)
// before writing a layout. `editMode` documents the statement-merge rules
// patch_layout relies on; `tools` documents the mock Query()/Mutation() tools.
const languageReference = () =>
  playgroundLibrary.prompt({
    editMode: true,
    tools: [...toolSpecs],
    additionalRules: [
      'This library has no Form, FormControl, or TextContent component. Wrap a control in FormField(label, control) to label it, use Text or Paragraph for text, and bind inputs to $variables that Mutation() args read.',
      '$variables hold only strings, numbers, or booleans. Keep lists in tools: read them with Query() and change them with Mutation().',
      'To act on one item inside @Each, set its id first, then run the mutation and refresh the query: Action([@Set($todoId, t.id), @Run(toggleTodo), @Run(todos)]).',
    ],
    toolExamples: [PRESETS.find((preset) => preset.name === 'Todo list')!.source],
  })

/** Hands a tool result back to the waiting agent — a side effect, so it runs as a Command, not inside `update`. */
const ReplyToAgent = Command.make(
  'ReplyToAgent',
  { args: { reply: Schema.Any, result: Schema.Any } },
  ({ reply, result }) =>
    Effect.sync(() => {
      ;(reply as WebMcp.ToolCall['reply'])(result as WebMcp.ToolResult)
    }),
)

function describeErrors(errors: ReadonlyArray<unknown>) {
  return (errors as ReadonlyArray<OpenUIError>).map(({ source, code, message, statementId, component, path }) => ({
    source,
    code,
    message,
    ...(statementId ? { statementId } : {}),
    ...(component ? { component } : {}),
    ...(path ? { path } : {}),
  }))
}

/**
 * The parse and evaluation errors of `source`, for an agent waiting on a
 * layout it just wrote. The preview reports them too, through
 * `ErrorsChanged`, but only after it renders the new source.
 */
const programErrors = (source: string) =>
  selectErrors(
    deriveState(
      { library: playgroundLibrary, response: source, isStreaming: false },
      { store: { snapshot: {}, pristineKeys: {} }, querySnapshot: null },
    ),
  )

const agentEntry = (label: string, patch = ''): LogEntry => ({ origin: 'agent', label: `agent: ${label}`, body: patch, language: 'openui' })

const previewEntry = (label: string, value: unknown): LogEntry => ({
  origin: 'preview',
  label,
  body: JSON.stringify(value),
  language: 'json',
})

/** The log as plain text lines, for the get_action_log tool. */
const formatLogEntry = (entry: LogEntry) =>
  entry.body ? `${entry.label}${entry.language === 'openui' ? '\n' : ' → '}${entry.body}` : entry.label

interface AgentOutcome {
  readonly model: PlaygroundModel
  readonly result: WebMcp.ToolResult
}

/** Sets the editor source (as if typed), returning the new Model and the layout report sent back to the agent. */
function applyAgentSource(model: PlaygroundModel, source: string, entry: LogEntry, isNewProgram = false): AgentOutcome {
  const errors = describeErrors(programErrors(source))
  return {
    model: {
      ...model,
      source,
      program: isNewProgram ? model.program + 1 : model.program,
      log: [...model.log, entry],
    },
    result: WebMcp.jsonResult({ source, errors, ok: errors.length === 0 }),
  }
}

function handleAgentTool(model: PlaygroundModel, tool: WebMcp.ModelTool): AgentOutcome {
  switch (tool.name) {
    case 'get_layout':
      return { model, result: WebMcp.jsonResult({ source: model.source, errors: describeErrors(model.errors) }) }
    case 'get_action_log':
      return { model, result: WebMcp.jsonResult(model.log.map(formatLogEntry)) }
    case 'set_layout':
      return applyAgentSource(model, tool.source, agentEntry('set_layout'))
    case 'patch_layout': {
      const merged = model.source.trim() ? mergeStatements(model.source, tool.patch) : tool.patch
      return applyAgentSource(model, merged, agentEntry('patch_layout', tool.patch))
    }
    case 'load_preset': {
      const index = PRESETS.findIndex((preset) => preset.name.toLowerCase() === tool.preset.toLowerCase())
      if (index === -1) {
        return {
          model,
          result: WebMcp.jsonResult({ error: `Unknown preset "${tool.preset}"`, presets: PRESETS.map((p) => p.name) }, true),
        }
      }
      const loaded = applyAgentSource(model, PRESETS[index]!.source, agentEntry(`load_preset("${PRESETS[index]!.name}")`), true)
      return { ...loaded, model: { ...loaded.model, presetIndex: index } }
    }
  }
}

const PlaygroundDef = Html.component({
  name: 'Playground',
  model: PlaygroundModel,
  message: PlaygroundMessage,
})

/** Colored spans for highlighted text; plain runs stay bare text nodes. */
const renderTokens = PlaygroundDef.fragment((h, tokens: ReadonlyArray<Token>) =>
  tokens.map((token) => (token.kind === 'plain' ? token.text : h.span.class(`tok-${token.kind}`).children(token.text))))

// The editor is a transparent textarea stacked on a highlighted <pre> in one
// grid cell. Both use the same font, padding, and wrapping, and neither
// scrolls on its own (the .editor box does), so the colored text always sits
// exactly under the caret. The trailing newline keeps a final empty line tall.
const viewEditor = PlaygroundDef.fragment((h, source: string) =>
  h.div.class('editor').children(
    h.pre
      .class('editor-layer editor-highlight')
      .attr('aria-hidden', 'true')
      .children(renderTokens(h, tokenizeOpenUI(source)), '\n'),
    h.textarea
      .class('editor-layer editor-input')
      .attrs({ 'aria-label': 'OpenUI Lang source', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' })
      .value(source)
      .on('input', ({ value }) => PlaygroundMessage.EditedSource({ value })),
  ))

// Newest entries render first inside a column-reverse box, so they read top
// to bottom in order and the box stays scrolled to the latest one.
const viewLog = PlaygroundDef.fragment((h, log: ReadonlyArray<LogEntry>) =>
  log.length === 0
    ? h.div.class('log').children(h.span.class('log-empty').children('(no actions fired yet)'))
    : h.div.class('log').children(
        log
          .map((entry, index) =>
            h.div
              .key(String(index))
              .class('log-entry')
              .attr('data-origin', entry.origin)
              .children(
                h.span.class('log-label').children(entry.label),
                entry.body !== '' &&
                  h.code
                    .class('log-body')
                    .attr('data-language', entry.language)
                    .children(renderTokens(h, entry.language === 'json' ? tokenizeJson(entry.body) : tokenizeOpenUI(entry.body))),
              ),
          )
          .reverse(),
      ))

const componentCount = Object.keys(playgroundLibrary.components).length

const Playground = PlaygroundDef.make({
  init: () => ({
    presetIndex: 0,
    source: PRESETS[0]!.source,
    program: 0,
    errors: [],
    log: [],
    webMcpAvailable: WebMcp.isWebMcpAvailable(),
  }),
  update: {
    SelectedPreset: ($, { index }) =>
      $.evolve({
        presetIndex: index,
        source: (source) => PRESETS[index]?.source ?? source,
        program: (program) => program + 1,
        log: [],
      }),
    EditedSource: ($, { value }) => $.evolve({ source: value }),
    TriggeredPreviewAction: ($, { events }) =>
      $.evolve({ log: (log) => [...log, previewEntry('ActionTriggered', events)] }),
    ChangedPreviewState: ($, { state }) => $.evolve({ log: (log) => [...log, previewEntry('StateChanged', state)] }),
    ChangedPreviewErrors: ($, { errors }) => $.evolve({ errors }),
    CalledAgentTool: ($, { call }) => {
      const { tool, reply } = call as WebMcp.ToolCall
      const handled = handleAgentTool($.model, tool)
      return $.set(handled.model).run(ReplyToAgent.make({ reply, result: handled.result }).pipe(Command.asNoop))
    },
  },
  // Registers the WebMCP tools once for the app's lifetime; each
  // Model-dependent call arrives as a CalledAgentTool message.
  subscriptions: () => [
    Subscription.make(
      'webMcpTools',
      WebMcp.toolCalls({ languageReference, presets: PRESETS }, (call) => PlaygroundMessage.CalledAgentTool({ call })),
    ),
  ],
  view: (h, model) =>
    h.div.class('app').children(
      h.header.children(
        h.div.class('title').children(
          h.span.class('logo').children('effect-ui-openui'),
          h.span
            .class('tagline')
            .children(`Effect UI bindings for OpenUI Lang — playground · ${componentCount} Nuxt UI-style components`),
          h.span
            .class('webmcp', model.webMcpAvailable && 'on')
            .attr(
              'title',
              model.webMcpAvailable
                ? 'This page exposes WebMCP tools (navigator.modelContext): an in-browser AI agent can read the component library and build a layout here.'
                : 'WebMCP (navigator.modelContext) is not available in this browser. Use a browser with WebMCP enabled, or a WebMCP extension, to let an AI agent build layouts here.',
            )
            .children(model.webMcpAvailable ? '● WebMCP tools active' : '○ WebMCP unavailable'),
        ),
        h.nav.children(
          h.a.attrs({ href: 'https://github.com/knownasilya/foldkit-openui', target: '_blank' }).children('GitHub'),
          h.a.attrs({ href: 'https://www.npmjs.com/package/effect-ui-openui', target: '_blank' }).children('npm'),
        ),
      ),
      h.div.class('presets').children(
        PRESETS.map((preset, index) =>
          h.button
            .key(String(index))
            .class('preset', index === model.presetIndex && 'active')
            .attr('title', preset.description)
            .on('click', PlaygroundMessage.SelectedPreset({ index }))
            .children(preset.name),
        ),
      ),
      h.div.class('panes').children(
        h.div.class('pane').children(h.h1('OpenUI Lang source'), viewEditor(h, model.source)),
        h.div.class('pane').children(
          h.h1('Rendered output'),
          h.div.class('preview').children(
            // A new `key` per program remounts the preview with a fresh
            // store and a fresh QueryManager.
            OpenUI(h, {
              key: String(model.program),
              props: { library: playgroundLibrary, response: model.source, isStreaming: false, toolProvider },
              onEmit: {
                ActionTriggered: ({ events }) => PlaygroundMessage.TriggeredPreviewAction({ events }),
                StateChanged: ({ state }) => PlaygroundMessage.ChangedPreviewState({ state }),
                ErrorsChanged: ({ errors }) => PlaygroundMessage.ChangedPreviewErrors({ errors }),
              },
            }),
          ),
          h.h1('Action log'),
          viewLog(h, model.log),
        ),
      ),
    ),
})

// Firefox only starts a native drag when dragstart puts some data on the
// DataTransfer, and the view's dragstart handler can't. This adds an empty
// payload for the playground's draggable cards; the drag's meaning travels
// in the card's dragAction, not in this data.
document.addEventListener(
  'dragstart',
  (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-draggable]') : null
    if (!target || !event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'move'
    if (event.dataTransfer.types.length === 0) event.dataTransfer.setData('text/plain', '')
  },
  true,
)

const Main = BrowserHost.mount(Playground, {}, document.getElementById('app')!)

Layer.launch(Main).pipe(Effect.runFork)
