import { Effect, Queue, Schema, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { defineComponent, type ComponentRenderProps } from 'effect-ui-openui'
import type * as Three from 'three'
import { z } from 'zod'
import { COLOR_HEX, makeGeometry, type Shape } from './scene3d.js'
import { action, asAction, children, color, type Color } from './shared.js'

// A Three.js world built from OpenUI components. World3D is the container,
// and every child — Box3D, Sphere3D, Torus3D, Knot3D, Cone3D, Label3D — is
// its own component, placed with a position. The children render nothing in
// the DOM: World3D reads their evaluated props, keyed by statement, and hands
// the list to one mount that keeps the scene in step. So an object streamed
// in pops into the world, a $variable bound to its props moves it, and a
// click on it fires that object's own action.

// ─── Items ──────────────────────────────────────────────────────────────────

const ITEM_KINDS = ['box', 'sphere', 'torus', 'knot', 'cone', 'label'] as const
type ItemKind = (typeof ITEM_KINDS)[number]

const Vec3 = Schema.Tuple([Schema.Number, Schema.Number, Schema.Number])

const WorldItem = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(ITEM_KINDS),
  position: Vec3,
  /** Width, height and depth. A box uses all three; other shapes take the largest as their size. */
  scale: Vec3,
  color: Schema.String,
  spin: Schema.Number,
  text: Schema.String,
  clickable: Schema.Boolean,
})
type WorldItem = typeof WorldItem.Type

const WorldArgs = {
  items: Schema.Array(WorldItem),
  orbit: Schema.Boolean,
}
type WorldArgs = { readonly items: ReadonlyArray<WorldItem>; readonly orbit: boolean }

const SHAPE_OF: Record<Exclude<ItemKind, 'box' | 'label'>, Shape> = {
  sphere: 'sphere',
  torus: 'torus',
  knot: 'knot',
  cone: 'cone',
}

/** A text label as a sprite: always faces the camera. */
function makeLabel(THREE: typeof Three, text: string, colorHex: string): Three.Sprite {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = '600 64px Inter, system-ui, sans-serif'
  context.font = font
  const width = Math.ceil(context.measureText(text).width) + 48
  canvas.width = width
  canvas.height = 96
  context.font = font
  context.fillStyle = colorHex
  context.textBaseline = 'middle'
  context.fillText(text, 24, 50)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.userData.aspect = width / 96
  return sprite
}

interface Entry {
  readonly object: Three.Object3D
  item: WorldItem
  /** 0→1 as the object pops in. */
  grow: number
}

function build(THREE: typeof Three, item: WorldItem): Three.Object3D {
  if (item.kind === 'label') return makeLabel(THREE, item.text, item.color)
  const geometry = item.kind === 'box' ? new THREE.BoxGeometry(1, 1, 1) : makeGeometry(THREE, SHAPE_OF[item.kind])
  const material = new THREE.MeshStandardMaterial({ color: item.color, roughness: 0.4, metalness: 0.15 })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  return mesh
}

function dispose(object: Three.Object3D) {
  object.traverse((child) => {
    const node = child as Three.Mesh | Three.Sprite
    node.geometry?.dispose?.()
    const material = node.material as Three.Material & { map?: Three.Texture | null }
    material?.map?.dispose()
    material?.dispose?.()
  })
}

interface WorldHandle {
  readonly update: (args: WorldArgs) => void
  readonly dispose: () => void
}

