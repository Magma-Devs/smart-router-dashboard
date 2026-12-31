/** An answer for the caller: a status, a code the web can branch on and words
 *  a person can act on. */
export class ConsoleError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ConsoleError(404, "NOT_FOUND", `No such ${what}.`);
