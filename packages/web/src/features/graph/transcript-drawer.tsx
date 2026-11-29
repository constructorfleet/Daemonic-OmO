import { useEffect, useRef, useState } from "react"
import type { FormEvent, KeyboardEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createApiClient } from "../../lib/api"
import { useModalScrollLock } from "../../lib/modal-scroll-lock"
import { assertNever } from "../../lib/project-activity-model"
import {
  applyTranscriptFrame,
  parseTranscriptState,
  prependTranscriptPage,
} from "../transcript/model"
import type { TranscriptState } from "../transcript/model"
import { TranscriptPane } from "../transcript/transcript-pane"
import type { GraphNode } from "./graph-model"
import "./transcript-drawer.css"
import "../transcript/transcript.css"

const api = createApiClient()

type TranscriptDrawerProps = {
  readonly node: GraphNode
  readonly projectId: string
  readonly agentDirHash: string | undefined
  readonly owningThread: string | undefined
  readonly stream: ReturnType<typeof import("../../lib/stream").createStreamStore>
  readonly onClose: () => void
}

function transcriptDocId(node: GraphNode, projectId: string, agentDirHash: string | undefined): string | null {
  if (node.data.taskId !== undefined) return `task:${projectId}:${node.data.taskId}`
  if (node.data.sessionId !== undefined && agentDirHash !== undefined) {
    return `session:${agentDirHash}:${node.data.sessionId}`
  }
  return null
}

function trapDialogFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "Tab") return
  const dialog = event.currentTarget
  const focusable = [...dialog.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )]
  const first = focusable[0]
  const last = focusable.at(-1)
  if (first === undefined || last === undefined) return
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

export function TranscriptDrawer({
  node,
  projectId,
  agentDirHash,
  owningThread,
  stream,
  onClose,
}: TranscriptDrawerProps) {
  const queryClient = useQueryClient()
  useModalScrollLock(true)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null)
  const [expandedTurnId, setExpandedTurnId] = useState<string | null>(null)
  const [followLatest, setFollowLatest] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [message, setMessage] = useState("")
  const [sendingMessage, setSendingMessage] = useState(false)
  const [messageResult, setMessageResult] = useState<{
    readonly kind: "status" | "error"
    readonly text: string
  } | null>(null)
  const docId = transcriptDocId(node, projectId, agentDirHash)
  const transcript = useQuery({
    queryKey: ["transcript", docId],
    queryFn: async () => {
      if (docId === null) throw new TypeError("This graph node has no transcript document")
      return parseTranscriptState(await api.getDocument(docId))
    },
    enabled: docId !== null,
    staleTime: 0,
  })

  useEffect(() => {
    closeButton.current?.focus()
  }, [])
  useEffect(() => {
    if (docId === null || transcript.data === undefined) return
    void stream.subscribeDoc({ docId, epoch: transcript.data.epoch, rev: transcript.data.rev })
    const unlisten = stream.listenDoc(docId, (frame) => {
      const current = queryClient.getQueryData<TranscriptState>(["transcript", docId])
      if (current === undefined) return
      const updated = applyTranscriptFrame(current, frame)
      if (updated === null) void queryClient.invalidateQueries({ queryKey: ["transcript", docId] })
      else queryClient.setQueryData(["transcript", docId], updated)
    })
    return () => {
      unlisten()
      void stream.unsubscribeDoc(docId)
    }
  }, [docId, queryClient, stream, transcript.data?.epoch, transcript.data?.rev])

  async function loadOlder(): Promise<void> {
    const firstTurn = transcript.data?.snapshot.turns[0]
    if (docId === null || transcript.data === undefined || firstTurn === undefined) return
    setLoadingOlder(true)
    setPageError(null)
    try {
      const page = await api.getDocument(docId, { beforeTurn: firstTurn.id })
      queryClient.setQueryData<TranscriptState>(["transcript", docId], (current) =>
        current === undefined ? current : prependTranscriptPage(current, page) ?? current)
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Older transcript turns could not be loaded")
    } finally {
      setLoadingOlder(false)
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (owningThread === undefined || message.trim().length === 0 || sendingMessage) return
    setSendingMessage(true)
    setMessageResult(null)
    try {
      const result = await api.sendThreadMessage(owningThread, message, projectId)
      setMessage("")
      let resultText: string
      switch (result.delivery) {
        case "sent":
          resultText = "Message sent."
          break
        case "released":
          resultText = "Session resumed and message sent."
          break
        case "queued_offline":
          resultText = "Message queued for the next session start."
          break
        default:
          assertNever(result.delivery)
      }
      setMessageResult({
        kind: "status",
        text: resultText,
      })
    } catch (error) {
      setMessageResult({
        kind: "error",
        text: error instanceof Error ? error.message : "Message could not be sent",
      })
    } finally {
      setSendingMessage(false)
    }
  }

  return (
    <div
      className="graph-drawer-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="graph-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="graph-drawer-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            onClose()
          } else trapDialogFocus(event)
        }}
      >
        <header className="graph-drawer__header">
          <div>
            <h2 id="graph-drawer-title">{node.data.label}</h2>
            <p className="graph-run-summary">{node.data.status} transcript</p>
          </div>
          <button
            className="graph-drawer__close"
            type="button"
            aria-label="Close transcript"
            data-testid="graph-transcript-close"
            ref={closeButton}
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <div className="graph-drawer__body">
          {docId === null && <p role="status">No transcript is attached to this node.</p>}
          {owningThread !== undefined && (
            <form className="graph-message" onSubmit={(event) => void sendMessage(event)}>
              <label htmlFor="graph-message-text">Message owning session</label>
              <textarea
                id="graph-message-text"
                value={message}
                onChange={(event) => setMessage(event.currentTarget.value)}
                placeholder="Enter a message"
                rows={3}
              />
              <button className="graph-control" type="submit" disabled={sendingMessage || message.trim().length === 0}>
                {sendingMessage ? "Sending…" : "Send message"}
              </button>
              {messageResult !== null && <p role={messageResult.kind}>{messageResult.text}</p>}
            </form>
          )}
          {transcript.isPending && docId !== null && <p role="status">Loading transcript…</p>}
          {transcript.error !== null && <p role="alert">Transcript unavailable: {transcript.error.message}</p>}
          {pageError !== null && <p role="alert">{pageError}</p>}
          {transcript.data !== undefined && (
            <TranscriptPane
              api={api}
              state={transcript.data}
              selectedTurnId={selectedTurnId ?? transcript.data.snapshot.turns.at(-1)?.id ?? null}
              expandedTurnId={expandedTurnId}
              followLatest={followLatest}
              loadingOlder={loadingOlder}
              onSelectTurn={(turnId) => {
                setSelectedTurnId(turnId)
                setExpandedTurnId((current) => current === turnId ? null : turnId)
                setFollowLatest(false)
              }}
              onFollowLatest={() => setFollowLatest((current) => !current)}
              onLoadOlder={() => void loadOlder()}
            />
          )}
        </div>
      </section>
    </div>
  )
}
