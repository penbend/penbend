import type { App } from 'vue'

// Preview-only dependencies, without booting the production application.
export default function setup(app: App) {
    app.provide('event', 'Atlas Studio')
}
