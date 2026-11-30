import type { CellValue } from "exceljs";
import { unprocessable } from "./errors";

/**
 * Reads tabular uploads – CSV / TSV (any of , ; or tab) and Excel .xlsx – into
 * rows of strings. The format is recognised from the file's bytes, never from
 * its name or Content-Type.
 */

export type TableKind = "csv" | "xlsx";

/** One non-blank row. `line` is the row number the user sees in Excel (header = 1). */
export interface TableRow {
  line: number;
  cells: string[];
}

export interface Table {
  kind: TableKind;
  /** Header first; blank rows are left out (line numbers still count them). */
  rows: TableRow[];
}

/** Excel "CSV UTF-8" exports start with a byte-order mark. */
export const stripBom = (t: string) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);

/** RFC 4180 CSV: quoted cells may contain the delimiter, newlines and "" escapes. */
export function parseCsv(text: string, delimiter = ","): TableRow[] {
  const rows: TableRow[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push({ line, cells: row });
    row = [];
    cell = "";
    line++;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  endRow();
  return rows;
}

/** The delimiter used on the header line: the most frequent of , ; and tab (outside quotes). */
export function sniffDelimiter(text: string): string {
  const counts = new Map<string, number>([[",", 0], [";", 0], ["\t", 0]]);
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  let best = ",";
  for (const [d, n] of counts) if (n > counts.get(best)!) best = d;
  return best;
}

/** UTF-8 (with or without BOM), UTF-16 LE ("Unicode Text") or – failing UTF-8 – Windows-1252 ("CSV (Comma delimited)"). */
function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf.subarray(2));
  try {
    return stripBom(new TextDecoder("utf-8", { fatal: true }).decode(buf));
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** Plain text of an exceljs cell value (formulas give their cached result). */
function cellText(v: CellValue | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  // toPrecision(15) drops binary noise such as 637.1999999999999 from formulas.
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(15)));
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return v.toISOString();
  if ("richText" in v) return v.richText.map((r) => r.text).join("");
  if ("formula" in v || "sharedFormula" in v) return cellText((v as { result?: CellValue }).result);
  if ("text" in v) return typeof v.text === "string" ? v.text : cellText(v.text as CellValue);
  if ("error" in v) return String(v.error);
  return "";
}

/** First worksheet that has any content. */
async function readXlsx(buf: Buffer): Promise<TableRow[]> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw unprocessable("This Excel file couldn't be read. Open it in Excel, save it again as .xlsx (or CSV) and retry.", undefined, "UNREADABLE_FILE");
  }
  for (const sheet of wb.worksheets) {
    const rows: TableRow[] = [];
    sheet.eachRow((row, line) => {
      // row.values is 1-based and sparse; Array.from turns gaps into "".
      const cells = Array.isArray(row.values) ? Array.from(row.values.slice(1), (v) => cellText(v).trim()) : [];
      if (cells.some(Boolean)) rows.push({ line, cells });
    });
    if (rows.length) return rows;
  }
  return [];
}

const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isOleXls = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

/** Parse an uploaded CSV / TSV / XLSX file. Cells are trimmed. */
export async function readTable(buf: Buffer): Promise<Table> {
  if (!buf.length) throw unprocessable("The file is empty.", undefined, "EMPTY_FILE");
  if (isZip(buf)) return { kind: "xlsx", rows: await readXlsx(buf) };
  if (isOleXls(buf)) throw unprocessable("Old Excel .xls files aren't supported – save it as .xlsx or CSV and upload again.", undefined, "UNSUPPORTED_FILE");
  const text = decodeText(buf);
  if (text.includes("\u0000")) throw unprocessable("This doesn't look like a CSV or Excel (.xlsx) file.", undefined, "UNSUPPORTED_FILE");
  const rows = parseCsv(text, sniffDelimiter(text)).map((r) => ({ line: r.line, cells: r.cells.map((c) => c.trim()) }));
  return { kind: "csv", rows };
}
