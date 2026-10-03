import React, { useRef } from "react";
import { Download, Upload } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { nowStamp } from "../data/constants";

export default function Backup({
  parts,
  records,
  setParts,
  setRecords,
  notify,
}) {
  const fileRef = useRef(null);
  const download = () => {
    const payload = { exportedAt: nowStamp(), parts, records };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ledgerix-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Backup downloaded.");
  };
  const upload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.parts) || !Array.isArray(data.records))
          throw new Error("bad shape");
        setParts(data.parts);
        setRecords(data.records);
        notify("Backup restored.");
      } catch {
        notify("Could not read that file — is it a Ledgerix backup?", "danger");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };
  return (
    <div
      style={{
        maxWidth: 480,
        display: "flex",
        flexDirection: "column",
        gap: 16,
      }}
    >
      <Panel title="Download backup">
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 12 }}>
          Saves {parts.length} parts and {records.length} counting entries as a
          JSON file.
        </div>
        <button className="lx-btn-primary" onClick={download}>
          <Download size={15} /> Download backup
        </button>
      </Panel>
      <Panel title="Restore backup">
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 12 }}>
          Replaces current data in this session with the contents of a backup
          file.
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          onChange={upload}
          style={{ display: "none" }}
        />
        <button
          className="lx-btn-primary"
          onClick={() => fileRef.current?.click()}
        >
          <Upload size={15} /> Choose backup file
        </button>
      </Panel>
    </div>
  );
}
