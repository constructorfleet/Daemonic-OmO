import { OAuth2Server } from "oauth2-mock-server"

// oauth2-mock-server copies the form-encoded Basic username into `aud`
// without decoding it, so the test client id stays alphanumeric.
export const CLIENT_ID = "omodaemonictest"

export interface Identity {
  readonly sub: string
  readonly email?: string
  readonly email_verified?: boolean
  readonly name?: string
  readonly groups?: readonly string[]
  readonly nonce?: string
}

export class MockIdp {
  identity: Identity = { sub: "johndoe" }

  private constructor(readonly server: OAuth2Server) {}

  static async start(port = 0): Promise<MockIdp> {
    const server = new OAuth2Server()
    await server.issuer.keys.generate("RS256")
    await server.start(port, "127.0.0.1")
    const idp = new MockIdp(server)
    server.service.on("beforeTokenSigning", (token: { payload: Record<string, unknown> }) => {
      Object.assign(token.payload, idp.identity)
    })
    return idp
  }

  get issuer(): string {
    const url = this.server.issuer.url
    if (url === undefined) throw new Error("mock issuer is not listening")
    return url
  }

  async stop(): Promise<void> {
    await this.server.stop()
  }
}
