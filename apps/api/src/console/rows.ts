/** Rows of a raw statement: postgres-js answers with the array itself, pglite
 *  with an object that holds it. */
export function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}
