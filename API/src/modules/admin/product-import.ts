/**
 * Bulk product import (admin → Products → Bulk upload).
 *
 * One spreadsheet row per bottle size. Rows sharing a slug describe one product:
 *   - an existing slug updates that product, a new slug creates it;
 *   - blank cells and missing columns leave existing values unchanged;
 *   - product details may be repeated on every row of a product or given once.
 *
 * `planImport` validates the whole file with the same rules as the product form
 * and works out what would change (the preview). `applyImport` writes that plan;
 * the route runs both in one transaction, so a file is imported entirely or not at all.
 */
import type { z } from "zod";
import {
  insert,
  insertMany,
  sql,
  update,
  type BrandRow,
  type CategoryRow,
  type Db,
  type InventoryRow,
  type ProductRow,
  type ProductVariantRow,
  type StockStatus,
} from "../../db";
import { money, toAmount } from "../../utils/money";
import type { Table, TableKind } from "../../utils/spreadsheet";
import { slug as slugSchema } from "../../validators/common";
import { recomputeMinPrice } from "../catalogue/products.service";
import { productCreateSchema, productUpdateSchema, variantInput } from "./admin.catalogue.routes";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;
/** The report lists at most this many problems (the count is always exact). */
const MAX_LISTED_ERRORS = 300;

// ─────────── Columns ───────────

class CellError extends Error {}
const invalid = (message: string): never => {
  throw new CellError(message);
};

type Parse = (raw: string) => unknown;

const YES = new Set(["yes", "y", "true", "1"]);
const NO = new Set(["no", "n", "false", "0"]);
const yesNo: Parse = (v) => (YES.has(v.toLowerCase()) ? true : NO.has(v.toLowerCase()) ? false : invalid("Use yes or no."));
const wholeNumber: Parse = (v) => (/^\d+(\.0+)?$/.test(v) ? Number.parseInt(v, 10) : invalid("Use a whole number (0 or more)."));
const millilitres: Parse = (v) => {
  const m = /^(\d+)\s*(ml)?$/i.exec(v);
  return m ? Number(m[1]) : invalid("Use the size in ml, e.g. 100.");
};
/** "₹1,499.00" / "Rs. 1499" → "1499.00" (range and decimals are checked by the variant schema). */
const rupees: Parse = (v) => v.replace(/^(₹|rs\.?|inr)\s*/i, "").replace(/[,\s]/g, "");
const choice =
  (options: Record<string, string>, hint: string): Parse =>
  (v) =>
    options[v.toLowerCase().replace(/[\s-]+/g, "_")] ?? invalid(`Use ${hint}.`);

const STOCK: Record<string, StockStatus> = {
  in_stock: "IN_STOCK",
  low_stock: "LOW_STOCK",
  out_of_stock: "OUT_OF_STOCK",
  preorder: "PREORDER",
  pre_order: "PREORDER",
};
const GENDER = { men: "MEN", man: "MEN", male: "MEN", women: "WOMEN", woman: "WOMEN", female: "WOMEN", unisex: "UNISEX" };
const CONCENTRATION = {
  edp: "EDP",
  eau_de_parfum: "EDP",
  extrait: "EXTRAIT",
  extrait_de_parfum: "EXTRAIT",
  edt: "EDT",
  eau_de_toilette: "EDT",
  attar: "ATTAR",
};
const NOTE_BASIS = {
  published: "PUBLISHED",
  verified: "PUBLISHED",
  editorial: "EDITORIAL_IMPRESSION",
  editorial_impression: "EDITORIAL_IMPRESSION",
  impression: "EDITORIAL_IMPRESSION",
};

/** Product fields an import can set (keys of the product create schema). */
type ProductField = Exclude<keyof z.input<typeof productCreateSchema>, "slug" | "variants">;
type SizeField = "sizeMl" | "price" | "mrp" | "sku" | "isActive" | "quantity" | "stockStatus";

