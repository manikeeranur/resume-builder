import { SECTION_LIST } from "./resumeDefaults.js";

const LABEL = Object.fromEntries(SECTION_LIST.map((s) => [s.key, s.label]));

// Fills only what's empty: personal-info fields one by one, other sections
// only when the user has nothing there yet. Never overwrites typed data.
export function mergeImportedProfile(current, imported) {
  const sections = { ...current };
  const filled = [];

  const pi = { ...(current.personalInfo || {}) };
  let piChanged = false;
  for (const [k, v] of Object.entries(imported.personalInfo || {})) {
    if (v && !pi[k]) {
      pi[k] = v;
      piChanged = true;
    }
  }
  if (piChanged) {
    sections.personalInfo = pi;
    filled.push(LABEL.personalInfo);
  }

  if (imported.summary && !current.summary) {
    sections.summary = imported.summary;
    filled.push(LABEL.summary);
  }

  for (const key of ["experience", "projects", "skills", "education", "certifications", "languages", "achievements"]) {
    if (imported[key]?.length && !current[key]?.length) {
      sections[key] = imported[key];
      filled.push(LABEL[key]);
    }
  }
  return { sections, filled };
}
