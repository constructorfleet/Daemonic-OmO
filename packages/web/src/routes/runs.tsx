import { createFileRoute } from "@tanstack/react-router"
import { RunsPage } from "../lib/runs-page"

export const Route = createFileRoute("/runs")({
  component: RunsPage,
})