interface ColumnDef {
  key: string;
  label: string;
  help: string;
  /** Other accepted header spellings (compared after normalising, like `key`). */
  aliases?: string[];
  /** A product field, a size field, or the slug that identifies the product. */
  target: { product: ProductField } | { size: SizeField } | "slug";
  requiredForNew?: boolean;
  parse?: Parse;
  /** Writing this column needs an extra permission beyond products:write. */
  permission?: string;
}

/** Template column order: identity, then sizes / prices / stock, then the product details. */
export const IMPORT_COLUMNS: ColumnDef[] = [
  { key: "slug", label: "URL slug", target: "slug", aliases: ["handle", "product_slug"], help: "Identifies the product. An existing slug updates that product, a new one creates it. Blank = made from the name." },
  { key: "name", label: "Product name", target: { product: "name" }, aliases: ["product_name", "product", "title"], requiredForNew: true, help: "Shown on the store." },
  { key: "brand", label: "Brand", target: { product: "brandSlug" }, aliases: ["brand_slug", "brand_name"], requiredForNew: true, help: "Brand slug or name. The brand must already exist (Catalog → Brands)." },
  { key: "size_ml", label: "Size (ml)", target: { size: "sizeMl" }, aliases: ["size", "ml", "volume", "volume_ml"], parse: millilitres, help: "One row per bottle size – repeat the slug on each row. Needed for the price and stock columns." },
  { key: "price_inr", label: "Selling price (₹)", target: { size: "price" }, aliases: ["price", "selling_price", "sale_price"], parse: rupees, permission: "pricing:write", help: "Up to 2 decimals. A size can be ordered once it has a price." },
  { key: "mrp_inr", label: "MRP (₹)", target: { size: "mrp" }, aliases: ["mrp"], parse: rupees, permission: "pricing:write", help: "Optional. Can't be lower than the selling price." },
  { key: "sku", label: "SKU", target: { size: "sku" }, aliases: ["sku_code"], help: "Optional. Must be unique across all sizes." },
  { key: "stock_qty", label: "Stock qty", target: { size: "quantity" }, aliases: ["stock", "quantity", "qty", "stock_quantity"], parse: wholeNumber, permission: "inventory:write", help: "Units in stock. New sizes without a number aren't stock-tracked." },
  { key: "stock_status", label: "Stock status", target: { size: "stockStatus" }, aliases: ["availability"], parse: choice(STOCK, "in_stock, low_stock, out_of_stock or preorder"), permission: "inventory:write", help: "Optional override: in_stock, low_stock, out_of_stock or preorder." },
  { key: "size_active", label: "Size active", target: { size: "isActive" }, aliases: ["variant_active", "active_size"], parse: yesNo, help: "yes / no. Inactive sizes can't be bought." },
  { key: "published", label: "Published on the store", target: { product: "isPublished" }, aliases: ["is_published", "visible"], parse: yesNo, help: "yes / no. New products stay hidden unless this is yes." },
  { key: "fragrance_family", label: "Fragrance family", target: { product: "fragranceFamily" }, aliases: ["family"], requiredForNew: true, help: 'e.g. "Amber Vanilla".' },
  { key: "note_basis", label: "Notes are…", target: { product: "noteBasis" }, parse: choice(NOTE_BASIS, "published or editorial"), help: "published (the brand's notes) or editorial (our impression, labelled as unverified). New products default to published." },
  { key: "top_notes", label: "Top notes", target: { product: "topNotes" }, requiredForNew: true, help: "" },
  { key: "heart_notes", label: "Heart notes", target: { product: "heartNotes" }, aliases: ["middle_notes"], requiredForNew: true, help: "" },
  { key: "base_notes", label: "Base notes", target: { product: "baseNotes" }, requiredForNew: true, help: "" },
  { key: "scent_character", label: "Scent character", target: { product: "scentCharacter" }, requiredForNew: true, help: "One or two lines shown on product cards." },
  { key: "description", label: "Description", target: { product: "description" }, help: "" },
  { key: "occasions", label: "Occasions", target: { product: "occasions" }, requiredForNew: true, help: 'e.g. "Evening, special occasions".' },
  { key: "season", label: "Season", target: { product: "season" }, aliases: ["seasons"], requiredForNew: true, help: 'e.g. "Autumn, winter".' },
  { key: "gender", label: "Gender", target: { product: "gender" }, parse: choice(GENDER, "men, women or unisex"), help: "men, women or unisex." },
  { key: "concentration", label: "Concentration", target: { product: "concentration" }, parse: choice(CONCENTRATION, "edp, extrait, edt or attar"), help: "edp, extrait, edt or attar." },
  { key: "concentration_note", label: "Concentration note", target: { product: "concentrationNote" }, help: "" },
  { key: "target_audience", label: "Target audience", target: { product: "targetAudience" }, help: "" },
  { key: "categories", label: "Categories", target: { product: "categorySlugs" }, aliases: ["category", "category_slugs", "collections"], help: "Category slugs or names separated by | – replaces the product's categories." },
  { key: "new_arrival", label: "New arrival", target: { product: "isNew" }, aliases: ["new", "is_new"], parse: yesNo, help: "yes / no." },
  { key: "bestseller", label: "Bestseller", target: { product: "isBestseller" }, aliases: ["is_bestseller"], parse: yesNo, help: "yes / no." },
  { key: "featured", label: "Featured on home page", target: { product: "isFeatured" }, aliases: ["is_featured"], parse: yesNo, help: "yes / no." },
  { key: "featured_rank", label: "Featured position", target: { product: "featuredRank" }, aliases: ["featured_position"], parse: wholeNumber, help: "Lower numbers show first." },
  { key: "brand_label", label: "Brand line as printed", target: { product: "brandLabel" }, help: 'e.g. "Lattafa / Asdaaf". Defaults to the brand name.' },
  { key: "catalogue_name", label: "Catalogue / inventory name", target: { product: "catalogueName" }, aliases: ["inventory_name"], help: "Exactly as on the stock list. Defaults to the product name." },
  { key: "inventory_size_ml", label: "Bottle size on stock list (ml)", target: { product: "inventorySizeMl" }, parse: millilitres, help: "" },
  { key: "research_basis", label: "Research basis (internal)", target: { product: "researchBasis" }, help: "" },
  { key: "review_note", label: "Review note (internal)", target: { product: "reviewNote" }, help: "Things still to confirm." },
];

