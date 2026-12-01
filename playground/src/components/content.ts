import { z } from 'zod'
import { asChildren, defineComponent, type ComponentRenderProps } from 'effect-ui-openui'
import { children, color, COLORS, initials, size, subProps, type Color, type Size } from './shared.js'

export const Heading = defineComponent({
  name: 'Heading',
  description: 'A heading. `level` 1–4, default 2.',
  props: z.object({ text: z.string(), level: z.number().default(2) }),
  component: ({ props, h }: ComponentRenderProps<{ text: string; level: number }>) => {
    const level = Math.min(4, Math.max(1, Math.round(props.level)))
    const tag = level === 1 ? h.h1 : level === 2 ? h.h2 : level === 3 ? h.h3 : h.h4
    return tag.class('heading').children(props.text)
  },
})

export const Paragraph = defineComponent({
  name: 'Paragraph',
  description: 'A paragraph of text.',
  props: z.object({ text: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ text: string }>) => h.p.class('paragraph').children(props.text),
})

const TONES = ['default', 'muted', ...COLORS] as const

interface TextProps {
  text: string
  tone: (typeof TONES)[number]
  strike: boolean
  bold: boolean
}

export const Text = defineComponent({
  name: 'Text',
  description:
    'Inline text, for use inside a Row. `tone`: default|muted|primary|secondary|success|info|warning|error|neutral. `strike` draws a line through it (a done todo).',
  props: z.object({
    text: z.string(),
    tone: z.enum(TONES).default('default'),
    strike: z.boolean().default(false),
    bold: z.boolean().default(false),
  }),
  component: ({ props, h }: ComponentRenderProps<TextProps>) =>
    h.span
      .class('text')
      .attrs({
        'data-tone': props.tone,
        'data-strike': props.strike ? 'true' : undefined,
        'data-bold': props.bold ? 'true' : undefined,
      })
      .children(String(props.text ?? '')),
})

const BADGE_VARIANTS = ['solid', 'outline', 'soft', 'subtle'] as const

interface BadgeProps {
  label: string
  color: Color
  variant: (typeof BADGE_VARIANTS)[number]
  size: Size
}

export const Badge = defineComponent({
  name: 'Badge',
  description: 'A small status or category label, after Nuxt UI Badge. `variant`: solid|outline|soft|subtle. `size`: xs|sm|md|lg|xl.',
  props: z.object({ label: z.string(), color: color(), variant: z.enum(BADGE_VARIANTS).default('solid'), size: size() }),
  component: ({ props, h }: ComponentRenderProps<BadgeProps>) =>
    h.span
      .class('nui-badge')
      .attrs({ 'data-color': props.color, 'data-variant': props.variant, 'data-size': props.size })
      .children(String(props.label ?? '')),
})

const ALERT_VARIANTS = ['solid', 'outline', 'soft', 'subtle'] as const

interface AlertProps {
  title: string
  description?: string | undefined
  color: Color
  variant: (typeof ALERT_VARIANTS)[number]
}

export const Alert = defineComponent({
  name: 'Alert',
  description: 'A callout with a title and optional description, after Nuxt UI Alert. `variant`: solid|outline|soft|subtle.',
  props: z.object({
    title: z.string(),
    description: z.string().optional(),
    color: color(),
    variant: z.enum(ALERT_VARIANTS).default('soft'),
  }),
  component: ({ props, h }: ComponentRenderProps<AlertProps>) =>
    h.div
      .class('nui-alert')
      .attrs({ role: 'alert', 'data-color': props.color, 'data-variant': props.variant })
      .children(h.strong(props.title), props.description ? h.p(props.description) : null),
})

interface AvatarProps {
  name: string
  src?: string | undefined
  size: Size
}

