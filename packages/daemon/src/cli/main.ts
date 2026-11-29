export { runDoctor } from "../doctor"
export type { DoctorCheck, DoctorProbe, DoctorReport } from "../doctor"
export { renderLaunchAgentPlist } from "./launchd"
export type { LaunchAgentPlistOptions } from "./launchd"
export { waitForReady, StartupReadinessError } from "./readiness"
export type { ReadinessOptions } from "./readiness"
import { runCli } from "./commands"

export { runCli }
if (import.meta.main) {
  void runCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`omo-daemonic: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