/** "Selling price (₹)" → "selling_price", "Size (ml)" → "size_ml". */
const normHeader = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const HEADER_LOOKUP = new Map<string, ColumnDef>();
for (const c of IMPORT_COLUMNS) for (const name of [c.key, normHeader(c.label), ...(c.aliases ?? [])]) HEADER_LOOKUP.set(normHeader(name), c);

const columnOfField = new Map<string, ColumnDef>(IMPORT_COLUMNS.flatMap((c) => (typeof c.target === "object" ? [[Object.values(c.target)[0] as string, c]] : [])));

const slugify = (v: string) =>
  v
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160);

// ─────────── Report ───────────

export interface ImportIssue {
  /** Spreadsheet row number (header = 1), or null for file-level problems. */
  row: number | null;
  column: string | null;
  message: string;
}

export interface ImportItem {
  row: number;
  slug: string;
  name: string;
  action: "create" | "update" | "unchanged";
  changes: string[];
}

export interface ImportReport {
  fileType: TableKind;
  rowCount: number;
  /** Recognised columns, in file order. */
  columns: string[];
  summary: { productsToCreate: number; productsToUpdate: number; productsUnchanged: number; sizesToCreate: number; sizesToUpdate: number };
  errorCount: number;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  items: ImportItem[];
  applied: boolean;
}

// ─────────── Plan ───────────

