import React, { useMemo } from "react";
import { Activity, MapPin, PackageCheck, PackageOpen, TrendingUp } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money, timestampValue } from "../data/constants";
import useScrollReveal from "../hooks/useScrollReveal";

export default function DashboardHome({ parts, records }) {
  const totalQty = records.reduce((sum, record) => sum + Number(record.qty || 0), 0);
  const totalValue = records.reduce((sum, record) => sum + Number(record.value || 0), 0);
  const locations = new Set(records.map((record) => record.location).filter(Boolean)).size;
  const countedParts = new Set(records.map((record) => record.part));
  const pendingParts = parts.filter((part) => !countedParts.has(part.partNumber)).length;
  const stats = [
    { label: "Qty counted", value: totalQty.toLocaleString("en-IN"), note: "Across all counting lines", icon: PackageCheck },
    { label: "Total value", value: money(totalValue), note: "Based on unit part value", icon: TrendingUp },
    { label: "Locations", value: locations.toLocaleString("en-IN"), note: "With recorded inventory", icon: MapPin },
    { label: "Parts pending", value: pendingParts.toLocaleString("en-IN"), note: "Not yet counted", icon: PackageOpen, warn: pendingParts > 0 },
  ];
  const byLocation = useMemo(() => {
    const totals = new Map();
    records.forEach((record) => {
      const name = record.location || "UNSPECIFIED";
      const total = totals.get(name) || { lines: 0, qty: 0, value: 0 };
      total.lines += 1;
      total.qty += Number(record.qty || 0);
      total.value += Number(record.value || 0);
      totals.set(name, total);
    });
    return [...totals.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 6);
  }, [records]);
  const maxLocationValue = Math.max(...byLocation.map(([, summary]) => summary.value), 1);
  const recent = [...records].sort((a, b) => timestampValue(b.time) - timestampValue(a.time)).slice(0, 6);

  return (
    <>
      <div className="dashboard-kpis">
        {stats.map((stat, index) => <KpiCard key={stat.label} stat={stat} index={index} />)}
      </div>
      <div className="dashboard-grid">
        <Panel title="Value by location">
          {byLocation.length === 0 ? (
            <div className="lx-empty">Your location breakdown will appear here once you log a count.</div>
          ) : (
            <div className="location-bars">
              {byLocation.map(([location, summary]) => (
                <div className="location-bar-row" key={location} title={`${summary.lines} lines · ${summary.qty} qty`}>
                  <span className="location-bar-name">{location}</span>
                  <div className="location-track"><div className="location-fill" style={{ width: `${Math.max((summary.value / maxLocationValue) * 100, 2)}%` }} /></div>
                  <span className="location-bar-value">{money(summary.value)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Recent activity" right={<span className="status-chip">{recent.length} latest</span>}>
          {recent.length === 0 ? (
            <div className="lx-empty">Nothing counted yet. Your latest entries will show up here.</div>
          ) : (
            <div className="activity-list">
              {recent.map((record) => (
                <div className="activity-item" key={record.id}>
                  <span className="activity-dot"><Activity size={12} /></span>
                  <div>
                    <div className="activity-part">{record.part} <span className="activity-description">· {record.description}</span></div>
                    <div className="activity-meta">{record.location} · {record.user} · {record.time}</div>
                    {record.remarks && <span className="remark-badge" style={{ marginTop: 5 }}>{record.remarks}</span>}
                  </div>
                  <div className="activity-qty">+{record.qty}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

function KpiCard({ stat, index }) {
  const revealRef = useScrollReveal();
  const { label, value, note, icon: Icon, warn } = stat;

  return (
    <article
      ref={revealRef}
      className="kpi-card scroll-reveal"
      style={{ "--reveal-delay": `${index * 55}ms` }}
    >
      <div className="kpi-top"><span>{label}</span><span className="kpi-icon"><Icon size={17} /></span></div>
      <div className="kpi-value" style={warn ? { color: "var(--danger)" } : undefined}>{value}</div>
      <div className="kpi-note">{note}</div>
    </article>
  );
}
