import { z } from "zod";
import { db, sql, transaction } from "../../db";
import { hasPermission } from "../../middleware/auth";
import { moduleRouter } from "../../routes/router";
import { readBody } from "../../utils/body";
import { unprocessable } from "../../utils/errors";
import { ok } from "../../utils/response";
import { readTable } from "../../utils/spreadsheet";
import { booleanQuery } from "../../validators/common";
import { audit } from "./audit";
import { applyImport, importTemplate, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, planImport } from "./product-import";

export const adminImportRoutes = moduleRouter("/admin", "Admin · Bulk import");
const r = adminImportRoutes;

r.get("/products/import/template", { summary: "Columns and example rows for the bulk product upload", auth: "admin", permission: "products:read" }, async (_req, res) => {
  const brand = await db.one<{ slug: string }>(sql`SELECT slug FROM brands ORDER BY name ASC LIMIT 1`);
  return ok(res, importTemplate(brand?.slug ?? "your-brand-slug"));
});

const importQuery = z.object({
  dryRun: booleanQuery.optional(),
  filename: z.string().trim().max(255).optional(),
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

r.post("/products/import", {
  summary: "Bulk create / update products, sizes, prices and stock from a CSV or XLSX file",
  description:
    `Send the file bytes as the request body (CSV, TSV or .xlsx, max ${MAX_IMPORT_BYTES / 1024 / 1024} MB / ${MAX_IMPORT_ROWS} rows). ` +
    "One row per size; rows sharing a slug belong to one product. Blank cells leave existing values unchanged. " +
    "With dryRun=true (the default) nothing is written and the response previews every change and problem. " +
    "With dryRun=false the whole file is applied in one transaction – or, if any row has a problem, nothing is (422 with the report).",
  auth: "admin",
  permission: "products:write",
  query: importQuery,
}, async (req, res) => {
  const q = importQuery.parse(req.query);
  const dryRun = q.dryRun ?? true;
  const table = await readTable(await readBody(req, MAX_IMPORT_BYTES, `Files must be ${MAX_IMPORT_BYTES / 1024 / 1024} MB or smaller.`));
  const opts = { can: (permission: string) => hasPermission(req.auth, permission) };

  if (dryRun) {
    const { report } = await planImport(table, opts, db);
    return ok(res, report, report.errorCount ? `Found ${plural(report.errorCount, "problem")}.` : "Preview ready – nothing has been saved yet.");
  }

  const report = await transaction(async (tx) => {
    const { report: planned, plan } = await planImport(table, opts, tx);
    if (planned.errorCount) return planned;
    await applyImport(plan, tx);
    return { ...planned, applied: true };
  });
  if (!report.applied) throw unprocessable(`Nothing was imported – fix ${plural(report.errorCount, "problem")} and upload the file again.`, report, "IMPORT_INVALID");

  const s = report.summary;
  await audit(req, "product.import", "product", null, { file: q.filename ?? null, type: report.fileType, rows: report.rowCount, ...s });
  return ok(
    res,
    report,
    `Import complete: ${plural(s.productsToCreate, "product")} created, ${plural(s.productsToUpdate, "product")} updated (${plural(s.sizesToCreate, "new size")}, ${plural(s.sizesToUpdate, "size")} changed).`,
  );
});
