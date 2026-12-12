import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSentAt, localDateFields } from "../src/features/messages/date-time.ts";
test("explicit offsets represent different instants during the autumn repeated hour",()=>{
 assert.equal(parseSentAt("2026-10-25T02:30","+02:00"),"2026-10-25T00:30:00.000Z");
 assert.equal(parseSentAt("2026-10-25T02:30","+01:00"),"2026-10-25T01:30:00.000Z");
});
test("reject invalid dates and offsets without silently normalizing",()=>{
 for(const [date,offset] of [["2026-02-30T12:00","+00:00"],["2026-01-01T24:00","+00:00"],["2026-01-01T12:00","+14:30"],["", "+00:00"]]) assert.equal(parseSentAt(date,offset),null);
});
test("preserve seconds and milliseconds with explicit UTC offsets",()=>{
 assert.equal(parseSentAt("2024-02-29T23:59:12.123","-03:30"),"2024-03-01T03:29:12.123Z");
 assert.equal(parseSentAt("2026-01-01T12:00","+00:00"),"2026-01-01T12:00:00.000Z");
});
test("local edit fields round-trip the same instant",()=>{
 const instant="2026-10-25T01:30:12.123Z";const {wallTime,offset}=localDateFields(instant);
 assert.equal(parseSentAt(wallTime,offset),instant);
});
