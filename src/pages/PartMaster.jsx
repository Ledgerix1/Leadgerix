import React, { useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet, Plus, Pencil, Search, Trash2, X } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function PartMaster({
  parts,
  onCreatePart,
  onUpdatePart,
  onDeletePart,
  onImportParts,
  role,
  notify,
}) {
  const [form, setForm] = useState({
    partNumber: "",
    description: "",
    price: "",
  });
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [q, setQ] = useState("");
  const [importing, setImporting] = useState(false);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ key: "partNumber", direction: "asc" });
  const filtered = parts.filter(
    (p) =>
      !q ||
      p.partNumber.toLowerCase().includes(q.toLowerCase()) ||
      p.description.toLowerCase().includes(q.toLowerCase()),
  ).sort((a, b) => {
    const comparison = sort.key === "price"
      ? Number(a.price) - Number(b.price)
      : String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? ""), undefined, { numeric: true });
    return comparison * (sort.direction === "asc" ? 1 : -1);
  });
  const pageSize = 50;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleParts = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const add = async (e) => {
    e.preventDefault();
    const pn = form.partNumber.trim().toUpperCase();
    const desc = form.description.trim();
    const price = parseFloat(form.price);
    if (!pn) return notify("Enter a part number.", "danger");
    if (!desc) return notify("Enter a description.", "danger");
    if (isNaN(price) || price < 0)
      return notify("Enter a valid price.", "danger");
    if (parts.some((p) => p.partNumber.toUpperCase() === pn))
      return notify("Part number already exists.", "danger");
    try {
      await onCreatePart({ partNumber: pn, description: desc, price });
      notify(`Added ${pn} to Part Master.`);
      setForm({ partNumber: "", description: "", price: "" });
    } catch (error) {
      notify(error.message, "danger");
    }
  };
  const startEdit = (p) => {
    setEditingId(p.id);
    setEditForm({ ...p });
  };
  const saveEdit = async () => {
    const price = parseFloat(editForm.price);
    if (isNaN(price) || price < 0)
      return notify("Enter a valid price.", "danger");
    try {
      await onUpdatePart(editingId, {
        description: editForm.description,
        price,
      });
      setEditingId(null);
      notify("Part updated.");
    } catch (error) {
      notify(error.message, "danger");
    }
  };
  const remove = async (id) => {
    try {
      await onDeletePart(id);
      notify("Part removed.");
    } catch (error) {
      notify(error.message, "danger");
    }
  };
  const importParts = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
      const normalize = (value) =>
        String(value)
          .toLowerCase()
          .replace(/[\s_\-./()]/g, "");
      const getValue = (row, names) => {
        const key = Object.keys(row).find((name) => names.includes(normalize(name)));
        return key ? row[key] : "";
      };
      const imported = [];
      let invalidRows = 0;
      rows.forEach((row) => {
        const partNumber = String(
          getValue(row, [
            "partnumber",
            "partno",
            "part",
            "partcode",
            "itemcode",
            "itemnumber",
            "itemno",
            "materialcode",
            "materialnumber",
            "sku",
            "code",
          ]),
        ).trim().toUpperCase();
        const description = String(
          getValue(row, [
            "description",
            "partdescription",
            "itemdescription",
            "itemname",
            "materialdescription",
            "materialname",
            "name",
          ]),
        ).trim();
        const priceValue = String(
          getValue(row, [
            "unitprice",
            "price",
            "rate",
            "unitcost",
            "cost",
            "mrp",
          ]),
        ).replace(/[,₹$]/g, "").trim();
        const price = priceValue ? parseFloat(priceValue) : 0;
        if (!partNumber || !description || Number.isNaN(price) || price < 0) {
          invalidRows += 1;
          return;
        }
        imported.push({ partNumber, description, price });
      });
      const existing = new Set(parts.map((part) => part.partNumber.toUpperCase()));
      const added = imported.filter((part) => {
        if (existing.has(part.partNumber)) return false;
        existing.add(part.partNumber);
        return true;
      });
      if (!added.length) {
        notify(
          invalidRows
            ? "No valid parts found. Required columns: Part Number and Description."
            : "No new parts found in that file.",
          "danger",
        );
        return;
      }
      await onImportParts(added);
      notify(`Imported ${added.length} part${added.length === 1 ? "" : "s"}${invalidRows ? `; skipped ${invalidRows} invalid row${invalidRows === 1 ? "" : "s"}` : ""}.`);
    } catch (error) {
      notify(error.message || "Could not import that file.", "danger");
    } finally {
      setImporting(false);
    }
  };
  return (
    <div className={`part-master-layout ${role !== "MANAGER" ? "read-only" : ""}`}>
      {role === "MANAGER" && (
        <Panel title="Add new part">
          <form onSubmit={add} className="part-add-form">
            <div>
              <label className="lx-label">Part number</label>
              <input
                className="lx-input"
                value={form.partNumber}
                onChange={(e) =>
                  setForm({ ...form, partNumber: e.target.value })
                }
                placeholder="Enter part number"
              />
            </div>
            <div>
              <label className="lx-label">Description</label>
              <input
                className="lx-input"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Enter description"
              />
            </div>
            <div>
              <label className="lx-label">Unit price</label>
              <input
                className="lx-input"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="0"
                inputMode="decimal"
              />
            </div>
            <button
              type="submit"
              className="lx-btn-primary"
              style={{ justifyContent: "center" }}
            >
              <Plus size={15} /> Add part
            </button>
          </form>
        </Panel>
      )}
      <Panel
        title={`Parts catalog · ${parts.length.toLocaleString()} parts`}
        right={
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {role === "MANAGER" && <>
              <input id="part-import" type="file" accept=".csv,.xlsx,.xls" onChange={importParts} style={{ display: "none" }} />
              <label htmlFor="part-import" className="lx-btn-primary part-import-button" style={{ opacity: importing ? 0.65 : 1, cursor: importing ? "wait" : "pointer" }}>
                <FileSpreadsheet size={15} />{importing ? "Importing…" : "Import file"}
              </label>
            </>}
          </div>
        }
      >
        <div className="table-toolbar">
          <div className="toolbar-search">
            <Search size={15} />
            <input className="lx-input" placeholder="Search part number or description…" value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search parts" />
          </div>
          <span className="table-count">{filtered.length.toLocaleString()} {filtered.length === 1 ? "part" : "parts"} found</span>
        </div>
        <div className="lx-table-wrap">
        <table className="lx-table responsive-cards">
          <thead>
            <tr>
              <th><button className="table-sort" onClick={() => setSort((current) => ({ key: "partNumber", direction: current.key === "partNumber" && current.direction === "asc" ? "desc" : "asc" }))}>Part number{sort.key === "partNumber" ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button></th>
              <th><button className="table-sort" onClick={() => setSort((current) => ({ key: "description", direction: current.key === "description" && current.direction === "asc" ? "desc" : "asc" }))}>Description{sort.key === "description" ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button></th>
              <th align="right"><button className="table-sort" onClick={() => setSort((current) => ({ key: "price", direction: current.key === "price" && current.direction === "asc" ? "desc" : "asc" }))}>Price{sort.key === "price" ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button></th>
              {role === "MANAGER" && <th></th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="lx-empty">
                  No parts found.
                </td>
              </tr>
            )}
            {visibleParts.map((p) => (
              <tr key={p.id}>
                <td data-label="Part number"><strong>{p.partNumber}</strong></td>
                {editingId === p.id ? (
                  <>
                    <td data-label="Description">
                      <input
                        className="lx-input"
                        style={{ padding: "4px 8px" }}
                        value={editForm.description}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            description: e.target.value,
                          })
                        }
                      />
                    </td>
                    <td data-label="Price" align="right">
                      <input
                        className="lx-input"
                        style={{
                          padding: "4px 8px",
                          textAlign: "right",
                          width: 80,
                        }}
                        value={editForm.price}
                        onChange={(e) =>
                          setEditForm({ ...editForm, price: e.target.value })
                        }
                      />
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: "flex", gap: 4 }}>
                        <button className="lx-icon-btn" onClick={saveEdit}>
                          ✓
                        </button>
                        <button
                          className="lx-icon-btn"
                          onClick={() => setEditingId(null)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </td>
                  </>
                ) : (
                  <>
                    <td data-label="Description">{p.description}</td>
                    <td data-label="Price" align="right">{money(p.price)}</td>
                    {role === "MANAGER" && (
                      <td data-label="Actions">
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            className="lx-icon-btn"
                            onClick={() => startEdit(p)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            className="lx-icon-btn"
                            onClick={() => remove(p.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    )}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {pages > 1 && <div className="pagination">
          <button className="lx-icon-btn" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage((current) => current - 1)}><ChevronLeft size={15} /></button>
          <span>Page {currentPage} of {pages} · showing {Math.min((currentPage - 1) * pageSize + 1, filtered.length)}–{Math.min(currentPage * pageSize, filtered.length)}</span>
          <button className="lx-icon-btn" aria-label="Next page" disabled={currentPage === pages} onClick={() => setPage((current) => current + 1)}><ChevronRight size={15} /></button>
        </div>}
      </Panel>
    </div>
  );
}
