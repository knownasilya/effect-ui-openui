import { z } from 'zod'
import { asChildren, createLibrary, defineComponent, type ActionConfig, type ActionPlan, type ComponentRenderProps } from 'effect-ui-openui'

export const Heading = defineComponent({
  name: 'Heading',
  description: 'A section heading',
  props: z.object({ text: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ text: string }>) => h.h2(props.text),
})

export const Paragraph = defineComponent({
  name: 'Paragraph',
  description: 'A paragraph of text',
  props: z.object({ text: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ text: string }>) => h.p(props.text),
})

export const Button = defineComponent({
  name: 'Button',
  description: 'A clickable button. `action` is an Action()/legacy config, fired with the button label as the human-friendly message.',
  props: z.object({ label: z.string(), action: z.unknown().optional() }),
  component: ({ props, h, triggerAction }: ComponentRenderProps<{ label: string; action?: unknown }>) =>
    h.button
      .on('click', triggerAction(props.label, undefined, props.action as ActionConfig | ActionPlan | undefined))
      .children(props.label),
})

export const TextField = defineComponent({
  name: 'TextField',
  description: 'A labeled text input bound to a form field',
  props: z.object({ name: z.string(), label: z.string() }),
  component: ({ props, h, getFieldValue, setFieldValue }: ComponentRenderProps<{ name: string; label: string }>) => {
    const current = getFieldValue(undefined, props.name)
    return h.label.children(
      `${props.label} `,
      h.input
        .attr('name', props.name)
        .value(typeof current === 'string' ? current : '')
        .on('input', ({ value }) => setFieldValue(undefined, 'TextField', props.name, value, true)),
    )
  },
})

export const Card = defineComponent({
  name: 'Card',
  description: 'A titled container for other components',
  props: z.object({ title: z.string(), children: z.array(z.unknown()).default([]) }),
  component: ({ props, h, renderNode }: ComponentRenderProps<{ title: string; children: unknown[] }>) =>
    h.div.class('card').children(h.h3(props.title), asChildren(renderNode(props.children))),
})

export const ItemList = defineComponent({
  name: 'ItemList',
  description: 'A list of strings, typically bound to a Query() result',
  props: z.object({ items: z.array(z.string()).default([]) }),
  component: ({ props, h, isQueryLoading }: ComponentRenderProps<{ items: string[] | null | undefined }>) => {
    const items = props.items ?? []
    return h.div.children(
      isQueryLoading && h.p.class('loading').children('Loading…'),
      h.ul.children(items.map((item, index) => h.li.key(String(index)).children(item))),
    )
  },
})

export const demoLibrary = createLibrary({
  components: [Heading, Paragraph, Button, TextField, Card, ItemList],
})
