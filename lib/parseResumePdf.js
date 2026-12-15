// Free, in-browser resume PDF → profile sections. No AI: text PDFs are read
// with pdfjs; image-only PDFs (screenshots saved as PDF, scans) go through an
// OCR hook (tesseract.js). Both produce positioned "words", which become
// lines, then sections by heading. Best-effort by design: the user reviews
// and edits the result.

// ---------- words → lines ----------

// word: { text, x0, y0, x1, y1 } in page fractions (0..1, y grows downward).
// Splits a row at big horizontal gaps so side-by-side columns stay apart.
const COLUMN_GAP = 0.04;

// `aspect` = page height / width, to compare horizontal gaps with text height.
export function wordsToLines(words, page, aspect = 1.414) {
  const sorted = words
    .filter((w) => w.text && w.text.trim())
    .sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const rows = [];
  for (const w of sorted) {
    // Same row when the boxes overlap vertically by half the smaller height
    // (a bold bullet or icon sits a little higher than its text).
    const row = rows.find((r) => Math.min(r.y1, w.y1) - Math.max(r.y0, w.y0) > 0.5 * Math.min(r.y1 - r.y0, w.y1 - w.y0));
    if (row) {
      row.words.push(w);
      row.y0 = Math.min(row.y0, w.y0);
      row.y1 = Math.max(row.y1, w.y1);
    } else rows.push({ y0: w.y0, y1: w.y1, words: [w] });
  }
  const lines = [];
  rows.forEach((row, rowIndex) => {
    const ws = row.words.sort((a, b) => a.x0 - b.x0);
    let seg = [ws[0]];
    const flush = () => {
      const heights = seg.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
      // Join by the real gap: none inside a word that pdfjs split into pieces
      // ("St . Joseph"), one space between words, two for a wide gap (skill
      // chips) so lists can still be split later.
      const em = heights[Math.floor(heights.length / 2)] * aspect;
      let text = seg[0].text.trim();
      for (let i = 1; i < seg.length; i++) {
        const gap = seg[i].x0 - seg[i - 1].x1;
        const sep = gap > em * 0.9 ? "  " : gap > em * 0.12 || /\s$/.test(seg[i - 1].text) || /^\s/.test(seg[i].text) ? " " : "";
        text += sep + seg[i].text.trim();
      }
      lines.push({
        text,
        x: seg[0].x0,
        y: Math.min(...seg.map((w) => w.y0)),
        size: heights[Math.floor(heights.length / 2)],
        page,
        row: rowIndex,
      });
    };
    for (let i = 1; i < ws.length; i++) {
      if (ws[i].x0 - ws[i - 1].x1 > COLUMN_GAP) {
        flush();
        seg = [];
      }
      seg.push(ws[i]);
    }
    flush();
  });
  return lines;
}

// pdfjs text content → words (an item is usually a phrase; fine for us).
export function textContentToWords(textContent, viewport) {
  const { width: W, height: H } = viewport;
  return textContent.items
    .filter((it) => it.str && it.str.trim())
    .map((it) => {
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      const x0 = it.transform[4];
      const yBase = it.transform[5];
      return { text: it.str, x0: x0 / W, x1: (x0 + it.width) / W, y0: (H - yBase - size) / H, y1: (H - yBase) / H };
    });
}

// Tesseract result (recognize(..., { blocks: true })) → words.
export function ocrResultToWords(data, width, height) {
  const words = [];
  for (const b of data.blocks || [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const w of l.words)
          if (w.confidence > 30)
            words.push({ text: w.text, x0: w.bbox.x0 / width, x1: w.bbox.x1 / width, y0: w.bbox.y0 / height, y1: w.bbox.y1 / height });
  return words;
}

// Plain dark-on-light thresholding, in place on RGBA pixels. Tesseract's own
// binarisation fades coloured (e.g. purple) headings on white away.
export function binarizeRGBA(px) {
  for (let i = 0; i < px.length; i += 4) {
    const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 200 ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  return px;
}

// Tesseract settings that find every heading on resume layouts: sparse-text
// segmentation (PSM 11). The default (3) drops large coloured headings.
export const OCR_PARAMS = { tessedit_pageseg_mode: "11" };

// data → lines. `ocr(page, pageNumber)` returns words for one page; it is only
// called when the PDF has no text layer at all.
export async function extractPdfLines(data, pdfjs, { ocr, onProgress } = {}) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    pages.push({ page, n, aspect: viewport.height / viewport.width, words: textContentToWords(await page.getTextContent(), viewport) });
  }
  if (ocr && pages.every((p) => p.words.length === 0)) {
    for (const p of pages) {
      onProgress?.({ page: p.n, pages: pages.length });
      p.words = await ocr(p.page, p.n);
    }
  }
  return pages.flatMap((p) => wordsToLines(p.words, p.n, p.aspect));
}

