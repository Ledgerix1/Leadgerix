import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { getTenantOrganisationActivity } from "../services/organisations";

const PAGE_SIZE = 50;

export default function OrganisationActivity({ notify }) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [events, setEvents] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const result = await getTenantOrganisationActivity({ search, from, to, page, limit: PAGE_SIZE });
      setEvents(result.events || []);
      setTotal(result.total || 0);
      setExpanded("");
    } catch (error) {
      notify(error.message || "Unable to load organisation activity.", "danger");
    } finally { setLoading(false); }
  };

  useEffect(() => { setPage(1); }, [search, from, to]);
  useEffect(() => { load(); }, [search, from, to, page]);

  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="Organisation activity" right={<button className="lx-icon-btn" onClick={load} aria-label="Refresh activity"><RefreshCw size={14} /></button>}>
        <p className="org-permission-note">This feed includes activity from your organisation only. Platform administrators review cross-organisation events in their separate monitoring dashboard.</p>
        <div className="activity-filters">
          <label className="lx-label">Search<input className="lx-input" value={search} maxLength={120} placeholder="Action, record, or actor" onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="lx-label">From<input className="lx-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="lx-label">To<input className="lx-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
      </Panel>
      <Panel title={`Activity events · ${total}`}>
        {loading ? <div className="lx-empty">Loading activity…</div> : events.length === 0 ? <div className="lx-empty">No activity matches these filters.</div> : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th></tr></thead><tbody>{events.map((event) => <React.Fragment key={event.id}>
          <tr className="activity-row" onClick={() => setExpanded((value) => value === event.id ? "" : event.id)}>
            <td data-label="Time">{new Date(event.created_at).toLocaleString("en-IN")}</td>
            <td data-label="Actor">{event.actor_name}<small>{event.actor_role || ""}</small></td>
            <td data-label="Action"><span className="status-chip">{event.action}</span><small>{event.description}</small></td>
            <td data-label="Record">{event.entity_type}{event.entity_id ? ` · ${event.entity_id.slice(0, 8)}` : ""}</td>
          </tr>
          {expanded === event.id && <tr><td colSpan={4} className="activity-detail"><strong>{event.description}</strong><small>Event {event.id} · {event.entity_type}{event.entity_id ? ` ${event.entity_id}` : ""}</small></td></tr>}
        </React.Fragment>)}</tbody></table></div>}
        <div className="org-pagination"><span>Page {page} of {maxPage} · {total} events</span><div><button className="lx-icon-btn" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button><button className="lx-icon-btn" disabled={page >= maxPage || loading} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={16} /></button></div></div>
      </Panel>
    </div>
  );
}
