// Self-check for the PDF import parser (no test runner in this repo).
//   node scripts/checkParseResume.mjs "/path/to/Saravanakumar_Resume (1).pdf"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import zlib from "node:zlib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import Tesseract from "tesseract.js";
import { extractPdfLines, parseResumeLines, ocrResultToWords, binarizeRGBA, OCR_PARAMS } from "../lib/parseResumePdf.js";

// Node has no canvas, so this OCR hook reads the page's embedded image (the
// browser renders the page to a canvas instead), then runs the same
// binarise → tesseract → words path.
const encodePng = (w, h, rgba) => {
  const rows = [];
  for (let y = 0; y < h; y++) rows.push(Buffer.from([0]), Buffer.from(rgba.subarray(y * w * 4, (y + 1) * w * 4)));
  const chunk = (t, d) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(t), d])));
    return Buffer.concat([len, Buffer.from(t), d, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
};
const worker = await Tesseract.createWorker("eng");
await worker.setParameters(OCR_PARAMS);
const ocr = async (page) => {
  const ops = await page.getOperatorList();
  const img = await new Promise((r) => page.objs.get(ops.argsArray[ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject)][0], r));
  const n = img.width * img.height;
  const rgba = new Uint8ClampedArray(n * 4);
  const ch = img.data.length / n;
  for (let i = 0; i < n; i++) { rgba[i * 4] = img.data[i * ch]; rgba[i * 4 + 1] = img.data[i * ch + 1]; rgba[i * 4 + 2] = img.data[i * ch + 2]; rgba[i * 4 + 3] = 255; }
  const { data } = await worker.recognize(encodePng(img.width, img.height, binarizeRGBA(rgba)), {}, { blocks: true });
  return ocrResultToWords(data, img.width, img.height);
};
import { mergeImportedProfile } from "../lib/mergeImportedProfile.js";

const pdfPath = process.argv[2];
assert.ok(pdfPath, "usage: node scripts/checkParseResume.mjs <resume.pdf>");

// 1. Two-column sample PDF.
const lines = await extractPdfLines(new Uint8Array(await readFile(pdfPath)), pdfjs, { ocr });
await worker.terminate();
if (process.env.DUMP_LINES) for (const l of lines) console.log(l.row, l.x.toFixed(3), l.y.toFixed(3), JSON.stringify(l.text));
if (process.env.DUMP) console.log(JSON.stringify(parseResumeLines(lines), null, 1));
const s = parseResumeLines(lines);
const pi = s.personalInfo;
assert.equal(pi.fullName, "Saravanakumar B");
assert.equal(pi.email, "sathishsaravana2009@gmail.com");
assert.match(pi.phone, /6379206828/);
assert.match(pi.github, /github\.com\/sathishsaravana/);
assert.match(s.experience[0].company, /FA Software Services/);
assert.equal(s.education.length, 3);
assert.match(s.education[0].degree, /Bachelor of Computer Applications/);
assert.ok(s.skills.some((g) => /TypeScript/.test(g.items)), "skills contain TypeScript");
assert.match(s.certifications[0].name, /Full Stack Development/);
assert.match(s.achievements[0].title, /Best Performer/);
assert.ok(!JSON.stringify(s).includes("I hereby declare"), "declaration text must not leak");

// 2. Single-column, Title-Case headings.
let row = 0;
const L = (text, y, size = 10) => ({ text, x: 0.08, y: (842 - y) / 842, page: 1, size: size / 842, row: `1:${row++}` });
const single = parseResumeLines([
  L("Jane Doe", 800, 22),
  L("jane@example.com | +1 555 123 4567", 780),
  L("Experience", 740, 14),
  L("Developer, Acme Corp", 720),
  L("Jan 2020 - Present", 705),
  L("Built things.", 690),
  L("Education", 650, 14),
  L("B.Sc Computer Science, State University", 630),
  L("2016 - 2020", 615),
  L("Skills", 580, 14),
  L("React, Node.js, SQL", 560),
]);
assert.equal(single.personalInfo.fullName, "Jane Doe");
assert.equal(single.experience.length, 1);
assert.match(single.experience[0].position + single.experience[0].company, /Acme Corp/);
assert.equal(single.education.length, 1);
assert.ok(single.skills.some((g) => /Node\.js/.test(g.items)));

