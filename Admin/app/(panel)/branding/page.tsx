"use client";

import { ExternalLink, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { PageTitle } from "@/components/Pager";
import { SettingsGroup } from "@/components/SettingsGroup";
import { Field, NoticeBar, Section, type Notice } from "@/components/ui";
import { api, errorMessage, imageSrc } from "@/lib/api";
import { useApiResource } from "@/lib/useApiList";

interface Branding {
  logoUrl: string | null;
}

interface Social {
  instagramUrl: string | null;
  facebookUrl: string | null;
  youtubeUrl: string | null;
  xUrl: string | null;
  pinterestUrl: string | null;
  linkedinUrl: string | null;
}

const SOCIAL_FIELDS: Array<{ key: keyof Social; label: string; placeholder: string }> = [
  { key: "instagramUrl", label: "Instagram", placeholder: "https://www.instagram.com/yourhandle" },
  { key: "facebookUrl", label: "Facebook", placeholder: "https://www.facebook.com/yourpage" },
  { key: "youtubeUrl", label: "YouTube", placeholder: "https://www.youtube.com/@yourchannel" },
  { key: "xUrl", label: "X (Twitter)", placeholder: "https://x.com/yourhandle" },
  { key: "pinterestUrl", label: "Pinterest", placeholder: "https://www.pinterest.com/yourprofile" },
  { key: "linkedinUrl", label: "LinkedIn", placeholder: "https://www.linkedin.com/company/yourcompany" },
];

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** The storefront's colours, so the preview shows the logo as customers will see it. */
const STORE_BG = "#090807";
const STORE_GOLD = "#d2ad70";

function LogoSection({ initial }: { initial: Branding }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function run(action: () => Promise<{ data: Branding }>, done: string) {
    setBusy(true);
    try {
      const { data } = await action();
      setLogoUrl(data.logoUrl);
      setNotice({ kind: "ok", text: done });
    } catch (e) {
      setNotice({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) return setNotice({ kind: "error", text: `${file.name} is larger than 2 MB.` });
    void run(() => api<Branding>("/admin/settings/branding/logo", { method: "POST", file }), "Logo uploaded – it's now live on the store.");
  }

  function remove() {
    if (!confirm("Remove the logo? The store will show the AZMARO text wordmark instead.")) return;
    void run(() => api<Branding>("/admin/settings/branding", { method: "PUT", body: { logoUrl: null } }), "Logo removed.");
  }

  return (
    <Section
      title="Store logo"
      description="Shown in the store's header, footer, menu and checkout. Without a logo the store shows the AZMARO text wordmark."
      actions={
        <div className="flex items-center gap-2">
          <input ref={fileInput} type="file" accept="image/png,image/webp,image/jpeg,image/avif" className="sr-only" onChange={(e) => upload(e.target.files)} />
          {logoUrl && (
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={remove}>
              <Trash2 size={14} /> Remove
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Upload size={14} /> {busy ? "Uploading…" : logoUrl ? "Replace logo" : "Upload logo"}
          </button>
        </div>
      }
    >
      <button
        type="button"
        aria-label={logoUrl ? "Replace logo" : "Upload logo"}
        disabled={busy}
        onClick={() => fileInput.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          upload(e.dataTransfer.files);
        }}
        className="grid h-36 w-full place-items-center rounded-md border border-dashed border-line px-6 transition-opacity hover:opacity-90 disabled:opacity-60"
        style={{ backgroundColor: STORE_BG }}
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc(logoUrl)} alt="Current store logo" className="max-h-20 max-w-full object-contain" />
        ) : (
          <span className="font-serif text-3xl uppercase" style={{ color: STORE_GOLD, letterSpacing: "0.42em", marginRight: "-0.42em" }}>
            Azmaro
          </span>
        )}
      </button>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs text-muted">
          Preview on the store&apos;s dark background. PNG, WebP, JPEG or AVIF up to 2 MB – a transparent PNG or WebP of a light or gold logo,
          wider than it is tall (about 800 × 200 px), looks best. Click or drop a file on the preview.
        </p>
        <NoticeBar notice={notice} />
      </div>
    </Section>
  );
}

export default function BrandingPage() {
  const { data, error } = useApiResource<{ branding: Branding; social: Social }>("/admin/settings");
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return <p className="text-muted">Loading…</p>;

  return (
    <div className="page-narrow space-y-4">
      <PageTitle title="Logo & social links" subtitle="How the store presents itself. Changes show on the store within a minute." />

      <LogoSection initial={data.branding} />

      <SettingsGroup
        name="social"
        title="Social media links"
        description="Linked from the store's footer and contact page. Leave a field blank to hide that network."
        initial={data.social}
      >
        {(v, set) => (
          <div className="grid gap-3 sm:grid-cols-2">
            {SOCIAL_FIELDS.map((f) => {
              const value = v[f.key];
              return (
                <Field key={f.key} label={f.label}>
                  <div className="flex gap-2">
                    <input
                      className="input flex-1"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={f.placeholder}
                      value={value ?? ""}
                      onChange={(e) => set({ [f.key]: e.target.value.trim() === "" ? null : e.target.value.trim() } as Partial<Social>)}
                    />
                    {value && /^https?:\/\//.test(value) && (
                      <a href={value} target="_blank" rel="noopener noreferrer" className="btn btn-icon" aria-label={`Open ${f.label} link`} title="Open link">
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                </Field>
              );
            })}
          </div>
        )}
      </SettingsGroup>
    </div>
  );
}
