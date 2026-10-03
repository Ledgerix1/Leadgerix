import React, { useMemo } from "react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function Locations({ records }) {
  const byLocation = useMemo(() => {
    const m = {};
    records.forEach((r) => {
      const k = r.location || "UNSPECIFIED";
      m[k] = m[k] || [];
      m[k].push(r);
    });
    return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0]));
  }, [records]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {byLocation.length === 0 && (
        <Panel title="Locations">
          <div className="lx-empty">No locations counted yet.</div>
        </Panel>
      )}
      {byLocation.map(([loc, items]) => {
        const qty = items.reduce((s, r) => s + Number(r.qty || 0), 0);
        const value = items.reduce((s, r) => s + Number(r.value || 0), 0);
        return (
          <Panel
            key={loc}
            title={`${loc} · ${items.length} lines · ${qty} qty · ${money(value)}`}
          >
            <table className="lx-table">
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Description</th>
                  <th align="right">Qty</th>
                  <th align="right">Value</th>
                  <th>User</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>{r.part}</td>
                    <td>{r.description}</td>
                    <td align="right">{r.qty}</td>
                    <td align="right">{money(r.value)}</td>
                    <td>{r.user}</td>
                    <td style={{ color: "var(--muted)", fontSize: 12 }}>
                      {r.time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        );
      })}
    </div>
  );
}
