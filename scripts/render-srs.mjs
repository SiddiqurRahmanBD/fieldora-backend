import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = await readFile(resolve(root, "docs/FIELDORA-SRS.md"), "utf8");
const output = resolve(root, "docs/Fieldora-SRS.pdf");

function toAscii(value) {
  return value
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2022/g, "-")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/[^\x20-\x7e]/g, "?");
}

function cleanMarkdown(line) {
  return toAscii(
    line
      .replace(/^\s*[-*]\s+/, "- ")
      .replace(/^#{1,6}\s+/, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .trim(),
  );
}

const displayLines = [];
let inCode = false;
for (const rawLine of source.split(/\r?\n/)) {
  if (rawLine.trim().startsWith("```")) {
    inCode = !inCode;
    continue;
  }
  if (/^\s*\|?\s*:?-{3,}/.test(rawLine)) continue;
  let line = cleanMarkdown(rawLine);
  if (line.startsWith("|")) {
    line = line
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean)
      .join("  |  ");
  }
  if (line.length === 0) {
    displayLines.push({ text: "", font: "F1", size: 8, leading: 7 });
    continue;
  }
  const isTitle = rawLine.startsWith("# ");
  const isHeading = /^#{2,3}\s/.test(rawLine);
  const width = isTitle ? 56 : isHeading ? 76 : inCode ? 92 : 100;
  const words = line.split(/\s+/);
  let current = "";
  const chunks = [];
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > width && current) {
      chunks.push(current);
      current = word;
    } else current = next;
  }
  if (current) chunks.push(current);
  chunks.forEach((text, index) => {
    displayLines.push({
      text,
      font: isTitle || isHeading ? "F2" : "F1",
      size: isTitle ? 22 : isHeading ? 12 : 8.5,
      leading: isTitle ? 29 : isHeading ? 18 : 11,
      ...(index > 0 && (isTitle || isHeading) ? { font: "F1", size: 8.5, leading: 11 } : {}),
    });
  });
}

const linesPerPage = 54;
const pageGroups = [];
for (let index = 0; index < displayLines.length; index += linesPerPage) {
  pageGroups.push(displayLines.slice(index, index + linesPerPage));
}

function pdfEscape(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

const objects = new Map();
const pageRefs = [];
objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
objects.set(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
for (let index = 0; index < pageGroups.length; index += 1) {
  const pageId = 5 + index * 2;
  const contentId = pageId + 1;
  pageRefs.push(`${pageId} 0 R`);
  const body = [];
  body.push("0.16 0.24 0.34 rg 54 756 504 1 re f");
  body.push("BT /F2 8 Tf 54 770 Td (FIELDORA  |  SOFTWARE REQUIREMENTS SPECIFICATION) Tj ET");
  let y = 735;
  for (const line of pageGroups[index]) {
    if (line.text) {
      body.push(`BT /${line.font} ${line.size} Tf 1 0 0 1 54 ${y} Tm (${pdfEscape(line.text)}) Tj ET`);
    }
    y -= line.leading;
  }
  body.push(`BT /F1 8 Tf 54 34 Td (Fieldora SRS  |  Page ${index + 1} of ${pageGroups.length}) Tj ET`);
  const stream = body.join("\n");
  objects.set(
    pageId,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
  );
  objects.set(contentId, `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`);
}
objects.set(2, `<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageRefs.length} >>`);

let pdf = "%PDF-1.4\n";
const offsets = [0];
for (let id = 1; id <= objects.size + 4; id += 1) {
  const object = objects.get(id);
  if (!object) continue;
  offsets[id] = Buffer.byteLength(pdf, "ascii");
  pdf += `${id} 0 obj\n${object}\nendobj\n`;
}
const xrefOffset = Buffer.byteLength(pdf, "ascii");
const objectCount = objects.size + 1;
pdf += `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
for (let id = 1; id < objectCount; id += 1) {
  pdf += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
await writeFile(output, pdf, "ascii");
process.stdout.write(`Generated ${pageGroups.length} page SRS PDF.\n`);
