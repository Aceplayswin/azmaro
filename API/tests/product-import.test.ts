import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InventoryRow, ProductRow, ProductVariantRow } from "../src/db";
import { recomputeMinPrice } from "../src/modules/catalogue/products.service";
import { adminClient, countRows, db, findRow, priceProduct, registerCustomer, sql, type Client } from "./helpers";

const IMPORT = "/api/v1/admin/products/import";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Send a file the way the admin panel does: raw bytes as the request body. */
const upload = (c: Client, body: string | Buffer, query = "", type = "text/csv") =>
  c.agent
    .post(`${IMPORT}${query}`)
    .set("X-CSRF-Token", c.csrf)
    .set("Content-Type", type)
    .send(Buffer.isBuffer(body) ? body : Buffer.from(body, "utf8"));

const csv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");

type Item = { slug: string; action: string; changes: string[] };
const item = (res: { body: { data: { items: Item[] } } }, slug: string) => res.body.data.items.find((i) => i.slug === slug)!;

async function variantOf(slug: string, sizeMl: number) {
  const p = await findRow<ProductRow>("products", sql`slug = ${slug}`);
  const v = await findRow<ProductVariantRow>("product_variants", sql`productId = ${p.id} AND sizeMl = ${sizeMl}`);
  const inv = await findRow<InventoryRow>("inventory", sql`variantId = ${v.id}`);
  return { product: p, variant: v, inventory: inv };
}

let admin: Client;

beforeAll(async () => {
  admin = await adminClient();
  await priceProduct("hawas-thunder", 100, "900.00", { stock: 5 });
});

// Other test files count and price the seeded catalogue – leave it as it was.
afterAll(async () => {
  await db.run(sql`DELETE FROM products WHERE slug = 'import-test-oud'`);
  const { product, variant } = await variantOf("hawas-thunder", 100);
  await db.run(sql`UPDATE product_variants SET price = NULL, mrp = NULL WHERE id = ${variant.id}`);
  await db.run(sql`UPDATE inventory SET quantity = NULL WHERE variantId = ${variant.id}`);
  await recomputeMinPrice(product.id);
});

