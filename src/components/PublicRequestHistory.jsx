import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, ChevronDown, Clock3, RefreshCw } from "lucide-react";
import { getMyPublicRequest, listMyPublicRequests } from "../services/publicRequests.js";

const statusLabels = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function StatusBadge({ status }) {
  const label = statusLabels[status] ?? "Status unavailable";
  const className = String(status ?? "unknown").toLowerCase().replace(/[^a-z_]/g, "");
  return <span className={`public-request-status status-${className}`}>{label}</span>;
}

export default function PublicRequestHistory({ group, title, session, onNavigate, refreshKey = 0 }) {
  const [requests, setRequests] = useState([]);
  const [nextOffset, setNextOffset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [failedOffset, setFailedOffset] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [detailsById, setDetailsById] = useState({});
  const [detailErrors, setDetailErrors] = useState({});
  const [loadingDetailsId, setLoadingDetailsId] = useState(null);
  const listGeneration = useRef(0);
  const detailGeneration = useRef(0);

  const loadPage = useCallback(async (offset = 0, replace = true) => {
    if (offset === null) return;
    const generation = ++listGeneration.current;
    setError("");
    setFailedOffset(null);
    if (replace) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    try {
      const page = await listMyPublicRequests(group, { offset, limit: 10 });
      if (generation !== listGeneration.current) return;
      setRequests((current) => replace ? page.requests : [...current, ...page.requests]);
      setNextOffset(page.nextOffset);
    } catch (loadError) {
      if (generation !== listGeneration.current) return;
      setError(loadError.message || "Unable to load your history. Please retry.");
      setFailedOffset(offset);
    } finally {
      if (generation === listGeneration.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [group]);

  useEffect(() => {
    if (!session) {
      listGeneration.current += 1;
      detailGeneration.current += 1;
      setRequests([]);
      setNextOffset(null);
      setLoading(false);
      setLoadingMore(false);
      setError("");
      setExpandedId(null);
      setDetailsById({});
      setDetailErrors({});
      setLoadingDetailsId(null);
      return;
    }
    detailGeneration.current += 1;
    setExpandedId(null);
    setDetailsById({});
    setDetailErrors({});
    void loadPage(0, true);
  }, [session?.id, session?.user?.id, group, refreshKey, loadPage]);

  const loadDetails = async (id) => {
    const generation = ++detailGeneration.current;
    setLoadingDetailsId(id);
    setDetailErrors((current) => ({ ...current, [id]: "" }));
    try {
      const details = await getMyPublicRequest(id);
      if (generation === detailGeneration.current) setDetailsById((current) => ({ ...current, [id]: details }));
    } catch (detailError) {
      if (generation === detailGeneration.current) setDetailErrors((current) => ({ ...current, [id]: detailError.message || "Unable to load request details." }));
    } finally {
      if (generation === detailGeneration.current) setLoadingDetailsId(null);
    }
  };

  const toggleDetails = (id) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!detailsById[id] && loadingDetailsId !== id) void loadDetails(id);
  };

  const retryDetails = (id) => {
    setDetailsById((current) => {
      const updated = { ...current };
      delete updated[id];
      return updated;
    });
    setExpandedId(id);
    void loadDetails(id);
  };

  return <section className="public-container public-request-history" aria-labelledby={`history-title-${group}`}>
    <div className="public-history-heading">
      <div><span className="public-eyebrow"><Clock3 size={14} /> Track status</span><h2 id={`history-title-${group}`}>{title}</h2><p>Review the latest status and recorded updates for your submissions.</p></div>
      {session && <button type="button" className="public-history-refresh" onClick={() => void loadPage(0, true)} disabled={loading || loadingMore} aria-label={`Refresh ${title.toLowerCase()}`}><RefreshCw size={16} /> Refresh</button>}
    </div>

    {!session ? <div className="public-history-state">
      <p>Sign in to save your enquiry history and track status updates. Guest submissions remain private and cannot be searched later.</p>
      <a href="/login" onClick={(event) => { event.preventDefault(); onNavigate("/login"); }}>Sign in to Leadgerix <ArrowRight size={15} /></a>
    </div> : loading && requests.length === 0 ? <div className="public-history-state" role="status">Loading your history…</div>
      : error && requests.length === 0 ? <div className="public-history-state public-history-error" role="alert"><AlertCircle size={18} /><p>{error}</p><button type="button" onClick={() => void loadPage(0, true)}>Retry</button></div>
        : requests.length === 0 ? <div className="public-history-state"><strong>No submissions yet</strong><p>Your signed-in submissions will appear here after you send them.</p></div>
          : <>
            <div className="public-history-list">
              {requests.map((item) => {
                const details = detailsById[item.id];
                const events = details?.statusHistory ?? [];
                const latestEvent = events.at(-1);
                const isExpanded = expandedId === item.id;
                const typeLabel = item.type === "support" ? "Support request" : item.type === "complaint" ? "Complaint" : "Enquiry";
                return <article className="public-history-item" key={item.id}>
                  <div className="public-history-item-top"><div><span className="public-history-type">{typeLabel} · {item.category}</span><h3>{item.subject}</h3></div><StatusBadge status={item.status} /></div>
                  <p className="public-history-summary">{item.summary}</p>
                  <div className="public-history-meta"><span>Reference <strong>{item.referenceCode}</strong></span><span>Submitted {formatDate(item.createdAt)}</span><span>Last updated {formatDate(item.updatedAt)}</span></div>
                  {latestEvent && <p className="public-history-latest">Latest status change: <strong>{statusLabels[latestEvent.previousStatus] ?? latestEvent.previousStatus} → {statusLabels[latestEvent.newStatus] ?? latestEvent.newStatus}</strong> · {formatDate(latestEvent.changedAt)}</p>}
                  <button type="button" className="public-history-details-toggle" aria-expanded={isExpanded} aria-controls={`request-details-${group}-${item.id}`} onClick={() => toggleDetails(item.id)}>{isExpanded ? "Hide details" : "View details"}<ChevronDown size={16} /></button>
                  {isExpanded && <div className="public-history-details" id={`request-details-${group}-${item.id}`}>
                    {loadingDetailsId === item.id ? <p role="status">Loading request details…</p>
                      : detailErrors[item.id] ? <div className="public-history-error" role="alert"><p>{detailErrors[item.id]}</p><button type="button" onClick={() => retryDetails(item.id)}>Retry</button></div>
                        : details && <>
                          <h4>Submission details</h4><p className="public-history-message">{details.message}</p>
                          <h4>Status history</h4>
                          {events.length ? <ol className="public-status-timeline">{events.map((event, index) => <li key={`${event.changedAt}-${index}`}><span><StatusBadge status={event.newStatus} /></span><p><strong>{statusLabels[event.previousStatus] ?? event.previousStatus} → {statusLabels[event.newStatus] ?? event.newStatus}</strong><time dateTime={event.changedAt}>{formatDate(event.changedAt)}</time></p></li>)}</ol> : <p>No status changes have been recorded yet. Your current status is <StatusBadge status={details.status} />.</p>}
                        </>}
                  </div>}
                </article>;
              })}
            </div>
            {error && <div className="public-history-error" role="alert"><p>{error}</p><button type="button" onClick={() => void loadPage(failedOffset ?? 0, failedOffset !== null && failedOffset !== 0)}>{failedOffset !== null && failedOffset !== 0 ? "Retry loading more" : "Retry refresh"}</button></div>}
            {nextOffset !== null && <button type="button" className="public-history-more" onClick={() => void loadPage(nextOffset, false)} disabled={loadingMore || loading}>{loadingMore ? "Loading…" : "Load more submissions"}<ArrowRight size={15} /></button>}
          </>}
  </section>;
}
