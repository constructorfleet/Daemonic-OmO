import { ApiError } from "../../lib/api"

export const INVALID_CRON_MESSAGE = "trigger.expr must be a valid five-field cron expression"

export function isInvalidCronError(error: unknown): error is ApiError {
  return error instanceof ApiError &&
    error.code === "invalid_arguments" &&
    error.message === INVALID_CRON_MESSAGE
}
