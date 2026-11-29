import { useLayoutEffect } from "react"

let locks = 0
let restoreScroll: (() => void) | null = null

function lockScrollOwner(): () => void {
  const content = document.querySelector<HTMLElement>("main.workspace__content")
  const shellOwnsScroll = content !== null && getComputedStyle(content).overflowY !== "visible"
  const owner = shellOwnsScroll ? content : document.documentElement
  const previousOverflowY = owner.style.overflowY
  owner.style.overflowY = "hidden"
  if (shellOwnsScroll) return () => { owner.style.overflowY = previousOverflowY }

  const previousBodyOverflowY = document.body.style.overflowY
  document.body.style.overflowY = "hidden"
  return () => {
    owner.style.overflowY = previousOverflowY
    document.body.style.overflowY = previousBodyOverflowY
  }
}

export function useModalScrollLock(open: boolean): void {
  useLayoutEffect(() => {
    if (!open) return
    if (locks++ === 0) restoreScroll = lockScrollOwner()
    return () => {
      if (--locks === 0) {
        restoreScroll?.()
        restoreScroll = null
      }
    }
  }, [open])
}
