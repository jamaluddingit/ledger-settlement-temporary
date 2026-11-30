import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';

// Configure pdf.js worker once for Vite bundling
let workerInitialized = false;
const ensurePdfWorker = () => {
  if (workerInitialized) return;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).href;
    workerInitialized = true;
  } catch (e) {
    console.warn('Could not initialize local pdf.js worker URL:', e);
  }
};

// Vercel serverless JSON payload cap is 4.5 MB; Base64 adds ~33% overhead.
// 3.1 MB raw -> ~4.13 MB base64, 3.0 MB target -> ~4.0 MB base64 (safe margin).
export const RAW_PASSTHROUGH_LIMIT_BYTES = Math.floor(3.1 * 1024 * 1024);
export const TARGET_UPLOAD_LIMIT_BYTES = Math.floor(3.0 * 1024 * 1024);
const SAFE_SPLIT_CHUNK_BYTES = Math.floor(2.85 * 1024 * 1024);

export interface PreparedUploadPart {
  file: File;
  dataUrl: string;
  mimeType: string;
  wasCompressed: boolean;
  partIndex?: number;
  totalParts?: number;
  originalSizeBytes: number;
  finalSizeBytes: number;
}

export const readFileAsDataUrl = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (err) => reject(err);
  });

const blobToFile = (blob: Blob, fileName: string, mimeType: string): File =>
  new File([blob], fileName, { type: mimeType, lastModified: Date.now() });

const formatMb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(2);

const loadImageElement = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });

const canvasToJpegBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas JPEG export failed'));
      },
      'image/jpeg',
      quality
    );
  });

const compressLargeImage = async (
  file: File,
  onProgress?: (msg: string) => void
): Promise<PreparedUploadPart[]> => {
  onProgress?.(`🗜️ বড় ছবি (${formatMb(file.size)} MB) অটো-কমপ্রেস করা হচ্ছে...`);
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const attempts = [
    { maxDim: 2200, quality: 0.85 },
    { maxDim: 1850, quality: 0.78 },
    { maxDim: 1550, quality: 0.70 },
    { maxDim: 1250, quality: 0.62 },
    { maxDim: 1000, quality: 0.55 }
  ];

  const baseName = file.name.replace(/\.[^/.]+$/, '');
  const outName = `${baseName}_compressed.jpg`;
  let bestBlob: Blob | null = null;

  for (const cfg of attempts) {
    const ratio = Math.min(1, cfg.maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * ratio));
    const targetH = Math.max(1, Math.round(srcH * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context পাওয়া যায়নি');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await canvasToJpegBlob(canvas, cfg.quality);
    bestBlob = blob;
    if (blob.size <= Math.floor(1.1 * 1024 * 1024)) {
      break;
    }
    if (blob.size <= TARGET_UPLOAD_LIMIT_BYTES && cfg.quality <= 0.78) {
      break;
    }
  }

  if (!bestBlob || bestBlob.size > TARGET_UPLOAD_LIMIT_BYTES) {
    throw new Error('ছবিটি কমপ্রেস করার পরও ৩ MB-এর নিচে নামানো যায়নি।');
  }

  const outFile = blobToFile(bestBlob, outName, 'image/jpeg');
  const dataUrl = await readFileAsDataUrl(outFile);
  return [
    {
      file: outFile,
      dataUrl,
      mimeType: 'image/jpeg',
      wasCompressed: true,
      originalSizeBytes: file.size,
      finalSizeBytes: outFile.size
    }
  ];
};

const renderPdfBytesToCompressedPdfBlob = async (
  pdfBytes: Uint8Array,
  scale: number,
  jpegQuality: number,
  onPageProgress?: (page: number, total: number) => void
): Promise<{ blob: Blob; numPages: number }> => {
  ensurePdfWorker();
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;

  let doc: jsPDF | null = null;

  try {
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      onPageProgress?.(pageNum, numPages);
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context তৈরি করা যায়নি');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        canvas,
        viewport: renderViewport,
        background: '#ffffff'
      }).promise;

      const pageImgData = canvas.toDataURL('image/jpeg', jpegQuality);
      const ptW = Math.max(100, Math.round(baseViewport.width));
      const ptH = Math.max(100, Math.round(baseViewport.height));
      const orientation: 'p' | 'l' = ptW >= ptH ? 'l' : 'p';

      if (!doc) {
        doc = new jsPDF({
          orientation,
          unit: 'pt',
          format: [ptW, ptH],
          compress: true
        });
      } else {
        doc.addPage([ptW, ptH], orientation);
      }

      doc.addImage(pageImgData, 'JPEG', 0, 0, ptW, ptH, undefined, 'FAST');

      // Help GC release large page canvas immediately
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }
  } finally {
    try {
      await pdf.cleanup();
      await loadingTask.destroy();
    } catch {}
  }

  if (!doc) {
    throw new Error('PDF-এ কোনো পৃষ্ঠা পাওয়া যায়নি।');
  }

  const outBlob = doc.output('blob');
  return { blob: outBlob, numPages };
};

