import { UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Layer, Schema } from 'effect'
import { OpenUI } from 'effect-ui-openui'
import { demoLibrary } from './library.js'

const INITIAL_SOURCE = [
  'header = Heading("Welcome to effect-ui-openui")',
  'intro = Paragraph("This text area holds raw OpenUI Lang. Edit it and the preview re-renders immediately — this is what a streaming LLM response would drive, one chunk at a time.")',
  'form = TextField("name", "Your name")',
  'greetBtn = Button("Say hi", {type: "continue_conversation"})',
  'items = Query("get_items", {})',
  'itemsList = ItemList(items)',
  'root = Card("Demo", [header, intro, form, greetBtn, itemsList])',
].join('\n')

// A mock tool provider standing in for a real backend/MCP server, so the
// Query() statement above has something to call.
const toolProvider = {
  async get_items(): Promise<string[]> {
    await new Promise((resolve) => setTimeout(resolve, 600))
    return ['Apple', 'Banana', 'Cherry']
  },
}

const DemoMessage = UiSchema.TaggedEnum({
  EditedSource: { value: Schema.String },
  TriggeredPreviewAction: { events: Schema.Unknown },
  ChangedPreviewState: { state: Schema.Unknown },
})

const Demo = Html.component({
  name: 'Demo',
  model: Schema.Struct({ source: Schema.String, log: Schema.Array(Schema.String) }),
  message: DemoMessage,
}).make({
  init: () => ({ source: INITIAL_SOURCE, log: [] }),
  update: {
    EditedSource: ($, { value }) => $.evolve({ source: value }),
    TriggeredPreviewAction: ($, { events }) =>
      $.evolve({ log: (log) => [...log, `ActionTriggered: ${JSON.stringify(events)}`] }),
    ChangedPreviewState: ($, { state }) =>
      $.evolve({ log: (log) => [...log, `StateChanged: ${JSON.stringify(state)}`] }),
  },
  view: (h, model) =>
    h.div.children(
      h.div.class('pane').children(
        h.h1('OpenUI Lang source'),
        h.textarea
          .attr('aria-label', 'OpenUI Lang source')
          .value(model.source)
          .on('input', ({ value }) => DemoMessage.EditedSource({ value })),
      ),
      h.div.class('pane').children(
        h.h1('Rendered preview'),
        // The preview is a child component: the host passes the response
        // in props and maps the events it reports in `onEmit`. Its
        // QueryManager and `@Run` commands run inside it.
        OpenUI(h, {
          props: { library: demoLibrary, response: model.source, isStreaming: false, toolProvider },
          onEmit: {
            ActionTriggered: ({ events }) => DemoMessage.TriggeredPreviewAction({ events }),
            StateChanged: ({ state }) => DemoMessage.ChangedPreviewState({ state }),
            ErrorsChanged: () => undefined,
          },
        }),
        h.div.class('log').children(model.log.length === 0 ? '(no actions fired yet)' : model.log.join('\n')),
      ),
    ),
})

const Main = BrowserHost.mount(Demo, {}, document.getElementById('app')!)

Layer.launch(Main).pipe(Effect.runFork)
