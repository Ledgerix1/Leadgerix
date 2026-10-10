import React, { useState } from "react";
import { FileSpreadsheet, Plus, Pencil, Trash2, X } from "lucide-react";
import * as XLSX from "xlsx";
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
  const filtered = parts.filter(
    (p) =>
      !q ||
      p.partNumber.toLowerCase().includes(q.toLowerCase()) ||
      p.description.toLowerCase().includes(q.toLowerCase()),
  );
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
      notify("Part removed.", "danger");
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
    <div
      style={{
        display: "grid",
        gridTemplateColumns: role === "ADMIN" ? "320px 1fr" : "1fr",
        gap: 16,
      }}
    >
      {role === "ADMIN" && (
        <Panel title="Add new part">
          <form
            onSubmit={add}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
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
            <input
              id="part-import"
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={importParts}
              style={{ display: "none" }}
            />
            <label
              htmlFor="part-import"
              className="lx-btn-primary"
              style={{ justifyContent: "center", opacity: importing ? 0.6 : 1 }}
            >
              <FileSpreadsheet size={15} />
              {importing ? "Importing…" : "Import Excel/CSV"}
            </label>
          </form>
        </Panel>
      )}
      <Panel
        title={`Part master · ${parts.length} parts`}
        right={
          <input
            className="lx-input"
            style={{ width: 200, padding: "5px 10px" }}
            placeholder="Search parts…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        }
      >
        <table className="lx-table">
          <thead>
            <tr>
              <th>Part number</th>
              <th>Description</th>
              <th align="right">Price</th>
              {role === "ADMIN" && <th></th>}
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
            {filtered.map((p) => (
              <tr key={p.id}>
                <td>{p.partNumber}</td>
                {editingId === p.id ? (
                  <>
                    <td>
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
                    <td align="right">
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
                    <td>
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
                    <td>{p.description}</td>
                    <td align="right">{money(p.price)}</td>
                    {role === "ADMIN" && (
                      <td>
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
      </Panel>
    </div>
  );
}
