import type { Gateway } from "../../src/core/ports"
import { FakeGateway } from "./fakes"

export class CreateGate {
  #pending: Promise<void> | null = null
  #release: (() => void) | null = null

  pause(): void {
    if (this.#pending !== null) throw new Error("gateway create is already paused")
    this.#pending = new Promise<void>((resolve) => {
      this.#release = resolve
    })
  }

  async wait(): Promise<void> {
    const pending = this.#pending
    if (pending === null) return
    await pending
    this.#pending = null
    this.#release = null
  }

  release(): void {
    this.#release?.()
  }
}

export function gateGatewayCreate(gateway: FakeGateway, gate: CreateGate): Gateway {
  return {
    create: async (args) => {
      await gate.wait()
      return gateway.create(args)
    },
    send: (args) => gateway.send(args),
    read: (args) => gateway.read(args),
    list: (args) => gateway.list(args),
    interrupt: (args) => gateway.interrupt(args),
    close: (args) => gateway.close(args),
    setModel: (args) => gateway.setModel(args),
    bindCompletion: (args) => gateway.bindCompletion(args),
    ensureHost: (args) => gateway.ensureHost(args),
    sessionState: (thread) => gateway.sessionState(thread),
    releaseHold: (thread, text) => gateway.releaseHold(thread, text),
    onCompletion: (listener) => gateway.onCompletion(listener),
    probe: () => gateway.probe(),
  }
}
