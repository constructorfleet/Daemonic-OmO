export interface LaunchAgentPlistOptions {
  readonly bunPath: string
  readonly entryPath: string
  readonly daemonHome: string
  readonly userHome: string
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

export function renderLaunchAgentPlist({ bunPath, entryPath, daemonHome, userHome }: LaunchAgentPlistOptions): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.omo-daemonic.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(bunPath)}</string>
    <string>${xml(entryPath)}</string>
    <string>serve</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xml(`${userHome}/.bun/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`)}</string>
    <key>OMO_DAEMONIC_HOME</key>
    <string>${xml(daemonHome)}</string>
  </dict>
  <key>StandardOutPath</key>
  <string>${xml(`${daemonHome}/logs/daemon.out.log`)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(`${daemonHome}/logs/daemon.err.log`)}</string>
</dict>
</plist>
`
}