// ---------- lines → sections ----------

const HEADINGS = {
  summary: ["summary", "professional summary", "profile", "profile summary", "objective", "career objective", "about me", "about"],
  experience: ["experience", "work experience", "professional experience", "employment", "employment history", "work history", "career history"],
  projects: ["projects", "project", "project details", "project summary", "academic projects", "personal projects", "key projects"],
  skills: ["skills", "technical skills", "techinical skills", "key skills", "core skills", "core competencies", "skills and tools", "technologies"],
  education: ["education", "academics", "academic details", "qualification", "qualifications", "educational qualification", "educational qualifications", "academic qualification"],
  certifications: ["certifications", "certification", "certificates", "certificate", "certificate course", "certificate courses", "courses", "training", "trainings"],
  languages: ["languages", "language", "languages known"],
  achievements: ["achievements", "awards", "awards and achievements", "honors", "honours", "honors and awards", "accomplishments"],
  // Sections we don't import: recognised so their text doesn't leak into the
  // section above, whatever their case or size.
  other: ["declaration", "personal details", "personal information", "personal profile", "personal data", "hobbies", "interests", "hobbies and interests", "strength", "strengths", "references", "extra curricular activities", "extracurricular activities", "github links", "links"],
};
const KEY_OF = new Map();
for (const [key, names] of Object.entries(HEADINGS)) for (const n of names) KEY_OF.set(n.replace(/[^a-z]/g, ""), key);

const squash = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
const BULLET = /^\s*[»•▸▪◦●○■□✓✔➤►\-–—*·]+\s*/;
const YEAR = /\b(19|20)\d{2}\b/;
const DATE_RANGE = /((?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2})\s*(?:-|–|—|to)?\s*((?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:(?:19|20)\d{2})|present|current|now|till date)/i;
const PRESENT = /\b(present|current|now|till date)\b/i;

function headingKey(line, bodySize) {
  const words = line.text.trim().split(/\s+/);
  // Bulleted lines ("• Language : HTML5") are content, never headings.
  if (words.length > 5 || /[@\d]/.test(line.text) || /^•/.test(line.text)) return null;
  const key = KEY_OF.get(squash(line.text));
  if (key) return key;
  // Unknown heading (Declaration, Personal Details, Strength…): ends the
  // current section so its text doesn't leak into the one before.
  const letters = line.text.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 4 && letters === letters.toUpperCase() && words.length <= 4 && line.size > bodySize * 1.15) return "other";
  return null;
}

// Clean OCR quirks: ©/+ read in place of ":" separators, "https;/".
function clean(text) {
  return text
    .replace(/\s[©+]\s/g, " : ")
    .replace(/https?;\/+/gi, "https://")
    // OCR reads ▸/» bullets as "4", ">" or "»"; a lone one before a capital is a bullet.
    .replace(/^[4»>]\s+(?=[A-Z])/, "• ")
    .replace(/(^|\s)\|(?=\s+[a-z])/g, "$1I")
    .replace(/[ \t]{3,}/g, "  ")
    .trim();
}
const oneSpace = (s) => s.replace(/\s+/g, " ").trim();

