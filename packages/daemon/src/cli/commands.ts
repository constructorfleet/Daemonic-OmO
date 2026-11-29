import { CliError } from "./common"
import { runDaemonCommand } from "./daemon"
import { runUserCommand } from "./users"

export async function runCli(args: readonly string[]): Promise<void> {
  const [command, ...rest] = args
  if (command === "user") return runUserCommand(rest)
  if (command === "serve" || command === "install" || command === "uninstall" ||
    command === "start" || command === "stop" || command === "status" ||
    command === "open" || command === "doctor") {
    return runDaemonCommand(command, rest)
  }
  throw new CliError("usage: omo-daemonic <serve|install|uninstall|start|stop|status|open|doctor|user>")
}
