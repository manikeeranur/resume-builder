# Import Profile from PDF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An "Import from PDF" button on the profile edit page that reads a resume PDF in the browser and fills empty profile fields.

**Architecture:** `lib/parseResumePdf.js` holds two exports: `extractPdfLines(data)`, which uses pdfjs to produce positioned lines, and the pure `parseResumeLines(lines)`, which turns them into profile sections. `lib/mergeImportedProfile.js` fills only empty fields. ProfileEditor wires up a file input and an inline result message.

**Tech Stack:** Next.js 14 (JS, no TS), `pdfjs-dist` 4.8.69 (already installed via react-pdf), and node assert scripts (the repo has no test runner).

**Spec:** `docs/superpowers/specs/2026-12-15-pdf-import-design.md`

## Global Constraints
- No new dependencies and no network or AI calls. The PDF never leaves the browser.
- Never overwrite non-empty profile values.
- PDF only, max 10 MB. A PDF with no text shows "Couldn't read text from this PDF".
- Output shapes match `lib/resumeDefaults.js` (`emptyExperience`, `emptyEducation`, `emptyProject`, `emptySkillGroup`, `emptyCertification`, `emptyLanguage`, `emptyAchievement`). Dates are free text (e.g. "2018"), and templates pass non-`YYYY-MM` values through as-is.

## Review Focus
- Two-column PDF (the Saravanakumar sample): right-column sections must not merge into the left ones. Asserted in Task 1.
- Single-column PDF with headings in Title Case ("Experience"): still detected. Asserted in Task 1.
- Profile already has a name and email: import keeps them. Asserted in Task 2.
- Image-only PDF (0 text lines): error message, nothing changed. Covered by the `lines.length === 0` branch in Task 3.
- Unknown headings (Declaration, Personal Details): their text must not leak into the previous section. Asserted in Task 1.

---

### Task 1: Parser

**Files:**
- Create: `lib/parseResumePdf.js`
- Test: `scripts/checkParseResume.mjs` (run: `node scripts/checkParseResume.mjs "<pdf path>"`)

**Interfaces:**
- Produces: `extractPdfLines(data: ArrayBuffer|Uint8Array, pdfjs?) => Promise<Line[]>`, where `Line = { text, x, y, page, size }`, ordered by page, then column, then top-down. `pdfjs` defaults to the browser import of `pdfjs-dist`. The check script passes `pdfjs-dist/legacy/build/pdf.mjs`.
- Produces: `parseResumeLines(lines: Line[]) => Partial<sections>`, with the same keys as `emptyResumeSections`.

- [ ] **Step 1:** Write the check script. It extracts lines from the given PDF and asserts on the Saravanakumar sample: `personalInfo.fullName === "Saravanakumar B"`, email `sathishsaravana2009@gmail.com`, phone contains `6379206828`, github contains `github.com/sathishsaravana`; `experience[0].company` contains `FA Software Services`; `education.length === 3` and `education[0].degree` contains `Bachelor of Computer Applications`; skills contains a group whose items contain `TypeScript`; `certifications[0].name` contains `Full Stack Development`; `achievements[0].title` contains `Best Performer`; no section text contains `I hereby declare`. Second check, from an inline single-column `Line[]` fixture with Title-Case headings `Experience`/`Education`/`Skills`: each lands in the right section.
- [ ] **Step 2:** Run it. Expected: it fails because the module is not found.
- [ ] **Step 3:** Implement. Group text items into lines by `page` and rounded `y`. Two-column split: if heading lines on a page start at two x clusters more than 150pt apart, read the lines left of the split first, then the right. A heading is a line that matches the synonym map (case-insensitive, whole line, ≤ 5 words). Unknown all-caps short lines end the current section and are ignored. Contact fields use regexes. Name is the largest `size` line on page 1. Entries in experience and education split at lines that match a year (`(19|20)\d{2}`) or `Present`.
- [ ] **Step 4:** Run it. Expected: `all checks passed`.
- [ ] **Step 5:** Commit `lib/parseResumePdf.js scripts/checkParseResume.mjs`.

### Task 2: Merge without overwriting

**Files:**
- Create: `lib/mergeImportedProfile.js`
- Test: add assertions to `scripts/checkParseResume.mjs`

**Interfaces:**
- Produces: `mergeImportedProfile(current: sections, imported: Partial<sections>) => { sections, filled: string[] }`. `filled` lists the labels from `SECTION_LIST` for the sections that changed.

- [ ] **Step 1:** Assert that with `current.personalInfo = { fullName: "Mani", email: "" }` and an imported name and email, the result keeps `fullName === "Mani"`, takes the imported email, and has `filled` including `"Personal Info"`. Also assert that a non-empty `current.skills` stays unchanged and is not in `filled`.
- [ ] **Step 2:** Run it. Expected: fails.
- [ ] **Step 3:** Implement. For `personalInfo`, fill per field when the current value is empty. For `summary`, fill when the current string is empty. For array sections, use the imported array only when the current one is empty.
- [ ] **Step 4:** Run it. Expected: passes.
- [ ] **Step 5:** Commit.

### Task 3: Button in ProfileEditor

**Files:**
- Modify: `components/profile/ProfileEditor.jsx` (hero button group, next to Change Photo)

**Interfaces:**
- Consumes: `extractPdfLines`, `parseResumeLines`, `mergeImportedProfile`.

- [ ] **Step 1:** Add an "Import from PDF" button (lucide `FileUp`) with a hidden `<input type="file" accept="application/pdf">`. Load the parser with `await import("@/lib/parseResumePdf")` on click, so pdfjs stays out of the page bundle. Set the worker the same way as `EditorPdfPreview.jsx`.
- [ ] **Step 2:** Messages: reject a file that is not a PDF or is over 10 MB. 0 lines → "Couldn't read text from this PDF — it may be a scanned image." Success → "Filled: Experience, Education, …. Review and edit anything that looks off." Nothing filled → "Your profile already has these details — nothing was overwritten." Show the message under the completeness bar. Show "Reading PDF…" while it works.
- [ ] **Step 3:** Verify in the browser, logged in locally at `/profile`: click Edit Profile, import the Saravanakumar PDF on an empty test profile, check the sections fill and autosave shows "All changes saved".
- [ ] **Step 4:** Commit.
