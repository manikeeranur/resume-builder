import { SECTION_LIST } from "./resumeDefaults.js";

const LABEL = Object.fromEntries(SECTION_LIST.map((s) => [s.key, s.label]));
const LIST_KEYS = ["experience", "projects", "skills", "education", "certifications", "languages", "achievements"];

// Default: fills only what's empty (personal-info fields one by one, other
// sections only when the user has nothing there yet), never overwriting.
// { replace: true }: whatever the PDF has wins; anything the PDF doesn't have
// (photo, a section it lacks, an empty value) is kept as it was.
export function mergeImportedProfile(current, imported, { replace = false } = {}) {
  const sections = { ...current };
  const filled = [];

  const pi = { ...(current.personalInfo || {}) };
  let piChanged = false;
  for (const [k, v] of Object.entries(imported.personalInfo || {})) {
    if (v && (replace ? pi[k] !== v : !pi[k])) {
      pi[k] = v;
      piChanged = true;
    }
  }
  if (piChanged) {
    sections.personalInfo = pi;
    filled.push(LABEL.personalInfo);
  }

  if (imported.summary && (replace ? current.summary !== imported.summary : !current.summary)) {
    sections.summary = imported.summary;
    filled.push(LABEL.summary);
  }

  for (const key of LIST_KEYS) {
    if (imported[key]?.length && (replace || !current[key]?.length)) {
      sections[key] = imported[key];
      filled.push(LABEL[key]);
    }
  }
  return { sections, filled };
}

// True when the PDF has something for a section the user already filled in,
// i.e. a plain import would skip it and the user should be asked.
export function wouldSkipExisting(current, imported) {
  const pi = current.personalInfo || {};
  if (Object.entries(imported.personalInfo || {}).some(([k, v]) => v && pi[k] && pi[k] !== v)) return true;
  if (imported.summary && current.summary && imported.summary !== current.summary) return true;
  return LIST_KEYS.some((k) => imported[k]?.length && current[k]?.length);
}