export const Avatar = defineComponent({
  name: 'Avatar',
  description: 'A round avatar, after Nuxt UI Avatar. Shows `src` if given, else the initials of `name`.',
  props: z.object({ name: z.string(), src: z.string().optional(), size: size() }),
  component: ({ props, h }: ComponentRenderProps<AvatarProps>) =>
    h.span
      .class('nui-avatar')
      .attrs({ 'data-size': props.size, title: props.name })
      .children(
        props.src
          ? h.img.attrs({ src: props.src, alt: props.name })
          : h.span.attr('aria-label', props.name).children(initials(props.name)),
      ),
})

export const AvatarGroup = defineComponent({
  name: 'AvatarGroup',
  description: 'Overlapping Avatars. Shows the first `max`, then a "+N" count.',
  props: z.object({ children: children(), max: z.number().default(4) }),
  component: ({ props, h, renderNode }: ComponentRenderProps<{ children: unknown[]; max: number }>) => {
    const items = props.children ?? []
    const shown = items.slice(0, props.max)
    const hidden = items.length - shown.length
    return h.div.class('nui-avatar-group').children(
      asChildren(renderNode(shown)),
      hidden > 0 && h.span.class('nui-avatar').attr('data-size', 'md').children(h.span(`+${hidden}`)),
    )
  },
})

interface UserProps {
  name: string
  description?: string | undefined
  src?: string | undefined
}

export const User = defineComponent({
  name: 'User',
  description: 'An avatar with a name and a description line, after Nuxt UI User.',
  props: z.object({ name: z.string(), description: z.string().optional(), src: z.string().optional() }),
  component: ({ props, h }: ComponentRenderProps<UserProps>) =>
    h.div.class('nui-user').children(
      h.span
        .class('nui-avatar')
        .attr('data-size', 'md')
        .children(props.src ? h.img.attrs({ src: props.src, alt: props.name }) : h.span(initials(props.name))),
      h.span
        .class('nui-user-text')
        .children(h.strong(props.name), props.description ? h.small(props.description) : null),
    ),
})

export const Kbd = defineComponent({
  name: 'Kbd',
  description: 'A keyboard key, after Nuxt UI Kbd: Kbd("⌘"), Kbd("K").',
  props: z.object({ value: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ value: string }>) => h.kbd.class('nui-kbd').children(props.value),
})

export const Link = defineComponent({
  name: 'Link',
  description: 'A text link that opens in a new tab.',
  props: z.object({ label: z.string(), href: z.string() }),
  component: ({ props, h }: ComponentRenderProps<{ label: string; href: string }>) =>
    h.a
      .class('nui-link')
      .attrs({ href: props.href, target: '_blank', rel: 'noopener noreferrer' })
      .children(props.label),
})

interface ProgressProps {
  value: number
  max: number
  color: Color
  label?: string | undefined
}

export const Progress = defineComponent({
  name: 'Progress',
  description: 'A progress bar, after Nuxt UI Progress. Shows `label` and the percentage above the bar when `label` is given.',
  props: z.object({ value: z.number(), max: z.number().default(100), color: color(), label: z.string().optional() }),
  component: ({ props, h }: ComponentRenderProps<ProgressProps>) => {
    const max = props.max > 0 ? props.max : 100
    const percent = Math.round((Math.min(max, Math.max(0, Number(props.value) || 0)) / max) * 100)
    return h.div
      .class('nui-progress')
      .attr('data-color', props.color)
      .children(
        props.label ? h.div.class('nui-progress-label').children(h.span(props.label), h.span(`${percent}%`)) : null,
        h.div
          .class('nui-progress-track')
          .attrs({ role: 'progressbar', 'aria-valuenow': String(percent), 'aria-valuemin': '0', 'aria-valuemax': '100' })
          .children(h.div.class('nui-progress-bar').style({ width: `${percent}%` })),
      )
  },
})

const TimelineEntry = z.object({
  title: z.string(),
  description: z.string().optional(),
  date: z.string().optional(),
  color: z.enum(COLORS).optional(),
})
type TimelineEntry = z.infer<typeof TimelineEntry>

