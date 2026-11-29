import "./graph.css"

const STATES = ["pending", "blocked", "scheduled", "running", "paused", "completed", "failed", "cancelled", "skipped"] as const

function diagnosticText(value: Readonly<Record<string, unknown>>): string {
  const message = value["message"]
  if (typeof message === "string") return message
  const code = value["code"]
  return typeof code === "string" ? code : "DAG diagnostic"
}

function historyText(value: Readonly<Record<string, unknown>>): string {
  const generation = value["generation"]
  const at = value["at"]
  const summary = value["summary"]
  return [
    typeof generation === "number" ? `Generation ${generation}` : "Definition amended",
    typeof at === "string" ? new Date(at).toLocaleString() : undefined,
    typeof summary === "string" ? summary : undefined,
  ].filter((part): part is string => part !== undefined).join(" · ")
}

export function GraphLegend() {
  return (
    <div className="graph-legend" aria-label="Graph node states">
      {STATES.map((state) => <span key={state}><i className={`graph-legend__${state}`} />{state}</span>)}
    </div>
  )
}

export function GraphDetails({
  diagnostics,
  amendHistory,
}: {
  readonly diagnostics: readonly Readonly<Record<string, unknown>>[]
  readonly amendHistory: readonly Readonly<Record<string, unknown>>[]
}) {
  return (
    <>
      <section className="graph-diagnostics" aria-labelledby="graph-diagnostics-title">
        <h2 id="graph-diagnostics-title">Diagnostics</h2>
        {diagnostics.length === 0
          ? <p>No diagnostics recorded.</p>
          : <ul>{diagnostics.map((item, index) => <li key={`${index}-${diagnosticText(item)}`}>{diagnosticText(item)}</li>)}</ul>}
      </section>
      <section className="graph-history" aria-labelledby="graph-history-title">
        <h2 id="graph-history-title">Amend history</h2>
        {amendHistory.length === 0
          ? <p>No amendments recorded.</p>
          : <ol>{amendHistory.map((item, index) => <li key={`${index}-${historyText(item)}`}>{historyText(item)}</li>)}</ol>}
      </section>
    </>
  )
}
