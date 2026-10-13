import React, { useMemo } from "react";
import { MapPin } from "lucide-react";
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
    <div className="location-cards">
      {byLocation.length === 0 && (
        <Panel title="Locations">
          <div className="lx-empty">No locations yet. Log a counting entry to start building your location view.</div>
        </Panel>
      )}
      {byLocation.map(([loc, items]) => {
        const qty = items.reduce((s, r) => s + Number(r.qty || 0), 0);
        const value = items.reduce((s, r) => s + Number(r.value || 0), 0);
        return (
          <Panel key={loc} title={
            <span className="location-card-heading"><span className="location-marker"><MapPin size={17} /></span><span className="location-card-title">{loc}</span></span>
          }>
            <div className="location-summary">
              <span><strong>{items.length.toLocaleString()}</strong> lines</span>
              <span><strong>{qty.toLocaleString()}</strong> units counted</span>
              <span><strong>{money(value)}</strong> total value</span>
            </div>
            <div className="lx-table-wrap">
            <table className="lx-table responsive-cards">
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
                    <td data-label="Part"><strong>{r.part}</strong></td>
                    <td data-label="Description">{r.description}</td>
                    <td data-label="Qty" align="right">{r.qty}</td>
                    <td data-label="Value" align="right">{money(r.value)}</td>
                    <td data-label="User">{r.user}</td>
                    <td data-label="Time">{r.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
