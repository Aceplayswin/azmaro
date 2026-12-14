"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PageTitle } from "@/components/Pager";
import { NoticeBar, Section, type Notice } from "@/components/ui";
import { api, ApiError, errorMessage, imageSrc } from "@/lib/api";
import { useApiResource } from "@/lib/useApiList";

const fields = [
  { key: "imageAlt", label: "Image description (alt text)", max: 250 },
  { key: "eyebrow", label: "Text above headline", max: 100 },
  { key: "headline", label: "Headline first line", max: 120, required: true },
  { key: "highlight", label: "Second line · gold italic text", max: 80 },
  { key: "ending", label: "Second line · normal text", max: 120 },
  { key: "description", label: "Banner description", max: 600 },
  { key: "primaryLabel", label: "Primary button label", max: 60, required: true },
  { key: "primaryHref", label: "Primary button path", max: 500, required: true },
  { key: "secondaryLabel", label: "Secondary button label", max: 60, required: true },
  { key: "secondaryHref", label: "Secondary button path", max: 500, required: true },
] as const;

type Banner = Record<(typeof fields)[number]["key"], string> & { imageUrl: string | null };

function BannerEditor({ initial }: { initial: Banner }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const dirty = Boolean(file) || JSON.stringify(saved) !== JSON.stringify(draft);

  useEffect(() => {
    return () => { if (preview) URL.revokeObjectURL(preview); };
  }, [preview]);

  function selectFile(next: File) {
    if (next.size > 8 * 1024 * 1024) {
      setNotice({ kind: "error", text: "Choose an image of 8 MB or smaller." });
      return;
    }
    setNotice(null);
    setFile(next);
    setPreview(URL.createObjectURL(next));
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      let imageUrl = draft.imageUrl;
      if (file) {
        const uploaded = await api<{ imageUrl: string }>("/admin/settings/hero/image", { method: "POST", file });
        imageUrl = uploaded.data.imageUrl;
      }
      const { data } = await api<Banner>("/admin/settings/hero", { method: "PUT", body: { ...draft, imageUrl } });
      setDraft(data);
      setSaved(data);
      setFile(null);
      setPreview("");
      setNotice({ kind: "ok", text: "Homepage banner published." });
    } catch (e) {
      const field = e instanceof ApiError ? Object.entries(e.fieldErrors)[0] : undefined;
      const label = fields.find((f) => f.key === field?.[0])?.label;
      setNotice({ kind: "error", text: field ? `${label ?? field[0]}: ${field[1]}` : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={publish}>
      <fieldset disabled={busy} className="space-y-4">
        <Section title="Banner image" description="Choose a JPEG, PNG, WebP or AVIF image up to 8 MB.">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview || imageSrc(draft.imageUrl ?? "/images/campaigns/hero.webp")} alt={draft.imageAlt} className="mb-3 max-h-64 w-full rounded-md bg-elevated object-contain" />
          <label className="label" htmlFor="banner-image">Replace image</label>
          <input id="banner-image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="input"
            onChange={(e) => {
              const next = e.target.files?.[0];
              e.target.value = "";
              if (next) selectFile(next);
            }} />
          {(file || draft.imageUrl) && (
            <button type="button" className="btn btn-sm mt-2" onClick={() => {
              setFile(null);
              setPreview("");
              setDraft({ ...draft, imageUrl: null });
            }}>Use original image</button>
          )}
        </Section>
        <Section title="Banner text and buttons" description="Button destinations use storefront paths such as /shop or /brands.">
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => {
              const props = {
                id: f.key, className: "input", maxLength: f.max, value: draft[f.key], required: "required" in f,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [f.key]: e.target.value }),
              };
              return (
                <div key={f.key} className={f.key === "description" || f.key === "headline" ? "sm:col-span-2" : undefined}>
                  <label htmlFor={f.key} className="label">{f.label}</label>
                  {f.key === "description" ? <textarea {...props} rows={3} /> : <input {...props} />}
                </div>
              );
            })}
          </div>
        </Section>
        <div className="flex items-center justify-end gap-3">
          <NoticeBar notice={notice} />
          <button type="submit" className="btn btn-primary" disabled={!dirty || busy}>{busy ? "Publishing…" : "Publish banner"}</button>
        </div>
      </fieldset>
    </form>
  );
}

export default function HomepageBannerPage() {
  const { data, error } = useApiResource<{ hero: Banner }>("/admin/settings");
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return <p className="text-muted">Loading…</p>;
  return (
    <div className="page-narrow space-y-4">
      <PageTitle title="Homepage banner" subtitle="Publish the campaign image, headline and buttons at the top of the storefront." />
      {data.hero ? <BannerEditor initial={data.hero} /> : <p className="text-danger">Homepage banner settings are unavailable on the current API.</p>}
    </div>
  );
}
