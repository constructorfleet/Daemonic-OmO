import { useEffect, useMemo } from "react"
import { useQuery, type QueryClient } from "@tanstack/react-query"
import { createApiClient } from "../../lib/api"
import { createStreamStore } from "../../lib/stream"

const api = createApiClient()

export function useAutomationStream(queryClient: QueryClient): void {
  const health = useQuery({ queryKey: ["health"], queryFn: () => api.health() })
  const stream = useMemo(() => createStreamStore({ queryClient, api }), [queryClient])

  useEffect(() => {
    if (health.data === undefined) return
    stream.start(health.data.headSeq)
  }, [health.data, stream])

  useEffect(() => () => stream.close(), [stream])
}