function createWorld(THREE: typeof Three, node: HTMLElement, initial: WorldArgs, onPick: (id: string) => void): WorldHandle {
  let orbit = initial.orbit
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  node.replaceChildren(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8888aa, 1.2))
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.position.set(4, 8, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  scene.add(sun)
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.18 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  const grid = new THREE.GridHelper(12, 24, 0x9ca3af, 0xd4d4d8)
  ;(grid.material as Three.Material).transparent = true
  ;(grid.material as Three.Material).opacity = 0.35
  scene.add(grid)

  const entries = new Map<string, Entry>()

  const place = (entry: Entry) => {
    const { item, object } = entry
    const [x, y, z] = item.position
    const [sx, sy, sz] = item.scale
    const grow = 1 - Math.pow(1 - entry.grow, 3)
    if (item.kind === 'label') {
      const height = sy * 0.5
      object.scale.set(height * ((object.userData.aspect as number) ?? 4) * grow, height * grow, 1)
      object.position.set(x, y, z)
    } else if (item.kind === 'box') {
      // A box stands on its position, like a building on the ground.
      object.scale.set(sx * grow, sy * grow, sz * grow)
      object.position.set(x, y + (sy * grow) / 2, z)
    } else {
      const size = Math.max(sx, sy, sz) * grow
      object.scale.set(size, size, size)
      object.position.set(x, y, z)
    }
  }

  const sync = (items: ReadonlyArray<WorldItem>) => {
    const seen = new Set<string>()
    for (const item of items) {
      seen.add(item.id)
      const existing = entries.get(item.id)
      const rebuild = !existing || existing.item.kind !== item.kind || (item.kind === 'label' && (existing.item.text !== item.text || existing.item.color !== item.color))
      if (rebuild) {
        if (existing) {
          scene.remove(existing.object)
          dispose(existing.object)
        }
        const object = build(THREE, item)
        object.userData.id = item.id
        scene.add(object)
        entries.set(item.id, { object, item, grow: existing?.grow ?? 0 })
      } else {
        existing.item = item
        if (item.kind !== 'label') ((existing.object as Three.Mesh).material as Three.MeshStandardMaterial).color.set(item.color)
      }
      place(entries.get(item.id)!)
    }
    for (const [id, entry] of entries) {
      if (!seen.has(id)) {
        scene.remove(entry.object)
        dispose(entry.object)
        entries.delete(id)
      }
    }
  }
  sync(initial.items)

  const resize = () => {
    const width = node.clientWidth || 1
    const height = node.clientHeight || 1
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(node)
  resize()

  // Dragging turns the camera around the world; it also orbits on its own.
  let angle = 0.3
  let dragging: { x: number; angle: number; moved: boolean } | null = null
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let last = performance.now()
  renderer.setAnimationLoop((now) => {
    const delta = Math.min(now - last, 50) / 16.7
    last = now
    const still = reducedMotion.matches
    if (orbit && !dragging && !still) angle += 0.0025 * delta
    camera.position.set(Math.sin(angle) * 11, 5.2, Math.cos(angle) * 11)
    camera.lookAt(0, 1.5, 0)
    for (const entry of entries.values()) {
      if (entry.grow < 1) {
        entry.grow = Math.min(1, entry.grow + 0.045 * delta)
        place(entry)
      }
      if (!still && entry.item.kind !== 'label') entry.object.rotation.y += entry.item.spin * 0.006 * delta
    }
    renderer.render(scene, camera)
  })

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const pick = (event: PointerEvent): Entry | undefined => {
    const box = renderer.domElement.getBoundingClientRect()
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    const hit = raycaster.intersectObjects([...entries.values()].map((entry) => entry.object), true)[0]
    let object: Three.Object3D | null = hit?.object ?? null
    while (object && object.userData.id === undefined) object = object.parent
    const entry = object ? entries.get(object.userData.id as string) : undefined
    return entry?.item.clickable ? entry : undefined
  }
  const onDown = (event: PointerEvent) => {
    dragging = { x: event.clientX, angle, moved: false }
  }
  const onMove = (event: PointerEvent) => {
    if (dragging) {
      const dx = event.clientX - dragging.x
      if (Math.abs(dx) > 3) dragging.moved = true
      angle = dragging.angle - dx * 0.008
    }
    renderer.domElement.style.cursor = dragging?.moved ? 'grabbing' : pick(event) ? 'pointer' : 'grab'
  }
  const onUp = (event: PointerEvent) => {
    const wasDrag = dragging?.moved === true
    dragging = null
    if (!wasDrag) {
      const entry = pick(event)
      if (entry) onPick(entry.item.id)
    }
  }
  const canvas = renderer.domElement
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointerleave', () => (dragging = null))

  return {
    update: (next) => {
      orbit = next.orbit
      sync(next.items)
    },
    dispose: () => {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      for (const entry of entries.values()) dispose(entry.object)
      floor.geometry.dispose()
      ;(floor.material as Three.Material).dispose()
      grid.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}

/** Keeps a Three.js world in step with its items, and reports the id of each item the user clicks. */
export const RenderWorld3D = Mount.makeStream('RenderWorld3D', { args: WorldArgs }, (node: HTMLElement, initial, changes) =>
  Stream.callback<string>(
    Effect.fnUntraced(function* (queue) {
      const THREE = yield* Effect.promise(() => import('three'))
      const handle = yield* Effect.acquireRelease(
        Effect.sync(() => {
          try {
            return createWorld(THREE, node, initial, (id) => Queue.offerUnsafe(queue, id))
          } catch {
            node.textContent = 'This browser can’t show 3D scenes (WebGL is unavailable).'
            return null
          }
        }),
        (handle) => Effect.sync(() => handle?.dispose()),
      )
      if (handle) yield* Stream.runForEach(changes, (args) => Effect.sync(() => handle.update(args))).pipe(Effect.forkScoped)
    }),
  ),
)

// ─── The components ─────────────────────────────────────────────────────────

interface ItemElement {
  readonly typeName: string
  readonly statementId?: string
  readonly props: Record<string, unknown>
}

const ITEM_TYPES: Record<string, ItemKind> = {
  Box3D: 'box',
  Sphere3D: 'sphere',
  Torus3D: 'torus',
  Knot3D: 'knot',
  Cone3D: 'cone',
  Label3D: 'label',
}

function isItemElement(value: unknown): value is ItemElement {
  if (typeof value !== 'object' || value === null) return false
  const element = value as { type?: unknown; typeName?: unknown }
  return element.type === 'element' && typeof element.typeName === 'string' && element.typeName in ITEM_TYPES
}

const toNumber = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

function toVec3(value: unknown, fallback: readonly [number, number, number]): [number, number, number] {
  const list = Array.isArray(value) ? value : []
  return [toNumber(list[0], fallback[0]), toNumber(list[1], fallback[1]), toNumber(list[2], fallback[2])]
}

interface WorldProps {
  children: unknown[]
  height: number
  orbit: boolean
}

export const World3D = defineComponent({
  name: 'World3D',
  description:
    'A Three.js world. Its children are 3D items — Box3D, Sphere3D, Torus3D, Knot3D, Cone3D, Label3D — each placed at [x, y, z] (y is up, the floor is y = 0, keep x and z within ±4). The camera orbits slowly when `orbit` is true; the user can drag to turn it. Use @Each to place one item per row of data.',
  props: z.object({ children: children(), height: z.number().default(360), orbit: z.boolean().default(true) }),
  component: ({ props, h, triggerAction, statementId }: ComponentRenderProps<WorldProps>) => {
    const elements = (props.children ?? []).flat(Infinity).filter(isItemElement)
    const actions = new Map<string, unknown>()
    const items = elements.map((element, index): WorldItem => {
      const id = `${element.statementId ?? element.typeName}#${index}`
      const kind = ITEM_TYPES[element.typeName]!
      const p = element.props
      const size = toNumber(p.size, 1)
      if (p.action !== undefined) actions.set(id, p.action)
      return {
        id,
        kind,
        position: toVec3(p.position, [0, kind === 'box' ? 0 : 1, 0]),
        scale: kind === 'box' ? toVec3(p.size, [1, 1, 1]) : [size, size, size],
        color: COLOR_HEX[p.color as Color] ?? COLOR_HEX.primary,
        spin: Math.max(0, Math.min(10, toNumber(p.spin, 0))),
        text: typeof p.text === 'string' ? p.text : '',
        clickable: p.action !== undefined,
      }
    })
    return h.div
      .key(statementId ?? 'world')
      .class('nui-scene3d', 'nui-world3d')
      .attrs({ role: 'img', 'aria-label': `A 3D scene with ${items.length} objects`, style: `height: ${props.height}px` })
      .onMount(
        RenderWorld3D({ items, orbit: props.orbit !== false }).pipe(
          Mount.map((id) => triggerAction(id, undefined, asAction(actions.get(id)))),
        ),
      )
  },
})

const position = (where: 'ground' | 'air') => z.array(z.number()).default(where === 'ground' ? [0, 0, 0] : [0, 1, 0])

/** An item renders nothing by itself: World3D reads its props. */
const placeOnly = () => null

const shapeItem = (name: string, what: string) =>
  defineComponent({
    name,
    description: `${what} in a World3D. \`position\` [x, y, z] is its center. \`size\` scales it. \`spin\` 0–10 turns it. \`action\` runs when the user clicks it.`,
    props: z.object({ position: position('air'), size: z.number().default(1), color: color(), spin: z.number().default(0), action: action() }),
    component: placeOnly,
  })

export const Sphere3D = shapeItem('Sphere3D', 'A sphere')
export const Torus3D = shapeItem('Torus3D', 'A torus (ring)')
export const Knot3D = shapeItem('Knot3D', 'A torus knot')
export const Cone3D = shapeItem('Cone3D', 'A cone')

export const Box3D = defineComponent({
  name: 'Box3D',
  description:
    'A box in a World3D, standing on `position` [x, y, z] like a building on the ground. `size` is [width, height, depth], so a row of Box3D makes a bar chart. `action` runs when the user clicks it.',
  props: z.object({ position: position('ground'), size: z.array(z.number()).default([1, 1, 1]), color: color(), spin: z.number().default(0), action: action() }),
  component: placeOnly,
})

export const Label3D = defineComponent({
  name: 'Label3D',
  description: 'Floating text in a World3D, always facing the camera. `position` [x, y, z]; `size` is the text height.',
  props: z.object({ text: z.string(), position: position('air'), color: color('neutral'), size: z.number().default(1) }),
  component: placeOnly,
})