const splitPdfIntoChunksUnderLimit = async (
  rawBytes: Uint8Array,
  originalFile: File,
  onProgress?: (msg: string) => void
): Promise<PreparedUploadPart[]> => {
  onProgress?.('✂️ বিশাল PDF হওয়ায় স্বয়ংক্রিয়ভাবে একাধিক পর্বে ভাগ করা হচ্ছে...');
  const srcDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) {
    throw new Error('PDF ফাইলে কোনো পৃষ্ঠা নেই।');
  }

  const baseName = originalFile.name.replace(/\.[^/.]+$/, '');
  const rawParts: { bytes: Uint8Array; compressed: boolean }[] = [];

  let cursor = 0;
  // Estimate initial pages per chunk conservatively
  const avgBytesPerPage = Math.max(1, rawBytes.byteLength / totalPages);
  const estPagesPerChunk = Math.max(1, Math.floor((SAFE_SPLIT_CHUNK_BYTES * 0.85) / avgBytesPerPage));

  while (cursor < totalPages) {
    let takeCount = Math.min(totalPages - cursor, estPagesPerChunk);
    let bestBytes: Uint8Array | null = null;
    let bestCount = 0;

    // Grow upward if chunk is still comfortably under limit, or shrink downward if over
    const buildChunkBytes = async (count: number): Promise<Uint8Array> => {
      const chunkDoc = await PDFDocument.create();
      const indices = Array.from({ length: count }, (_, idx) => cursor + idx);
      const copied = await chunkDoc.copyPages(srcDoc, indices);
      copied.forEach((p) => chunkDoc.addPage(p));
      return await chunkDoc.save();
    };

    let candidateBytes = await buildChunkBytes(takeCount);

    if (candidateBytes.byteLength <= SAFE_SPLIT_CHUNK_BYTES) {
      bestBytes = candidateBytes;
      bestCount = takeCount;
      while (cursor + bestCount < totalPages) {
        const nextCount = Math.min(totalPages - cursor, bestCount + Math.max(1, Math.ceil(bestCount * 0.35)));
        if (nextCount === bestCount) break;
        const nextBytes = await buildChunkBytes(nextCount);
        if (nextBytes.byteLength <= SAFE_SPLIT_CHUNK_BYTES) {
          bestBytes = nextBytes;
          bestCount = nextCount;
        } else {
          // Try adding 1 by 1 from bestCount until limit
          let singleStep = bestCount + 1;
          while (cursor + singleStep <= totalPages && singleStep < nextCount) {
            const stepBytes = await buildChunkBytes(singleStep);
            if (stepBytes.byteLength <= SAFE_SPLIT_CHUNK_BYTES) {
              bestBytes = stepBytes;
              bestCount = singleStep;
              singleStep++;
            } else {
              break;
            }
          }
          break;
        }
      }
    } else {
      // Shrink until <= SAFE_SPLIT_CHUNK_BYTES
      let low = 1;
      let high = takeCount - 1;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const testBytes = await buildChunkBytes(mid);
        if (testBytes.byteLength <= SAFE_SPLIT_CHUNK_BYTES) {
          bestBytes = testBytes;
          bestCount = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
    }

    if (!bestBytes || bestCount === 0) {
      // Single page alone exceeds 2.85 MB -> compress that single page cleanly
      onProgress?.(`🗜️ পৃষ্ঠা ${cursor + 1} একাই বড় হওয়ায় কমপ্রেস করা হচ্ছে...`);
      const singlePageBytes = await buildChunkBytes(1);
      let compressedBlob: Blob | null = null;
      for (const tier of [
        { scale: 1.45, quality: 0.74 },
        { scale: 1.15, quality: 0.62 },
        { scale: 0.90, quality: 0.50 }
      ]) {
        const res = await renderPdfBytesToCompressedPdfBlob(singlePageBytes, tier.scale, tier.quality);
        compressedBlob = res.blob;
        if (res.blob.size <= TARGET_UPLOAD_LIMIT_BYTES) break;
      }
      if (!compressedBlob || compressedBlob.size > TARGET_UPLOAD_LIMIT_BYTES) {
        throw new Error(`পৃষ্ঠা ${cursor + 1} কমপ্রেস করার পরও ৩ MB-এর নিচে নামানো যায়নি।`);
      }
      rawParts.push({
        bytes: new Uint8Array(await compressedBlob.arrayBuffer()),
        compressed: true
      });
      cursor += 1;
    } else {
      rawParts.push({ bytes: bestBytes, compressed: false });
      cursor += bestCount;
    }
  }

  const totalParts = rawParts.length;
  const resultParts: PreparedUploadPart[] = [];
  for (let i = 0; i < totalParts; i++) {
    const partObj = rawParts[i];
    const partFileName = totalParts > 1 ? `${baseName}_part${i + 1}.pdf` : `${baseName}.pdf`;
    const partBlob = new Blob([new Uint8Array(partObj.bytes)], { type: 'application/pdf' });
    const partFile = blobToFile(partBlob, partFileName, 'application/pdf');
    const dataUrl = await readFileAsDataUrl(partFile);
    resultParts.push({
      file: partFile,
      dataUrl,
      mimeType: 'application/pdf',
      wasCompressed: partObj.compressed,
      partIndex: totalParts > 1 ? i + 1 : undefined,
      totalParts: totalParts > 1 ? totalParts : undefined,
      originalSizeBytes: originalFile.size,
      finalSizeBytes: partFile.size
    });
  }

  return resultParts;
};

