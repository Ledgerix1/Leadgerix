import React, { useMemo, useState } from "react";
import { PackageSearch, Search } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function SearchParts({ parts, records }) {
  const [q, setQ] = useState("");
  const [recent, setRecent] = useState([]);
  const matchingParts = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return [];
    return parts.filter((part) => `${part.partNumber} ${part.description}`.toLowerCase().includes(query)).slice(0, 8);
  }, [parts, q]);
  const match = parts.find(
    (p) => p.partNumber.toUpperCase() === q.trim().toUpperCase(),
  );
  const history = match
    ? records.filter((r) => r.part === match.partNumber)
    : [];
  const totalCounted = history.reduce((s, r) => s + Number(r.qty || 0), 0);
  const selectPart = (partNumber) => {
    setQ(partNumber);
    setRecent((current) => [partNumber, ...current.filter((item) => item !== partNumber)].slice(0, 5));
  };
  return (
    <div className="search-hero">
      <Panel title="Search your parts catalog">
        <div className="search-input-wrap">
          <Search size={18} />
          <input className="lx-input" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(event) => event.key === "Enter" && matchingParts[0] && selectPart(matchingParts[0].partNumber)}
            placeholder="Search by part number or description…" autoComplete="off" autoFocus />
        </div>
        {matchingParts.length > 0 && !match && <div className="search-suggestions">
          {matchingParts.map((part) => <button type="button" className="search-suggestion" key={part.id} onClick={() => selectPart(part.partNumber)}>
            <span className="search-suggestion-icon"><PackageSearch size={15} /></span>
            <span><strong>{part.partNumber}</strong><small>{part.description}</small></span>
            <span className="search-suggestion-price">{money(part.price)}</span>
          </button>)}
        </div>}
        {!q && recent.length > 0 && <div className="recent-searches"><span>Recent</span>{recent.map((item) => <button key={item} onClick={() => setQ(item)}>{item}</button>)}</div>}
      </Panel>
      {q && !match && matchingParts.length === 0 && (
        <div style={{ marginTop: 16 }}>
          <Panel title="Result">
            <div className="lx-empty">No part matches “{q}”. Try another part number or description.</div>
          </Panel>
        </div>
      )}
      {match && (
        <div
          style={{
            marginTop: 16,
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          <Panel title="Part details">
            <div className="search-result-details">
              <div className="detail-item"><span>Part number</span><strong>{match.partNumber}</strong></div>
              <div className="detail-item"><span>Description</span><strong>{match.description}</strong></div>
              <div className="detail-item"><span>Unit price</span><strong>{money(match.price)}</strong></div>
              <div className="detail-item"><span>Count status</span><strong>{history.length ? <span className="status-chip">Counted · {totalCounted} units</span> : <span className="status-chip muted">Not counted yet</span>}</strong></div>
            </div>
          </Panel>
          <Panel
            title={`Count history · ${history.length} entries · total qty ${totalCounted}`}
          >
            <div className="lx-table-wrap">
            <table className="lx-table responsive-cards">
              <thead>
                <tr>
                  <th>Location</th>
                  <th align="right">Qty</th>
                  <th align="right">Value</th>
                  <th>Remarks</th>
                  <th>User</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 && (
                  <tr>
                    <td colSpan={6} className="lx-empty">
                      Not counted yet.
                    </td>
                  </tr>
                )}
                {history.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Location">{r.location}</td>
                    <td data-label="Qty" align="right">{r.qty}</td>
                    <td data-label="Value" align="right">{money(r.value)}</td>
                    <td data-label="Remarks">
                      {r.remarks || "—"}
                    </td>
                    <td data-label="User">{r.user}</td>
                    <td data-label="Time">
                      {r.time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