interface SizePlan {
  sizeMl: number;
  /** null → a new size. */
  variantId: string | null;
  variant: { sku?: string; price?: string; mrp?: string; isActive?: boolean };
  stock: { quantity?: number; stockStatus?: StockStatus };
}

interface ProductPlan {
  slug: string;
  /** null → a new product. */
  productId: string | null;
  /** Columns for the products table (create: the full validated record). */
  data: Record<string, unknown>;
  categoryIds?: string[];
  sizes: SizePlan[];
}

export type ImportPlan = ProductPlan[];

interface Row {
  line: number;
  values: Map<ColumnDef, string>;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
const changeText = (label: string, from: unknown, to: unknown) => {
  const a = show(from);
  const b = show(to);
  if (a.length > 40 || b.length > 40) return `${label} updated`;
  return a === "—" ? `${label} set to ${b}` : `${label}: ${a} → ${b}`;
};
const rupeeText = (v: unknown) => (v === null || v === undefined ? null : `₹${toAmount(v as string)}`);
const sameMoney = (a: { toString(): string } | null, b: string) => a !== null && money(a).equals(money(b));

/**
 * Validate a parsed spreadsheet and work out the changes. Reads only – nothing
 * is written. `can` answers whether the signed-in admin holds a permission.
 */
export async function planImport(table: Table, opts: { can: (permission: string) => boolean }, ex: Db): Promise<{ report: ImportReport; plan: ImportPlan }> {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const report: ImportReport = {
    fileType: table.kind,
    rowCount: 0,
    columns: [],
    summary: { productsToCreate: 0, productsToUpdate: 0, productsUnchanged: 0, sizesToCreate: 0, sizesToUpdate: 0 },
    errorCount: 0,
    errors: [],
    warnings,
    items: [],
    applied: false,
  };
  const done = (plan: ImportPlan = []) => {
    report.errorCount = errors.length;
    report.errors = errors.slice(0, MAX_LISTED_ERRORS);
    return { report, plan };
  };
  const fail = (row: number | null, column: string | null, message: string) => void errors.push({ row, column, message });

  // ── Header: the first of the top rows that names a slug or name column (allows a title row above it).
  const headerIndex = table.rows.slice(0, 10).findIndex((r) => r.cells.some((c) => ["slug", "name"].includes(HEADER_LOOKUP.get(normHeader(c))?.key ?? "")));
  if (headerIndex < 0) {
    fail(null, null, table.rows.length ? "No slug or name column found. The first row must hold the column names – download the template to see them." : "The file has no rows.");
    return done();
  }
  const header = table.rows[headerIndex]!;
  const columnAt = new Map<number, ColumnDef>();
  header.cells.forEach((cell, i) => {
    if (!cell) return;
    const col = HEADER_LOOKUP.get(normHeader(cell));
    if (!col) return warnings.push({ row: header.line, column: cell, message: `Column "${cell}" isn't recognised and was ignored.` });
    if ([...columnAt.values()].includes(col)) return fail(header.line, cell, `Column "${cell}" appears twice (as ${col.key}).`);
    columnAt.set(i, col);
  });
  report.columns = [...columnAt.values()].map((c) => c.key);

  const rows: Row[] = [];
  for (const r of table.rows.slice(headerIndex + 1)) {
    const values = new Map<ColumnDef, string>();
    columnAt.forEach((col, i) => {
      const v = r.cells[i] ?? "";
      if (v) values.set(col, v);
    });
    if (values.size) rows.push({ line: r.line, values });
  }
  report.rowCount = rows.length;
  if (!rows.length) fail(null, null, "The file has a header row but no data rows.");
  if (rows.length > MAX_IMPORT_ROWS) fail(null, null, `The file has ${rows.length} rows – the limit is ${MAX_IMPORT_ROWS}. Split it into smaller files.`);

  for (const col of columnAt.values()) {
    if (col.permission && !opts.can(col.permission) && rows.some((r) => r.values.has(col)))
      fail(null, col.key, `You need the ${col.permission} permission to import ${col.label.toLowerCase()}.`);
  }
  if (errors.length) return done();

  // ── Group rows by product slug.
  const slugCol = IMPORT_COLUMNS.find((c) => c.key === "slug")!;
  const nameCol = IMPORT_COLUMNS.find((c) => c.key === "name")!;
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const raw = row.values.get(slugCol) ?? slugify(row.values.get(nameCol) ?? "");
    if (!raw) {
      fail(row.line, "slug", "Give a slug or a product name.");
      continue;
    }
    const parsed = slugSchema.safeParse(raw);
    if (!parsed.success) {
      fail(row.line, "slug", `"${raw}" isn't a valid slug – use lowercase letters, numbers and hyphens.`);
      continue;
    }
    const list = groups.get(parsed.data) ?? [];
    list.push(row);
    groups.set(parsed.data, list);
  }