const compressOrSplitLargePdf = async (
  file: File,
  onProgress?: (msg: string) => void
): Promise<PreparedUploadPart[]> => {
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);

  // Inspect page count quickly
  ensurePdfWorker();
  let numPages = 1;
  try {
    const probeTask = pdfjsLib.getDocument({ data: rawBytes.slice() });
    const probePdf = await probeTask.promise;
    numPages = probePdf.numPages;
    await probePdf.cleanup();
    await probeTask.destroy();
  } catch (e) {
    console.warn('PDF probe failed, trying direct split fallback:', e);
    return await splitPdfIntoChunksUnderLimit(rawBytes, file, onProgress);
  }

  // Step A: Smart readable browser compression (for up to ~48 pages) to keep it as ONE single PDF < 3.0 MB
  if (numPages <= 48) {
    const tiers =
      numPages <= 15
        ? [
            { scale: 1.5, quality: 0.78 },
            { scale: 1.25, quality: 0.66 },
            { scale: 1.05, quality: 0.56 }
          ]
        : numPages <= 32
        ? [
            { scale: 1.25, quality: 0.70 },
            { scale: 1.05, quality: 0.58 }
          ]
        : [{ scale: 1.05, quality: 0.60 }];

    try {
      for (let t = 0; t < tiers.length; t++) {
        const tier = tiers[t];
        const { blob } = await renderPdfBytesToCompressedPdfBlob(
          rawBytes,
          tier.scale,
          tier.quality,
          (page, total) => {
            onProgress?.(
              `🗜️ বড় PDF (${formatMb(file.size)} MB) অটো-কমপ্রেস হচ্ছে (পৃষ্ঠা ${page}/${total})...`
            );
          }
        );

        if (blob.size <= TARGET_UPLOAD_LIMIT_BYTES) {
          const baseName = file.name.replace(/\.[^/.]+$/, '');
          const outFile = blobToFile(blob, `${baseName}.pdf`, 'application/pdf');
          const dataUrl = await readFileAsDataUrl(outFile);
          return [
            {
              file: outFile,
              dataUrl,
              mimeType: 'application/pdf',
              wasCompressed: true,
              originalSizeBytes: file.size,
              finalSizeBytes: outFile.size
            }
          ];
        }
      }
    } catch (compressErr) {
      console.warn('PDF compression step failed, falling back to auto-split:', compressErr);
    }
  }

  // Step B: Massive multi-page PDF that exceeds 3.0 MB even after readable compression -> Auto-split cleanly!
  return await splitPdfIntoChunksUnderLimit(rawBytes, file, onProgress);
};

