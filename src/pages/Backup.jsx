import React, { useRef } from "react";
import { Download, ShieldCheck, Upload } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { nowStamp } from "../data/constants";

export default function Backup({
  parts,
  records,
  onRestoreBackup,
  canRestore,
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
    a.download = `leadgerix-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Backup downloaded.");
  };
  const upload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.parts) || !Array.isArray(data.records))
          throw new Error("Could not read that file — is it a Leadgerix backup?");
        if (!canRestore) throw new Error("Only an organisation manager can restore a backup.");
        if (!window.confirm("This replaces the shared live inventory for every user. Continue?")) return;
        await onRestoreBackup(data);
        notify("Backup restored.");
      } catch (error) {
        notify(error.message || "Could not read that file — is it a Leadgerix backup?", "danger");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };
  return (
    <div className="backup-grid">
      <Panel title="Download your data" className="backup-card">
        <span className="backup-icon"><Download size={20} /></span>
        <p>Export a secure copy of {parts.length.toLocaleString()} parts and {records.length.toLocaleString()} counting entries as a Leadgerix JSON backup.</p>
        <button className="lx-btn-primary" onClick={download}><Download size={15} /> Download backup</button>
      </Panel>
      <Panel title="Restore from a backup" className="backup-card">
        <span className="backup-icon"><ShieldCheck size={20} /></span>
        <p>{canRestore ? "Restore a previous Leadgerix JSON backup. This will replace the shared inventory for every user." : "Restoring is restricted to organisation managers to protect shared inventory data."}</p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          onChange={upload}
          style={{ display: "none" }}
        />
        <button className="lx-btn-secondary" disabled={!canRestore} onClick={() => fileRef.current?.click()}>
          <Upload size={15} /> Choose backup file
        </button>
      </Panel>
    </div>
  );
}
