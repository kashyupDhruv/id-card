import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { ID_CARD_SPEC } from '../constants/institute';

export async function captureIdCardPngDataUrl(cardElement: HTMLElement): Promise<string> {
  // Ensure any web fonts and images inside the card are decoded before rasterization
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  const imgs = Array.from(cardElement.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 4000);
      });
    }),
  );

  return toPng(cardElement, {
    cacheBust: true,
    pixelRatio: 4,
    backgroundColor: '#ffffff',
    width: ID_CARD_SPEC.previewWidthPx,
    height: ID_CARD_SPEC.previewHeightPx,
    style: {
      transform: 'none',
      margin: '0',
    },
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function downloadDataUrl(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value.trim().replace(/[^A-Za-z0-9\-_]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'student';
}

export async function downloadIdCardPngFromElement(
  cardElement: HTMLElement,
  rollNumber: string,
): Promise<string> {
  const dataUrl = await captureIdCardPngDataUrl(cardElement);
  downloadDataUrl(dataUrl, `${sanitizeFilenamePart(rollNumber)}-ID-Card.png`);
  return dataUrl;
}

/**
 * Generates a strictly SINGLE-PAGE, single-sided CR80 PDF (54mm x 86mm portrait).
 * Never calls pdf.addPage().
 */
export async function downloadIdCardPdfFromElement(
  cardElement: HTMLElement,
  rollNumber: string,
): Promise<void> {
  const dataUrl = await captureIdCardPngDataUrl(cardElement);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [ID_CARD_SPEC.widthMm, ID_CARD_SPEC.heightMm],
    compress: true,
  });

  pdf.addImage(dataUrl, 'PNG', 0, 0, ID_CARD_SPEC.widthMm, ID_CARD_SPEC.heightMm, undefined, 'FAST');
  pdf.save(`${sanitizeFilenamePart(rollNumber)}-ID-Card.pdf`);
}
