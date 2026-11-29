import { createFileRoute } from "@tanstack/react-router"
import { AdminPage } from "../lib/admin-page"

export const Route = createFileRoute("/admin")({
  component: AdminPage,
})
