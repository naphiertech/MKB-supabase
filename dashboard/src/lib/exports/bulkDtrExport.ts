import jsPDF from 'jspdf';
import JSZip from 'jszip';
import type { DtrDocumentData } from './employeeDocument';
import { appendEmployeeDtrPages, createEmployeeDtrPdf } from './employeeExport';
import { buildExportFilename, downloadBlob } from './exportUtils';

export type BulkDtrFormat = 'merged-pdf' | 'zip';

export interface BulkDtrProgress {
  current: number;
  total: number;
  message: string;
}

export interface BulkDtrPackageOptions {
  format: BulkDtrFormat;
  monthLabel: string;
  onProgress?: (progress: BulkDtrProgress) => void;
}

export interface BulkDtrPackageResult {
  blob: Blob;
  filename: string;
  format: BulkDtrFormat | 'single-pdf';
  generatedCount: number;
  failures: Array<{ riderName: string; message: string }>;
}

function buildSingleDtrFilename(document: DtrDocumentData): string {
  return buildExportFilename({
    prefix: 'dtr',
    identifier: `${document.employee.name}_${document.month.monthName}_${document.month.year}`,
    extension: 'pdf',
  });
}

function makeUniqueFilename(baseFilename: string, seen: Map<string, number>): string {
  const count = seen.get(baseFilename) ?? 0;
  seen.set(baseFilename, count + 1);
  if (count === 0) return baseFilename;
  const dotIndex = baseFilename.lastIndexOf('.');
  if (dotIndex === -1) return `${baseFilename}_${count + 1}`;
  return `${baseFilename.slice(0, dotIndex)}_${count + 1}${baseFilename.slice(dotIndex)}`;
}

export async function createBulkDtrPackage(
  documents: DtrDocumentData[],
  options: BulkDtrPackageOptions,
): Promise<BulkDtrPackageResult> {
  if (documents.length === 0) {
    throw new Error('Select at least one rider to export DTR.');
  }

  const total = documents.length;
  const failures: BulkDtrPackageResult['failures'] = [];

  if (total === 1) {
    const docData = documents[0];
    options.onProgress?.({
      current: 1,
      total: 1,
      message: `Generating DTR for ${docData.employee.name}…`,
    });
    const pdf = createEmployeeDtrPdf(docData);
    return {
      blob: pdf.output('blob'),
      filename: buildSingleDtrFilename(docData),
      format: 'single-pdf',
      generatedCount: 1,
      failures: [],
    };
  }

  if (options.format === 'merged-pdf') {
    const mergedPdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    let generatedCount = 0;

    for (let index = 0; index < total; index += 1) {
      const docData = documents[index];
      options.onProgress?.({
        current: index + 1,
        total,
        message: `Generating DTR ${index + 1} of ${total} (${docData.employee.name})…`,
      });
      try {
        appendEmployeeDtrPages(mergedPdf, docData, generatedCount === 0);
        generatedCount += 1;
      } catch (error) {
        failures.push({
          riderName: docData.employee.name,
          message: error instanceof Error ? error.message : 'Failed to render DTR page.',
        });
      }
    }

    if (generatedCount === 0) {
      const details = failures.map((f) => `${f.riderName}: ${f.message}`).join('; ');
      throw new Error(`No DTRs could be generated.${details ? ` ${details}` : ''}`);
    }

    return {
      blob: mergedPdf.output('blob'),
      filename: buildExportFilename({
        prefix: 'dtr_batch',
        identifier: options.monthLabel,
        extension: 'pdf',
      }),
      format: 'merged-pdf',
      generatedCount,
      failures,
    };
  }

  const zip = new JSZip();
  const seenFilenames = new Map<string, number>();
  let generatedCount = 0;

  for (let index = 0; index < total; index += 1) {
    const docData = documents[index];
    options.onProgress?.({
      current: index + 1,
      total,
      message: `Generating DTR ${index + 1} of ${total} (${docData.employee.name})…`,
    });
    try {
      const pdfBlob = createEmployeeDtrPdf(docData).output('blob');
      const uniqueName = makeUniqueFilename(buildSingleDtrFilename(docData), seenFilenames);
      zip.file(uniqueName, new Uint8Array(await pdfBlob.arrayBuffer()));
      generatedCount += 1;
    } catch (error) {
      failures.push({
        riderName: docData.employee.name,
        message: error instanceof Error ? error.message : 'Failed to render DTR PDF.',
      });
    }
  }

  if (generatedCount === 0) {
    const details = failures.map((f) => `${f.riderName}: ${f.message}`).join('; ');
    throw new Error(`No DTRs could be generated.${details ? ` ${details}` : ''}`);
  }

  options.onProgress?.({
    current: total,
    total,
    message: 'Creating ZIP archive…',
  });

  const zipBlob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  return {
    blob: zipBlob,
    filename: buildExportFilename({
      prefix: 'dtr_batch',
      identifier: options.monthLabel,
      extension: 'zip',
    }),
    format: 'zip',
    generatedCount,
    failures,
  };
}

export async function downloadBulkDtrPackage(
  documents: DtrDocumentData[],
  options: BulkDtrPackageOptions,
): Promise<BulkDtrPackageResult> {
  const result = await createBulkDtrPackage(documents, options);
  downloadBlob(result.blob, result.filename);
  return result;
}
