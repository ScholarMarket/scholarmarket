import { MAX_FILE_SIZE_BYTES, MAX_THUMBNAIL_SIZE_BYTES } from "@/lib/materials/uploadLimits";

export const ALLOWED_DOC_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".txt",
  ".zip",
];

export const ALLOWED_THUMB_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

export function validateWizardStep(step, { docFile, thumbFile, title }) {
  if (step === 1) {
    if (!docFile) {
      return "Please upload a document file.";
    }
    if (docFile.size > MAX_FILE_SIZE_BYTES) {
      return `Document file size exceeds the ${MAX_FILE_SIZE_BYTES / 1024 / 1024}MB limit. Please select a smaller file.`;
    }
    const docExt = docFile.name.substring(docFile.name.lastIndexOf(".")).toLowerCase();
    if (!ALLOWED_DOC_EXTENSIONS.includes(docExt)) {
      return "Unsupported file format. Please upload a PDF, Word, Excel, PowerPoint, Text, or ZIP file.";
    }
    if (thumbFile) {
      if (thumbFile.size > MAX_THUMBNAIL_SIZE_BYTES) {
        return "Thumbnail size exceeds the 5MB limit. Please select a smaller image.";
      }
      const thumbExt = thumbFile.name.substring(thumbFile.name.lastIndexOf(".")).toLowerCase();
      if (!ALLOWED_THUMB_EXTENSIONS.includes(thumbExt)) {
        return "Unsupported thumbnail type. Please upload a JPG, PNG, or WEBP image.";
      }
    }
  }

  if (step === 2 && !String(title || "").trim()) {
    return "Please enter a document title.";
  }

  return null;
}