// Join wrapped lines into items: a new item starts at a bullet, or when the
// previous line ended a sentence and this one starts with a capital.
function toItems(lines) {
  const items = [];
  for (const raw of lines) {
    const isBullet = BULLET.test(raw);
    const text = oneSpace(raw.replace(BULLET, ""));
    if (text.replace(/[^A-Za-z]/g, "").length < 2) continue; // OCR specks
    const kvJunk = keyValue(text);
    if (kvJunk && kvJunk.value.replace(/[^A-Za-z0-9]/g, "").length === 0) continue;
    const prev = items[items.length - 1];
    if (prev && !isBullet && !keyValue(text) && (/^[a-z(]/.test(text) || !/[.:!?]$/.test(prev.text))) prev.text += ` ${text}`;
    else items.push({ text, bullet: isBullet });
  }
  return items;
}

const keyValue = (text) => {
  const m = text.match(/^([A-Za-z][A-Za-z /&]{1,30}?)\s*:\s*(.+)$/);
  return m ? { key: m[1].trim().toLowerCase(), value: m[2].replace(/^['"‘’“”\s]+|['"‘’“”\s]+$/g, "") } : null;
};

// "Jan 2020" / "12th Jan 2020" → "2020-01", what the editor's month pickers
// hold. A bare year stays "2018": inventing a month would show a wrong date.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function toYearMonth(s) {
  const y = s.match(YEAR);
  if (!y) return s.trim();
  const mi = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, "i").test(s));
  return mi >= 0 ? `${y[0]}-${String(mi + 1).padStart(2, "0")}` : y[0];
}

function splitDates(text) {
  const m = text.match(DATE_RANGE);
  if (m) return { startDate: toYearMonth(m[1]), endDate: PRESENT.test(m[2]) ? "" : toYearMonth(m[2]), current: PRESENT.test(m[2]), rest: text.replace(m[0], "").trim() };
  const y = text.match(YEAR);
  if (y) return { startDate: "", endDate: y[0], current: false, rest: text.replace(y[0], "").trim() };
  return null;
}

const tidy = (s) => s.replace(/\s*[-–,|]\s*$/, "").replace(/^\s*[-–,|]\s*/, "").replace(/\s+/g, " ").trim();

// Splits a section's lines into entries at date lines: a short, date-only line
// belongs to the header lines just above it; a line with a date *and* text
// (e.g. "B.Sc 63% 2018 – 2021") starts its own entry.
function groupByDates(lines) {
  const entries = [];
  let cur = null;
  for (const line of lines) {
    const hasDate = YEAR.test(line) || PRESENT.test(line);
    const dateOnly = hasDate && line.replace(DATE_RANGE, "").replace(YEAR, "").replace(/[^A-Za-z]/g, "").length < 4;
    if (hasDate && cur?.hasDate) {
      const next = { lines: [], hasDate: true };
      if (dateOnly) {
        // Move the header lines (non-bullets) right above this date line along.
        while (cur.lines.length && next.lines.length < 2 && !BULLET.test(cur.lines[cur.lines.length - 1])) next.lines.unshift(cur.lines.pop());
      }
      entries.push(cur);
      cur = next;
    }
    if (!cur) cur = { lines: [], hasDate: false };
    cur.lines.push(line);
    if (hasDate) cur.hasDate = true;
  }
  if (cur) entries.push(cur);
  return entries.map((e) => e.lines);
}

function parseExperience(lines) {
  return groupByDates(lines).map((entry) => {
    const exp = { company: "", position: "", location: "", startDate: "", endDate: "", current: false, technology: "", project: "", description: "" };
    const headers = [];
    const desc = [];
    let dateSeen = false;
    for (const line of entry) {
      const kv = keyValue(line.replace(BULLET, ""));
      if (kv && /tech|tools|stack|environment/.test(kv.key)) exp.technology = kv.value;
      else if (kv && /project/.test(kv.key)) exp.project = kv.value;
      else if (kv && /client/.test(kv.key)) exp.project = exp.project ? `${exp.project} (Client: ${kv.value})` : kv.value;
      else if (!exp.startDate && !exp.endDate && (YEAR.test(line) || PRESENT.test(line)) && splitDates(line)) {
        const d = splitDates(line);
        Object.assign(exp, { startDate: d.startDate, endDate: d.endDate, current: d.current });
        if (d.rest.replace(/[^A-Za-z]/g, "").length > 3) headers.push(d.rest);
        dateSeen = true;
      }
      // Title/company sit above the dates (even as "▸ Role" bullets); below
      // them only short non-bullet lines are, for date-first layouts.
      else if (!desc.length && headers.length < 2 && line.split(/\s+/).length <= 10 && (!dateSeen || (!headers.length && !BULLET.test(line)))) headers.push(line.replace(BULLET, ""));
      else desc.push(line);
    }
    let [first = "", second = ""] = headers.map(tidy);
    if (!second) {
      const m = first.match(/^(.+?)\s*(?:,| at | @ | \| )\s*(.+)$/i);
      if (m) [first, second] = [m[1], m[2]];
    }
    // Templates differ on company-first vs role-first; a role word decides.
    const ROLE = /(developer|engineer|manager|designer|intern|analyst|lead|consultant|architect|specialist|executive|associate|officer|director|administrator|tester|programmer|scientist|head)/i;
    if (second && ROLE.test(second) && !ROLE.test(first)) [first, second] = [second, first];
    exp.position = tidy(first);
    const loc = second.match(/^(.+?)\s*[-–,]\s*([A-Za-z .]+?)\.?$/);
    if (loc) [exp.company, exp.location] = [tidy(loc[1]), tidy(loc[2])];
    else exp.company = tidy(second);
    exp.description = toItems(desc).map((i) => i.text).join("\n");
    return exp;
  });
}

const INSTITUTION = /(college|university|school|institute|academy|polytechnic|\biit\b|\bnit\b)/i;
const DEGREE = /(bachelor|master|degree|diploma|certificate|b\.?\s?sc|m\.?\s?sc|b\.?\s?tech|m\.?\s?tech|\bb\.?e\b|\bm\.?e\b|\bbca\b|\bmca\b|\bmba\b|\bbba\b|ph\.?d|\bhsc\b|\bsslc\b|\bcbse\b|10th|12th|class\s+(x|xii|10|12))/i;
const isInstitution = (s) => INSTITUTION.test(s) && !DEGREE.test(s);
const GRADE = /((?:c?gpa|cgpa|percentage|grade)\s*:?\s*[\d.]+(?:\s*\/\s*[\d.]+)?|\b\d{1,3}(?:\.\d+)?\s*%)/i;

function parseEducation(lines) {
  return groupByDates(lines).map((entry) => {
    const ed = { institution: "", degree: "", field: "", startDate: "", endDate: "", grade: "" };
    for (let line of entry) {
      line = line.replace(BULLET, "");
      const d = (YEAR.test(line) || PRESENT.test(line)) && !ed.endDate ? splitDates(line) : null;
      if (d) {
        Object.assign(ed, { startDate: d.startDate, endDate: d.endDate });
        line = d.rest;
      }
      const g = line.match(GRADE);
      if (g && !ed.grade) {
        ed.grade = g[0].trim();
        line = line.replace(g[0], "");
      }
      line = tidy(line);
      if (!line) continue;
      if (!ed.degree && !isInstitution(line)) ed.degree = line;
      else if (!ed.institution && isInstitution(line)) {
        const parts = line.split(/\s*,\s*/);
        const i = parts.findIndex((p) => isInstitution(p));
        if (!ed.degree && i > 0) {
          ed.degree = parts.slice(0, i).join(", ");
          ed.institution = parts.slice(i).join(", ");
        } else ed.institution = line;
      } else if (!ed.degree) ed.degree = line;
    }
    return ed;
  });
}

function parseSkills(lines) {
  const groups = [];
  // Raw lines, not toItems(): the double spaces between skill chips matter here.
  for (const line of lines) {
    const it = { text: line.replace(BULLET, "").trim() };
    if (it.text.replace(/[^A-Za-z]/g, "").length < 2) continue;
    const kv = keyValue(it.text);
    if (kv) groups.push({ category: kv.key.replace(/\b\w/g, (c) => c.toUpperCase()), items: kv.value.replace(/\.$/, "") });
    else groups.push({ category: "", items: it.text.replace(/\.$/, "") });
  }
  for (const g of groups) {
    const raw = g.items;
    g.items = /,/.test(raw) ? oneSpace(raw) : raw.split(/\s{2,}/).map(oneSpace).filter(Boolean).join(", ");
  }
  // Uncategorised groups merge into one.
  const plain = groups.filter((g) => !g.category);
  const named = groups.filter((g) => g.category);
  if (plain.length > 1) named.push({ category: "", items: plain.map((g) => g.items).join(", ") });
  else named.push(...plain);
  return named;
}

function parseProjects(lines, existing) {
  const projects = [];
  for (const it of toItems(lines)) {
    const kv = keyValue(it.text);
    const last = projects[projects.length - 1] || existing[existing.length - 1];
    if (kv && /tech|stack|tools|used/.test(kv.key) && last) last.tech = kv.value;
    else if (kv && /link|url|github/.test(kv.key) && last) last.link = kv.value;
    else if (!it.bullet && it.text.split(/\s+/).length <= 10 && !/\.$/.test(it.text)) projects.push({ name: it.text, description: "", tech: "", link: "" });
    else if (last) last.description = last.description ? `${last.description}\n${it.text}` : it.text;
    else projects.push({ name: "", description: it.text, tech: "", link: "" });
  }
  return projects;
}

function parseCertifications(lines) {
  const certs = [];
  for (const it of toItems(lines)) {
    const kv = keyValue(it.text);
    const last = certs[certs.length - 1];
    if (kv && /institut|issuer|organi[sz]ation|provider|from|by/.test(kv.key) && last) last.issuer = kv.value.replace(/\.$/, "");
    else if (kv && /date|year/.test(kv.key) && last) last.date = kv.value;
    else certs.push({ name: (kv && /course|certif|name|title/.test(kv.key) ? kv.value : it.text).replace(/\.$/, ""), issuer: "", date: "" });
  }
  return certs;
}

function parseAchievements(lines) {
  return toItems(lines).map((it) => {
    const kv = keyValue(it.text);
    return kv && kv.key.split(" ").length <= 5
      ? { title: kv.key.replace(/^./, (c) => c.toUpperCase()).replace(/\b\w/g, (c) => c.toUpperCase()), description: kv.value }
      : { title: it.text, description: "" };
  });
}

const splitList = (s) => s.split(/\s*(?:,|\/|\band\b|\s{2,})\s*/i).map((x) => x.replace(/[.\s]+$/, "").trim()).filter(Boolean);

function parseContact(allText, headerLines, lines) {
  const pi = { fullName: "", title: "", email: "", phone: "", location: "", linkedin: "", github: "", portfolio: "", dateOfBirth: "" };
  const email = allText.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  if (email) pi.email = email[0].replace(/\.$/, "");
  const phones = allText.match(/\(?\+?\d[\d\s()-]{8,}\d/g) || [];
  const phone = phones.find((p) => p.replace(/\D/g, "").length >= 10 && p.replace(/\D/g, "").length <= 13);
  if (phone) pi.phone = phone.trim();
  const urls = allText.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ").match(/(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)+(?:\/[\w./%-]*)?/gi) || [];
  const strip = (u) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
  for (const u of urls.map(strip)) {
    if (u.includes("@") || !/[a-z]/i.test(u) || /^\d/.test(u)) continue;
    if (/linkedin\.com\//i.test(u) && !pi.linkedin) pi.linkedin = u;
    else if (/^github\.com\//i.test(u) && !pi.github) pi.github = u;
    else if (/\.(github\.io|dev|me|site|io|com|in|net|org)(\/|$)/i.test(u) && !pi.portfolio && !/linkedin|github\.com|gmail|yahoo|outlook/i.test(u)) pi.portfolio = u;
  }
  // Name: the biggest 2–4 word, letters-only line near the top of page 1.
  const nameLine = lines
    .filter((l) => l.page === 1 && l.y < 0.3 && /^[A-Za-z][A-Za-z .']+$/.test(l.text) && l.text.trim().split(/\s+/).length <= 4 && !KEY_OF.has(squash(l.text)))
    .sort((a, b) => b.size - a.size)[0];
  if (nameLine) {
    pi.fullName = nameLine.text.trim();
    const after = headerLines.filter((l) => l.y > nameLine.y && l.page === 1).sort((a, b) => a.y - b.y)[0];
    if (after && /^[A-Za-z][A-Za-z &/,.-]+$/.test(after.text) && after.text.split(/\s+/).length <= 6) pi.title = after.text.trim();
  }
  const dob = allText.match(/(?:d\.?o\.?b|date of birth)\s*:?\s*([^\n]+?\d{4})/i);
  if (dob) {
    const d = new Date(dob[1].replace(/(\d)(st|nd|rd|th)/, "$1").replace(",", ""));
    if (!Number.isNaN(d.getTime())) pi.dateOfBirth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return pi;
}

export function parseResumeLines(input) {
  const lines = input.map((l) => ({ ...l, text: clean(l.text) })).filter((l) => l.text);
  if (!lines.length) return {};
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length / 2)];
  for (const l of lines) l.key = headingKey(l, bodySize);
  // The header band (name, title, contacts above the first real section) has
  // no headings: a centred ALL-CAPS name isn't a section.
  const firstKnown = lines.filter((l) => l.page === 1 && l.key && l.key !== "other").reduce((m, l) => Math.min(m, l.y), Infinity);
  for (const l of lines) if (l.page === 1 && l.y < firstKnown && l.key === "other" && !KEY_OF.has(squash(l.text))) l.key = null;

  // Two columns when known section headings start at clearly different x
  // positions (at least two on the right, so one stray line can't trigger it).
  const hx = lines.filter((l) => l.key && l.key !== "other").map((l) => l.x);
  const right = hx.filter((x) => x > 0.35);
  const split = right.length >= 2 && hx.some((x) => x < 0.25) ? Math.min(...right) - 0.02 : null;
  const col = (l) => (split !== null && l.x >= split ? 1 : 0);

  // Re-join segments on the same row within the same column ("63%   2018–2021").
  const merged = [];
  for (const l of [...lines].sort((a, b) => a.page - b.page || col(a) - col(b) || a.row - b.row || a.x - b.x)) {
    const prev = merged[merged.length - 1];
    if (prev && !l.key && !prev.key && prev.page === l.page && prev.row === l.row && col(prev) === col(l)) {
      // A short label far left of its value ("Language      HTML5, CSS3") is a
      // label/value pair whose ":" OCR dropped.
      const label = prev.text.replace(/^•\s*/, "");
      const isLabel = label.split(/\s+/).length <= 3 && !/[:.,%\d]/.test(label);
      prev.text += isLabel ? ` : ${l.text}` : ` ${l.text}`;
    } else merged.push({ ...l });
  }

  // A full-width closing section (Declaration…) starts in the left column
  // below every right-column heading; right-column text under it is its, too.
  const footer = {};
  if (split !== null) {
    for (const page of new Set(merged.map((l) => l.page))) {
      const rightLast = Math.max(-1, ...merged.filter((l) => l.page === page && l.key && col(l) === 1).map((l) => l.y));
      const f = merged.find((l) => l.page === page && l.key === "other" && col(l) === 0 && l.y > rightLast);
      if (f) footer[page] = f.y;
    }
  }

  // Walk each column top-down (left column first); section state per column.
  const buckets = {};
  const header = [];
  const current = [null, null];
  for (const l of merged) {
    const c = col(l);
    if (l.key) {
      current[c] = l.key;
      continue;
    }
    const key = c === 1 && footer[l.page] !== undefined && l.y > footer[l.page] ? "other" : current[c];
    if (!key) header.push(l);
    else if (key !== "other") (buckets[key] ||= []).push(l.text);
    else (buckets.other ||= []).push(l.text);
  }

  const allText = merged.map((l) => l.text).join("\n");
  const out = { personalInfo: parseContact(allText, header, lines) };

  const summaryLines = buckets.summary || header.filter((l) => l.text.split(/\s+/).length >= 6 && !/@|https?:|\d{6,}/.test(l.text)).map((l) => l.text);
  if (summaryLines.length) out.summary = toItems(summaryLines).map((i) => i.text).join(" ");
  if (buckets.experience) out.experience = parseExperience(buckets.experience);
  if (buckets.education) out.education = parseEducation(buckets.education);
  if (buckets.skills) out.skills = parseSkills(buckets.skills);
  if (buckets.projects) out.projects = parseProjects(buckets.projects, []);
  if (buckets.certifications) out.certifications = parseCertifications(buckets.certifications);
  if (buckets.achievements) out.achievements = parseAchievements(buckets.achievements);

  // Languages: their own section, or a "Languages Known : …" line anywhere.
  const langLine = allText.match(/languages?\s*known\s*:\s*([^\n]+)/i);
  const langs = buckets.languages ? splitList(buckets.languages.join(", ")) : langLine ? splitList(langLine[1]) : [];
  if (langs.length) out.languages = langs.map((name) => ({ name, level: "Fluent" }));

  return out;
}
