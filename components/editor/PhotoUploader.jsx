"use client";

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Cropper from "react-easy-crop";
import { Camera, Minus, Move, Pencil, Plus, X } from "lucide-react";
import { getCroppedImageBlob } from "@/lib/cropImage";
import RippleButton from "@/components/ui/RippleButton";

const CLOUD_NAME = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

// Every user's photos live in their own Cloudinary folder (userId-name), so
// uploads from different accounts never collide or overwrite each other.
function folderFor(userId, name) {
  const slug = (name || "user")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `resume-builder/${userId}-${slug || "user"}`;
}

const MAX_FILE_MB = 10;

export default function PhotoUploader({ value, name, userId, onChange, renderTrigger }) {
  const fileInputRef = useRef(null);
  const [rawImage, setRawImage] = useState(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const onCropComplete = useCallback((_, areaPixels) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Please choose an image file (JPG, PNG or WebP).");
      return;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      alert(`That image is too large — please choose one under ${MAX_FILE_MB} MB.`);
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => setRawImage(reader.result);
    reader.readAsDataURL(file);
  };

  const closeModal = () => {
    setRawImage(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setError("");
  };

  const handleSave = async () => {
    if (!croppedAreaPixels) return;
    if (!userId) {
      setError("Sign in to upload a photo — click Preview above to continue.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      const blob = await getCroppedImageBlob(rawImage, croppedAreaPixels);
      const formData = new FormData();
      formData.append("file", blob);
      formData.append("upload_preset", UPLOAD_PRESET);
      formData.append("folder", folderFor(userId, name));

      const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!data.secure_url) throw new Error("Upload failed");

      onChange(data.secure_url);
      closeModal();
    } catch (err) {
      setError("Couldn't upload photo. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const openFile = () => fileInputRef.current?.click();
  // Re-crop the photo already uploaded (Cloudinary serves it with CORS, so
  // the canvas in getCroppedImageBlob can read it back).
  const adjustPhoto = () => value && setRawImage(value);
  const removePhoto = () => onChange("");

  return (
    <div>
      {renderTrigger ? (
        renderTrigger({ openFile, adjustPhoto, removePhoto, hasPhoto: Boolean(value), value })
      ) : (
        <>
          <label className="mb-1 block text-xs font-medium text-text-secondary">Photo</label>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={openFile}
              aria-label={value ? "Change photo" : "Upload photo"}
              className="group relative h-[120px] w-[120px] shrink-0 rounded-full"
            >
              <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-border bg-bg">
                {value ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={value} alt="Profile" className="h-full w-full object-cover" />
                ) : (
                  <Camera size={32} className="text-text-secondary" />
                )}
              </div>
              {value && (
                <span className="absolute bottom-0.5 right-0.5 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-primary text-white shadow-card-lg transition-transform group-hover:scale-110">
                  <Pencil size={16} />
                </span>
              )}
            </button>
            {value ? (
              <div className="flex flex-col items-start gap-1">
                <button type="button" onClick={adjustPhoto} className="text-xs font-medium text-primary hover:underline">
                  Adjust crop
                </button>
                <button type="button" onClick={removePhoto} className="text-xs font-medium text-red-600 hover:underline">
                  Remove
                </button>
              </div>
            ) : (
              <RippleButton type="button" onClick={openFile} className="btn-secondary px-3.5 py-2 text-xs">
                Upload photo
              </RippleButton>
            )}
          </div>
        </>
      )}

      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />

      {rawImage &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={closeModal}
          >
            <div
              className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-card-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                <h2 className="text-sm font-bold text-text">Crop photo</h2>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="relative h-96 w-full bg-bg">
                <Cropper
                  image={rawImage}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  showGrid={false}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={onCropComplete}
                />
              </div>

              <div className="px-5 py-4">
                <p className="mb-3 flex items-center justify-center gap-1.5 text-xs text-text-secondary">
                  <Move size={13} /> Drag to reposition, scroll or use the slider to zoom
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(1, z - 0.2))}
                    aria-label="Zoom out"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-bg"
                  >
                    <Minus size={16} />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.01}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    aria-label="Zoom"
                    className="w-full accent-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, z + 0.2))}
                    aria-label="Zoom in"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-bg"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3.5">
                <button type="button" onClick={openFile} className="text-sm font-medium text-primary hover:underline">
                  Choose another
                </button>
                <div className="flex items-center gap-3">
                <button type="button" onClick={closeModal} className="btn-secondary px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={uploading}
                  className="btn-primary px-5 py-2 text-sm"
                >
                  {uploading ? "Uploading…" : "Save"}
                </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
