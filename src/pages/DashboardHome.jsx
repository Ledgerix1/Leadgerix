import React, { useMemo } from "react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function DashboardHome({ parts, records }) {
  const totalQty = records.reduce((s, r) => s + Number(r.qty || 0), 0);
  const totalValue = records.reduce((s, r) => s + Number(r.value || 0), 0);
  const locations = new Set(records.map((r) => r.location)).size;
  const countedParts = new Set(records.map((r) => r.part));
  const pendingParts = parts.filter(
    (p) => !countedParts.has(p.partNumber),
  ).length;
  const stats = [
    { label: "Qty counted", value: totalQty.toLocaleString("en-IN") },
    { label: "Total value", value: money(totalValue) },
    { label: "Locations", value: locations },
    { label: "Parts pending", value: pendingParts, warn: pendingParts > 0 },
  ];
  const byLocation = useMemo(() => {
    const m = {};
    records.forEach((r) => {
      const k = r.location || "UNSPECIFIED";
      m[k] = m[k] || { lines: 0, qty: 0, value: 0 };
      m[k].lines += 1;
      m[k].qty += Number(r.qty || 0);
      m[k].value += Number(r.value || 0);
    });
    return Object.entries(m).sort((a, b) => b[1].value - a[1].value);
  }, [records]);
  const recent = [...records]
    .sort((a, b) => (a.time < b.time ? 1 : -1))
    .slice(0, 6);
  return (
    <div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 12,
          marginBottom: 20,
        }}
      >
        {stats.map((s) => (
          <div
            key={s.label}
            style={{
              background: "var(--panel)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              padding: "14px 16px",
            }}
          >
            <div
              style={{
                fontSize: 22,
                fontWeight: 700,
                color: s.warn ? "var(--danger)" : "var(--text)",
              }}
            >
              {s.value}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
              {s.label}
            </div>
          </div>
        ))}
      </div>
      <div
        style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: 16 }}
      >
        <Panel title="Value by location">
          <table className="lx-table">
            <thead>
              <tr>
                <th>Location</th>
                <th align="right">Lines</th>
                <th align="right">Qty</th>
                <th align="right">Value</th>
              </tr>
            </thead>
            <tbody>
              {byLocation.length === 0 && (
                <tr>
                  <td colSpan={4} className="lx-empty">
                    No counting data yet.
                  </td>
                </tr>
              )}
              {byLocation.map(([loc, d]) => (
                <tr key={loc}>
                  <td>{loc}</td>
                  <td align="right">{d.lines}</td>
                  <td align="right">{d.qty}</td>
                  <td align="right">{money(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Recent activity">
          {recent.length === 0 && (
            <div className="lx-empty">Nothing counted yet.</div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {recent.map((r) => (
              <div
                key={r.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 13,
                  borderBottom: "1px solid var(--border)",
                  paddingBottom: 8,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {r.part}{" "}
                    <span style={{ color: "var(--muted)", fontWeight: 400 }}>
                      — {r.description}
                    </span>
                  </div>
                  <div style={{ color: "var(--muted)", fontSize: 11.5 }}>
                    {r.location} · {r.user} · {r.time}
                  </div>
                </div>
                <div style={{ alignSelf: "center" }}>{r.qty}</div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