export const Timeline = defineComponent({
  name: 'Timeline',
  description: 'A vertical list of events, after Nuxt UI Timeline. Items: {title, description?, date?, color?}.',
  props: z.object({ items: z.array(TimelineEntry).default([]) }),
  component: ({ props, h }: ComponentRenderProps<{ items: TimelineEntry[] }>) =>
    h.ol.class('nui-timeline').children(
      (props.items ?? []).map((item, index) =>
        h.li
          .key(String(index))
          .attr('data-color', item.color ?? 'primary')
          .children(
            h.span.class('nui-timeline-dot'),
            h.div.children(
              item.date ? h.small(item.date) : null,
              h.strong(item.title),
              item.description ? h.p(item.description) : null,
            ),
          ),
      ),
    ),
})

export const Stepper = defineComponent({
  name: 'Stepper',
  description: 'Numbered steps with the `current` one (0-based) highlighted and earlier ones done, after Nuxt UI Stepper.',
  props: z.object({ steps: z.array(z.string()).default([]), current: z.number().default(0) }),
  component: ({ props, h }: ComponentRenderProps<{ steps: string[]; current: number }>) =>
    h.ol.class('nui-stepper').children(
      (props.steps ?? []).map((step, index) => {
        const state = index < props.current ? 'done' : index === props.current ? 'current' : 'todo'
        return h.li
          .key(String(index))
          .attrs({ 'data-state': state, 'aria-current': state === 'current' ? 'step' : undefined })
          .children(h.span.class('nui-stepper-dot').children(state === 'done' ? '✓' : String(index + 1)), h.span(step))
      }),
    ),
})

export const Breadcrumb = defineComponent({
  name: 'Breadcrumb',
  description: 'A path of page names; the last one is the current page.',
  props: z.object({ items: z.array(z.string()).default([]) }),
  component: ({ props, h }: ComponentRenderProps<{ items: string[] }>) => {
    const items = props.items ?? []
    return h.nav
      .class('nui-breadcrumb')
      .attr('aria-label', 'Breadcrumb')
      .children(
        h.ol.children(
          items.map((item, index) =>
            h.li
              .key(String(index))
              .attr('aria-current', index === items.length - 1 ? 'page' : undefined)
              .children(item),
          ),
        ),
      )
  },
})

interface AccordionItemProps {
  label: string
  children: unknown[]
  open: boolean
}

export const AccordionItem = defineComponent({
  name: 'AccordionItem',
  description: 'One collapsible section of an Accordion.',
  props: z.object({ label: z.string(), children: children(), open: z.boolean().default(false) }),
  component: () => null,
})

export const Accordion = defineComponent({
  name: 'Accordion',
  description: 'Collapsible sections, after Nuxt UI Accordion: Accordion([AccordionItem("Question", [Paragraph("Answer")])]).',
  props: z.object({ items: z.array(AccordionItem.ref).default([]) }),
  component: ({ props, h, renderNode }: ComponentRenderProps<{ items: unknown[] }>) =>
    h.div.class('nui-accordion').children(
      (props.items ?? []).flatMap((node, index) => {
        const item = subProps<AccordionItemProps>(node)
        if (!item) return []
        // `open` as an attribute, not the controlled `.open()`, so the user
        // can still toggle a section the program opened.
        return [
          h.details
            .key(String(index))
            .attr('open', item.open === true ? '' : undefined)
            .children(
              h.summary(item.label),
              h.div.class('nui-accordion-body').children(asChildren(renderNode(item.children ?? []))),
            ),
        ]
      }),
    ),
})

interface EmptyProps {
  title: string
  description?: string | undefined
  actions: unknown[]
}

export const Empty = defineComponent({
  name: 'Empty',
  description: 'An empty state with a title, optional description, and optional action buttons, after Nuxt UI Empty.',
  props: z.object({ title: z.string(), description: z.string().optional(), actions: children() }),
  component: ({ props, h, renderNode }: ComponentRenderProps<EmptyProps>) =>
    h.div.class('nui-empty').children(
      h.strong(props.title),
      props.description ? h.p(props.description) : null,
      (props.actions ?? []).length > 0 && h.div.class('row').children(asChildren(renderNode(props.actions))),
    ),
})
