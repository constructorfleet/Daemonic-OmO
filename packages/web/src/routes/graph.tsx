import { createFileRoute } from "@tanstack/react-router"
import { GraphPageView } from "../features/graph/graph-page-view"

export const Route = createFileRoute("/graph")({
  component: GraphPageView,
})