// 2b. Review findings (synthetic lines).
const mk = () => {
  let r = 0;
  return (text, y, { x = 0.08, size = 10, sameRow = false } = {}) => ({ text, x, y: (842 - y) / 842, page: 1, size: size / 842, row: sameRow ? r - 1 : r++ });
};
// Unknown Title-Case / body-size headings must not leak.
{
  const L2 = mk();
  const t = parseResumeLines([
    L2("Jane Doe", 800, { size: 22 }),
    L2("Languages", 740, { size: 14 }),
    L2("English, Tamil", 720),
    L2("Personal Details", 690, { size: 14 }),
    L2("Father's Name : Raman", 670),
    L2("Achievements", 640, { size: 14 }),
    L2("Best performer 2022", 620),
    L2("DECLARATION", 590),
    L2("I hereby declare that the above is true.", 570),
  ]);
  assert.deepEqual(t.languages.map((l) => l.name), ["English", "Tamil"]);
  assert.ok(!JSON.stringify(t).includes("hereby") && !JSON.stringify(t).includes("Raman"), "unknown sections leak");
}
// Centred ALL-CAPS name must not trigger two-column mode; right-aligned dates kept.
{
  const L2 = mk();
  const t = parseResumeLines([
    L2("JOHN SMITH", 800, { x: 0.4, size: 22 }),
    L2("Experience", 740, { size: 14 }),
    L2("Developer, Acme Corp", 720),
    L2("Jan 2020 - Present", 720, { x: 0.8, sameRow: true }),
    L2("Built payments.", 705),
    L2("Analyst, Beta Ltd", 680),
    L2("Mar 2018 - Dec 2019", 680, { x: 0.8, sameRow: true }),
  ]);
  assert.equal(t.experience.length, 2, "two jobs");
  assert.equal(t.experience[0].startDate, "2020-01");
}
// First bullet is description, not company; month token only real months; YYYY-MM dates.
{
  const L2 = mk();
  const t = parseResumeLines([
    L2("Jane Doe", 800, { size: 22 }),
    L2("john@hotmail.com", 780),
    L2("Experience", 740, { size: 14 }),
    L2("Senior Developer, Acme Corp", 720),
    L2("Jan 2020 - Present", 705),
    L2("• Built payments.", 690),
    L2("Developer, Beta 2017 - 2019", 660),
  ]);
  assert.equal(t.experience[0].company, "Acme Corp");
  assert.equal(t.experience[0].description, "Built payments.");
  assert.equal(t.experience[0].startDate, "2020-01");
  assert.equal(t.experience[0].current, true);
  assert.match(t.experience[1].company, /Beta/);
  assert.equal(t.experience[1].startDate, "2017");
  assert.equal(t.personalInfo.portfolio, "", "email domain is not a portfolio");
}

// 3. Merge never overwrites.
const current = {
  personalInfo: { fullName: "Mani", email: "" },
  summary: "",
  skills: [{ category: "", items: "Go" }],
  experience: [],
};
const { sections: merged, filled } = mergeImportedProfile(current, s);
assert.equal(merged.personalInfo.fullName, "Mani");
assert.equal(merged.personalInfo.email, "sathishsaravana2009@gmail.com");
assert.ok(filled.includes("Personal Info"));
assert.deepEqual(merged.skills, [{ category: "", items: "Go" }]);
assert.ok(!filled.includes("Skills"));
assert.ok(merged.experience.length > 0 && filled.includes("Experience"));

// 4. Replace mode: PDF values win where the PDF has them; the rest is kept.
{
  const cur = { personalInfo: { fullName: "Old Name", photo: "p.jpg", email: "old@x.com" }, summary: "old", skills: [{ category: "", items: "Go" }], experience: [{ company: "OldCo" }] };
  const imp = { personalInfo: { fullName: "New Name", email: "", phone: "123" }, experience: [{ company: "NewCo" }] };
  const { sections: r, filled: f } = mergeImportedProfile(cur, imp, { replace: true });
  assert.equal(r.personalInfo.fullName, "New Name");
  assert.equal(r.personalInfo.photo, "p.jpg");
  assert.equal(r.personalInfo.email, "old@x.com", "empty PDF value doesn't wipe");
  assert.equal(r.personalInfo.phone, "123");
  assert.equal(r.experience[0].company, "NewCo");
  assert.deepEqual(r.skills, [{ category: "", items: "Go" }], "sections absent from the PDF are kept");
  assert.equal(r.summary, "old");
  assert.ok(f.includes("Experience") && f.includes("Personal Info") && !f.includes("Skills"));
}

console.log("all checks passed");