/**
 * Hybrid browser optimizer:
 * - <= 3.1 MB: returns original untouched file (no quality loss)
 * - > 3.1 MB Image: auto-compresses cleanly below 3.0 MB
 * - > 3.1 MB PDF: Step A (smart readable compress into 1 PDF < 3.0 MB) -> Step B (auto-split into parts < 3.0 MB if massive)
 */
export async function prepareFileForUpload(
  file: File,
  onProgress?: (msg: string) => void
): Promise<PreparedUploadPart[]> {
  const mime = (file.type || '').toLowerCase();
  const lowerName = file.name.toLowerCase();
  const isPdf = mime.includes('pdf') || lowerName.endsWith('.pdf');
  const isImage =
    mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|bmp)$/i.test(lowerName);

  if (file.size <= RAW_PASSTHROUGH_LIMIT_BYTES) {
    const dataUrl = await readFileAsDataUrl(file);
    return [
      {
        file,
        dataUrl,
        mimeType: file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
        wasCompressed: false,
        originalSizeBytes: file.size,
        finalSizeBytes: file.size
      }
    ];
  }

  if (isImage) {
    return await compressLargeImage(file, onProgress);
  }

  if (isPdf) {
    return await compressOrSplitLargePdf(file, onProgress);
  }

  throw new Error('ফাইলটি ৩.১ MB-এর চেয়ে বড় এবং এটি PDF বা ছবি নয়।');
}

export interface MergedPdfResult {
  file: File;
  pageCount: number;
  sourceCount: number;
}

