import React, { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { money, nowStamp, uid } from "../data/constants";

export default function Counting({ parts, setRecords, session, notify }) {
  const [partNumber, setPartNumber] = useState("");
  const [location, setLocation] = useState("");
  const [qty, setQty] = useState("");
  const [remarks, setRemarks] = useState("");
  const locationRef = useRef(null);
  const qtyRef = useRef(null);
  const remarksRef = useRef(null);
  const match = parts.find(
    (p) => p.partNumber.toUpperCase() === partNumber.trim().toUpperCase(),
  );
  const submit = (e) => {
    e.preventDefault();
    const pn = partNumber.trim().toUpperCase();
    const loc = location.trim().toUpperCase();
    const q = parseFloat(qty);
    if (!pn) return notify("Enter a part number.", "danger");
    if (!loc) return notify("Enter a location.", "danger");
    if (isNaN(q) || q < 0) return notify("Enter a valid quantity.", "danger");
    const price = match ? Number(match.price) : 0;
    const rec = {
      id: uid(),
      part: pn,
      description: match ? match.description : "PART NOT IN MASTER",
      location: loc,
      qty: q,
      price,
      value: q * price,
      remarks: remarks.trim(),
      user: session.username,
      time: nowStamp(),
    };
    setRecords((prev) => [...prev, rec]);
    notify(`Logged ${pn} at ${loc}.`);
    setPartNumber("");
    setQty("");
    setRemarks("");
  };
  return (
    <div style={{ maxWidth: 480 }}>
      <Panel title="New counting entry">
        <form
          onSubmit={submit}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div>
            <label className="lx-label">Part number</label>
            <input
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
            {partNumber && (
              <div
                style={{
                  fontSize: 12,
                  marginTop: 5,
                  color: match ? "var(--good)" : "var(--danger)",
                }}
              >
                {match
                  ? `${match.description} · ${money(match.price)}`
                  : "Not found in Part Master — will be logged as unmatched."}
              </div>
            )}
          </div>
          <div>
            <label className="lx-label">Location</label>
            <input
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
          </div>
          <div>
            <label className="lx-label">Physical quantity</label>
            <input
              ref={qtyRef}
              className="lx-input"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="0"
              inputMode="decimal"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  remarksRef.current?.focus();
                }
              }}
            />
          </div>
          <div>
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
          <button
            type="submit"
            className="lx-btn-primary"
            style={{ justifyContent: "center" }}
          >
            <Plus size={15} /> Log entry
          </button>
        </form>
      </Panel>
    </div>
  );
}
