"use client";

import { useState } from "react";
import { NoticeBar, Section, type Notice } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";

/**
 * One settings group (PUT /admin/settings/:name) as a card with its own Save
 * button; Save stays disabled until something changes.
 */
export function SettingsGroup<T extends object>({
  name,
  title,
  description,
  initial,
  children,
}: {
  name: string;
  title: string;
  description: string;
  initial: T;
  children: (value: T, set: (patch: Partial<T>) => void) => React.ReactNode;
}) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(saved);

  async function save() {
    setBusy(true);
    try {
      const { data } = await api<T>(`/admin/settings/${name}`, { method: "PUT", body: value });
      setValue(data);
      setSaved(data);
      setNotice({ kind: "ok", text: "Saved." });
    } catch (e) {
      const field = e instanceof ApiError ? Object.entries(e.fieldErrors)[0] : undefined;
      setNotice({ kind: "error", text: field ? `${field[0]}: ${field[1]}` : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title={title}
      description={description}
      actions={
        <div className="flex items-center gap-3">
          <NoticeBar notice={notice} />
          <button className="btn btn-primary btn-sm" disabled={busy || !dirty} onClick={save}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      {children(value, (patch) => setValue((v) => ({ ...v, ...patch })))}
    </Section>
  );
}
