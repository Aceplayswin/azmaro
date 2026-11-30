"use client";

import { ChevronRight, CircleCheck, Download, FileSpreadsheet, FileUp, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BackLink, PageTitle, StatCard, StatGrid } from "@/components/Pager";
import { NoticeBar, Section, type Notice } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { ImportItem, ImportReport, ImportTemplate, Product, Variant } from "@/lib/types";

const IMPORT = "/admin/products/import";
const ACCEPT = ".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Save rows as a UTF-8 CSV that Excel opens correctly (BOM + CRLF). */
function downloadCsv(fileName: string, columns: string[], rows: Array<Record<string, unknown>>) {
  const lines = [columns.map(csvCell).join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(","))];
  const blob = new Blob([`﻿${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

const yesNo = (v: boolean) => (v ? "yes" : "no");
const lower = (v: string | null | undefined) => v?.toLowerCase() ?? "";

/** A product's details in upload-file columns (written on its first row only). */
const productCells = (p: Product): Record<string, unknown> => ({
  name: p.name,
  brand: p.brand.slug,
  published: yesNo(p.isPublished),
  fragrance_family: p.fragranceFamily,
  note_basis: p.noteBasis === "PUBLISHED" ? "published" : "editorial",
  top_notes: p.topNotes,
  heart_notes: p.heartNotes,
  base_notes: p.baseNotes,
  scent_character: p.scentCharacter,
  description: p.description,
  occasions: p.occasions,
  season: p.season,
  gender: lower(p.gender),
  concentration: lower(p.concentration),
  concentration_note: p.concentrationNote,
  target_audience: p.targetAudience,
  categories: p.categories.map((c) => c.slug).join(" | "),
  new_arrival: yesNo(p.isNew),
  bestseller: yesNo(p.isBestseller),
  featured: yesNo(p.isFeatured),
  featured_rank: p.featuredRank,
  brand_label: p.brandLabel,
  catalogue_name: p.catalogueName,
  inventory_size_ml: p.inventorySizeMl,
  research_basis: p.researchBasis,
  review_note: p.reviewNote,
});

const sizeCells = (v: Variant): Record<string, unknown> => ({
  size_ml: v.sizeMl,
  price_inr: v.price,
  mrp_inr: v.mrp,
  sku: v.sku,
  stock_qty: v.inventory?.quantity,
  stock_status: lower(v.inventory?.stockStatus),
  size_active: yesNo(v.isActive),
});

const ACTION: Record<ImportItem["action"], { label: string; cls: string }> = {
  create: { label: "New", cls: "badge-ok" },
  update: { label: "Update", cls: "badge-info" },
  unchanged: { label: "No change", cls: "" },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Stage = "idle" | "checking" | "ready" | "importing" | "done";

export default function ProductImportPage() {
  const [template, setTemplate] = useState<ImportTemplate | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [notice, setNotice] = useState<Notice>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** Ignores a preview that finishes after another file was chosen. */
  const checkSeq = useRef(0);

  useEffect(() => {
    api<ImportTemplate>(`${IMPORT}/template`)
      .then(({ data }) => setTemplate(data))
      .catch((e) => setNotice({ kind: "error", text: errorMessage(e) }));
  }, []);

  const maxMb = template ? template.maxBytes / 1024 / 1024 : 5;

  async function check(picked: File) {
    const seq = ++checkSeq.current;
    setReport(null);
    setNotice(null);
    setShowUnchanged(false);
    if (picked.size > maxMb * 1024 * 1024) {
      setFile(null);
      setStage("idle");
      setNotice({ kind: "error", text: `${picked.name} is larger than ${maxMb} MB. Split it into smaller files.` });
      return;
    }
    setStage("checking");
    try {
      // Keep a copy of the bytes so the import uploads exactly what was previewed,
      // even if the file is edited or moved on disk in between.
      const snapshot = new File([await picked.arrayBuffer()], picked.name, { type: picked.type });
      if (seq !== checkSeq.current) return;
      setFile(snapshot);
      const { data } = await api<ImportReport>(IMPORT, { method: "POST", file: snapshot, query: { dryRun: true, filename: picked.name } });
      if (seq !== checkSeq.current) return;
      setReport(data);
      setStage("ready");
    } catch (e) {
      if (seq !== checkSeq.current) return;
      setStage("idle");
      setNotice({ kind: "error", text: errorMessage(e) });
    }
  }

  async function runImport() {
    if (!file) return;
    setStage("importing");
    setNotice(null);
    try {
      const res = await api<ImportReport>(IMPORT, { method: "POST", file, query: { dryRun: false, filename: file.name } });
      setReport(res.data);
      setStage("done");
      setNotice({ kind: "ok", text: res.message });
    } catch (e) {
      // The catalogue changed since the preview and a row is now invalid: show the fresh report.
      if (e instanceof ApiError && e.code === "IMPORT_INVALID" && e.details) setReport(e.details as ImportReport);
      setStage("ready");
      setNotice({ kind: "error", text: errorMessage(e) });
    }
  }

  function reset() {
    checkSeq.current++;
    setFile(null);
    setReport(null);
    setNotice(null);
    setStage("idle");
  }

  function downloadTemplate() {
    if (!template) return;
    downloadCsv("azmaro-product-upload-template.csv", template.columns.map((c) => c.key), template.examples);
  }

  /** Every product in upload format: edit prices / stock / details in Excel and upload it back. */
  async function exportProducts() {
    if (!template) return;
    setExporting(true);
    try {
      const products: Product[] = [];
      for (let page = 1; ; page++) {
        const r = await api<Product[]>("/admin/products", { query: { page, pageSize: 100 } });
        products.push(...r.data);
        if (page >= (r.meta?.pagination?.totalPages ?? 1)) break;
      }
      const rows = products.flatMap((p) => {
        const sizes = [...p.variants].sort((a, b) => a.sizeMl - b.sizeMl);
        if (!sizes.length) return [{ slug: p.slug, ...productCells(p) }];
        return sizes.map((v, i) => ({ slug: p.slug, ...(i === 0 ? productCells(p) : {}), ...sizeCells(v) }));
      });
      downloadCsv(`azmaro-products-for-upload-${new Date().toISOString().slice(0, 10)}.csv`, template.columns.map((c) => c.key), rows);
    } catch (e) {
      setNotice({ kind: "error", text: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped && stage !== "importing") void check(dropped);
  }

  const toChange = report ? report.summary.productsToCreate + report.summary.productsToUpdate : 0;
  const canImport = stage === "ready" && report !== null && report.errorCount === 0 && toChange > 0;
  const shownItems = report?.items.filter((i) => showUnchanged || i.action !== "unchanged") ?? [];
  const busy = stage === "checking" || stage === "importing";

  return (
    <div className="page-narrow space-y-4">
      <div>
        <BackLink href="/products">Products</BackLink>
        <PageTitle title="Bulk upload" subtitle="Create or update products, sizes, prices and stock from a CSV or Excel (.xlsx) file." />
      </div>

      <Section
        title="1. Prepare your file"
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={downloadTemplate} disabled={!template}>
              <Download size={14} /> Download template
            </button>
            <button className="btn" onClick={exportProducts} disabled={!template || exporting}>
              <FileSpreadsheet size={14} /> {exporting ? "Exporting…" : "Export current products"}
            </button>
          </div>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-ink-2">
          <li>
            One row per bottle size. Rows with the same <b>slug</b> belong to one product – product details only need to be on one of them.
          </li>
          <li>
            A slug that already exists <b>updates</b> that product. A new slug <b>creates</b> a product, which then needs the columns marked *.
          </li>
          <li>
            <b>Blank cells and missing columns are left unchanged.</b> To update only prices, keep just <code>slug</code>, <code>size_ml</code> and{" "}
            <code>price_inr</code> – delete the stock columns if sales may have changed stock since you exported.
          </li>
          <li>To edit what&apos;s already in the store, use <i>Export current products</i>, change the file in Excel and upload it here.</li>
        </ul>
        <button type="button" className="mt-3 inline-flex items-center gap-1 font-medium text-primary hover:underline" aria-expanded={showGuide} onClick={() => setShowGuide((s) => !s)}>
          <ChevronRight size={14} className={`transition-transform ${showGuide ? "rotate-90" : ""}`} /> Column guide
        </button>
        {showGuide && template && (
          <div className="mt-2 overflow-x-auto rounded border border-line-soft">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-44">Column</th>
                  <th>What to enter</th>
                </tr>
              </thead>
              <tbody>
                {template.columns.map((c) => (
                  <tr key={c.key}>
                    <td className="align-top">
                      <code className="text-ink">{c.key}</code>
                      {c.requiredForNew && <span className="text-danger" title="Required for new products"> *</span>}
                    </td>
                    <td className="text-ink-2">
                      <span className="font-medium text-ink">{c.label}</span>
                      {c.help && <> – {c.help}</>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="2. Upload and check" description={`CSV or .xlsx, up to ${maxMb} MB and ${template?.maxRows ?? 2000} rows. Nothing is saved until you confirm.`}>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center justify-center gap-2 rounded border-2 border-dashed px-4 py-8 text-center has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-primary ${
            busy ? "cursor-wait opacity-60" : "cursor-pointer"
          } ${dragging ? "border-primary bg-blue-50" : "border-line hover:bg-elevated"}`}
        >
          <input
            type="file"
            accept={ACCEPT}
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = ""; // choosing the same file again re-checks it
              if (picked) void check(picked);
            }}
          />
          <FileUp size={22} className="text-muted" />
          {file ? (
            <span>
              <b>{file.name}</b> <span className="text-muted">({Math.max(1, Math.round(file.size / 1024))} KB)</span>
              <br />
              <span className="text-muted">Click or drop to choose a different file</span>
            </span>
          ) : (
            <span>
              <b className="text-primary">Choose a file</b> or drag it here
            </span>
          )}
        </label>
        {stage === "checking" && <p className="mt-3 text-muted">Checking every row…</p>}
        {notice && !report && (
          <div className="mt-3">
            <NoticeBar notice={notice} />
          </div>
        )}
      </Section>

      {report && (
        <Section
          title={stage === "done" ? "Import complete" : "3. Review and import"}
          description={`${plural(report.rowCount, "row")} read from ${file?.name ?? "the file"}.${stage === "done" ? "" : " Nothing has been saved yet."}`}
        >
          {stage === "done" && (
            <p role="status" className="mb-4 flex items-center gap-2 rounded border border-green-200 bg-green-50 px-3 py-2 text-success">
              <CircleCheck size={16} /> {notice?.kind === "ok" ? notice.text : "Import complete."}
            </p>
          )}

          <StatGrid>
            <StatCard label={stage === "done" ? "Products created" : "New products"} value={report.summary.productsToCreate} />
            <StatCard label={stage === "done" ? "Products updated" : "Products to update"} value={report.summary.productsToUpdate} sub={`${report.summary.productsUnchanged} unchanged`} />
            <StatCard label={stage === "done" ? "Sizes added" : "New sizes"} value={report.summary.sizesToCreate} />
            <StatCard label={stage === "done" ? "Sizes changed" : "Sizes to change"} value={report.summary.sizesToUpdate} />
          </StatGrid>

          {report.errorCount > 0 && (
            <div className="mb-4 rounded border border-red-200 bg-red-50 p-3">
              <p className="flex items-center gap-1.5 font-semibold text-danger">
                <TriangleAlert size={14} /> {plural(report.errorCount, "problem")} found – fix {report.errorCount === 1 ? "it" : "them"} in your file and upload it again.
                Nothing will be imported until the file is clean.
              </p>
              <div className="mt-2 max-h-80 overflow-auto rounded border border-red-200 bg-card">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="w-16">Row</th>
                      <th className="w-40">Column</th>
                      <th>Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.errors.map((e, i) => (
                      <tr key={i}>
                        <td className="tabular-nums">{e.row ?? "—"}</td>
                        <td>{e.column ? <code>{e.column}</code> : "—"}</td>
                        <td>{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.errorCount > report.errors.length && <p className="mt-2 text-xs text-danger">…and {report.errorCount - report.errors.length} more.</p>}
            </div>
          )}

          {report.warnings.length > 0 && (
            <div className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-warn">
              <ul className="space-y-0.5">
                {report.warnings.map((w, i) => (
                  <li key={i}>
                    {w.row !== null && <span className="font-medium">Row {w.row}: </span>}
                    {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.items.length > 0 && (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Changes by product</h3>
                {report.summary.productsUnchanged > 0 && (
                  <label className="flex items-center gap-2 text-ink-2">
                    <input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} /> Show {report.summary.productsUnchanged} unchanged
                  </label>
                )}
              </div>
              <div className="max-h-[32rem] overflow-auto rounded border border-line-soft">
                <table className="table">
                  <thead className="sticky top-0">
                    <tr>
                      <th className="w-16">Row</th>
                      <th>Product</th>
                      <th className="w-24">Action</th>
                      <th>What changes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownItems.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-muted">
                          No changes – every product already matches the file.
                        </td>
                      </tr>
                    )}
                    {shownItems.map((it) => (
                      <tr key={it.slug}>
                        <td className="align-top tabular-nums">{it.row}</td>
                        <td className="align-top">
                          <span className="font-medium">{it.name}</span>
                          <div className="text-xs text-muted">{it.slug}</div>
                        </td>
                        <td className="align-top">
                          <span className={`badge ${ACTION[it.action].cls}`}>{ACTION[it.action].label}</span>
                        </td>
                        <td className="align-top text-ink-2">
                          {it.changes.length ? (
                            <ul className="space-y-0.5">
                              {it.changes.map((c, i) => (
                                <li key={i}>{c}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-muted">{it.action === "create" ? "New product, no sizes" : "—"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
            {stage === "done" ? (
              <>
                <button className="btn" onClick={reset}>
                  Upload another file
                </button>
                <Link href="/products" className="btn btn-primary">
                  View products
                </Link>
              </>
            ) : (
              <>
                {notice?.kind === "error" ? (
                  <div className="mr-auto">
                    <NoticeBar notice={notice} />
                  </div>
                ) : (
                  report.errorCount === 0 && toChange === 0 && <span className="mr-auto text-muted">Nothing to import – the store already matches this file.</span>
                )}
                <button className="btn" onClick={reset} disabled={stage === "importing"}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={runImport} disabled={!canImport}>
                  {stage === "importing" ? "Importing…" : toChange ? `Import ${plural(toChange, "product")}` : "Import"}
                </button>
              </>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
