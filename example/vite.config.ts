import { defineConfig } from 'vite'

export default defineConfig({
  // effect-ui-openui is linked from `..`, which has its own node_modules. One
  // copy of the runtime must serve both the app and the library.
  resolve: { dedupe: ['@effect/ui', 'effect'] },
})
