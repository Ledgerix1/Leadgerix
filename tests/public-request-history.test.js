import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getUserPublicRequest,
  listUserPublicRequests,
  userPublicRequestSummary,
} from "../supabase/functions/_shared/publicRequestHistory.js";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";

function createClient({ requests = [], events = [], errors = {} } = {}) {
  const queries = [];
  const client = {
    from(table) {
      const query = { table, filters: [], orders: [], selected: "", range: null };
      queries.push(query);
      const builder = {
        select(fields) { query.selected = fields; return builder; },
        eq(field, value) { query.filters.push([field, value]); return builder; },
        in(field, values) { query.filters.push([field, values]); return builder; },
        order(field, options) { query.orders.push([field, options]); return builder; },
        range(start, end) { query.range = [start, end]; return builder; },
        maybeSingle() { return Promise.resolve(errors[table]
          ? { data: null, error: errors[table] }
          : { data: getRows(query)[0] ?? null, error: null }); },
        then(resolve, reject) { return Promise.resolve(errors[table]
          ? { data: null, error: errors[table] }
          : { data: getRows(query), error: null }).then(resolve, reject); },
      };
      return builder;
    },
  };

  function getRows(query) {
    let rows = [...(query.table === "public_requests" ? requests : events)];
    for (const [field, value] of query.filters) {
      rows = rows.filter((row) => Array.isArray(value) ? value.includes(row[field]) : row[field] === value);
    }
    for (const [field, options] of query.orders) {
      rows.sort((left, right) => {
        const comparison = String(left[field]).localeCompare(String(right[field]));
        return options.ascending ? comparison : -comparison;
      });
    }
    if (query.range) rows = rows.slice(query.range[0], query.range[1] + 1);
    return rows;
  }

  return { client, queries };
}

function makeRequest(id, authUserId, type, createdAt) {
  return {
    id,
    submitter_auth_user_id: authUserId,
    request_type: type,
    reference_code: `LX-${id}`,
    category: "General enquiry",
    subject: `Subject ${id}`,
    message: `Description for ${id}`,
    status: "IN_PROGRESS",
    created_at: createdAt,
    updated_at: createdAt,
    email: "private@example.com",
    internal_note: "Never expose this field",
  };
}

test("history lists only the verified user's enquiry types and uses stable pagination", async () => {
  const requests = Array.from({ length: 12 }, (_, index) => makeRequest(
    `a-${String(index).padStart(2, "0")}`,
    ownerId,
    "contact",
    new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  ));
  requests.push(makeRequest("other-user", otherId, "contact", "2026-12-01T00:00:00.000Z"));
  requests.push(makeRequest("complaint", ownerId, "complaint", "2026-11-01T00:00:00.000Z"));
  const { client, queries } = createClient({ requests });

  const firstPage = await listUserPublicRequests(client, ownerId, "enquiries", 0, 10);
  assert.equal(firstPage.error, null);
  assert.equal(firstPage.data.requests.length, 10);
  assert.equal(firstPage.data.nextOffset, 10);
  assert.equal(firstPage.data.requests[0].id, "a-11");
  assert.ok(firstPage.data.requests.every((item) => item.type === "contact"));
  assert.ok(firstPage.data.requests.every((item) => !("email" in item) && !("internal_note" in item)));
  assert.deepEqual(queries[0].filters, [
    ["submitter_auth_user_id", ownerId],
    ["request_type", ["contact", "support"]],
  ]);

  const secondPage = await listUserPublicRequests(client, ownerId, "enquiries", firstPage.data.nextOffset, 10);
  assert.equal(secondPage.data.requests.length, 2);
  assert.equal(secondPage.data.nextOffset, null);
  assert.deepEqual(secondPage.data.requests.map((item) => item.id), ["a-01", "a-00"]);
});

test("complaint history includes complaints and excludes enquiries", async () => {
  const { client, queries } = createClient({ requests: [
    makeRequest("complaint", ownerId, "complaint", "2026-10-01T00:00:00.000Z"),
    makeRequest("contact", ownerId, "contact", "2026-10-02T00:00:00.000Z"),
  ] });

  const result = await listUserPublicRequests(client, ownerId, "complaints", 0, 10);
  assert.deepEqual(result.data.requests.map((item) => item.type), ["complaint"]);
  assert.deepEqual(queries[0].filters, [
    ["submitter_auth_user_id", ownerId],
    ["request_type", ["complaint"]],
  ]);
});

test("empty history and backend errors are returned without changing ownership scope", async () => {
  const empty = await listUserPublicRequests(createClient().client, ownerId, "complaints", 0, 10);
  assert.deepEqual(empty.data, { requests: [], nextOffset: null });
  assert.equal(empty.error, null);

  const error = { message: "Database unavailable" };
  const failed = await listUserPublicRequests(createClient({ errors: { public_requests: error } }).client, ownerId, "enquiries", 0, 10);
  assert.equal(failed.data, null);
  assert.equal(failed.error, error);
});

test("request details enforce ownership and expose only real status events", async () => {
  const request = makeRequest("owned", ownerId, "complaint", "2026-10-01T00:00:00.000Z");
  const foreignRequest = makeRequest("foreign", otherId, "complaint", "2026-10-02T00:00:00.000Z");
  const events = [{
    public_request_id: "owned",
    previous_status: "OPEN",
    new_status: "IN_PROGRESS",
    changed_at: "2026-10-03T12:00:00.000Z",
    private_note: "Never expose this field",
  }];
  const { client, queries } = createClient({ requests: [request, foreignRequest], events });

  const foreign = await getUserPublicRequest(client, ownerId, "foreign");
  assert.equal(foreign.data, null);
  assert.equal(queries.length, 1, "status history is not queried for another user's request");
  assert.ok(queries[0].filters.some(([field, value]) => field === "submitter_auth_user_id" && value === ownerId));

  const owned = await getUserPublicRequest(client, ownerId, "owned");
  assert.equal(owned.data.status, "IN_PROGRESS");
  assert.deepEqual(owned.data.statusHistory, [{
    previousStatus: "OPEN",
    newStatus: "IN_PROGRESS",
    changedAt: "2026-10-03T12:00:00.000Z",
  }]);
  assert.ok(!("email" in owned.data) && !("internal_note" in owned.data.statusHistory[0]));
  assert.equal(queries[1].selected.includes("email"), false);
  assert.equal(queries[2].selected.includes("private_note"), false);
});

test("request summaries truncate long descriptions and omit private columns", () => {
  const summary = userPublicRequestSummary(makeRequest("long", ownerId, "contact", "2026-10-01T00:00:00.000Z"));
  assert.equal(summary.summary, "Description for long");
  assert.ok(!("email" in summary) && !("internal_note" in summary));
  const longSummary = userPublicRequestSummary({ ...makeRequest("long", ownerId, "contact", "2026-10-01T00:00:00.000Z"), message: "x".repeat(200) });
  assert.equal(longSummary.summary.length, 178);
});
