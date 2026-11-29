import { createFileRoute } from "@tanstack/react-router"
import { SessionsPageView } from "../features/sessions/sessions-page-view"

type SessionsSearch = {
  readonly project?: string
  readonly projectId?: string
  readonly session?: string
  readonly sessionId?: string
  readonly thread?: string
}

export const Route = createFileRoute("/sessions")({
  validateSearch: (search: Record<string, unknown>): SessionsSearch => ({
    ...(typeof search["projectId"] === "string"
      ? { projectId: search["projectId"] }
      : typeof search["project"] === "string" ? { project: search["project"] } : {}),
    ...(typeof search["sessionId"] === "string"
      ? { sessionId: search["sessionId"] }
      : typeof search["session"] === "string" ? { session: search["session"] } : {}),
    ...(typeof search["thread"] === "string" ? { thread: search["thread"] } : {}),
  }),
  component: SessionsRoute,
})

function SessionsRoute() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const projectId = search.projectId ?? search.project
  const sessionId = search.sessionId ?? search.session
  const thread = search.thread
  const onProjectChange = (nextId: string): void => {
    if (search.projectId !== undefined) {
      void navigate({ search: { projectId: nextId } })
    } else {
      void navigate({ search: { project: nextId } })
    }
  }
  return (
    <SessionsPageView
      key={`${projectId ?? ""}:${sessionId === undefined ? `thread:${thread ?? ""}` : `session:${sessionId}`}`}
      {...(projectId === undefined ? {} : { projectId })}
      {...(sessionId === undefined ? {} : { sessionId })}
      {...(thread === undefined ? {} : { thread })}
      onProjectChange={onProjectChange}
    />
  )
}