  // ── Reference data, in a handful of queries.
  const slugs = [...groups.keys()];
  const [brands, categories, products] = await Promise.all([
    ex.many<BrandRow>(sql`SELECT * FROM brands`),
    ex.many<CategoryRow>(sql`SELECT * FROM categories`),
    ex.many<ProductRow>(sql`SELECT * FROM products WHERE slug IN (${slugs})`),
  ]);
  const productIds = products.map((p) => p.id);
  const [variants, productCats] = await Promise.all([
    ex.many<ProductVariantRow>(sql`SELECT * FROM product_variants WHERE productId IN (${productIds})`),
    ex.many<{ productId: string; categoryId: string }>(sql`SELECT productId, categoryId FROM product_categories WHERE productId IN (${productIds})`),
  ]);
  const inventory = await ex.many<InventoryRow>(sql`SELECT * FROM inventory WHERE variantId IN (${variants.map((v) => v.id)})`);
  const skuCol = IMPORT_COLUMNS.find((c) => c.key === "sku")!;
  const fileSkus = rows.flatMap((r) => (r.values.has(skuCol) ? [r.values.get(skuCol)!] : []));
  const skuOwners = await ex.many<{ id: string; sku: string; sizeMl: number; slug: string }>(
    sql`SELECT v.id, v.sku, v.sizeMl, p.slug FROM product_variants v JOIN products p ON p.id = v.productId WHERE v.sku IN (${fileSkus})`,
  );

  const lower = (s: string) => s.toLowerCase();
  const brandOf = (v: string) => brands.find((b) => lower(b.slug) === lower(v) || lower(b.name) === lower(v) || b.slug === slugify(v));
  const categoryOf = (v: string) => categories.find((c) => lower(c.slug) === lower(v) || lower(c.name) === lower(v) || c.slug === slugify(v));
  const productBySlug = new Map(products.map((p) => [p.slug, p]));
  const inventoryOf = new Map(inventory.map((i) => [i.variantId, i]));
  const skuOwnerOf = new Map(skuOwners.map((o) => [lower(o.sku), o]));
  const skuSeenAt = new Map<string, number>();

