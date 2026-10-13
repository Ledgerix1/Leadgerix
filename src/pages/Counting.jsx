import React, { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money } from "../data/constants";

export default function Counting({ parts, records, onCreateRecord, notify }) {
  const [partNumber, setPartNumber] = useState("");
  const [location, setLocation] = useState("");
  const [qty, setQty] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const locationRef = useRef(null);
  const qtyRef = useRef(null);
  const remarksRef = useRef(null);
  const match = parts.find(
    (p) => p.partNumber.toUpperCase() === partNumber.trim().toUpperCase(),
  );
  const partSuggestions = partNumber.trim().length >= 1
    ? parts.filter((part) => part.partNumber.toLowerCase().includes(partNumber.trim().toLowerCase())).slice(0, 8)
    : [];
  const locations = [...new Set(records.map((record) => record.location).filter(Boolean))].sort();
  const submit = async (e) => {
    e.preventDefault();
    const pn = partNumber.trim().toUpperCase();
    const loc = location.trim().toUpperCase();
    const q = parseFloat(qty);
    if (!pn) return notify("Enter a part number.", "danger");
    if (!loc) return notify("Enter a location.", "danger");
    if (isNaN(q) || q < 0) return notify("Enter a valid quantity.", "danger");
    setSaving(true);
    try {
      await onCreateRecord({ part: pn, location: loc, qty: q, remarks: remarks.trim() });
      notify(`Logged ${pn} at ${loc}.`);
      setPartNumber("");
      setQty("");
      setRemarks("");
    } catch (error) {
      notify(error.message, "danger");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="form-card">
      <Panel title="New counting entry" right={<span className="status-chip">Live audit</span>}>
        <form
          onSubmit={submit}
          className="count-form-grid"
        >
          <div className="wide">
            <label className="lx-label">Part number</label>
            <input
              list="part-number-suggestions"
              autoComplete="off"
              className="lx-input"
              value={partNumber}
              onChange={(e) => setPartNumber(e.target.value)}
              placeholder="Enter part number"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  locationRef.current?.focus();
                }
              }}
            />
            <datalist id="part-number-suggestions">
              {partSuggestions.map((part) => <option key={part.id} value={part.partNumber}>{part.description}</option>)}
            </datalist>
            {partNumber && (
              <div className={`suggestion-hint ${match ? "match" : ""}`}>
                {match
                  ? `${match.description} · ${money(match.price)}`
                  : "Not found in Part Master — will be logged as unmatched."}
              </div>
            )}
          </div>
          <div>
            <label className="lx-label">Location</label>
            <input
              list="location-suggestions"
              ref={locationRef}
              className="lx-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. STORE-A1"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  qtyRef.current?.focus();
                }
              }}
            />
            <datalist id="location-suggestions">{locations.map((item) => <option key={item} value={item} />)}</datalist>
          </div>
          <div>
            <label className="lx-label">Physical quantity</label>
            <input
              ref={qtyRef}
              className="lx-input"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="Enter quantity"
              inputMode="decimal"
              type="number"
              min="0"
              step="any"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  remarksRef.current?.focus();
                }
              }}
            />
          </div>
          <div className="wide">
            <label className="lx-label">Remarks (optional)</label>
            <input
              ref={remarksRef}
              className="lx-input"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. damaged carton"
              onKeyDown={(e) => {
                if (e.key === "Enter") submit(e);
              }}
            />
          </div>
            <div className="wide">
              <button
              type="submit"
              className="lx-btn-primary"
              disabled={saving}
              style={{ minWidth: 150 }}
            >
              <Plus size={15} /> {saving ? "Saving…" : "Log entry"}
            </button>
              <div className="form-footnote">Press Enter in the remarks field to quickly save your count.</div>
            </div>
        </form>
      </Panel>
    </div>
  );
}
