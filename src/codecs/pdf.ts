import { sha256Hex } from "./prng.ts";
import type { PdfAttachment } from "../types.ts";

function toUtf16BeHex(text: string): string {
  const buf = Buffer.alloc(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    buf.writeUInt16BE(text.charCodeAt(i), i * 2);
  }
  return buf.toString("hex").toUpperCase();
}

function fromUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length % 4 !== 0) return "";
  const chars: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const code = Number.parseInt(clean.slice(i, i + 4), 16);
    if (Number.isFinite(code)) chars.push(code);
  }
  return String.fromCharCode(...chars);
}

function buildIdentityToUnicodeCmap(allChars: Set<number>): string {
  const sorted = [...allChars].sort((a, b) => a - b);
  const lines = sorted.map((code) => {
    const hex = code.toString(16).toUpperCase().padStart(4, "0");
    return `<${hex}> <${hex}>`;
  });
  const chunks: string[] = [];
  for (let i = 0; i < lines.length; i += 100) {
    const slice = lines.slice(i, i + 100);
    chunks.push(`${slice.length} beginbfchar\n${slice.join("\n")}\nendbfchar`);
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...chunks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

/**
 * Generates a deterministic, standards-compliant PDF 1.4 document supporting full Unicode
 * (both English Latin and Chinese CJK characters) via Identity-H UTF-16BE hex strings and
 * an embedded /ToUnicode CMap, with zero external font files or binary dependencies.
 */
export function renderDocumentPdf(filename: string, lines: readonly string[]): PdfAttachment {
  const wrappedLines: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trimEnd();
    if (!trimmed) {
      wrappedLines.push("");
      continue;
    }
    for (let i = 0; i < trimmed.length; i += 72) {
      wrappedLines.push(trimmed.slice(i, i + 72));
    }
  }

  const allChars = new Set<number>();
  for (const line of wrappedLines) {
    for (let i = 0; i < line.length; i += 1) allChars.add(line.charCodeAt(i));
  }
  if (allChars.size === 0) allChars.add(0x0020);

  const contentOps: string[] = ["BT", "/F1 11 Tf", "48 792 Td", "15 TL"];
  for (const [idx, line] of wrappedLines.entries()) {
    if (idx > 0) contentOps.push("T*");
    if (line.length > 0) contentOps.push(`<${toUtf16BeHex(line)}> Tj`);
  }
  contentOps.push("ET");
  const contentStream = contentOps.join("\n");
  const cmapStream = buildIdentityToUnicodeCmap(allChars);

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light-Identity-H /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 7 0 R >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(contentStream, "utf8")} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${Buffer.byteLength(cmapStream, "utf8")} >>\nstream\n${cmapStream}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, "utf8");
  for (const obj of objects) {
    offsets.push(cursor);
    cursor += Buffer.byteLength(obj, "utf8");
  }
  const xrefOffset = cursor;
  const xrefLines = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(xrefOffset),
    "%%EOF\n",
  ].join("\n");

  const pdfBuffer = Buffer.from(header + objects.join("") + xrefLines, "utf8");
  return {
    filename,
    mimeType: "application/pdf",
    contentBase64: pdfBuffer.toString("base64"),
    sha256: sha256Hex(pdfBuffer),
  };
}

/**
 * Extracts UTF-8 plain text from a LiveMemEval PDF attachment (or standard uncompressed PDF text streams)
 * without requiring native poppler/LibreOffice binaries.
 */
export function extractTextFromPdfBase64(contentBase64: string): string {
  const raw = Buffer.from(contentBase64, "base64");
  if (!raw.subarray(0, 5).equals(Buffer.from("%PDF-", "ascii"))) {
    throw new Error("Invalid PDF header");
  }
  const text = raw.toString("latin1");
  const lines: string[] = [];

  // Extract content stream blocks between BT ... ET
  for (const blockMatch of text.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
    const block = blockMatch[1] ?? "";
    let currentLine = "";
    for (const token of block.matchAll(/(T\*)|<([0-9A-Fa-f\s]+)>\s*Tj|\(([^)\\]*(?:\\.[^)\\]*)*)\)\s*Tj/g)) {
      if (token[1]) {
        lines.push(currentLine);
        currentLine = "";
      } else if (token[2]) {
        currentLine += fromUtf16BeHex(token[2]);
      } else if (token[3] !== undefined) {
        currentLine += token[3].replace(/\\([()\\])/g, "$1");
      }
    }
    if (currentLine) lines.push(currentLine);
  }
  return lines.join("\n").trim();
}