  const plan: ImportPlan = [];
  for (const [slug, groupRows] of groups) {
    const firstLine = groupRows[0]!.line;
    const existing = productBySlug.get(slug) ?? null;
    const errorsBefore = errors.length;
    const changes: string[] = [];

    // Product-level cells: one value per column across the product's rows.
    const fields = new Map<ProductField, { value: unknown; line: number }>();
    const seen = new Map<ColumnDef, { raw: string; line: number }>();
    for (const row of groupRows) {
      for (const [col, raw] of row.values) {
        if (typeof col.target !== "object" || !("product" in col.target)) continue;
        const prev = seen.get(col);
        if (prev) {
          if (prev.raw !== raw) fail(row.line, col.key, `${col.label} differs from row ${prev.line} for the same product (${slug}).`);
          continue;
        }
        seen.set(col, { raw, line: row.line });
        try {
          let value: unknown = col.parse ? col.parse(raw) : raw;
          if (col.key === "brand") {
            const brand = brandOf(raw);
            value = brand ? brand.slug : invalid(`Unknown brand "${raw}". Add it under Catalog → Brands first.`);
          } else if (col.key === "categories") {
            const tokens = raw.split(/[|;,]/).map((t) => t.trim()).filter(Boolean);
            const unknown = tokens.filter((t) => !categoryOf(t));
            if (unknown.length) invalid(`Unknown categor${unknown.length > 1 ? "ies" : "y"}: ${unknown.join(", ")}.`);
            value = [...new Set(tokens.map((t) => categoryOf(t)!.slug))];
          }
          fields.set(col.target.product, { value, line: row.line });
        } catch (e) {
          if (!(e instanceof CellError)) throw e;
          fail(row.line, col.key, e.message);
        }
      }
    }

    // Keep only what differs from the stored product (so unchanged legacy values never fail validation).
    const input: Record<string, unknown> = {};
    const lineOf: Record<string, number> = {};
    let categoryIds: string[] | undefined;
    for (const [field, { value, line }] of fields) {
      const col = columnOfField.get(field)!;
      if (existing) {
        if (field === "brandSlug") {
          const brand = brands.find((b) => b.slug === value)!;
          if (brand.id === existing.brandId) continue;
          changes.push(changeText(col.label, brands.find((b) => b.id === existing.brandId)?.name, brand.name));
        } else if (field === "categorySlugs") {
          const ids = (value as string[]).map((s) => categories.find((c) => c.slug === s)!.id);
          const current = productCats.filter((pc) => pc.productId === existing.id).map((pc) => pc.categoryId);
          if (ids.length === current.length && ids.every((id) => current.includes(id))) continue;
          const names = (list: string[]) => list.map((id) => categories.find((c) => c.id === id)?.slug).join(", ");
          changes.push(changeText(col.label, names(current), names(ids)));
          categoryIds = ids;
        } else {
          const stored = existing[field as keyof ProductRow];
          if (stored === value) continue;
          changes.push(changeText(col.label, stored, value));
        }
      }
      input[field] = value;
      lineOf[field] = line;
    }

    let data: Record<string, unknown> = {};
    if (!existing) {
      for (const col of IMPORT_COLUMNS) {
        if (col.requiredForNew && typeof col.target === "object" && "product" in col.target && !fields.has(col.target.product) && !seen.has(col))
          fail(firstLine, col.key, `${col.label} is required for a new product (${slug}).`);
      }
      input.noteBasis ??= "PUBLISHED";
      input.isPublished ??= false;
    }
    if (errors.length === errorsBefore) {
      const parsed = existing ? productUpdateSchema.safeParse(input) : productCreateSchema.safeParse({ ...input, slug, variants: [] });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? "");
          fail(lineOf[field] ?? firstLine, columnOfField.get(field)?.key ?? null, issue.message);
        }
      } else {
        const { brandSlug, categorySlugs, ...rest } = parsed.data as Record<string, unknown> & { brandSlug?: string; categorySlugs?: string[] };
        delete rest.variants;
        data = rest;
        if (brandSlug) {
          const brand = brands.find((b) => b.slug === brandSlug)!;
          data.brandId = brand.id;
          if (!existing) {
            data.catalogueName ??= data.name;
            data.brandLabel ??= brand.name;
          }
        }
        if (!existing && categorySlugs) categoryIds = categorySlugs.map((s) => categories.find((c) => c.slug === s)!.id);
      }
    }

    // Sizes.
    const sizes: SizePlan[] = [];
    const sizeLines = new Map<number, number>();
    for (const row of groupRows) {
      const cells = [...row.values].filter(([col]) => typeof col.target === "object" && "size" in col.target);
      if (!cells.length) continue;
      const raw: Partial<Record<SizeField, unknown>> = {};
      let rowOk = true;
      for (const [col, v] of cells) {
        try {
          raw[(col.target as { size: SizeField }).size] = col.parse ? col.parse(v) : v;
        } catch (e) {
          if (!(e instanceof CellError)) throw e;
          fail(row.line, col.key, e.message);
          rowOk = false;
        }
      }
      if (raw.sizeMl === undefined) {
        if (rowOk) fail(row.line, "size_ml", "Size (ml) is needed for the price, SKU and stock columns.");
        continue;
      }
      if (!rowOk) continue;
      const sizeMl = raw.sizeMl as number;
      if (sizeLines.has(sizeMl)) {
        fail(row.line, "size_ml", `${sizeMl} ml is listed twice for ${slug} (also row ${sizeLines.get(sizeMl)}).`);
        continue;
      }
      sizeLines.set(sizeMl, row.line);

      const v = variantInput.partial().safeParse({ sizeMl, sku: raw.sku, price: raw.price, mrp: raw.mrp, isActive: raw.isActive });
      if (!v.success) {
        for (const issue of v.error.issues) fail(row.line, columnOfField.get(String(issue.path[0]))?.key ?? null, issue.message);
        continue;
      }
      const current = existing ? (variants.find((x) => x.productId === existing.id && x.sizeMl === sizeMl) ?? null) : null;
      const inv = current ? (inventoryOf.get(current.id) ?? null) : null;
      const label = `${sizeMl} ml`;
      const size: SizePlan = { sizeMl, variantId: current?.id ?? null, variant: {}, stock: {} };
      const sizeChanges: string[] = [];

      const price = v.data.price ?? undefined;
      const mrp = v.data.mrp ?? undefined;
      if (price !== undefined && !(current && sameMoney(current.price, price))) {
        size.variant.price = price;
        sizeChanges.push(changeText(`${label} price`, rupeeText(current?.price), rupeeText(price)));
      }
      if (mrp !== undefined && !(current && sameMoney(current.mrp, mrp))) {
        size.variant.mrp = mrp;
        sizeChanges.push(changeText(`${label} MRP`, rupeeText(current?.mrp), rupeeText(mrp)));
      }
      const finalPrice = price ?? current?.price?.toString() ?? null;
      const finalMrp = mrp ?? current?.mrp?.toString() ?? null;
      if (finalPrice && finalMrp && money(finalMrp).lessThan(money(finalPrice)))
        fail(row.line, mrp !== undefined ? "mrp_inr" : "price_inr", `MRP ${rupeeText(finalMrp)} is lower than the selling price ${rupeeText(finalPrice)}.`);

      if (v.data.sku) {
        const key = lower(v.data.sku);
        const owner = skuOwnerOf.get(key);
        if (skuSeenAt.has(key)) fail(row.line, "sku", `SKU ${v.data.sku} is also used on row ${skuSeenAt.get(key)}.`);
        else if (owner && owner.id !== current?.id) fail(row.line, "sku", `SKU ${v.data.sku} already belongs to ${owner.slug} ${owner.sizeMl} ml.`);
        skuSeenAt.set(key, row.line);
        if (current?.sku !== v.data.sku) {
          size.variant.sku = v.data.sku;
          sizeChanges.push(changeText(`${label} SKU`, current?.sku, v.data.sku));
        }
      }
      if (v.data.isActive !== undefined && current?.isActive !== v.data.isActive) {
        size.variant.isActive = v.data.isActive;
        if (current) sizeChanges.push(changeText(`${label} active`, current.isActive, v.data.isActive));
      }
      if (raw.quantity !== undefined && inv?.quantity !== raw.quantity) {
        size.stock.quantity = raw.quantity as number;
        sizeChanges.push(changeText(`${label} stock`, inv?.quantity, raw.quantity));
      }
      if (raw.stockStatus !== undefined && inv?.stockStatus !== raw.stockStatus) {
        size.stock.stockStatus = raw.stockStatus as StockStatus;
        sizeChanges.push(changeText(`${label} stock status`, inv?.stockStatus, raw.stockStatus));
      }

      if (!current) {
        report.summary.sizesToCreate++;
        changes.push(`New size ${label}${price ? ` at ${rupeeText(price)}` : " (no price yet)"}`);
        sizes.push(size);
      } else if (sizeChanges.length) {
        report.summary.sizesToUpdate++;
        changes.push(...sizeChanges);
        sizes.push(size);
      }
    }

    if (!existing && !sizeLines.size && errors.length === errorsBefore)
      warnings.push({ row: firstLine, column: "size_ml", message: `${slug} has no sizes, so it can't be ordered until one is added.` });

    const name = String(input.name ?? existing?.name ?? slug);
    const action: ImportItem["action"] = !existing ? "create" : changes.length ? "update" : "unchanged";
    report.items.push({ row: firstLine, slug, name, action, changes });
    report.summary[action === "create" ? "productsToCreate" : action === "update" ? "productsToUpdate" : "productsUnchanged"]++;
    if (action !== "unchanged") plan.push({ slug, productId: existing?.id ?? null, data, categoryIds, sizes });
  }

  return done(errors.length ? [] : plan);
}

