export type DenialCode =
  | 'no_access'
  | 'not_permitted'
  | 'self_approval'
  | 'already_decided'
  | 'already_signed'
  | 'invalid_input'
  | 'not_found';

export class PlatformDenied extends Error {
  constructor(
    readonly code: DenialCode,
    message: string,
  ) {
    super(message);
  }

  get httpStatus(): number {
    if (this.code === 'invalid_input') return 400;
    if (this.code === 'not_found') return 404;
    if (this.code === 'already_decided' || this.code === 'already_signed') return 409;
    return 403;
  }
}
