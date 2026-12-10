# effect-ui-openui

[Effect UI](https://ui.effect.website) bindings for [OpenUI Lang](https://openui.com/docs/openui-lang): define components, generate a system prompt, and render streamed, model-generated UI as an Effect UI component.

[![A 3D bar chart and floating shapes in the playground, each object its own OpenUI component. Click to watch the 2-minute demo.](./docs/demo-poster.jpg)](./docs/demo.mp4)

**[Watch the 2-minute demo](./docs/demo.mp4)**: a response streaming in statement by statement, two-way `$variables`, `Query()` and `Mutation()`, drag and drop, and Three.js scenes, including a 3D world where every object is a component.

Effect UI (`effect/ui`, part of `effect` since 4.2) continues the work of [Foldkit](https://foldkit.dev) 0.x, which this package targeted until now, as `foldkit-openui`. It is the Effect UI counterpart to [`@openuidev/vue-lang`](https://www.npmjs.com/package/@openuidev/vue-lang) and [`@openuidev/react-lang`](https://www.npmjs.com/package/@openuidev/react-lang). OpenUI Lang's parser and runtime do the real work, and this package is the framework binding. See [Architecture](#architecture) for what differs and why, and [Migrating from Foldkit 0.x](#migrating-from-foldkit-0x) if you used an earlier version.

## Install

Effect UI ships inside `effect` from 4.2, as `effect/ui`, `effect/ui/html` and `effect/ui/testing`, so there is no separate package to install:

```bash
npm install effect-ui-openui @openuidev/lang-core effect zod
```

**Peer dependencies:** `effect >=4.2.0`, `zod ^3.25.0 || ^4.0.0`. Built against `@openuidev/lang-core ^0.4.1` (OpenUI Lang 0.5), the same line `@openuidev/vue-lang` targets.

Effect UI requires `strict` and `exactOptionalPropertyTypes` in your `tsconfig.json`.

## Quick start

### 1. Define components

A component renderer is a plain function: `props` in, Effect UI elements out. It gets `h`, the element builder of the `OpenUI` component's view, plus a small context for actions and form fields.

```ts
import { z } from 'zod'
import { defineComponent } from 'effect-ui-openui'

const Greeting = defineComponent({
  name: 'Greeting',
  description: 'Displays a greeting message',
  props: z.object({ name: z.string() }),
  component: ({ props, h }) => h.div.class('greeting').children(`Hello, ${props.name}!`),
})

const Button = defineComponent({
  name: 'Button',
  description: 'A clickable button that fires an action',
  props: z.object({ label: z.string(), action: z.unknown().optional() }),
  component: ({ props, h, triggerAction }) =>
    h.button.on('click', triggerAction(props.label, undefined, props.action)).children(props.label),
})
```

### 2. Create a library and generate a prompt

```ts
import { createLibrary } from 'effect-ui-openui'

const library = createLibrary({ components: [Greeting, Button] })

const systemPrompt = library.prompt({
  preamble: 'You are a helpful assistant.',
  examples: ['root = Greeting("Alice")'],
})
```

### 3. Render it as a child component

`OpenUI` is an ordinary Effect UI component. Call it in your view with `h`, pass the response text in props, and map the events it reports in `onEmit`. Its Model, its `update` and its Commands are its own, so your component stores and forwards nothing for it.

```ts
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Schema } from 'effect'
import { OpenUI } from 'effect-ui-openui'

const AssistantMessageMessage = UiSchema.TaggedEnum({
  TriggeredOpenUIAction: { events: Schema.Unknown },
})

export const AssistantMessage = Html.component({
  name: 'AssistantMessage',
  props: Schema.Struct({ text: Schema.String, isStreaming: Schema.Boolean }),
  model: Schema.Null,
  message: AssistantMessageMessage,
}).make({
  init: () => null,
  update: {
    // Continue the conversation, open a URL, … (see "Actions and forms").
    TriggeredOpenUIAction: ($) => $.model,
  },
  view: (h) =>
    OpenUI(h, {
      props: { library, response: h.props.text, isStreaming: h.props.isStreaming },
      onEmit: {
        ActionTriggered: ({ events }) => AssistantMessageMessage.TriggeredOpenUIAction({ events }),
        StateChanged: () => undefined,
        ErrorsChanged: () => undefined,
      },
    }),
})
```

`response` and `isStreaming` are live props: pass the latest text on every render while it streams. OpenUI re-parses it and keeps its `$state` and form fields. Render one `OpenUI` per message, each with its own `key`.

## Actions and forms

`ComponentRenderProps` gives every component renderer:

| Field | Type | |
| :--- | :--- | :--- |
| `props` | `P` | The component's evaluated props |
| `h` | `Html.H<OpenUIMessage>` | The `OpenUI` view's element builder: its handlers send `OpenUI`'s own messages |
| `renderNode` | `(value: unknown) => RenderResult` | Renders a child prop value (an `ElementNode`, an array of them, or a primitive) |
| `statementId` | `string \| undefined` | The source statement name, e.g. `"header"` |
| `isStreaming` | `boolean` | Disable inputs while the model is still streaming |
| `isQueryLoading` | `boolean` | Whether any `Query()` is currently fetching |
| `getFieldValue` | `(formName, name) => unknown` | Read a form field's current value |
| `triggerAction` | `(userMessage, formName?, action?) => OpenUIMessage` | Build a message for `.on('click', …)` and the like |
| `setFieldValue` | `(formName, componentType, name, value, shouldSave?) => OpenUIMessage` | Build a message for `.on('input', ({ value }) => …)` and the like |
| `stateField` | `(name, bindingValue, componentType?) => StateField` | Resolve a `reactive()` prop to its value and a writer (see [Two-way bindings](#two-way-bindings)) |

`triggerAction` and `setFieldValue` **build** messages. They don't dispatch anything themselves, so bind the result to an event: `h.button.on('click', triggerAction(...))`. When `OpenUI`'s `update` handles the message, it may emit an event to your component:

- `ActionTriggered({ events })`: one or more `ActionEvent`s, from a legacy `{ type, params }` config or from every `ToAssistant`/`OpenUrl` step of an `ActionPlan`, in order. Continue the conversation, open a URL, and so on.
- `StateChanged({ state })`: the form-field store changed and `shouldTriggerSaveCallback` was `true`. Persist it alongside the message if you want it restored on reload, and pass it back as the `initialState` prop.
- `ErrorsChanged({ errors })`: the structured, LLM-friendly `OpenUIError`s of the current program changed (parse, evaluation and query/mutation errors). Feed them back to the model to repair its output.

For a container component, flatten a `renderNode` result with the exported `asChildren` helper:

```ts
const Card = defineComponent({
  name: 'Card',
  props: z.object({ title: z.string(), children: z.array(z.unknown()) }),
  description: 'A titled container',
  component: ({ props, h, renderNode }) =>
    h.div.class('card').children(h.h2(props.title), asChildren(renderNode(props.children))),
})
```

### Two-way bindings

Wrap a prop's schema in `reactive()` to make it bindable. The prompt shows it as `$binding<type>`, and the model can pass a `$variable` to it: `Input("title", $title)`. Wrap the outermost schema, after `.optional()` or `.default()`.

In the renderer, `stateField` turns the prop into a value and a writer. With a `$variable` bound, it reads and writes that variable. Otherwise it falls back to the form field called `name`, then to the literal prop:

```ts
const Input = defineComponent({
  name: 'Input',
  description: 'A text input',
  props: z.object({ name: z.string(), value: reactive(z.string().optional()) }),
  component: ({ props, h, stateField }) => {
    const field = stateField<string>(props.name, props.value, 'Input')
    return h.input.value(field.value ?? '').on('input', ({ value }) => field.setValue(value))
  },
})
```

Anything that reads `$title` sees the new value on the next render: a `Text($title)`, a ternary, or a `Mutation("add_todo", {title: $title})`. `field.setValue(value, action)` also takes an `ActionPlan`. It writes the value first and then runs the plan, in one message, so a `Mutation()` in that plan gets the new value in its args. A checkbox that saves on click uses this.

### Versioning components

Saved model output names its components, so it can outlive the version of a component it was written for. Keep old versions available to render it, and teach the model only the current ones.

**Derive the new version from the old one.** `.extend()` keeps the old props, in order, and their `reactive()` markers. Add new props at the end: arguments are positional, so a new prop in the middle shifts every argument after it. The new renderer can call the old one, because a renderer is a plain function:

```ts
const InputV2 = defineComponent({
  name: 'InputV2',
  description: 'A text input with a leading icon',
  props: Input.props.extend({ icon: z.string().optional() }),
  component: (args) =>
    args.h.div([args.h.Class('input-with-icon')], [
      args.props.icon ? args.h.span([args.h.Class('icon')], [args.props.icon]) : args.h.empty,
      ...asChildren(Input.component(args)),
    ]),
})
```

Give every component its own schema object. `defineComponent` tags the props schema with the component's name, so two components that share one object (`props: Input.props`) leave only the last name tagged, and the parser no longer knows the first. `.extend()`, `.pick()`, and `.omit()` all return a new object.

**Change a component in place when old sources still fit.** If the new version only adds optional props at the end, keep the old name and replace the component:

```ts
const library = createLibrary({
  root: v1.root,
  componentGroups: v1.componentGroups,
  components: Object.values({ ...v1.components, Input: InputWithIcon }),
})
```

`createLibrary` keeps the last component with a given name, takes only a list, and does not copy `root`, `componentGroups`, or `id` from another library, so pass them again.

**Keep both versions when the change breaks old sources.** Use two libraries: one that renders every version, and one that writes the prompt with only the current version. The prompt and the renderer do not have to share a library:

```ts
const current = [Card, Button, InputV2]

// Parses and renders output that uses Input or InputV2.
const renderLibrary = createLibrary({ id: 'render', root: 'Card', components: [...current, Input] })

// The model only learns InputV2.
const promptLibrary = createLibrary({ id: 'v2', root: 'Card', components: current })

const openUI = OpenUI.init({ library: renderLibrary })
const systemPrompt = promptLibrary.prompt()
```

A component that only the render library has is never suggested to the model, but old output that uses it still parses and renders. Remove it from the render library only when no saved output names it.

A component that another one uses through `.ref` (for example a `SelectItem` inside a `Select`) is part of that component's schema. If you make a new version of the child, make a new version of the parent too, so that the prompt describes the new child.

## Query() and Mutation()

Pass a tool provider in the `toolProvider` prop: an MCP-like client, or a plain map of tool name to handler. `Query()` and `Mutation()` statements in the model's output call it:

```ts
OpenUI(h, {
  key: message.id,
  props: {
    library,
    response: message.text,
    isStreaming: message.isStreaming,
    toolProvider: {
      get_users: (args) => fetch('/api/users?' + new URLSearchParams(args)).then((r) => r.json()),
      create_ticket: (args) => fetch('/api/tickets', { method: 'POST', body: JSON.stringify(args) }).then((r) => r.json()),
    },
  },
  onEmit: { /* … */ },
})
```

There is nothing else to wire up. Each `OpenUI` instance builds its own `QueryManager` from `toolProvider` when it mounts, through a per-instance Layer (`Component.provide`), and disposes of it when it unmounts. A Subscription brings the QueryManager's state into the instance's Model, and the `@Run` steps of an action run as a `RunSteps` Command inside the instance.

A few things worth knowing:

- `toolProvider` is read once, when the instance mounts. To swap it, give the `OpenUI` child a new `key`, which mounts a fresh instance. `initialState` is a seed in the same way.
- A component bound to a `Query()` result (through a reference, e.g. `items = Query(...)` then `List(items)`) sees `null` until the first fetch resolves, not `undefined`, so a Zod `.default()` on that prop won't apply. Handle `null` explicitly in the component (`props.items ?? []`).
- `isQueryLoading` on `ComponentRenderProps` tells you whether any query is currently fetching, for a loading indicator.
- Queries are evaluated once the response has finished streaming (`isStreaming: false`), so a half-written `Query()` doesn't fire.
- The `@Run` action step works on both kinds of ref. On a query it forces a refetch (`invalidate`). On a mutation it evaluates that `Mutation()` statement's own declared args and fires it. Multiple `@Run` steps in one `Action([...])` run **in order, each waited on before the next starts**, as one `RunSteps` Command. So `Action([@Run(createResult), @Run(data)])` is safe: the mutation's write completes before the query refetches. A mutation that fails stops the steps after it.
- A mutation's result doesn't resolve through `resolveRef` into a component prop; only `Query()` results do. Observe a mutation's effect through what it changes on the server and the queries you refetch alongside it.
- The form-validation composable layer `vue-lang` ships (`createFormValidation`, `builtInValidators`, …) is out of scope.

## Testing

`OpenUI` is a component, so Effect UI's test kinds work on it directly, with [`@effect/vitest`](https://www.npmjs.com/package/@effect/vitest):

```ts
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { OpenUI, OpenUIEvents } from 'effect-ui-openui'

it.effect('reports the clicked button', () =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(OpenUI, {
      library,
      response: 'root = Button("Say hi", {type: "continue_conversation"})',
      isStreaming: false,
    })
    s.click(HtmlLocator.role('button', { name: 'Say hi' })).emitted(
      OpenUIEvents.ActionTriggered({
        events: [{ type: 'continue_conversation', params: {}, humanFriendlyMessage: 'Say hi', formState: {} }],
      }),
    )
  }))
```

A `Story` sends `OpenUIMessage`s straight to `update` and checks the Model. A `Scene` resolves `RunSteps` by hand with `s.resolve(RunSteps, undefined)`. An `HtmlPlay` test runs the real QueryManager against the `toolProvider` you pass. [`src/__tests__`](./src/__tests__) has one of each.

## Example

[`example/`](./example) is a small Vite + Effect UI app. A text area holds raw OpenUI Lang, standing in for a streaming LLM response, and the right pane re-renders live as you edit it, with fired actions and form-state changes logged below. A mock `toolProvider` resolves the `Query("get_items", {})` statement in the default source to a fake list.

```bash
cd example
npm install
npm run dev
```

## Playground

[`playground/`](./playground) is the deployed demo: a syntax-highlighted editor, the rendered output, and a highlighted action log. Its 44 components follow [Nuxt UI](https://ui.nuxt.com)'s names and its `color`/`variant`/`size` props: Button, Badge, Alert, Avatar, User, Card, Tabs, Table, Accordion, Stepper, Timeline, Progress, Input, Select, Checkbox, Switch, RadioGroup, Slider, and more. The presets show them working: a gallery, a settings form, a todo list, a kanban board with drag and drop, a dashboard, a Three.js scene driven by ordinary form controls, and a 3D world where every object (`Box3D`, `Sphere3D`, `Label3D`, …) is its own component, placed at `[x, y, z]` inside a `World3D` (`Scene3D`, in [`playground/src/components/scene3d.ts`](./playground/src/components/scene3d.ts), an Effect UI mount that lazy-loads Three.js). The todo list and the board read and write a mock backend through `Query()` and `Mutation()` ([`playground/src/tools.ts`](./playground/src/tools.ts)).

The playground also exposes [WebMCP](https://github.com/webmachinelearning/webmcp) tools on `navigator.modelContext`, so an AI agent running in the browser can build a layout itself. The header badge shows whether WebMCP is available. You need a browser with WebMCP enabled, or a WebMCP extension or polyfill.

| Tool | What it does |
| --- | --- |
| `get_openui_lang_reference` | The OpenUI Lang system prompt for the playground's components, including the edit-mode rules, the mock tools (items, todos, kanban cards), and the todo list as a worked example |
| `get_layout` | Current source plus parser, runtime and query errors |
| `set_layout` | Replace the whole program; returns errors |
| `patch_layout` | Merge new or changed statements by name (`mergeStatements`), garbage-collecting unreachable ones; returns the merged source and errors |
| `list_presets` / `load_preset` | Built-in example layouts |
| `get_action_log` | Actions and state changes fired from the preview |

Every call goes through the playground component's `update` as a message, so agent edits and keyboard edits share one Model.

```bash
cd playground
npm install
npm run dev
```

It is live at <https://effect-ui-openui-playground.knownasilya.workers.dev>. Each push to `main` that passes CI deploys it ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)). The workflow needs the `CLOUDFLARE_API_TOKEN` secret and the `CLOUDFLARE_ACCOUNT_ID` variable in the repo settings. To deploy by hand, run `npm run deploy` in `playground/`.

## Architecture

OpenUI Lang's parser, evaluator and language semantics live entirely in `@openuidev/lang-core`, which is framework-agnostic. This package only does the Effect UI binding, the same split `vue-lang` and `react-lang` use. It differs from the reference renderers in three deliberate ways:

- **No parser instance, and no parse in the Model.** The reference renderers keep a `StreamParser` and feed it each chunk. Here the response is a prop, and the plain `createParser(...).parse(text)` runs on the whole text, cached per library and response. OpenUI Lang's grammar tolerates partial input by design (`meta.incomplete`), and the spec requires streaming and one-shot parsing to agree at every point, so this trades an incremental parse for a full one without changing behaviour. The Model holds only what `update` changes.
- **No `@openuidev/lang-core` `Store` instance.** That Store bridges imperative `subscribe`/`notify` state into a host framework's reactivity. An Effect UI Model already is the reactive state, so the binding reimplements the same `$state` and form-field semantics as plain, immutable data (see [`src/store.ts`](./src/store.ts)). The program's declared `$state` defaults are merged in on every read, so a new default reaches a variable the user hasn't written yet.
- **The QueryManager is a per-instance service.** It is built from `toolProvider` by a Layer the component provides itself, so `RunSteps` and the Subscriptions that sync statements and snapshots all use the same instance, and nothing needs lifting into the host.

## Migrating from Foldkit 0.x

The renderer was a Foldkit Submodel the host stored, folded and lifted. It is now one component the host renders:

| Foldkit 0.x | Effect UI |
| :--- | :--- |
| `OpenUI.init({ library, toolProvider, initialState })` in the host's Model | `OpenUI(h, { props: { library, response, isStreaming, toolProvider, initialState } })` in the host's view |
| `OpenUI.reflectResponse(model, { response, isStreaming })` | Pass `response` and `isStreaming` as props |
| `Update.foldChild({ update: OpenUI.update, … })` and `GotOpenUI` | Nothing: `OpenUI` runs its own `update` and Commands |
| `foldOutMessage` with `OutMessage.ActionTriggered` / `StateChanged` | `onEmit: { ActionTriggered, StateChanged, ErrorsChanged }` |
| `h.submodel({ slotId, view: OpenUI.view, … })` | `OpenUI(h, { key, props, onEmit })`; a new `key` remounts it |
| `ManagedResource.lift(OpenUI.managedResources)`, `Subscription.lift(OpenUI.subscriptions)` | Nothing: the QueryManager is provided per instance |
| `selectErrors(model)` | The `ErrorsChanged` event, or `selectErrors(deriveState(props, model))` |
| `Message.SetFieldValue`, `QuerySnapshotChanged`, `NoOp`, … | `OpenUIMessage.ChangedFieldValue`, `ChangedQuerySnapshot`; no no-op message |
| `FireMutation`, `InvalidateQuery` | `RunSteps` |
| `h.div([h.Class('x')], [child])` in renderers | `h.div.class('x').children(child)` |
| `h.OnClick(msg)`, `h.OnInput((value) => msg)` | `.on('click', msg)`, `.on('input', ({ value }) => msg)` |

## API

| Export | |
| :--- | :--- |
| `OpenUI` | The renderer component, with its QueryManager and `RunSteps` Layers provided |
| `OpenUINoDeps` | The same component without its Layers, for a test that provides its own |
| `OpenUIProps`, `OpenUIModel`, `OpenUIMessage`, `OpenUIEvents` | The component's Schemas |
| `defineComponent(config)` | Define a component: name, Zod props schema, description, Effect UI renderer |
| `createLibrary({ components, root? })` | Build a `Library` from an array of defined components |
| `reactive(schema)` | Mark a prop schema as two-way bindable to a `$variable` (see [Two-way bindings](#two-way-bindings)) |
| `parse(library, response)` | The cached `ParseResult` of a response |
| `deriveState(props, model)` | The current program: parse, store with `$state` defaults, query snapshot |
| `selectEvaluatedRoot(state)` | The evaluated root `ElementNode` plus runtime errors |
| `selectErrors(state)` | Every structured, LLM-friendly `OpenUIError` (parse, runtime and query) |
| `selectIsQueryLoading(state)` | Whether any `Query()` is currently fetching |
| `interpretAction(state, userMessage, formName, action)` | What an action does: the new store, the events for the host and the `@Run` steps |
| `renderNode(value, state, h)` / `renderElementNode(node, state, h)` | The recursive renderer, for manual or advanced use |
| `asChildren(renderResult)` | Flattens a `renderNode` result into a children array for a container component |
| `RunSteps`, `RunStep` | The Command that runs an action's `@Run` steps in order |
| `OpenUIQueryManager` | The per-instance QueryManager service, and its `layer(toolProvider)` |
| `buildQueryNodes(state)`, `buildMutationNodes(state)` | The evaluated `Query()`/`Mutation()` statements |
| `normalizeToolProvider(input)` | Normalizes an MCP-like client or a tool-name-to-handler map into `@openuidev/lang-core`'s `ToolProvider` shape |

Plus re-exports of the `@openuidev/lang-core` pieces you'll touch directly: `createParser`, `evaluate`, `evaluateElementProps`, `mergeStatements`, `BuiltinActionType`, and the `ElementNode`/`ParseResult`/`ActionEvent`/`ActionPlan`/`OpenUIError`/`ToolProvider`/`McpClientLike`/`QuerySnapshot`/`QueryNode`/`MutationNode`/`MutationResult` types.

## License

[MIT](./LICENSE)
