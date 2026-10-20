import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Search, Trash2, X } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money, timestampValue } from "../data/constants";

function EditRow({ record, onSave, onCancel }) {
  const [qty, setQty] = useState(record.qty);
  const [location, setLocation] = useState(record.location);
  const [remarks, setRemarks] = useState(record.remarks || "");
  return (
    <>
      <td data-label="Part">{record.part}</td>
      <td data-label="Description">{record.description}</td>
      <td data-label="Location"><input className="lx-input" value={location} aria-label="Location" onChange={(event) => setLocation(event.target.value.toUpperCase())} /></td>
      <td data-label="Qty" align="right"><input className="lx-input" type="number" min="0" step="any" value={qty} aria-label="Quantity" onChange={(event) => setQty(event.target.value)} /></td>
      <td data-label="Value" align="right">{money((parseFloat(qty) || 0) * record.price)}</td>
      <td data-label="Remarks"><input className="lx-input" value={remarks} aria-label="Remarks" onChange={(event) => setRemarks(event.target.value)} /></td>
      <td data-label="User">{record.user}</td>
      <td data-label="Time">{record.time}</td>
      <td data-label="Actions"><div style={{ display: "flex", gap: 5 }}>
        <button className="lx-icon-btn" aria-label="Save changes" onClick={() => onSave({ location, qty: parseFloat(qty) || 0, remarks })}>✓</button>
        <button className="lx-icon-btn" aria-label="Cancel editing" onClick={onCancel}><X size={14} /></button>
      </div></td>
    </>
  );
}

const pageSize = 25;
const columns = [
  ["part", "Part"], ["description", "Description"], ["location", "Location"],
  ["qty", "Qty"], ["value", "Value"], ["remarks", "Remarks"],
  ["user", "User"], ["time", "Time"],
];

export default function LiveSheet({ records, onUpdateRecord, onDeleteRecord, role, canEdit = true, notify }) {
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ key: "time", direction: "desc" });
  const [page, setPage] = useState(1);
  const sorted = useMemo(() => {
    const search = query.trim().toLowerCase();
    const filtered = records.filter((record) => !search || [
      record.part, record.description, record.location, record.user, record.remarks,
    ].some((value) => String(value || "").toLowerCase().includes(search)));
    return filtered.sort((a, b) => {
      const left = sort.key === "time" ? timestampValue(a.time) : a[sort.key] ?? "";
      const right = sort.key === "time" ? timestampValue(b.time) : b[sort.key] ?? "";
      const comparison = typeof left === "number" || typeof right === "number"
        ? Number(left) - Number(right)
        : String(left).localeCompare(String(right), undefined, { numeric: true });
      return comparison * (sort.direction === "asc" ? 1 : -1);
    });
  }, [records, query, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const visible = sorted.slice((page - 1) * pageSize, page * pageSize);
  const toggleSort = (key) => {
    setSort((current) => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }));
    setPage(1);
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this counting entry?")) return;
    try { await onDeleteRecord(id); notify("Entry deleted."); }
    catch (error) { notify(error.message, "danger"); }
  };
  const saveEdit = async (id, patch) => {
    try { await onUpdateRecord(id, patch); setEditing(null); notify("Entry updated."); }
    catch (error) { notify(error.message, "danger"); }
  };
  return (
    <Panel title="Counting entries" right={<span className="status-chip">{records.length.toLocaleString()} total lines</span>}>
      <div className="table-toolbar">
        <div className="toolbar-search">
          <Search size={15} />
          <input className="lx-input" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            placeholder="Search part, location, user…" aria-label="Search counting entries" />
        </div>
        <span className="table-count">{sorted.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, sorted.length)} of ${sorted.length}` : "No matching entries"}</span>
      </div>
      <div className="lx-table-wrap">
        <table className="lx-table responsive-cards">
          <thead><tr>{columns.map(([key, label]) => (
            <th key={key} align={["qty", "value"].includes(key) ? "right" : undefined}>
              <button className="table-sort" onClick={() => toggleSort(key)}>{label}{sort.key === key ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button>
            </th>
          ))}<th>Actions</th></tr></thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={9} className="lx-empty">{query ? "No entries match your search." : "No entries yet. Start counting to see your activity here."}</td></tr>}
            {visible.map((record) => <tr key={record.id}>
              {editing === record.id ? <EditRow record={record} onSave={(patch) => saveEdit(record.id, patch)} onCancel={() => setEditing(null)} /> : <>
                <td data-label="Part"><strong>{record.part}</strong></td>
                <td data-label="Description">{record.description}</td>
                <td data-label="Location">{record.location}</td>
                <td data-label="Qty" align="right">{record.qty}</td>
                <td data-label="Value" align="right">{money(record.value)}</td>
                <td data-label="Remarks">{record.remarks ? <span className="remark-badge">{record.remarks}</span> : <span className="status-chip muted">No remarks</span>}</td>
                <td data-label="User">{record.user}</td>
                <td data-label="Time">{record.time}</td>
                <td data-label="Actions"><div style={{ display: "flex", gap: 5 }}>
                  {canEdit && <button className="lx-icon-btn" title="Edit entry" aria-label={`Edit ${record.part}`} onClick={() => setEditing(record.id)}><Pencil size={14} /></button>}
                  {role === "MANAGER" && <button className="lx-icon-btn danger" title="Delete entry" aria-label={`Delete ${record.part}`} onClick={() => remove(record.id)}><Trash2 size={14} /></button>}
                </div></td>
              </>}
            </tr>)}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className="pagination">
        <button className="lx-icon-btn" aria-label="Previous page" disabled={page === 1} onClick={() => setPage((current) => current - 1)}><ChevronLeft size={15} /></button>
        <span>Page {page} of {pages}</span>
        <button className="lx-icon-btn" aria-label="Next page" disabled={page === pages} onClick={() => setPage((current) => current + 1)}><ChevronRight size={15} /></button>
      </div>}
    </Panel>
  );
}