describe("bulk product import", () => {
  const header = ["slug", "name", "brand", "size_ml", "price_inr", "mrp_inr", "stock_qty", "fragrance_family", "top_notes", "heart_notes", "base_notes", "scent_character", "occasions", "season", "categories", "published"];
  const blank = (n: number) => Array<string>(n).fill("");
  const file = csv([
    header,
    ["hawas-thunder", "", "", "100", "₹950", "1,100", "8", ...blank(9)],
    ["import-test-oud", "Import Test Oud", "Rasasi", "100", "1499", "1799", "12", "Oud Woods", "Saffron, Bergamot", "Rose, Oud", "Amber, Musk", "Smoky rose over dark woods.", "Evening", "Autumn, winter", "Oud & Woods", "yes"],
    ["import-test-oud", "", "", "50", "899", "", "", ...blank(9)],
  ]);

  it("serves the column guide for the template", async () => {
    const res = await admin.get(`${IMPORT}/template`);
    expect(res.status).toBe(200);
    const keys = res.body.data.columns.map((c: { key: string }) => c.key);
    expect(keys.slice(0, 5)).toEqual(["slug", "name", "brand", "size_ml", "price_inr"]);
    expect(res.body.data.examples[0]).toMatchObject({ slug: "sample-oud-intense", size_ml: "100" });
  });

  it("previews a file without writing anything", async () => {
    const res = await upload(admin, file);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      fileType: "csv",
      rowCount: 3,
      errorCount: 0,
      applied: false,
      summary: { productsToCreate: 1, productsToUpdate: 1, productsUnchanged: 0, sizesToCreate: 2, sizesToUpdate: 1 },
    });
    expect(item(res, "hawas-thunder").changes).toEqual(["100 ml price: ₹900 → ₹950", "100 ml MRP set to ₹1100", "100 ml stock: 5 → 8"]);
    expect(item(res, "import-test-oud")).toMatchObject({ action: "create", changes: ["New size 100 ml at ₹1499", "New size 50 ml at ₹899"] });
    expect(await countRows("products", sql`slug = 'import-test-oud'`)).toBe(0);
    expect((await variantOf("hawas-thunder", 100)).variant.price?.toString()).toBe("900");
  });

  it("applies the whole file: creates products with sizes and stock, updates existing prices", async () => {
    const res = await upload(admin, file, "?dryRun=false&filename=prices.csv");
    expect(res.status).toBe(200);
    expect(res.body.data.applied).toBe(true);

    const created = await variantOf("import-test-oud", 100);
    expect(created.product).toMatchObject({ name: "Import Test Oud", isPublished: true, noteBasis: "PUBLISHED", catalogueName: "Import Test Oud", brandLabel: "Rasasi" });
    expect(created.product.minPrice?.toString()).toBe("899");
    expect(created.variant.price?.toString()).toBe("1499");
    expect(created.variant.mrp?.toString()).toBe("1799");
    expect(created.inventory.quantity).toBe(12);
    const small = await variantOf("import-test-oud", 50);
    expect(small.variant.mrp).toBeNull();
    expect(small.inventory.quantity).toBeNull(); // no stock number → not tracked
    expect(await countRows("product_categories", sql`productId = ${created.product.id}`)).toBe(1);

    const updated = await variantOf("hawas-thunder", 100);
    expect(updated.variant.price?.toString()).toBe("950");
    expect(updated.variant.mrp?.toString()).toBe("1100");
    expect(updated.inventory.quantity).toBe(8);
    expect(updated.product.minPrice?.toString()).toBe("950");

    const log = await db.one<{ meta: { file: string; productsToCreate: number } }>(sql`SELECT meta FROM audit_logs WHERE action = 'product.import' ORDER BY createdAt DESC LIMIT 1`);
    expect(log?.meta).toMatchObject({ file: "prices.csv", productsToCreate: 1 });
  });

  it("reports an unchanged file as unchanged", async () => {
    const res = await upload(admin, file);
    expect(res.body.data.summary).toMatchObject({ productsToCreate: 0, productsToUpdate: 0, productsUnchanged: 2, sizesToCreate: 0, sizesToUpdate: 0 });
  });

  it("rejects the whole file when any row is invalid, naming the row and column", async () => {
    const bad = csv([
      ["slug", "name", "brand", "size_ml", "price_inr", "mrp_inr"],
      ["hawas-la-mer", "", "", "100", "1200", "1000"],
      ["import-bad-brand", "Bad Brand", "No Such Brand", "100", "500", ""],
      ["hawas-la-mer", "", "", "abc", "", ""],
      ["hawas-la-mer", "", "", "100", "1300", ""],
    ]);
    const preview = await upload(admin, bad);
    expect(preview.status).toBe(200);
    expect(preview.body.data.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 2, column: "mrp_inr", message: expect.stringMatching(/lower than the selling price/) }),
        expect.objectContaining({ row: 3, column: "brand", message: expect.stringMatching(/Unknown brand/) }),
        expect.objectContaining({ row: 3, column: "top_notes", message: expect.stringMatching(/required for a new product/) }),
        expect.objectContaining({ row: 4, column: "size_ml" }),
        expect.objectContaining({ row: 5, column: "size_ml", message: expect.stringMatching(/listed twice/) }),
      ]),
    );

    const res = await upload(admin, bad, "?dryRun=false");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("IMPORT_INVALID");
    expect(res.body.error.details.errorCount).toBeGreaterThanOrEqual(5);
    expect(await countRows("products", sql`slug = 'import-bad-brand'`)).toBe(0);
    expect((await findRow<ProductRow>("products", sql`slug = 'hawas-la-mer'`)).minPrice).toBeNull();
  });

  it("reads Excel workbooks (header labels, numeric cells) and semicolon CSVs with a BOM", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Products");
    ws.addRow(["Slug", "Size (ml)", "Selling price (₹)", "Stock qty", "Notes"]);
    ws.addRow(["hawas-thunder", 100, 975.5, 3, "ignored"]);
    const xlsx = await upload(admin, Buffer.from(await wb.xlsx.writeBuffer()), "", XLSX);
    expect(xlsx.status).toBe(200);
    expect(xlsx.body.data).toMatchObject({ fileType: "xlsx", errorCount: 0, columns: ["slug", "size_ml", "price_inr", "stock_qty"] });
    expect(item(xlsx, "hawas-thunder").changes).toEqual(["100 ml price: ₹950 → ₹975.5", "100 ml stock: 8 → 3"]);
    expect(xlsx.body.data.warnings).toEqual([expect.objectContaining({ column: "Notes" })]);

    const semi = await upload(admin, "﻿slug;size_ml;price_inr\r\nhawas-thunder;100;960\r\n");
    expect(semi.body.data).toMatchObject({ fileType: "csv", errorCount: 0 });
    expect(item(semi, "hawas-thunder").changes).toEqual(["100 ml price: ₹950 → ₹960"]);
  });

  it("refuses files it can't read", async () => {
    const xls = await upload(admin, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), "", "application/vnd.ms-excel");
    expect(xls.status).toBe(422);
    expect(xls.body.error.code).toBe("UNSUPPORTED_FILE");
    expect((await upload(admin, "")).body.error.code).toBe("EMPTY_FILE");
    const noHeader = await upload(admin, "foo,bar\n1,2\n");
    expect(noHeader.body.data.errors[0].message).toMatch(/No slug or name column/);
  });

  it("requires products:write, plus pricing:write for prices", async () => {
    const { client: customer } = await registerCustomer();
    expect((await upload(customer, "slug,published\nhawas-thunder,yes")).status).toBe(403);

    const { client: editor, email } = await registerCustomer();
    await db.run(sql`INSERT INTO roles (name, description, permissions) VALUES ('IMPORT_TEST_EDITOR', 'test', ${JSON.stringify(["admin:access", "products:read", "products:write"])})`);
    await db.run(sql`UPDATE users SET roleId = (SELECT id FROM roles WHERE name = 'IMPORT_TEST_EDITOR') WHERE email = ${email}`);
    const prices = await upload(editor, "slug,size_ml,price_inr\nhawas-thunder,100,1");
    expect(prices.body.data.errors).toEqual([expect.objectContaining({ column: "price_inr", message: expect.stringMatching(/pricing:write/) })]);
    const details = await upload(editor, "slug,new_arrival\nhawas-thunder,yes");
    expect(details.body.data).toMatchObject({ errorCount: 0, summary: { productsToUpdate: 1 } });
  });
});
