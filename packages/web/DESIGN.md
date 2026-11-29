# Web app design

## 0. Research Log

- Existing product reference: the `omo-agent-viewer` palette in `viewer-model.ts`; reused because Todo 6 explicitly carries the viewer's dark palette into the web shell.
- Spatial reference: StyleGallery `fixed-sidenav-shell` pattern, https://github.com/changeroa/StyleGallery/blob/main/patterns/viewport-shell/fixed-sidenav-shell.md.

## 1. Color

The application keeps the established viewer palette in dark mode. `tokens.css` is the source of truth for both system themes; light mode is selected by `prefers-color-scheme: light`.

| Role | Token | Dark | Light |
| --- | --- | --- | --- |
| Page and panel | `--color-panel` | `#0b1020` | `#f6f8fb` |
| Raised surface | `--color-surface` | `#141d33` | `#ffffff` |
| Selection | `--color-selection` | `#1b2a4a` | `#e5edf6` |
| Primary accent | `--color-accent` | `#8be9fd` | `#006781` |
| Assistant | `--color-assistant` | `#a5d6ff` | `#315f7c` |
| Muted | `--color-muted` | `#7c8aa5` | `#536274` |
| Tool | `--color-tool` | `#e0af68` | `#7a4f05` |
| Success | `--color-success` | `#9ece6a` | `#28623b` |
| Error | `--color-error` | `#f7768e` | `#a3293b` |
| Image | `--color-image` | `#cba6f7` | `#694a91` |
| Navigation | `--color-rail` | `#7aa2f7` | `#385e96` |
| Body text | `--color-text` | `#cbd5e1` | `#293342` |
| Headings | `--color-heading` | `#e7edf7` | `#121a26` |
| Divider | `--color-hairline` | `#34405e` | `#c4ceda` |
| Control edge | `--color-control-edge` | `#596783` | `#7a879a` |
| Focus | `--color-focus` | `#8be9fd` | `#005fcc` |
| Overlay scrim | `--color-scrim` | `#000000` | `#121a26` |

## 2. Typography

Use the platform sans-serif stack. Text utilities map to the semantic scale in `tokens.css`; the compact scale preserves readable body and supporting text instead of shrinking it to fit.

| Role | Wide screens | Compact screens (30rem and narrower) |
| --- | --- | --- |
| Caption | 14 px | 16 px |
| Body | 16 px | 18 px |
| Section title | 20 px | 24 px |
| Page title | 28 px | 32 px |
| Display | 40 px | 40 px |

## 3. Spacing and layout

Spacing follows a 4 px scale. The desktop shell uses a fixed side navigation and a bounded main scroll region. At compact widths, navigation moves above the content as a two-column grid and the document is the only vertical scroll owner.

