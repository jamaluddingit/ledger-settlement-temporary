import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

const toAsciiSafe = (value: string): string => {
  return (value || '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatWatermarkDate = (): string => {
  try {
    return new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

export const buildUserWatermarkText = (_userEmail?: string): string => {
  return 'licensed to ledger.dapathshala.com';
};

const watermarkPdfBlob = async (blob: Blob, watermarkText: string, emailLine: string): Promise<Blob> => {
  const arrayBuffer = await blob.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  for (const page of pages) {
    const { width, height } = page.getSize();
    const centerFontSize = Math.max(12, Math.min(24, Math.round(width / 26)));
    const centerWidth = font.widthOfTextAtSize(emailLine, centerFontSize);

    // Subtle diagonal watermark across page center
    page.drawText(emailLine, {
      x: Math.max(24, (width - centerWidth * 0.85) / 2),
      y: height * 0.42,
      size: centerFontSize,
      font,
      color: rgb(0.45, 0.48, 0.54),
      opacity: 0.16,
      rotate: degrees(32)
    });

    // Bottom attribution footer on every page
    const footerFontSize = Math.max(7.5, Math.min(9.5, width / 65));
    const footerWidth = font.widthOfTextAtSize(watermarkText, footerFontSize);
    page.drawText(watermarkText, {
      x: Math.max(18, (width - footerWidth) / 2),
      y: 10,
      size: footerFontSize,
      font,
      color: rgb(0.25, 0.3, 0.38),
      opacity: 0.72
    });
  }

  const modifiedBytes = await pdfDoc.save();
  const safeCopy = new Uint8Array(modifiedBytes.length);
  safeCopy.set(modifiedBytes);
  return new Blob([safeCopy], { type: 'application/pdf' });
};

const watermarkImageBlob = async (
  blob: Blob,
  mimeType: string,
  watermarkText: string,
  emailLine: string
): Promise<Blob> => {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return blob;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;

    ctx.drawImage(img, 0, 0, w, h);

    // Diagonal center watermark
    const diagSize = Math.max(16, Math.min(44, Math.round(w / 24)));
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.font = `bold ${diagSize}px sans-serif`;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emailLine, 0, 0);
    ctx.restore();

    // Bottom translucent attribution strip
    const barHeight = Math.max(24, Math.round(h * 0.032));
    const footerFontSize = Math.max(11, Math.min(18, Math.round(barHeight * 0.56)));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, h - barHeight, w, barHeight);
    ctx.font = `bold ${footerFontSize}px sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(watermarkText, w / 2, h - barHeight / 2, w - 24);

    const outMime =
      mimeType.includes('png') ? 'image/png' : mimeType.includes('webp') ? 'image/webp' : 'image/jpeg';

    const outBlob = await new Promise<Blob | null>(resolve => {
      canvas.toBlob(b => resolve(b), outMime, 0.92);
    });
    return outBlob && outBlob.size > 0 ? outBlob : blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

export const applyUserWatermarkToBlob = async (
  blob: Blob,
  mimeHint: string,
  userEmail?: string
): Promise<Blob> => {
  try {
    const lowerMime = (blob.type || mimeHint || '').toLowerCase();
    const watermarkText = buildUserWatermarkText(userEmail);
    const emailLine = 'licensed to ledger.dapathshala.com';

    if (lowerMime.includes('pdf')) {
      return await watermarkPdfBlob(blob, watermarkText, emailLine);
    }
    if (lowerMime.startsWith('image/')) {
      return await watermarkImageBlob(blob, lowerMime, watermarkText, emailLine);
    }
    return blob;
  } catch (err) {
    console.warn('Watermark skipped (fallback to original blob):', err);
    return blob;
  }
};
