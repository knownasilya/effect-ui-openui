import type { ActionPlan, ParseResult } from '@openuidev/lang-core'
import { z } from 'zod'
import type { ActionConfig, OpenUIProps } from '../messages.js'
import { asChildren } from '../render.js'
import { createLibrary, defineComponent, reactive, type ComponentRenderProps } from '../library.js'
import { deriveState, type OpenUIState } from '../state.js'
import type { StoreState } from '../store.js'

export const Greeting = defineComponent({
  name: 'Greeting',
  description: 'Displays a greeting message',
  props: z.object({ name: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ name: string }>) =>
    h.div.class('greeting').children(`Hello, ${props.name}!`),
})

export const Button = defineComponent({
  name: 'Button',
  description: 'A clickable button that fires an action',
  props: z.object({ label: z.string(), action: z.unknown().optional() }),
  component: ({ props, h, triggerAction }: ComponentRenderProps<{ label: string; action?: unknown }>) =>
    h.button
      .on('click', triggerAction(props.label, undefined, props.action as ActionConfig | ActionPlan | undefined))
      .children(props.label),
})

export const TextInput = defineComponent({
  name: 'TextInput',
  description: 'A text field bound to a form field',
  props: z.object({ name: z.string() }),
  component: ({ props, h, getFieldValue, setFieldValue }: ComponentRenderProps<{ name: string }>) => {
    const current = getFieldValue(undefined, props.name)
    return h.input
      .attrs({ name: props.name, 'aria-label': props.name })
      .value(typeof current === 'string' ? current : '')
      .on('input', ({ value }) => setFieldValue(undefined, 'TextInput', props.name, value, true))
  },
})

export const Card = defineComponent({
  name: 'Card',
  description: 'A titled container',
  props: z.object({ title: z.string(), children: z.array(z.unknown()).default([]) }),
  component: ({ props, h, renderNode }: ComponentRenderProps<{ title: string; children: unknown[] }>) =>
    h.section.class('card').children(h.h2(props.title), asChildren(renderNode(props.children))),
})

export const BoundInput = defineComponent({
  name: 'BoundInput',
  description: 'A text input with a two-way $binding',
  props: z.object({ name: z.string(), value: reactive(z.string().optional()) }),
  component: ({ props, h, stateField }: ComponentRenderProps<{ name: string; value?: unknown }>) => {
    const field = stateField<string>(props.name, props.value, 'BoundInput')
    return h.input
      .attrs({ name: props.name, 'aria-label': props.name })
      .value(field.value ?? '')
      .on('input', ({ value }) => field.setValue(value))
  },
})

export const BoundToggle = defineComponent({
  name: 'BoundToggle',
  description: 'A checkbox with a two-way $binding that can also run an action',
  props: z.object({ label: z.string(), checked: reactive(z.boolean().optional()), action: z.unknown().optional() }),
  component: ({ props, h, stateField }: ComponentRenderProps<{ label: string; checked?: unknown; action?: unknown }>) => {
    const field = stateField<boolean>(props.label, props.checked, 'BoundToggle')
    const checked = field.value === true
    return h.label.children(
      h.input
        .attrs({ type: 'checkbox', 'aria-label': props.label })
        .checked(checked)
        .on('click', field.setValue(!checked, props.action as ActionPlan | undefined)),
      props.label,
    )
  },
})

export const testLibrary = createLibrary({
  components: [Greeting, Button, TextInput, Card, BoundInput, BoundToggle],
})

/** Props for an `OpenUI` instance showing `response`. */
export function propsFor(response: string | null): OpenUIProps {
  return { library: testLibrary, response, isStreaming: false }
}

/** The derived state an `OpenUI` instance showing `response` starts from. */
export function stateFor(response: string, store: StoreState = { snapshot: {}, pristineKeys: {} }): OpenUIState {
  return deriveState(propsFor(response), { store, querySnapshot: null })
}

/** A derived state with a hand-built parse, for statements the fixture library can't express. */
export function stateWithParseResult(
  partial: Partial<ParseResult>,
  store: StoreState = { snapshot: {}, pristineKeys: {} },
): OpenUIState {
  return {
    library: testLibrary,
    isStreaming: false,
    querySnapshot: null,
    store,
    parseResult: {
      root: null,
      meta: { incomplete: false, unresolved: [], orphaned: [], statementCount: 0, errors: [] },
      stateDeclarations: {},
      queryStatements: [],
      mutationStatements: [],
      ...partial,
    },
  }
}
