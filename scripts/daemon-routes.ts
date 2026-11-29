import type { RouteDescription } from "../packages/daemon/src/api/routes.ts"
import { SCHEDULER } from "../packages/daemon/src/scheduler/scheduler.ts"
import { startE2eServer } from "../packages/daemon/test/support/e2e-server.ts"

export function renderRouteTable(routes: readonly RouteDescription[]): string {
  const rows = [...routes].toSorted((first, second) =>
    first.path.localeCompare(second.path) || first.method.localeCompare(second.method))
  return [
    "| Method | Path |",
    "| --- | --- |",
    ...rows.map(({ method, path }) => `| \`${method}\` | \`${path}\` |`),
  ].join("\n")
}

if (import.meta.main) {
  const server = await startE2eServer({ staticDir: null })
  try {
    console.log(renderRouteTable(server.app.routeTable))
  } finally {
    const scheduler = server.app.ctx.services.require(SCHEDULER)
    scheduler.stop()
    await scheduler.idle()
    await server.stop()
  }
}
