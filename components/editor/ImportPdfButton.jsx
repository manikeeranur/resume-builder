"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2, X } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";

const MAX_MB = 10;

// "Import from PDF": reads a resume PDF entirely in the browser (pdfjs for
// text PDFs, tesseract.js OCR for image-only ones) and fills only the empty
// parts of `sections`. The parser and OCR load on first click, so they never
// weigh down the page itself.
// `compact`: sized for a TopBar, with the result message as a small popover
// so it doesn't stretch the bar.
export default function ImportPdfButton({ sections, onImport, className = "", compact = false }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  // Parsed PDF waiting on "Replace / Fill empty only" when details exist.
  const [pending, setPending] = useState(null);
  // OCR can take 10s+ and the form stays editable: merge into the sections as
  // they are when parsing ends, not as they were when the file was picked.
  const latestSections = useRef(sections);
  latestSections.current = sections;

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      setMessage({ error: true, text: "Please choose a PDF file." });
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setMessage({ error: true, text: `That PDF is too large — please choose one under ${MAX_MB} MB.` });
      return;
    }

    setMessage(null);
    setBusy("Reading PDF…");
    let worker = null;
    try {
      const [{ pdfjs }, parser, { mergeImportedProfile, wouldSkipExisting }] = await Promise.all([
        import("react-pdf"),
        import("@/lib/parseResumePdf"),
        import("@/lib/mergeImportedProfile"),
      ]);
      // Same worker the PDF previews use (see EditorPdfPreview.jsx). Always set:
      // pdfjs ships a default ("pdf.worker.mjs") that doesn't resolve here.
      pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

      // Only runs for PDFs with no text layer (screenshot exports, scans).
      const ocr = async (page) => {
        if (!worker) {
          setBusy("Scanning image… (first time takes a little longer)");
          const Tesseract = (await import("tesseract.js")).default;
          worker = await Tesseract.createWorker("eng");
          await worker.setParameters(parser.OCR_PARAMS);
        }
        const viewport = page.getViewport({ scale: 2.5 }); // ~2100px wide for A4: enough for OCR
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        await page.render({ canvasContext: ctx, viewport }).promise;
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        parser.binarizeRGBA(img.data);
        ctx.putImageData(img, 0, 0);
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        return parser.ocrResultToWords(data, canvas.width, canvas.height);
      };

      const lines = await parser.extractPdfLines(new Uint8Array(await file.arrayBuffer()), pdfjs, {
        ocr,
        onProgress: ({ page, pages }) => pages > 1 && setBusy(`Scanning page ${page} of ${pages}…`),
      });
      if (!lines.length) {
        setMessage({ error: true, text: "Couldn't read any text from this PDF." });
        return;
      }
      const parsed = parser.parseResumeLines(lines);
      if (wouldSkipExisting(latestSections.current, parsed)) setPending({ parsed, merge: mergeImportedProfile });
      else apply(mergeImportedProfile, parsed, false);
    } catch (err) {
      console.error("PDF import failed", err);
      setMessage({ error: true, text: "Couldn't read this PDF. Please try another file." });
    } finally {
      if (worker) worker.terminate();
      setBusy("");
    }
  };

  // Merges into the sections as they are now (see latestSections above).
  function apply(merge, parsed, replace) {
    const { sections: next, filled } = merge(latestSections.current, parsed, { replace });
    if (!filled.length) {
      setMessage({ text: "Nothing new found in this PDF to add." });
      return;
    }
    onImport(next);
    setMessage({ text: `${replace ? "Updated" : "Filled"}: ${filled.join(", ")}. Please review — some details may need fixing.` });
  }

  return (
    <div className={`${compact ? "relative" : ""} ${className}`}>
      <ConfirmDialog
        open={Boolean(pending)}
        title="You already have details here"
        message="Replace them with the details from this PDF, or only fill the fields that are still empty? Your photo is always kept."
        confirmLabel="Replace with PDF"
        cancelLabel="Fill empty only"
        onConfirm={() => {
          apply(pending.merge, pending.parsed, true);
          setPending(null);
        }}
        onCancel={() => {
          apply(pending.merge, pending.parsed, false);
          setPending(null);
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={Boolean(busy)}
        title="Import from PDF"
        className={
          compact
            ? "btn-secondary inline-flex items-center gap-1.5 px-2.5 py-2 text-xs sm:px-4 sm:text-sm"
            : "btn-secondary inline-flex w-full items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm"
        }
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />}
        <span className={compact ? "hidden sm:inline" : ""}>{busy || "Import from PDF"}</span>
      </button>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={handleFile} />
      {message &&
        (compact ? (
          <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-border bg-white p-3 shadow-card-lg">
            <p role="status" className={`pr-5 text-xs ${message.error ? "text-red-600" : "text-text-secondary"}`}>
              {message.text}
            </p>
            <button
              type="button"
              onClick={() => setMessage(null)}
              aria-label="Dismiss"
              className="absolute right-2 top-2 text-text-secondary hover:text-text"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <p role="status" className={`mt-2 text-xs ${message.error ? "text-red-600" : "text-text-secondary"}`}>
            {message.text}
          </p>
        ))}
    </div>
  );
}
