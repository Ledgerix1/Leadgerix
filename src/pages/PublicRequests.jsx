import React, { useEffect, useMemo, useState } from "react";
import { Building2, Clock3, Mail, MessageSquareText, Phone, RefreshCw, UserRound } from "lucide-react";
import { getPublicRequest, listPublicRequests, updatePublicRequestStatus } from "../services/publicRequests.js";

const STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];

const statusLabel = (status) => ({
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
}[status] || status);

const requestTypeLabel = (type) => ({
  complaint: "Complaint",
  feedback: "Feedback",
  support: "Support request",
  contact: "Contact enquiry",
}[type] || type);

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function PublicRequests({ group, notify }) {
  const isFeedback = group === "complaints-feedback";
  const [requests, setRequests] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [error, setError] = useState("");
  const [detailsError, setDetailsError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    listPublicRequests(group)
      .then((rows) => {
        if (cancelled) return;
        const nextRequests = Array.isArray(rows) ? rows : [];
        setRequests(nextRequests);
        setSelectedId((currentId) => nextRequests.some((item) => item.id === currentId)
          ? currentId
          : nextRequests[0]?.id ?? null);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || "Unable to load requests.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [group, reloadKey]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedRequest(null);
      setSelectedStatus("");
      setDetailsError("");
      return undefined;
    }
    let cancelled = false;
    setDetailsLoading(true);
    setSelectedRequest(null);
    setDetailsError("");
    getPublicRequest(selectedId)
      .then((request) => {
        if (cancelled) return;
        setSelectedRequest(request);
        setSelectedStatus(request.status);
      })
      .catch((loadError) => {
        if (!cancelled) setDetailsError(loadError.message || "Unable to load request details.");
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedId, group, reloadKey]);

  const filteredRequests = useMemo(() => {
    const query = search.trim().toLowerCase();
    return requests.filter((request) => {
      if (statusFilter !== "ALL" && request.status !== statusFilter) return false;
      if (!query) return true;
      return [request.referenceCode, request.subject, request.name, request.category]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
  }, [requests, search, statusFilter]);

  const openCount = requests.filter((request) => request.status === "OPEN").length;
  const inProgressCount = requests.filter((request) => request.status === "IN_PROGRESS").length;

  const saveStatus = async () => {
    if (!selectedRequest || selectedStatus === selectedRequest.status) return;
    setSavingStatus(true);
    try {
      const updated = await updatePublicRequestStatus(selectedRequest.id, selectedStatus);
      setSelectedRequest(updated);
      setSelectedStatus(updated.status);
      setRequests((current) => current.map((request) => request.id === updated.id
        ? { ...request, status: updated.status, updatedAt: updated.updatedAt }
        : request));
      notify("Request status updated.");
    } catch (saveError) {
      notify(saveError.message || "Unable to update request status.", "danger");
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <section className="public-requests-dashboard" aria-label={isFeedback ? "Complaints and feedback dashboard" : "Enquiries dashboard"}>
      <div className="request-queue-summary">
        <article><span>Latest loaded</span><strong>{requests.length}</strong></article>
        <article className="request-summary-open"><span>Open</span><strong>{openCount}</strong></article>
        <article><span>In progress</span><strong>{inProgressCount}</strong></article>
      </div>

      <div className="request-queue-layout">
        <section className="request-queue-list-panel" aria-label={isFeedback ? "Complaints and feedback list" : "Enquiry list"}>
          <div className="request-queue-toolbar">
            <label className="request-search-label">
              <span className="sr-only">Search tickets</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tickets" />
            </label>
            <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="ALL">All statuses</option>
              {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
            </select>
            <button className="lx-icon-btn request-refresh" type="button" aria-label="Refresh requests" title="Refresh" onClick={() => setReloadKey((value) => value + 1)} disabled={loading}>
              <RefreshCw size={15} className={loading ? "request-refreshing" : ""} />
            </button>
          </div>

          {error ? <div className="request-queue-message request-queue-error" role="alert">{error}</div> : null}
          {loading && requests.length === 0 ? <div className="request-queue-message" role="status">Loading latest requests…</div> : null}
          {!loading && !error && filteredRequests.length === 0 ? (
            <div className="request-queue-message">
              <MessageSquareText size={22} />
              <strong>{requests.length ? "No matching tickets" : "No requests yet"}</strong>
              <span>{requests.length ? "Try a different search or status filter." : "New submissions will appear here, newest first."}</span>
            </div>
          ) : null}

          {filteredRequests.length > 0 && (
            <div className="request-queue-items" role="list" aria-label="Latest requests">
              {filteredRequests.map((request) => (
                <button
                  type="button"
                  role="listitem"
                  key={request.id}
                  className={`request-queue-item ${selectedId === request.id ? "selected" : ""}`}
                  onClick={() => setSelectedId(request.id)}
                  aria-current={selectedId === request.id ? "true" : undefined}
                >
                  <span className="request-queue-item-top">
                    <strong>{request.referenceCode}</strong>
                    <span className={`request-status request-status-${request.status.toLowerCase().replace("_", "-")}`}>{statusLabel(request.status)}</span>
                  </span>
                  <span className="request-queue-item-subject">{request.subject}</span>
                  <span className="request-queue-item-meta">{request.name} · {request.category}</span>
                  <span className="request-queue-item-date">{formatDate(request.createdAt)}</span>
                </button>
              ))}
            </div>
          )}
          <p className="request-queue-limit">Showing up to the latest 100 submissions.</p>
        </section>

        <section className="request-detail-panel" aria-label="Request details">
          {detailsLoading ? <div className="request-queue-message" role="status">Loading ticket details…</div> : null}
          {detailsError ? <div className="request-queue-message request-queue-error" role="alert">{detailsError}</div> : null}
          {!detailsLoading && !detailsError && !selectedRequest ? (
            <div className="request-queue-message request-detail-empty">
              <MessageSquareText size={22} />
              <strong>Select a ticket</strong>
              <span>Choose a request from the list to read its full details.</span>
            </div>
          ) : null}
          {!detailsLoading && !detailsError && selectedRequest && (
            <>
              <div className="request-detail-heading">
                <div>
                  <span className="request-detail-type">{requestTypeLabel(selectedRequest.type)} · {selectedRequest.category}</span>
                  <h2 id="request-queue-heading">{selectedRequest.subject}</h2>
                  <span className="request-detail-reference">{selectedRequest.referenceCode}</span>
                </div>
                <span className={`request-status request-status-${selectedRequest.status.toLowerCase().replace("_", "-")}`}>{statusLabel(selectedRequest.status)}</span>
              </div>

              <div className="request-status-editor">
                <label htmlFor="request-status-select">Ticket status</label>
                <select id="request-status-select" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)}>
                  {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
                </select>
                <button type="button" className="lx-btn-primary" disabled={savingStatus || selectedStatus === selectedRequest.status} onClick={saveStatus}>
                  {savingStatus ? "Saving…" : "Update status"}
                </button>
              </div>

              <div className="request-detail-contact">
                <DetailItem icon={UserRound} label="Submitted by" value={selectedRequest.name} />
                <DetailItem icon={Mail} label="Email" value={selectedRequest.email} href={`mailto:${selectedRequest.email}`} />
                <DetailItem icon={Building2} label="Organisation" value={selectedRequest.organisation} />
                <DetailItem icon={Phone} label="Phone" value={selectedRequest.phone} href={selectedRequest.phone ? `tel:${selectedRequest.phone}` : undefined} />
                <DetailItem icon={Clock3} label="Submitted" value={formatDate(selectedRequest.createdAt)} />
                <DetailItem icon={Clock3} label="Last updated" value={formatDate(selectedRequest.updatedAt)} />
                {selectedRequest.relatedReference ? <DetailItem icon={MessageSquareText} label="Related reference" value={selectedRequest.relatedReference} /> : null}
                {selectedRequest.satisfaction ? <DetailItem icon={MessageSquareText} label="Satisfaction rating" value={`${selectedRequest.satisfaction} / 5`} /> : null}
              </div>

              <div className="request-detail-message">
                <h3>Ticket details</h3>
                <p>{selectedRequest.message}</p>
              </div>
            </>
          )}
        </section>
      </div>
    </section>
  );
}

function DetailItem({ icon: Icon, label, value, href }) {
  if (!value) return null;
  return (
    <div className="request-detail-item">
      <span className="request-detail-icon"><Icon size={14} /></span>
      <span><small>{label}</small>{href ? <a href={href}>{value}</a> : <strong>{value}</strong>}</span>
    </div>
  );
}
