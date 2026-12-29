/** A business-rule violation. The server maps `status` to the HTTP status code. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 409,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