Layout: Application shell - stable navigation beside a changing page, with header status/actions stacking when the workspace cannot hold both in one row -> fixed-sidenav-shell (https://github.com/changeroa/StyleGallery/blob/main/patterns/viewport-shell/fixed-sidenav-shell.md); scroll owners: `main.workspace__content` on wide screens, `primary-nav` only when links exceed the sidebar height, and `document` on compact screens; anti-patterns: no horizontal document overflow, no nested same-direction scroll regions, no visual ordering that differs from DOM order.

Layout: Projects list - registered and discovered project rows in one reading column -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no nested same-direction scroll regions, task rows stay inside their project row, no card nesting.

Layout: Project settings - one stacked form column within the project page -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no nested form scroller, confirmation remains modal.

Layout: Sign-in - left-aligned purpose and one provider action -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no centered splash, no provider choices the daemon does not support.

Layout: Project registration - stacked directory and optional name fields in the projects page -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no nested form scroller, fields stay in source order.

Layout: Full-access confirmation - centered dialog over the project settings form -> fixed-sidenav-shell; scroll owner: dialog content only when necessary; anti-patterns: one dialog at a time, visible Cancel action, no page scroll while open.

Layout: Account menu - anchored action on wide screens and a bottom sheet on compact screens -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no compact-width popover, no competing overlay.

Layout: Sessions - task tree beside transcript detail, with matched Gateway controls in the detail column -> fixed-sidenav-shell with a list-detail region (https://github.com/changeroa/StyleGallery/blob/main/patterns/viewport-shell/fixed-sidenav-shell.md); scroll owner: `main.workspace__content`; the todo list owns its bounded inner scroll; anti-patterns: no horizontal overflow, no competing transcript scroller, no hidden selected item, no Gateway controls for a missing session root.

Layout: Graph - mode and project controls above one pannable graph region with a transcript drawer -> fixed-sidenav-shell with a list-detail region (https://github.com/changeroa/StyleGallery/blob/main/patterns/viewport-shell/fixed-sidenav-shell.md); scroll owner: `main.workspace__content`; the graph canvas owns two-dimensional pan and zoom, initially framing a central connected pair or central node with concise guidance and a full-graph Fit View control; the transcript drawer owns its content scroll and locks page scrolling while open; anti-patterns: no nested page scroller, no page-level horizontal overflow, preserve graph controls and content order on compact screens.

Layout: Schedules - project selector and schedule list followed by an in-flow create/edit form and preview, with history beneath the selected schedule -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no client-side cron evaluation, no nested same-direction scrollers, no card nesting.

Layout: Loops - project selector and loop list followed by the selected loop's iteration timeline and remaining budgets, with creation fields in source order -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no nested same-direction scrollers, no card nesting, no decorative progress metrics.

Layout: OmO schedules - runner status followed by native schedule rows with inline cancellation outcome -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no popover, no nested same-direction scrollers, no hidden manual command after cancellation failure.

Layout: Run launcher - project-scoped form in a modal overlay -> centered overlay; scroll owner: dialog content only when needed; anti-patterns: no page scroll while open, no permission-preset selector, no launch state before the API responds.

Layout: Runs - filterable run table with an inline selected-run detail -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no optimistic state, no clipped branch paths, no nested same-direction scroll regions.

Layout: Audit - action history with filters above a readable event list -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no hidden actor or action values, no admin user filter for members.

Layout: Transcript controls - composer and thread actions grouped with the selected transcript -> fixed-sidenav-shell; scroll owner: transcript region on wide screens and `document` on compact screens; the close confirmation owns its content scroll and locks page scrolling while open; anti-patterns: unsupported controls stay disabled with their reason available as a tooltip.

Layout: Settings - one stacked form for the signed-in user's defaults -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no nested form scroller, no hidden limits or settings.

Layout: Admin - user table and provisioning form in one reading column, with compatibility checks below -> fixed-sidenav-shell; scroll owner: `main.workspace__content` on wide screens and `document` on compact screens; anti-patterns: no credential values, no nested table scroller, no destructive action without confirmation.

## 4. Components

`AppShell` owns primary navigation, the account menu, the compatibility status region, and the active route heading. `ProjectActivity` owns task counts, task rows, and the running-runs count for one project. `EmptyState` owns the title, current data state, and next-step guidance for a route. Each component uses the shared semantic tokens and native HTML controls.

`SessionsExplorer` owns project selection and the main-session/task tree. `TodoPane` owns the selected session's latest todo report. `TranscriptPane` owns paged turn summaries, expanded turn bodies, and transcript images; all use the viewer-derived semantic color tokens.

Todo 23 adds `RunLauncher` (form state and API-confirmed submission), `RunList` (filters and server-backed run rows), `RunDetail` (cancel and retry), `ThreadControls` (capability-aware message and thread actions), `AuditList` (action/user filters), and `KillSwitch` (review, engage, and release states). Each composes native controls and the existing semantic tokens.

`GraphExplorer` owns graph mode, project and run selection, graph diagnostics, and the selected transcript drawer. `GraphCanvas` owns deterministic Dagre layout and React Flow pan and zoom. `TaskGraphNode` and `DagGraphNode` render task metadata and DAG status/activity from shared semantic tokens. `ThreadControls` appears only when a Gateway thread matches the viewed root session.

## 5. Screen brief: application shell

- Primary action: choose a primary navigation destination.
- Information priorities: current page title; whether route data is available; what event will populate the view.
- Left out on purpose: sample projects, sessions, users, metrics, fabricated connection state, and decorative badges.
- Required content: Projects, Sessions, Graph, Schedules, OmO schedules, Loops, Runs, Audit, Admin navigation; account menu; compatibility status region; a meaningful empty state on every route; an unknown-route message with a path back to Projects.
- The account menu offers Sign out; it does not display account details. The compatibility region states that daemon status appears after a connection is configured.

## 5.1 Screen brief: projects list

- Primary action: Register project.
- Information priorities: registered project names and task status counts; running run counts; discovered projects and their latest session.
- Left out on purpose: per-project metric tiles, duplicate project summaries, and fabricated task activity.
- Required content: registered and discovered projects, project name and directory, active or archived state, running/completed/stopped task counts, task rows with task name and status, running-runs count, Register project action, project settings action, compatibility status.
- Empty, loading, and error states remain next to the project list they describe. A task document updates the existing row through the single event stream.

## 5.2 Screen brief: project settings

- Primary action: Save settings.
- Information priorities: project directory; run limit and defaults; worktree and full-access choices.
- Left out on purpose: permission presets and settings that the canonical Project model does not support.
- Required content: maximum parallel runs, default model, default reasoning, worktree for ad-hoc runs, full-access loop-check opt-in, Save settings, Back to projects, save errors and success state.

## 5.3 Screen brief: sign-in

- Primary action: Continue with your identity provider.
- Information priorities: sign-in purpose; configured identity-provider action.
- Left out on purpose: provider choices the daemon does not support, account metrics, and unauthenticated project data.
- Required content: page title “Sign in”, identity-provider explanation, Continue with your identity provider link.

## 5.4 Screen brief: account menu

- Primary action: Sign out.
- Information priorities: account menu state; sign-out action; sign-out error if the request fails.
- Left out on purpose: placeholder account details presented as authenticated identity.
- Required content: keyboard-operable Account control, expanded state, Sign out action, in-menu error feedback.

## 5.5 Screen brief: project registration

- Primary action: Register project.
- Information priorities: project directory; optional project name.
- Left out on purpose: project fields not accepted by the API.
- Required content: visible Project directory and Project name labels, directory input, optional name input, Register project action, Cancel registration action, and request error feedback.

## 5.6 Screen brief: full-access confirmation

- Primary action: Confirm full access.
- Information priorities: the loop-check command capability; its permission boundary.
- Left out on purpose: an Enter-default confirmation or a second permission setting.
- Required content: confirmation title and explanation, Confirm full access, Cancel, Escape dismissal, and focus return to the checkbox.

## 5.7 Screen brief: sessions

- Primary action: select a session or task to inspect its transcript.
- Information priorities: project and root-session status counts; task ancestry, status and todo progress; the selected item's transcript and current turn.
- Left out on purpose: run lifecycle controls, graph navigation, duplicate summary cards, fabricated session activity, and Gateway controls for OmO-only or unmatched threads.
- Required content: project selector; root-session rows with truncated ids and status counts; task names, ancestry, status glyphs and colors, elapsed time; completed/running/stopped filters that retain selected and viewed rows; TODO done/total, Now, Next, phase progress and item states; hide-completed control; task heading with status, start, elapsed, category, agent type, model and task id; main-session heading with id and status counts; assistant, thinking, tool, result, error and child-error rows; turn selection rail and count; expanded thinking and exact tool arguments; up to three image previews with size and MIME captions; follow-latest, older-turn paging and read-budget controls; advertised Gateway message, model, interrupt and close actions only for a thread matched to the viewed root session; explicit missing-session-root feedback without transcript fallback; event-log errors; session-file-gone state; keyboard controls for selection, expansion, filters, todo visibility, scrolling, follow, pause and refresh.

## 5.8 Screen brief: graph

- Primary action: select a task or DAG node to inspect its transcript.
- Information priorities: the selected project's live task ancestry or DAG run; each node's status and relevant metadata; run diagnostics and history.
- Left out on purpose: DAG start, cancel, and retry controls; fabricated node activity; decorative metrics and duplicate run summaries.
- Required content: task and DAG graph modes; project selector; task ancestry from root session through child tasks; task name, status, elapsed time, and model; live task updates; DAG run picker with status and node counts; all DAG node states, edges, and wave groupings; critical path; diagnostics; per-node latest tool, last assistant line, and turn count; amend history; saved DAG definitions in read-only graph form; focused-view guidance with Fit View when the initial camera omits nodes; unsupported DAG format notice; selectable graph nodes that open the matching transcript; Message owning session for nodes with a send-capable owner; loading, empty, and error states.
- The task canvas uses task records and their ancestry. The DAG canvas uses the selected run document and live activity; saved definitions remain read-only.

## 5.9 Screen brief: schedules

- Primary action: Create schedule.
- Information priorities: schedules for the selected project with state and next fire; the selected schedule's trigger, target and server-generated next-fire preview; recent run results and skipped-slot events.
- Left out on purpose: client-computed cron dates, duplicate summary tiles, and fabricated history.
- Required content: project selector; schedule name; cron, interval and one-shot triggers; IANA timezone; run or loop target; RunSpec prompt, model, reasoning and timeout; overlap policy; misfire policy and grace period; optional end time and max fires; server preview of the next ten fires with DST notes; an explanation in the empty preview until the draft has a valid trigger; pause/resume/fire-now actions; schedule history including runs and `slots_skipped`; request and action errors.

## 5.10 Screen brief: loops

- Primary action: Create loop.
- Information priorities: loops for the selected project and their state; the selected loop's iteration timeline and stop reason; remaining iteration, wall-time and consecutive-failure budgets.
- Left out on purpose: guessed budget defaults, duplicate totals, and fabricated iteration output.
- Required content: project selector; RunSpec prompt, model, reasoning and timeout; marker, goal and check-done predicates; max iterations, max wall time, maximum consecutive failures, cadence, backoff, session mode and carry-forward bytes; config-derived defaults when fields are omitted; each iteration's run state, duration, done-check output and marker result; remaining budgets; stop reason; cancel action and request errors.

## 5.11 Screen brief: OmO schedules

- Primary action: Cancel an active OmO schedule.
- Information priorities: whether an OmO schedule runner will fire jobs; each job's state, due time and cadence; cancellation outcome and manual command when OmO rejects cancellation.
- Left out on purpose: fabricated jobs, hidden stale-runner status, and actions the omo API does not expose.
- Required content: runner badge when `willFire` is false; runner live and total counts; job prompt preview, state, due time, cadence, fire count, last result and session link; cancel action; 503 error message and copyable manual command.

## 5.12 Screen brief: run launcher

- Primary action: Start agent.
- Information priorities: prompt; selected model and reasoning; worktree choice; agent-dir default permission mode.
- Left out on purpose: permission preset choices and fabricated launch progress.
- Required content: project context; prompt textarea; model and reasoning inputs; read-only "agent-dir default" permission mode; worktree checkbox defaulted from project settings; Cancel and Start agent actions; API error or server-confirmed run link.

## 5.13 Screen brief: runs

- Primary action: open a run's transcript.
- Information priorities: run state and trigger; project and start time; duration, branch/worktree, transcript link, orphan-child warning.
- Left out on purpose: client-invented state transitions and automatic worktree deletion.
- Required content: project, state, and trigger filters; state, trigger, started, duration, branch/worktree columns; transcript link; run detail; Cancel and Retry when supported; copyable `git worktree remove <path>` instructions only.

## 5.14 Screen brief: audit

- Primary action: inspect an audit entry.
- Information priorities: action and time; actor; affected entity and details.
- Left out on purpose: unsupported user filtering for members and duplicated summaries.
- Required content: action filter; admin-only user filter; audit rows from the server; loading, empty, and error states.

## 5.15 Screen brief: transcript controls

- Primary action: send a message to the thread.
- Information priorities: message and delivery mode; supported thread actions; control availability.
- Left out on purpose: controls the thread does not advertise and success states before the API responds.
- Required content: auto/steer/follow_up mode; message composer; Interrupt, confirmed Close with an editable shutdown-wait duration, and Set model actions; unsupported controls disabled with an explanatory tooltip; server response or error feedback.

## 5.16 Screen brief: kill switch

- Primary action: stop the signed-in user's runs.
- Information priorities: runs the action will cancel; spawn hold state; release action while held.
- Left out on purpose: hidden target scope or a launchable state while a hold is active.
- Required content: header control; confirmation listing affected runs; server-confirmed hold state; a `[data-testid=kill-switch-release]` Release button while held.

## 5.17 Screen brief: Settings and Admin

- Settings primary action: Save settings. Priorities: read and run defaults; loop budgets and policies; timezone. Left out: system hard-cap editing.
- Settings required content: run concurrency and timeout, observer read budget, loop defaults, overlap and misfire policies, model, reasoning, timezone, save feedback.
- Admin primary action: Provision user. Priorities: account identity and role; agent directory and provider readiness; compatibility checks. Left out: provider credentials and unrelated daemon metrics.
- Admin required content: users table with email, role, agent directory, provider readiness and last login; provisioning fields for issuer, subject, email and agent directory; role and allowed-roots editing; confirmed agent-directory change with the machine-side `OMO_CODING_AGENT_DIR="<dir>" omo auth login` instruction; compatibility report table.
- Reusable primitives: stacked labeled form controls with idle, submitting, success and error states; data table with loading, empty and error states; confirmation dialog with cancel, confirm, Escape dismissal and focus return.

## 6. Interaction and accessibility

Navigation uses links with an active-page marker. The account menu is a keyboard-operable button with an exposed expanded state and a Sign out menu item. Focus rings use the focus token, carets use the accent token, and placeholders use the muted token. Enabled links, buttons, and native form controls have immediate, distinct hover and pressed feedback using the surface, selection, accent, rail, error, and heading tokens. Hover applies only to hover-capable fine pointers; touch receives pressed feedback without sticky hover. Compact navigation preserves source and focus order. System light and dark appearances use the same semantic roles and layout.

## 7. Motion and surfaces

No animation, blur, or decorative elevation is used in this operational shell. Surfaces use the existing viewer palette and neutral separators.

## 8. Accepted debt

The `/api/v1/omo/schedules` response omits `lastFiredAt` and `lastError`; the OmO schedules view labels those values unavailable instead of inventing them.