/** Write a validated plan (call inside a transaction). */
export async function applyImport(plan: ImportPlan, tx: Db) {
  for (const p of plan) {
    let productId = p.productId;
    if (!productId) {
      productId = await insert(tx, "products", { ...p.data, slug: p.slug });
    } else if (Object.keys(p.data).length) {
      await update(tx, "products", p.data, sql`id = ${productId}`);
    }
    if (p.categoryIds) {
      await tx.run(sql`DELETE FROM product_categories WHERE productId = ${productId}`);
      await insertMany(tx, "product_categories", p.categoryIds.map((categoryId) => ({ productId, categoryId })), { id: false });
    }
    for (const s of p.sizes) {
      let variantId = s.variantId;
      if (!variantId) {
        variantId = await insert(tx, "product_variants", { productId, sizeMl: s.sizeMl, isActive: true, ...s.variant });
        await insert(tx, "inventory", { variantId, ...s.stock });
        continue;
      }
      if (Object.keys(s.variant).length) await update(tx, "product_variants", s.variant, sql`id = ${variantId}`);
      if (Object.keys(s.stock).length && !(await update(tx, "inventory", s.stock, sql`variantId = ${variantId}`)))
        await insert(tx, "inventory", { variantId, ...s.stock });
    }
    if (!p.productId || p.sizes.length) await recomputeMinPrice(productId, tx);
  }
}

