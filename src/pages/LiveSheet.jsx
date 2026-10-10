import React, { useState } from "react";
import { Pencil, Trash2, X } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

function EditRow({ r, onSave, onCancel }) {
  const [qty, setQty] = useState(r.qty);
  const [location, setLocation] = useState(r.location);
  const [remarks, setRemarks] = useState(r.remarks);
  return (
    <>
      <td>{r.part}</td>
      <td>{r.description}</td>
      <td>
        <input
          className="lx-input"
          style={{ padding: "4px 8px" }}
          value={location}
          onChange={(e) => setLocation(e.target.value.toUpperCase())}
        />
      </td>
      <td align="right">
        <input
          className="lx-input"
          style={{ padding: "4px 8px", textAlign: "right", width: 64 }}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </td>
      <td align="right">{money((parseFloat(qty) || 0) * r.price)}</td>
      <td>
        <input
          className="lx-input"
          style={{ padding: "4px 8px" }}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
        />
      </td>
      <td>{r.user}</td>
      <td style={{ color: "var(--muted)", fontSize: 12 }}>{r.time}</td>
      <td>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            className="lx-icon-btn"
            onClick={() =>
              onSave({ location, qty: parseFloat(qty) || 0, remarks })
            }
          >
            ✓
          </button>
          <button className="lx-icon-btn" onClick={onCancel}>
            <X size={13} />
          </button>
        </div>
      </td>
    </>
  );
}

export default function LiveSheet({
  records,
  onUpdateRecord,
  onDeleteRecord,
  role,
  canEdit = true,
  notify,
}) {
  const [editing, setEditing] = useState(null);
  const remove = async (id) => {
    try {
      await onDeleteRecord(id);
      notify("Entry deleted.", "danger");
    } catch (error) {
      notify(error.message, "danger");
    }
  };
  const saveEdit = async (id, patch) => {
    try {
      await onUpdateRecord(id, patch);
      setEditing(null);
      notify("Entry updated.");
    } catch (error) {
      notify(error.message, "danger");
    }
  };
  const sorted = [...records].sort((a, b) => (a.time < b.time ? 1 : -1));
  return (
    <Panel title={`Live counting sheet · ${records.length} lines`}>
      <table className="lx-table">
        <thead>
          <tr>
            <th>Part</th>
            <th>Description</th>
            <th>Location</th>
            <th align="right">Qty</th>
            <th align="right">Value</th>
            <th>Remarks</th>
            <th>User</th>
            <th>Time</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td colSpan={9} className="lx-empty">
                No entries yet.
              </td>
            </tr>
          )}
          {sorted.map((r) => (
            <tr key={r.id}>
              {editing === r.id ? (
                <EditRow
                  r={r}
                  onSave={(patch) => saveEdit(r.id, patch)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <td>{r.part}</td>
                  <td>{r.description}</td>
                  <td>{r.location}</td>
                  <td align="right">{r.qty}</td>
                  <td align="right">{money(r.value)}</td>
                  <td style={{ color: "var(--muted)" }}>{r.remarks || "—"}</td>
                  <td>{r.user}</td>
                  <td style={{ color: "var(--muted)", fontSize: 12 }}>
                    {r.time}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4 }}>
                      {canEdit && (
                        <button
                          className="lx-icon-btn"
                          onClick={() => setEditing(r.id)}
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                      {role === "ADMIN" && (
                        <button
                          className="lx-icon-btn"
                          onClick={() => remove(r.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
