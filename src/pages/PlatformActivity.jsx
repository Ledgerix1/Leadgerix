import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { getOrganisations, getPlatformActivity } from "../services/organisations";

export default function PlatformActivity({ notify }) {
  const [organisations, setOrganisations] = useState([]);
  const [events, setEvents] = useState([]);
  const [organisationId, setOrganisationId] = useState("");
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cursor, setCursor] = useState("");
  const [cursorStack, setCursorStack] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState("");

  const load = async (pageCursor = "") => {
    setLoading(true);
    try {
      const result = await getPlatformActivity({ organisationId, action, actor, from, to, cursor: pageCursor, limit: "50" });
      setEvents(result.events || []);
      setNextCursor(result.nextCursor || null);
      setCursor(pageCursor);
      setExpanded("");
    } catch (error) {
      notify(error.message || "Unable to load organisation activity.", "danger");
    } finally { setLoading(false); }
  };

  useEffect(() => {
    getOrganisations().then(setOrganisations).catch((error) => notify(error.message, "danger"));
  }, []);
  useEffect(() => { setCursorStack([]); load(""); }, [organisationId, action, actor, from, to]);

  const next = () => {
    if (!nextCursor) return;
    setCursorStack((items) => [...items, cursor]);
    load(nextCursor);
  };
  const previous = () => {
    if (!cursorStack.length) return;
    const copy = [...cursorStack];
    const previousCursor = copy.pop() || "";
    setCursorStack(copy);
    load(previousCursor);
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="Platform-wide activity" right={<button className="lx-icon-btn" onClick={() => load(cursor)} aria-label="Refresh activity"><RefreshCw size={14} /></button>}>
        <p className="org-permission-note"><Search size={15} /> Activity is read across tenant schemas through the authorised server operation. Results are time ordered and paginated.</p>
        <div className="activity-filters">
          <label className="lx-label">Organisation<select className="lx-input" value={organisationId} onChange={(event) => setOrganisationId(event.target.value)}><option value="">All organisations</option>{organisations.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.slug}</option>)}</select></label>
          <label className="lx-label">Action or category<input className="lx-input" value={action} maxLength={80} placeholder="e.g. USER_CREATED" onChange={(event) => setAction(event.target.value)} /></label>
          <label className="lx-label">Actor<input className="lx-input" value={actor} maxLength={120} placeholder="Name or login ID" onChange={(event) => setActor(event.target.value)} /></label>
          <label className="lx-label">From<input className="lx-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="lx-label">To<input className="lx-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
      </Panel>

      <Panel title={`Activity events · ${events.length}`}>
        {loading ? <div className="lx-empty">Loading activity…</div> : events.length === 0 ? <div className="lx-empty">No activity matches these filters.</div> : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Time</th><th>Organisation</th><th>Actor</th><th>Action</th><th>Record</th></tr></thead><tbody>{events.map((event) => <React.Fragment key={`${event.source}-${event.id}`}>
          <tr className="activity-row" onClick={() => setExpanded((value) => value === event.id ? "" : event.id)}>
            <td data-label="Time">{new Date(event.created_at).toLocaleString("en-IN")}</td>
            <td data-label="Organisation"><strong>{event.organisation_name || "Platform"}</strong><small>{event.source === "PLATFORM" ? "Platform event" : event.organisation_id}</small></td>
            <td data-label="Actor">{event.actor_name || "System"}<small>{event.actor_role || ""}</small></td>
            <td data-label="Action"><span className="status-chip">{event.action}</span><small>{event.description}</small></td>
            <td data-label="Record">{event.entity_type}{event.entity_id ? ` · ${event.entity_id.slice(0, 8)}` : ""}</td>
          </tr>
          {expanded === event.id && <tr><td colSpan={5} className="activity-detail"><strong>{event.description}</strong><small>Event {event.id} · {event.entity_type}{event.entity_id ? ` ${event.entity_id}` : ""}</small></td></tr>}
        </React.Fragment>)}</tbody></table></div>}
        <div className="org-pagination"><span>{cursor ? "Showing next activity page" : "Newest activity first"}</span><div><button className="lx-icon-btn" disabled={!cursorStack.length || loading} onClick={previous} aria-label="Previous page"><ChevronLeft size={16} /></button><button className="lx-icon-btn" disabled={!nextCursor || loading} onClick={next} aria-label="Next page"><ChevronRight size={16} /></button></div></div>
      </Panel>
    </div>
  );
}
