export const userRequestGroups = Object.freeze({
  enquiries: Object.freeze(["contact", "support"]),
  complaints: Object.freeze(["complaint"]),
});

export function userPublicRequestSummary(request) {
  const message = typeof request.message === "string" ? request.message : "";
  return {
    id: request.id,
    referenceCode: request.reference_code,
    type: request.request_type,
    category: request.category,
    subject: request.subject,
    summary: message.length > 180 ? `${message.slice(0, 177).trimEnd()}…` : message,
    status: request.status,
    createdAt: request.created_at,
    updatedAt: request.updated_at,
  };
}

export async function listUserPublicRequests(client, authUserId, group, offset, limit) {
  if (!Object.hasOwn(userRequestGroups, group)) throw new TypeError("Invalid user request history group.");
  const requestTypes = userRequestGroups[group];

  const { data, error } = await client.from("public_requests")
    .select("id, reference_code, request_type, category, subject, message, status, created_at, updated_at")
    .eq("submitter_auth_user_id", authUserId)
    .in("request_type", requestTypes)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit);
  if (error) return { data: null, error };

  const hasMore = data.length > limit;
  return {
    data: {
      requests: data.slice(0, limit).map(userPublicRequestSummary),
      nextOffset: hasMore ? offset + limit : null,
    },
    error: null,
  };
}

export async function getUserPublicRequest(client, authUserId, requestId) {
  const { data, error } = await client.from("public_requests")
    .select("id, reference_code, request_type, category, subject, message, status, created_at, updated_at")
    .eq("id", requestId)
    .eq("submitter_auth_user_id", authUserId)
    .maybeSingle();
  if (error || !data) return { data: null, error };

  const { data: events, error: historyError } = await client.from("public_request_status_history")
    .select("previous_status, new_status, changed_at")
    .eq("public_request_id", requestId)
    .order("changed_at", { ascending: true })
    .order("id", { ascending: true });
  if (historyError) return { data: null, error: historyError };

  return {
    data: {
      ...userPublicRequestSummary(data),
      message: data.message,
      statusHistory: events.map((event) => ({
        previousStatus: event.previous_status,
        newStatus: event.new_status,
        changedAt: event.changed_at,
      })),
    },
    error: null,
  };
}
