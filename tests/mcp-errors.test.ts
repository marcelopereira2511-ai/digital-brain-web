import { test } from "node:test";
import assert from "node:assert/strict";
import { describeToolError } from "../src/lib/mcp-errors.ts";

const RAW_MESSAGES = [
  'duplicate key value violates unique constraint "pending_actions_one_open_idx"',
  'new row for relation "project_summary_log" violates check constraint "project_summary_log_confidence_check"',
  'insert or update on table "pending_actions" violates foreign key constraint "pending_actions_project_id_fkey"',
  'invalid input syntax for type uuid: "x"',
  "MCP requires exactly one user in auth.users (found 2).",
];

test("known database errors become fixed messages that never repeat the raw text", () => {
  const codes = ["28000", "P0002", "23505", "23514", "23503", "22P02"];
  for (const code of codes) {
    for (const raw of RAW_MESSAGES) {
      const text = describeToolError({ code, message: raw });
      assert.ok(text.length > 0, code);
      assert.ok(!text.includes(raw), `${code} leaked: ${raw}`);
      assert.ok(!/constraint|relation|auth\.users|_idx|_fkey|_check/.test(text), `${code} mentions internals: ${text}`);
    }
  }
});

test("each known code keeps a message the caller can act on", () => {
  assert.match(describeToolError({ code: "28000", message: "x" }), /token/i);
  assert.match(describeToolError({ code: "P0002", message: "x" }), /not found/i);
  assert.match(describeToolError({ code: "23505", message: "x" }), /already has an open action/i);
  assert.match(describeToolError({ code: "23514", message: "x" }), /rejected/i);
  assert.match(describeToolError({ code: "40001", message: "x" }), /read_project again/i);
});

test("unknown, missing or server-side codes get one generic message", () => {
  const generic = describeToolError({ message: "anything" });
  assert.match(generic, /could not be completed/i);
  for (const code of ["P0001", "42501", "PGRST202", "XX000", "", undefined]) {
    assert.equal(describeToolError({ code, message: RAW_MESSAGES[4] }), generic, String(code));
  }
});

test("codes that collide with Object.prototype keys are not mistaken for known ones", () => {
  const generic = describeToolError({ message: "anything" });
  for (const code of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(describeToolError({ code, message: "x" }), generic, code);
  }
});
