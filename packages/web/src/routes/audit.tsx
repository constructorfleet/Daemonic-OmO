import { createFileRoute } from "@tanstack/react-router"
import { AuditPage } from "../lib/audit-page"

export const Route = createFileRoute("/audit")({
  component: AuditPage,
})
