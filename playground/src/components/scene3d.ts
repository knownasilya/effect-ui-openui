import { Effect, Queue, Schema, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { defineComponent, type ComponentRenderProps } from 'effect-ui-openui'
import type * as Three from 'three'
import { z } from 'zod'
import { action, asAction, color, type Color } from './shared.js'

// A Three.js scene is a mount: it needs the element's real DOM node, which a
// view never sees. The mount builds the renderer once, feeds it every later
// change of its args, and disposes of it when the element goes away. Three.js
// itself is imported inside the mount, so it loads in its own chunk the first
// time a scene renders, not with the playground.

export const SHAPES = ['cube', 'sphere', 'torus', 'knot', 'cone', 'icosahedron'] as const
export type Shape = (typeof SHAPES)[number]

// The playground's color tokens (index.html), as hex: WebGL can't read CSS
// variables, and `neutral` is a light-dark() pair there.
export const COLOR_HEX: Record<Color, string> = {
  primary: '#3b82f6',
  secondary: '#8b5cf6',
  success: '#22c55e',
  info: '#0ea5e9',
  warning: '#f59e0b',
  error: '#ef4444',
  neutral: '#71717a',
}

const SceneArgs = {
  shape: Schema.Literals(SHAPES),
  color: Schema.String,
  speed: Schema.Number,
  wireframe: Schema.Boolean,
  clickable: Schema.Boolean,
}
type SceneArgs = { readonly [K in keyof typeof SceneArgs]: (typeof SceneArgs)[K]['Type'] }

export function makeGeometry(THREE: typeof Three, shape: Shape): Three.BufferGeometry {
  switch (shape) {
    case 'cube':
      return new THREE.BoxGeometry(1.4, 1.4, 1.4)
    case 'sphere':
      return new THREE.SphereGeometry(1, 48, 32)
    case 'torus':
      return new THREE.TorusGeometry(0.9, 0.35, 32, 96)
    case 'knot':
      return new THREE.TorusKnotGeometry(0.75, 0.25, 160, 24)
    case 'cone':
      return new THREE.ConeGeometry(1, 1.7, 48)
    case 'icosahedron':
      return new THREE.IcosahedronGeometry(1.1, 0)
  }
}

interface SceneHandle {
  readonly update: (args: SceneArgs) => void
  readonly dispose: () => void
}

/** Builds the scene inside `node` and starts its animation loop. `onPick` runs when the user clicks the shape. */
function createScene(THREE: typeof Three, node: HTMLElement, initial: SceneArgs, onPick: () => void): SceneHandle {
  let args = initial
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  node.replaceChildren(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
  camera.position.set(0, 0, 4.5)
  scene.add(new THREE.AmbientLight(0xffffff, 0.6))
  const light = new THREE.DirectionalLight(0xffffff, 2.2)
  light.position.set(3, 4, 5)
  scene.add(light)

  const material = new THREE.MeshStandardMaterial({ color: args.color, wireframe: args.wireframe, roughness: 0.35, metalness: 0.2 })
  const mesh = new THREE.Mesh(makeGeometry(THREE, args.shape), material)
  scene.add(mesh)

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

  // Spinning stops for people who ask for less motion; the scene still
  // renders and still updates.
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  renderer.setAnimationLoop(() => {
    const speed = reducedMotion.matches ? 0 : args.speed
    mesh.rotation.x += speed * 0.004
    mesh.rotation.y += speed * 0.008
    renderer.render(scene, camera)
  })

  // A click reports only when it lands on the shape.
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const hits = (event: PointerEvent) => {
    const box = renderer.domElement.getBoundingClientRect()
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    return raycaster.intersectObject(mesh).length > 0
  }
  const onClick = (event: PointerEvent) => {
    if (args.clickable && hits(event)) onPick()
  }
  const onMove = (event: PointerEvent) => {
    renderer.domElement.style.cursor = args.clickable && hits(event) ? 'pointer' : ''
  }
  renderer.domElement.addEventListener('click', onClick as EventListener)
  renderer.domElement.addEventListener('pointermove', onMove)

  return {
    update: (next) => {
      if (next.shape !== args.shape) {
        mesh.geometry.dispose()
        mesh.geometry = makeGeometry(THREE, next.shape)
      }
      material.color.set(next.color)
      material.wireframe = next.wireframe
      args = next
    },
    dispose: () => {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      renderer.domElement.removeEventListener('click', onClick as EventListener)
      renderer.domElement.removeEventListener('pointermove', onMove)
      mesh.geometry.dispose()
      material.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

/** Renders a spinning Three.js shape into the element, and reports each click on the shape. */
export const RenderScene3D = Mount.makeStream('RenderScene3D', { args: SceneArgs }, (node: HTMLElement, initial, changes) =>
  Stream.callback<'picked'>(
    Effect.fnUntraced(function* (queue) {
      const THREE = yield* Effect.promise(() => import('three'))
      const handle = yield* Effect.acquireRelease(
        Effect.sync(() => {
          try {
            return createScene(THREE, node, initial, () => Queue.offerUnsafe(queue, 'picked'))
          } catch {
            // No WebGL (an old browser, or a locked-down machine): say so in
            // the box instead of failing the preview.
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

interface Scene3DProps {
  label: string
  shape: Shape
  color: Color
  speed: number
  wireframe: boolean
  height: number
  action?: unknown
}

export const Scene3D = defineComponent({
  name: 'Scene3D',
  description:
    'A spinning 3D shape rendered with Three.js. `shape`: cube|sphere|torus|knot|cone|icosahedron. `speed` 0–10 (0 stops it). `action` runs when the user clicks the shape. Bind `shape`, `color`, `speed` or `wireframe` to $variables to drive it from other controls.',
  props: z.object({
    label: z.string(),
    shape: z.enum(SHAPES).default('knot'),
    color: color(),
    speed: z.number().min(0).max(10).default(3),
    wireframe: z.boolean().default(false),
    height: z.number().default(260),
    action: action(),
  }),
  component: ({ props, h, triggerAction, statementId }: ComponentRenderProps<Scene3DProps>) => {
    const sceneAction = asAction(props.action)
    return h.div
      .key(statementId ?? props.label)
      .class('nui-scene3d')
      .attrs({ role: 'img', 'aria-label': props.label, style: `height: ${props.height}px` })
      .onMount(
        RenderScene3D({
          shape: SHAPES.includes(props.shape) ? props.shape : 'knot',
          color: COLOR_HEX[props.color] ?? COLOR_HEX.primary,
          speed: Math.max(0, Math.min(10, Number(props.speed) || 0)),
          wireframe: props.wireframe === true,
          clickable: sceneAction !== undefined,
        }).pipe(Mount.map(() => triggerAction(props.label, undefined, sceneAction))),
      )
  },
})
