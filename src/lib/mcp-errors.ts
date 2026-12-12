// Turns a database error into text that is safe to hand to the MCP client, and
// so to the model. Raw Postgres messages can name constraints, indexes, tables
// and columns; the caller logs those on the server instead. Import-free so it
// can be unit-tested with `node --test`.

export interface ToolError {
  code?: string;
  message?: string;
}

const GENERIC_MESSAGE = "The request could not be completed. Try again later.";

// Keyed by SQLSTATE. A Map, so a code such as "constructor" cannot match an
// inherited property.
const MESSAGES: ReadonlyMap<string, string> = new Map([
  ["28000", "The MCP token is invalid or has been revoked."],
  ["P0002", "The project, action or entry was not found."],
  [
    "40001",
    "This entry was edited since you last read it. Call read_project again and retry with the current updated_at.",
  ],
  [
    "23505",
    "This project already has an open action (pending or in progress). Finish it before creating or reopening another.",
  ],
  ["23514", "A value was rejected by a database rule. Check status, confidence and the required fields."],
  ["23503", "The request refers to something that does not exist."],
  ["22P02", "A value has an invalid format."],
]);

export function describeToolError(error: ToolError): string {
  return (error.code !== undefined && MESSAGES.get(error.code)) || GENERIC_MESSAGE;
}
