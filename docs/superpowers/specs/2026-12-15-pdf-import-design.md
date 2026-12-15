# Import profile from resume PDF — design

## Intent
Users upload their existing resume PDF and the profile fills itself in, so they
don't retype everything. Must be free: no AI/paid API.

## Approaches
- **A. AI parse (Claude Haiku)**: accurate on any layout, a few paise per resume, needs an API key. Rejected: user wants it free.
- **B. Rule-based parse in the browser (chosen)**: free, the file never leaves the user's device; accuracy depends on the PDF layout, and the user tidies up afterwards.

## Design
- **Where**: an "Import from PDF" button in the profile edit page (ProfileEditor hero). It is not added to the resume editor for now.
- **Extraction**: client-side with the already-installed `pdfjs-dist` (via react-pdf). Text items keep their x/y position and font size.
- **Two-column layouts**: per page, if section headings start at two clearly different x positions, split the page at that x and read the left column, then the right.
- **Section detection**: a line is a heading if it matches a synonym list (e.g. "WORK EXPERIENCE", "EMPLOYMENT", "TECHNICAL SKILLS", "EDUCATION", "CERTIFICATE COURSE", "AWARDS AND ACHIEVEMENTS", "LANGUAGES"…). Lines after it belong to that section until the next heading. Unknown headings (Declaration, Personal Details…) are skipped.
- **Field extraction**:
  - personalInfo: email, phone, LinkedIn/GitHub/portfolio URLs by regex; name = largest-font line on page 1; title = next line if short.
  - summary: the summary/profile/objective section text.
  - skills: one group per line `Category : items`, else one group of comma-split items.
  - experience / education: split into entries at lines that contain a date or year range; first lines become position/company or degree/institution, the rest become the description.
  - projects, certifications, achievements: one entry per bullet/line block.
  - languages: comma-split names.
- **Applying**: fill **only empty fields and empty sections**, never overwrite what the user already typed. Then a confirmation toast says which sections were filled. The existing autosave persists it.
- **Limits**: scanned/image-only PDFs have no text; show "Couldn't read text from this PDF". Max 10 MB, PDF only.

## Left to the builder
Exact synonym list, date regexes, and heading heuristics (caps/bold/size), tuned against `Saravanakumar_Resume (1).pdf` plus one single-column sample. The parser is a pure function `parseResumeText(items) → sections`, with a small self-check script.
