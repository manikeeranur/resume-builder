function createImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener("load", () => resolve(img));
    img.addEventListener("error", reject);
    img.crossOrigin = "anonymous";
    img.src = url;
  });
}

// Renders just the cropped pixel region onto a same-size canvas and
// returns it as a Blob — react-easy-crop only reports the crop
// rectangle, it doesn't produce the cropped image itself.
// Output is capped at maxSize px per side: a cropped phone photo can be
// 3000px+, far more than any resume needs, and every PDF embeds it.
export async function getCroppedImageBlob(imageSrc, cropPixels, maxSize = 800) {
  const image = await createImage(imageSrc);
  const scale = Math.min(1, maxSize / Math.max(cropPixels.width, cropPixels.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cropPixels.width * scale);
  canvas.height = Math.round(cropPixels.height * scale);
  const ctx = canvas.getContext("2d");

  ctx.drawImage(
    image,
    cropPixels.x,
    cropPixels.y,
    cropPixels.width,
    cropPixels.height,
    0,
    0,
    canvas.width,
    canvas.height
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Canvas is empty"))), "image/jpeg", 0.92);
  });
}