/** Column guide + example rows for the admin's "Download template". */
export function importTemplate(brandSlug: string) {
  const base = {
    slug: "sample-oud-intense",
    name: "Sample Oud Intense",
    brand: brandSlug,
    published: "no",
    fragrance_family: "Oud Woods",
    note_basis: "published",
    top_notes: "Saffron, Bergamot",
    heart_notes: "Rose, Oud",
    base_notes: "Amber, Musk",
    scent_character: "Smoky rose over dark woods.",
    occasions: "Evening, special occasions",
    season: "Autumn, winter",
    gender: "unisex",
    concentration: "edp",
  };
  return {
    columns: IMPORT_COLUMNS.map((c) => ({
      key: c.key,
      label: c.label,
      help: c.help,
      requiredForNew: Boolean(c.requiredForNew),
      scope: c.target === "slug" ? "key" : "size" in c.target ? "size" : "product",
    })),
    examples: [
      { ...base, size_ml: "100", price_inr: "1499", mrp_inr: "1799", stock_qty: "12" },
      { slug: base.slug, size_ml: "50", price_inr: "899", mrp_inr: "999", stock_qty: "20" },
    ] as Array<Record<string, string>>,
    maxRows: MAX_IMPORT_ROWS,
    maxBytes: MAX_IMPORT_BYTES,
  };
}
