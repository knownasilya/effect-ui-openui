import { z } from 'zod'
import { asChildren, defineComponent, reactive, type ComponentRenderProps } from 'effect-ui-openui'
import { children, subProps } from './shared.js'

const Column = z.object({ key: z.string(), label: z.string() })
type Column = z.infer<typeof Column>

interface TableProps {
  rows: unknown[]
  columns?: Column[] | null | undefined
  caption?: string | undefined
}

export const Table = defineComponent({
  name: 'Table',
  description:
    'A data table, after Nuxt UI Table. `rows` are objects (often a Query() result). `columns` [{key, label}] picks and orders them; without it, every key of the first row shows. A cell may hold a component.',
  props: z.object({
    rows: z.array(z.unknown()).default([]),
    columns: z.array(Column).nullable().optional(),
    caption: z.string().optional(),
  }),
  component: ({ props, h, renderNode }: ComponentRenderProps<TableProps>) => {
    const rows = (props.rows ?? []).filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    const columns: Column[] = props.columns ?? Object.keys(rows[0] ?? {}).map((key) => ({ key, label: key }))
    return h.div.class('nui-table-wrap').children(
      h.table.class('nui-table').children(
        props.caption ? h.caption(props.caption) : null,
        h.thead.children(
          h.tr.children(columns.map((column) => h.th.key(column.key).attr('scope', 'col').children(column.label))),
        ),
        h.tbody.children(
          rows.length === 0
            ? [
                h.tr.children(
                  h.td
                    .class('nui-table-empty')
                    .attr('colspan', String(Math.max(1, columns.length)))
                    .children('No data'),
                ),
              ]
            : rows.map((row, index) =>
                h.tr
                  .key(String(index))
                  .children(columns.map((column) => h.td.key(column.key).children(asChildren(renderNode(row[column.key]))))),
              ),
        ),
      ),
    )
  },
})

export const TabItem = defineComponent({
  name: 'TabItem',
  description: 'One tab of a Tabs component: a label and its content.',
  props: z.object({ label: z.string(), children: children() }),
  component: () => null,
})

interface TabsProps {
  name: string
  items: unknown[]
  value?: unknown
}

export const Tabs = defineComponent({
  name: 'Tabs',
  description:
    'Tabbed panels, after Nuxt UI Tabs: Tabs("settings", [TabItem("Profile", [...]), TabItem("Billing", [...])]). Bind `value` to a $variable to read or set the open tab by label.',
  props: z.object({ name: z.string(), items: z.array(TabItem.ref).default([]), value: reactive(z.string().optional()) }),
  component: ({ props, h, renderNode, stateField }: ComponentRenderProps<TabsProps>) => {
    const tabs = (props.items ?? []).flatMap((node) => {
      const tab = subProps<{ label: string; children: unknown[] }>(node)
      return tab ? [tab] : []
    })
    const field = stateField<string>(props.name, props.value, 'Tabs')
    const active = tabs.find((tab) => tab.label === field.value) ?? tabs[0]
    return h.div.class('nui-tabs').children(
      h.div
        .class('nui-tabs-list')
        .attr('role', 'tablist')
        .children(
          tabs.map((tab) =>
            h.button
              .key(tab.label)
              .attrs({ type: 'button', role: 'tab', 'aria-selected': tab === active ? 'true' : 'false' })
              .on('click', field.setValue(tab.label))
              .children(tab.label),
          ),
        ),
      active
        ? h.div
            .class('nui-tabs-panel')
            .attr('role', 'tabpanel')
            .children(asChildren(renderNode(active.children ?? [])))
        : null,
    )
  },
})

export const ItemList = defineComponent({
  name: 'ItemList',
  description: 'A plain list of strings, typically a Query() result. Shows "Loading…" while a Query() fetches.',
  props: z.object({ items: z.array(z.string()).default([]) }),
  component: ({ props, h, isQueryLoading }: ComponentRenderProps<{ items: string[] | null | undefined }>) => {
    const items = props.items ?? []
    return h.div.children(
      isQueryLoading && h.p.class('loading').children('Loading…'),
      items.length === 0 && !isQueryLoading && h.p.class('loading').children('No items yet.'),
      h.ul.children(items.map((item, index) => h.li.key(String(index)).children(item))),
    )
  },
})