const renderImageFileToJpegBytes = async (
  file: File,
  maxDim: number,
  quality: number
): Promise<{ jpegBytes: Uint8Array; width: number; height: number }> => {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 1200;
  const srcH = img.naturalHeight || img.height || 1600;
  const ratio = Math.min(1, maxDim / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * ratio));
  const targetH = Math.max(1, Math.round(srcH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ছবি প্রসেস করার জন্য Canvas context পাওয়া যায়নি।');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const blob = await canvasToJpegBlob(canvas, quality);
  canvas.width = 0;
  canvas.height = 0;

  const buffer = await blob.arrayBuffer();
  return { jpegBytes: new Uint8Array(buffer), width: targetW, height: targetH };
};

/**
 * Merges multiple image/PDF files (in the exact array order) into ONE single PDF file.
 * Preserves a minimum clarity floor so 50-80 page docs never turn blurry.
 */
export async function mergeFilesToSinglePdf(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<MergedPdfResult> {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('একক PDF তৈরির জন্য কোনো ফাইল পাওয়া যায়নি।');
  }

  const buildMergedBytes = async (
    maxDim: number,
    quality: number,
    passLabel: string
  ): Promise<{ bytes: Uint8Array; pageCount: number }> => {
    const mergedDoc = await PDFDocument.create();

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress?.(`${passLabel} (${i + 1}/${files.length}): ${f.name}`);
      const mime = (f.type || '').toLowerCase();
      const lower = f.name.toLowerCase();
      const isPdf = mime.includes('pdf') || lower.endsWith('.pdf');

      if (isPdf) {
        const rawBytes = new Uint8Array(await f.arrayBuffer());
        try {
          const srcDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
          const indices = srcDoc.getPageIndices();
          const copied = await mergedDoc.copyPages(srcDoc, indices);
          copied.forEach((p) => mergedDoc.addPage(p));
        } catch (pdfCopyErr) {
          console.warn(`pdf-lib copyPages fallback via pdfjs rasterize for ${f.name}:`, pdfCopyErr);
          ensurePdfWorker();
          const fallbackTask = pdfjsLib.getDocument({ data: rawBytes.slice() });
          const fallbackPdf = await fallbackTask.promise;
          try {
            for (let pNum = 1; pNum <= fallbackPdf.numPages; pNum++) {
              const page = await fallbackPdf.getPage(pNum);
              try {
                const baseVp = page.getViewport({ scale: 1 });
                const desiredScale = Math.min(2.0, Math.max(1.1, maxDim / Math.max(baseVp.width || 600, baseVp.height || 800)));
                const renderVp = page.getViewport({ scale: desiredScale });
                const pCanvas = document.createElement('canvas');
                pCanvas.width = Math.max(1, Math.floor(renderVp.width));
                pCanvas.height = Math.max(1, Math.floor(renderVp.height));
                const pCtx = pCanvas.getContext('2d');
                if (pCtx) {
                  pCtx.fillStyle = '#ffffff';
                  pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);
                  await page.render({
                    canvasContext: pCtx,
                    canvas: pCanvas,
                    viewport: renderVp,
                    background: '#ffffff'
                  }).promise;
                  const jpgBlob = await canvasToJpegBlob(pCanvas, quality);
                  pCanvas.width = 0;
                  pCanvas.height = 0;
                  const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
                  const embeddedPageImg = await mergedDoc.embedJpg(jpgBytes);
                  const ptW = Math.max(100, Math.round(baseVp.width || 595));
                  const ptH = Math.max(100, Math.round(baseVp.height || 842));
                  const outPage = mergedDoc.addPage([ptW, ptH]);
                  outPage.drawImage(embeddedPageImg, { x: 0, y: 0, width: ptW, height: ptH });
                }
              } finally {
                page.cleanup();
              }
            }
          } finally {
            try {
              await fallbackPdf.cleanup();
              await fallbackTask.destroy();
            } catch {}
          }
        }
      } else {
        const { jpegBytes, width, height } = await renderImageFileToJpegBytes(f, maxDim, quality);
        const embeddedImg = await mergedDoc.embedJpg(jpegBytes);
        // Scale pixels nicely to PDF points (cap longest side around 842pt A4 scale so viewer zoom matches PDF standard)
        const ptScale = Math.min(1, 842 / Math.max(width, height));
        const pageW = Math.max(100, Math.round(width * ptScale));
        const pageH = Math.max(100, Math.round(height * ptScale));
        const page = mergedDoc.addPage([pageW, pageH]);
        page.drawImage(embeddedImg, { x: 0, y: 0, width: pageW, height: pageH });
      }
    }

    const bytes = await mergedDoc.save();
    return { bytes, pageCount: mergedDoc.getPageCount() };
  };

  // Clarity-safe initial settings based on file count
  const initialMaxDim = files.length <= 12 ? 1800 : files.length <= 28 ? 1500 : 1380;
  const initialQuality = files.length <= 12 ? 0.80 : files.length <= 28 ? 0.72 : 0.68;

  let result = await buildMergedBytes(
    initialMaxDim,
    initialQuality,
    '📄 সব পাতা মিলে ১টি একক PDF তৈরি হচ্ছে'
  );

  // If <= 30 pages and slightly over 3 MB (and mostly images), do one still-crisp pass to keep it as 1 single file
  const hasOnlyOrMostlyImages = files.some(
    (f) => !(f.type || '').toLowerCase().includes('pdf') && !f.name.toLowerCase().endsWith('.pdf')
  );
  if (
    hasOnlyOrMostlyImages &&
    result.pageCount <= 30 &&
    result.bytes.byteLength > TARGET_UPLOAD_LIMIT_BYTES
  ) {
    const retryResult = await buildMergedBytes(
      1350,
      0.66,
      '🗜️ স্পষ্ট মান ঠিক রেখে ১ ফাইলে আনতে অপ্টিমাইজ হচ্ছে'
    );
    if (retryResult.bytes.byteLength < result.bytes.byteLength) {
      result = retryResult;
    }
  }

  const firstBase = files[0].name.replace(/\.[^/.]+$/, '').replace(/[^\w\u0980-\u09FF.-]+/g, '_').slice(0, 40) || 'circular';
  const outName = `${firstBase}_merged_${result.pageCount}pages.pdf`;
  const pdfBlob = new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' });
  const mergedFile = blobToFile(pdfBlob, outName, 'application/pdf');

  return {
    file: mergedFile,
    pageCount: result.pageCount,
    sourceCount: files.length
  };
}

/**
 * Renders either an image DataURL or a specific page (default page 1) of a PDF DataURL
 * onto a small normalized grayscale pixel grid (e.g. 17x16) for perceptual visual dHash fingerprinting.
 */
