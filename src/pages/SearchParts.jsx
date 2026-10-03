import React, { useState } from "react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function SearchParts({ parts, records }) {
  const [q, setQ] = useState("");
  const match = parts.find(
    (p) => p.partNumber.toUpperCase() === q.trim().toUpperCase(),
  );
  const history = match
    ? records.filter((r) => r.part === match.partNumber)
    : [];
  const totalCounted = history.reduce((s, r) => s + Number(r.qty || 0), 0);
  return (
    <div style={{ maxWidth: 640 }}>
      <Panel title="Search a part">
        <input
          className="lx-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Enter part number"
          autoFocus
        />
      </Panel>
      {q && !match && (
        <div style={{ marginTop: 16 }}>
          <Panel title="Result">
            <div className="lx-empty">No part matches "{q}".</div>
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
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  Part number
                </div>
                <div style={{ fontWeight: 600 }}>{match.partNumber}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  Description
                </div>
                <div style={{ fontWeight: 600 }}>{match.description}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  Unit price
                </div>
                <div style={{ fontWeight: 600 }}>{money(match.price)}</div>
              </div>
            </div>
          </Panel>
          <Panel
            title={`Count history · ${history.length} entries · total qty ${totalCounted}`}
          >
            <table className="lx-table">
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
                    <td>{r.location}</td>
                    <td align="right">{r.qty}</td>
                    <td align="right">{money(r.value)}</td>
                    <td style={{ color: "var(--muted)" }}>
                      {r.remarks || "—"}
                    </td>
                    <td>{r.user}</td>
                    <td style={{ color: "var(--muted)", fontSize: 12 }}>
                      {r.time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}
    </div>
  );
}
