import { useEffect, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createApiClient } from "../../lib/api"

const api = createApiClient()
const SETTINGS_QUERY_KEY = ["user-settings"] as const

export function useUserSettings(
  setError: (message: string | null) => void,
  refreshTranscript: () => Promise<void>,
) {
  const queryClient = useQueryClient()
  const [readBudget, setReadBudget] = useState(4_194_304)
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => api.getUserSettings(),
  })

  useEffect(() => {
    if (settings.data !== undefined) setReadBudget(settings.data.readBytes)
  }, [settings.data?.readBytes])

  async function updateReadBudget(readBytes: number): Promise<void> {
    setError(null)
    try {
      const updated = await api.updateUserSettings({ readBytes })
      queryClient.setQueryData(SETTINGS_QUERY_KEY, updated)
      setReadBudget(updated.readBytes)
      await refreshTranscript()
    } catch (error) {
      setError(error instanceof Error ? error.message : "Read budget could not be saved")
    }
  }

  return { readBudget, updateReadBudget }
}