export async function renderDataUrlToGrayscaleGrid(
  dataUrl: string,
  mimeType?: string,
  gridW = 17,
  gridH = 16,
  pageNumber = 1
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || !dataUrl) return null;

  const lowerMime = (mimeType || '').toLowerCase();
  const isPdf = lowerMime.includes('pdf') || dataUrl.startsWith('data:application/pdf');

  try {
    const targetCanvas = document.createElement('canvas');
    targetCanvas.width = gridW;
    targetCanvas.height = gridH;
    const tCtx = targetCanvas.getContext('2d');
    if (!tCtx) return null;

    tCtx.fillStyle = '#ffffff';
    tCtx.fillRect(0, 0, gridW, gridH);

    if (isPdf) {
      const rawBase64 = (dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl).replace(/\s/g, '');
      if (!rawBase64 || typeof atob !== 'function') return null;
      const bin = atob(rawBase64);
      const pdfBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        pdfBytes[i] = bin.charCodeAt(i);
      }

      ensurePdfWorker();
      const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
      const pdf = await loadingTask.promise;
      try {
        if (pdf.numPages < 1) return null;
        const safePage = Math.min(Math.max(1, pageNumber), pdf.numPages);
        const page = await pdf.getPage(safePage);
        try {
          const baseVp = page.getViewport({ scale: 1 });
          const desiredWidth = 240;
          const safeScale = baseVp.width > 0 ? Math.min(1.2, Math.max(0.25, desiredWidth / baseVp.width)) : 0.45;
          const renderVp = page.getViewport({ scale: safeScale });

          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = Math.max(1, Math.floor(renderVp.width));
          pageCanvas.height = Math.max(1, Math.floor(renderVp.height));
          const pCtx = pageCanvas.getContext('2d');
          if (!pCtx) return null;

          pCtx.fillStyle = '#ffffff';
          pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

          await page.render({
            canvasContext: pCtx,
            canvas: pageCanvas,
            viewport: renderVp,
            background: '#ffffff'
          }).promise;

          tCtx.drawImage(pageCanvas, 0, 0, gridW, gridH);
          pageCanvas.width = 0;
          pageCanvas.height = 0;
        } finally {
          page.cleanup();
        }
      } finally {
        try {
          await pdf.cleanup();
          await loadingTask.destroy();
        } catch {}
      }
    } else {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = (err) => reject(err);
        image.src = dataUrl;
      });
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) return null;

      // Two-step downsample via 68x64 canvas for smooth box averaging across JPEG/WhatsApp noise
      const midCanvas = document.createElement('canvas');
      midCanvas.width = gridW * 4;
      midCanvas.height = gridH * 4;
      const mCtx = midCanvas.getContext('2d');
      if (mCtx) {
        mCtx.fillStyle = '#ffffff';
        mCtx.fillRect(0, 0, midCanvas.width, midCanvas.height);
        mCtx.drawImage(img, 0, 0, midCanvas.width, midCanvas.height);
        tCtx.drawImage(midCanvas, 0, 0, gridW, gridH);
        midCanvas.width = 0;
        midCanvas.height = 0;
      } else {
        tCtx.drawImage(img, 0, 0, gridW, gridH);
      }
    }

    const imgData = tCtx.getImageData(0, 0, gridW, gridH).data;
    const gray = new Uint8Array(gridW * gridH);
    for (let i = 0; i < gray.length; i++) {
      const offset = i * 4;
      gray[i] = Math.round(0.299 * imgData[offset] + 0.587 * imgData[offset + 1] + 0.114 * imgData[offset + 2]);
    }
    targetCanvas.width = 0;
    targetCanvas.height = 0;
    return gray;
  } catch (e) {
    console.warn('Grayscale grid render skipped:', e);
    return null;
  }
}

/**
 * Renders EVERY page (1..N) of a PDF DataURL onto normalized 17x16 grayscale grids
 * in a single PDF parse pass, freeing each page canvas immediately to prevent memory spikes.
 */
