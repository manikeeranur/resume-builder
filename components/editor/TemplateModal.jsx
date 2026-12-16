"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { useTemplateMetaList } from "@/lib/useTemplateMetaList";
import { isLocalDraftId, saveLocalDraft } from "@/lib/localResume";
import TemplateThumb from "@/components/templates/TemplateThumb";
import PremiumBadge from "@/components/templates/PremiumBadge";

// Switch an existing resume to another template. The API already gates
// premium templates by plan (PATCH /api/resumes/[id]); its error is shown.
export default function TemplateModal({ resume, onClose, onSaved, isLocal }) {
  const templates = useTemplateMetaList().filter((t) => t.available !== false);
  const [templateId, setTemplateId] = useState(resume.templateId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const local = isLocal ?? isLocalDraftId(resume._id);
  const current = templates.find((t) => t.id === templateId);

  const save = async () => {
    if (templateId === resume.templateId) return onClose();
    setSaving(true);
    setError("");
    try {
      if (local) {
        saveLocalDraft({ ...resume, templateId });
      } else {
        const res = await fetch(`/api/resumes/${resume._id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ templateId }),
        });
        if (!res.ok)
          throw new Error(
            (await res.json().catch(() => ({}))).error || "Failed to save",
          );
      }
      onSaved(templateId);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-card-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-base font-bold text-text">Change Template</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* scroll on a wrapper: a scrolling grid in a flex column squashes its A4 rows */}
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {templates.map((t) => {
                const selected = t.id === templateId;
                const locked = local && t.premium; // guests can't use premium (same rule as the gallery)
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplateId(t.id)}
                    disabled={locked}
                    title={locked ? "Sign in to use premium templates" : t.name}
                    aria-pressed={selected}
                    className={`relative overflow-hidden rounded-xl border-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? "border-primary"
                        : "border-border hover:border-primary/50"
                    }`}
                  >
                    <div className="aspect-[210/297] w-full overflow-hidden bg-bg">
                      <TemplateThumb
                        templateId={t.id}
                        thumbnail={t.thumbnail}
                      />
                    </div>
                    {t.premium && (
                      <PremiumBadge className="absolute right-1.5 top-1.5" />
                    )}
                    {selected && (
                      <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                    <p className="truncate border-t border-border px-2 py-1.5 text-xs font-semibold text-text">
                      {t.name}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {current && (
            <aside className="hidden w-[380px] shrink-0 overflow-y-auto border-l border-border bg-bg p-6 lg:block">
              <p className="mb-3 text-sm font-semibold text-text">
                {current.name}
              </p>
              <div className="aspect-[210/297] w-full overflow-hidden rounded-lg bg-white shadow-card-lg">
                <TemplateThumb
                  key={current.id}
                  templateId={current.id}
                  thumbnail={current.thumbnail}
                />
              </div>
            </aside>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          {error && <span className="text-sm text-red-600">{error}</span>}
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            {saving ? "Saving…" : "Use Template"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
