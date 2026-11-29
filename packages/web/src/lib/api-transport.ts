export interface ApiTransport {
  readonly request: (path: string, init?: RequestInit) => Promise<Response>
  readonly json: (response: Response) => Promise<unknown>
  readonly csrfHeaders: () => Promise<Headers>
}