export async function renderPdfAllPagesToGrayscaleGrids(
  dataUrl: string,
  gridW = 17,
  gridH = 16,
  maxPages = 200
): Promise<{ totalPages: number; grids: Array<Uint8Array | null> }> {
  if (typeof document === 'undefined' || !dataUrl) {
    return { totalPages: 0, grids: [] };
  }

  try {
    const rawBase64 = (dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl).replace(/\s/g, '');
    if (!rawBase64 || typeof atob !== 'function') {
      return { totalPages: 0, grids: [] };
    }
    const bin = atob(rawBase64);
    const pdfBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      pdfBytes[i] = bin.charCodeAt(i);
    }

    ensurePdfWorker();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const pageLimit = Math.min(totalPages, Math.max(1, maxPages));
    const grids: Array<Uint8Array | null> = [];

    const targetCanvas = document.createElement('canvas');
    targetCanvas.width = gridW;
    targetCanvas.height = gridH;
    const tCtx = targetCanvas.getContext('2d');
    if (!tCtx) {
      await pdf.cleanup().catch(() => {});
      await loadingTask.destroy().catch(() => {});
      return { totalPages, grids: [] };
    }

    try {
      for (let p = 1; p <= pageLimit; p++) {
        let grid: Uint8Array | null = null;
        try {
          const page = await pdf.getPage(p);
          try {
            const baseVp = page.getViewport({ scale: 1 });
            const desiredWidth = 240;
            const safeScale = baseVp.width > 0 ? Math.min(1.2, Math.max(0.25, desiredWidth / baseVp.width)) : 0.45;
            const renderVp = page.getViewport({ scale: safeScale });

            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = Math.max(1, Math.floor(renderVp.width));
            pageCanvas.height = Math.max(1, Math.floor(renderVp.height));
            const pCtx = pageCanvas.getContext('2d');
            if (pCtx) {
              pCtx.fillStyle = '#ffffff';
              pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
              await page.render({
                canvasContext: pCtx,
                canvas: pageCanvas,
                viewport: renderVp,
                background: '#ffffff'
              }).promise;

              tCtx.fillStyle = '#ffffff';
              tCtx.fillRect(0, 0, gridW, gridH);
              tCtx.drawImage(pageCanvas, 0, 0, gridW, gridH);
              const imgData = tCtx.getImageData(0, 0, gridW, gridH).data;
              grid = new Uint8Array(gridW * gridH);
              for (let i = 0; i < grid.length; i++) {
                const offset = i * 4;
                grid[i] = Math.round(0.299 * imgData[offset] + 0.587 * imgData[offset + 1] + 0.114 * imgData[offset + 2]);
              }
            }
            pageCanvas.width = 0;
            pageCanvas.height = 0;
          } finally {
            page.cleanup();
          }
        } catch (pageErr) {
          console.warn(`PDF page ${p} grid render skipped:`, pageErr);
        }
        grids.push(grid);
      }
    } finally {
      targetCanvas.width = 0;
      targetCanvas.height = 0;
      try {
        await pdf.cleanup();
        await loadingTask.destroy();
      } catch {}
    }

    return { totalPages, grids };
  } catch (e) {
    console.warn('Multi-page PDF grid render skipped:', e);
    return { totalPages: 0, grids: [] };
  }
}

/**
 * Extracts exact page count for PDFs (including >200 page files) or returns 1 for images.
 */
export async function getDocumentPageCount(
  dataUrl: string,
  mimeType?: string
): Promise<number | undefined> {
  const lowerMime = (mimeType || '').toLowerCase();
  const isPdf = lowerMime.includes('pdf') || dataUrl.startsWith('data:application/pdf');
  const isImage = lowerMime.startsWith('image/') || dataUrl.startsWith('data:image/');

  if (!isPdf) {
    return isImage ? 1 : undefined;
  }

  try {
    const rawBase64 = (dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl).replace(/\s/g, '');
    if (!rawBase64 || typeof atob !== 'function') return undefined;
    const bin = atob(rawBase64);
    const pdfBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      pdfBytes[i] = bin.charCodeAt(i);
    }

    ensurePdfWorker();
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
    const pdf = await loadingTask.promise;
    const totalPages = typeof pdf.numPages === 'number' && pdf.numPages > 0 ? pdf.numPages : undefined;
    try {
      await pdf.cleanup();
      await loadingTask.destroy();
    } catch {}
    return totalPages;
  } catch (e) {
    console.warn('PDF page count inspection skipped:', e);
    return undefined;
  }
}

