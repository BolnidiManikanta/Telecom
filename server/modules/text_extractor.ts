import path from 'path';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { parse as parseCsv } from 'csv-parse/sync';
import { extractText } from 'unpdf';
import { APP_CONFIG } from '../config.ts';
import { performGeminiOcr } from './gemini_client.ts';
import type { ExtractedChunk, ParsedDocument } from '../types.ts';

function splitLongBlock(text: string, baseLocation: string): ExtractedChunk[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (cleaned.length <= APP_CONFIG.chunkSizeChars) {
    return [{ location: baseLocation, text: cleaned }];
  }

  const chunks: ExtractedChunk[] = [];
  let start = 0;
  let part = 1;
  while (start < cleaned.length) {
    const end = Math.min(cleaned.length, start + APP_CONFIG.chunkSizeChars);
    const slice = cleaned.slice(start, end).trim();
    if (slice) {
      chunks.push({
        location: `${baseLocation} (Part ${part})`,
        text: slice,
      });
    }
    if (end >= cleaned.length) break;
    start = Math.max(start + 1, end - APP_CONFIG.chunkOverlapChars);
    part += 1;
  }
  return chunks;
}

export function detectFileType(filename: string, mimetype?: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext && APP_CONFIG.allowedExtensions.has(ext)) {
    return ext;
  }
  if (mimetype) {
    if (mimetype.includes('pdf')) return '.pdf';
    if (mimetype.includes('spreadsheetml')) return '.xlsx';
    if (mimetype.includes('ms-excel')) return '.xls';
    if (mimetype.includes('csv')) return '.csv';
    if (mimetype.includes('wordprocessingml')) return '.docx';
    if (mimetype.includes('png')) return '.png';
    if (mimetype.includes('jpeg') || mimetype.includes('jpg')) return '.jpg';
    if (mimetype.startsWith('text/')) return '.txt';
  }
  return ext || '.txt';
}

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw).replace(/[^\w.\-\s()]/g, '_').trim();
  return base.slice(0, 140) || 'uploaded_document.txt';
}

export async function extractDocumentContent(params: {
  filename: string;
  buffer: Buffer;
  mimetype?: string;
  model?: string;
}): Promise<ParsedDocument> {
  const filename = sanitizeFilename(params.filename);
  const fileType = detectFileType(filename, params.mimetype);
  const fileSize = params.buffer.length;
  const warnings: string[] = [];

  if (fileSize === 0) {
    throw new Error(`File "${filename}" is empty (0 bytes).`);
  }
  if (!APP_CONFIG.allowedExtensions.has(fileType)) {
    throw new Error(`Unsupported file format "${fileType}". Supported: PDF, XLSX, XLS, CSV, DOCX, TXT, LOG, CFG, MD, JSON, XML, PNG, JPG.`);
  }

  // 1. Scanned Image OCR (PNG/JPG)
  if (fileType === '.png' || fileType === '.jpg' || fileType === '.jpeg') {
    const mimeType = fileType === '.png' ? 'image/png' : 'image/jpeg';
    const ocrText = await performGeminiOcr({
      buffer: params.buffer,
      mimeType,
      filename,
      model: params.model,
    });
    if (!ocrText) {
      throw new Error(`OCR extracted no readable text from image "${filename}".`);
    }
    const chunks = splitLongBlock(ocrText, 'Image OCR');
    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: 1,
      ocrUsed: true,
      chunks,
      rawCharCount: ocrText.length,
      warnings,
    };
  }

  // 2. PDF Extraction with automatic Gemini OCR fallback for scanned PDFs
  if (fileType === '.pdf') {
    let pageTexts: string[] = [];
    let totalPages = 1;
    let ocrUsed = false;

    try {
      const result = await extractText(new Uint8Array(params.buffer), { mergePages: false });
      totalPages = result.totalPages || 1;
      pageTexts = Array.isArray(result.text) ? result.text : [String(result.text || '')];
    } catch (pdfErr) {
      warnings.push(`Native PDF parser encountered an issue (${pdfErr instanceof Error ? pdfErr.message : 'corrupted stream'}); attempting OCR fallback.`);
    }

    const combinedLen = pageTexts.reduce((acc, p) => acc + p.trim().length, 0);

    // If PDF appears scanned (< 40 chars extracted), invoke multimodal OCR
    if (combinedLen < 40) {
      if (fileSize > 15 * 1024 * 1024) {
        throw new Error(`Scanned PDF "${filename}" exceeds the 15 MB OCR limit.`);
      }
      const ocrText = await performGeminiOcr({
        buffer: params.buffer,
        mimeType: 'application/pdf',
        filename,
        model: params.model,
      });
      if (!ocrText) {
        throw new Error(`Could not extract text or OCR content from PDF "${filename}". The file may be corrupted or encrypted.`);
      }
      ocrUsed = true;
      warnings.push('Scanned PDF detected (sparse text layer); processed via Gemini Multimodal OCR.');
      const chunks = splitLongBlock(ocrText, 'PDF OCR');
      return {
        filename,
        fileType,
        fileSize,
        pageOrSheetCount: totalPages,
        ocrUsed,
        chunks,
        rawCharCount: ocrText.length,
        warnings,
      };
    }

    const chunks: ExtractedChunk[] = [];
    let bufferText = '';
    let startPage = 1;

    for (let i = 0; i < pageTexts.length; i++) {
      const pageNum = i + 1;
      const pageContent = pageTexts[i].trim();
      if (!pageContent) continue;

      const labeled = `[Page ${pageNum}]\n${pageContent}\n`;
      if (bufferText.length + labeled.length > APP_CONFIG.chunkSizeChars && bufferText.length > 0) {
        const loc = startPage === pageNum - 1 ? `Page ${startPage}` : `Pages ${startPage}-${pageNum - 1}`;
        chunks.push(...splitLongBlock(bufferText, loc));
        bufferText = labeled;
        startPage = pageNum;
      } else {
        if (!bufferText) startPage = pageNum;
        bufferText += labeled;
      }
    }
    if (bufferText.trim()) {
      const lastPage = pageTexts.length;
      const loc = startPage === lastPage ? `Page ${startPage}` : `Pages ${startPage}-${lastPage}`;
      chunks.push(...splitLongBlock(bufferText, loc));
    }

    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: totalPages,
      ocrUsed,
      chunks,
      rawCharCount: combinedLen,
      warnings,
    };
  }

  // 3. Excel (.xlsx) extraction via ExcelJS preserving Sheet + Row coordinates
  if (fileType === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(params.buffer as unknown as ArrayBuffer);
    } catch {
      throw new Error(`Unable to parse Excel workbook "${filename}". The file appears corrupted or password-protected.`);
    }

    const chunks: ExtractedChunk[] = [];
    let totalChars = 0;
    let sheetCount = 0;

    workbook.eachSheet((worksheet) => {
      sheetCount += 1;
      const sheetName = worksheet.name || `Sheet${sheetCount}`;
      const rows: Array<{ rowNumber: number; text: string }> = [];
      let headers: string[] = [];

      worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        const values = Array.isArray(row.values)
          ? row.values.slice(1).map((cell) => {
              if (cell == null) return '';
              if (typeof cell === 'object') {
                if ('text' in cell && typeof (cell as { text?: unknown }).text === 'string') {
                  return (cell as { text: string }).text;
                }
                if ('result' in cell) {
                  return String((cell as { result?: unknown }).result ?? '');
                }
                return JSON.stringify(cell);
              }
              return String(cell);
            })
          : [];

        const cleaned = values.map((v) => v.replace(/\s+/g, ' ').trim());
        if (cleaned.every((c) => !c)) return;

        if (headers.length === 0) {
          headers = cleaned;
          rows.push({ rowNumber, text: `Headers: ${cleaned.join(' | ')}` });
        } else {
          const pairs = cleaned
            .map((val, idx) => (val ? `${headers[idx] || `Col${idx + 1}`}: ${val}` : ''))
            .filter(Boolean);
          rows.push({ rowNumber, text: `Row ${rowNumber}: ${pairs.join(' | ')}` });
        }
      });

      if (rows.length === 0) return;

      let acc = `[Sheet: ${sheetName}]\n`;
      let firstRow = rows[0].rowNumber;
      let lastRow = rows[0].rowNumber;

      for (const r of rows) {
        const line = `${r.text}\n`;
        totalChars += line.length;
        if (acc.length + line.length > APP_CONFIG.chunkSizeChars && acc.length > 50) {
          chunks.push({
            location: `Sheet: ${sheetName}, Rows ${firstRow}-${lastRow}`,
            text: acc.trim(),
          });
          acc = `[Sheet: ${sheetName}]\n${rows[0].text}\n${line}`;
          firstRow = r.rowNumber;
          lastRow = r.rowNumber;
        } else {
          acc += line;
          lastRow = r.rowNumber;
        }
      }
      if (acc.trim()) {
        chunks.push({
          location: `Sheet: ${sheetName}, Rows ${firstRow}-${lastRow}`,
          text: acc.trim(),
        });
      }
    });

    if (chunks.length === 0) {
      throw new Error(`Excel workbook "${filename}" contains no readable rows.`);
    }

    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: Math.max(1, sheetCount),
      ocrUsed: false,
      chunks,
      rawCharCount: totalChars,
      warnings,
    };
  }

  // 4. Legacy .xls binary fallback (extract printable ASCII/UTF-16LE strings cleanly)
  if (fileType === '.xls') {
    const rawLatin = params.buffer.toString('latin1');
    const printableRuns = rawLatin.match(/[A-Za-z0-9][A-Za-z0-9\s\-_./,:()]{3,}/g) || [];
    const filtered = printableRuns
      .map((s) => s.trim())
      .filter((s) => s.length >= 4 && !/^(Root Entry|Workbook|SummaryInformation|Microsoft Excel)$/i.test(s));
    const text = filtered.join('\n');
    if (text.length < 20) {
      throw new Error(`Legacy binary .xls file "${filename}" could not be decoded. Please save as .xlsx or .csv and re-upload.`);
    }
    warnings.push('Legacy .xls format decoded via binary string extraction; .xlsx is recommended for exact row tracking.');
    const chunks = splitLongBlock(text, 'Legacy XLS Content');
    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: 1,
      ocrUsed: false,
      chunks,
      rawCharCount: text.length,
      warnings,
    };
  }

  // 5. CSV extraction preserving exact Row numbers and column headers
  if (fileType === '.csv') {
    const rawText = params.buffer.toString('utf-8').replace(/^\uFEFF/, '');
    let records: string[][];
    try {
      records = parseCsv(rawText, {
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
      }) as string[][];
    } catch (csvErr) {
      throw new Error(
        `CSV file "${filename}" failed to parse: ${csvErr instanceof Error ? csvErr.message : 'malformed delimiter'}`
      );
    }

    if (records.length === 0) {
      throw new Error(`CSV file "${filename}" contains no rows.`);
    }

    const headers = records[0];
    const chunks: ExtractedChunk[] = [];
    let acc = `CSV Headers: ${headers.join(' | ')}\n`;
    let startRow = 2;
    let lastRow = 2;

    for (let i = 1; i < records.length; i++) {
      const rowNum = i + 1;
      const row = records[i];
      const formatted = row
        .map((val, idx) => (val ? `${headers[idx] || `Col${idx + 1}`}: ${val}` : ''))
        .filter(Boolean)
        .join(' | ');
      if (!formatted) continue;

      const line = `Row ${rowNum}: ${formatted}\n`;
      if (acc.length + line.length > APP_CONFIG.chunkSizeChars && acc.length > 60) {
        chunks.push({
          location: `CSV Rows ${startRow}-${lastRow}`,
          text: acc.trim(),
        });
        acc = `CSV Headers: ${headers.join(' | ')}\n${line}`;
        startRow = rowNum;
        lastRow = rowNum;
      } else {
        acc += line;
        lastRow = rowNum;
      }
    }

    if (acc.trim()) {
      chunks.push({
        location: records.length === 1 ? 'CSV Row 1' : `CSV Rows ${startRow}-${lastRow}`,
        text: acc.trim(),
      });
    }

    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: 1,
      ocrUsed: false,
      chunks,
      rawCharCount: rawText.length,
      warnings,
    };
  }

  // 6. Word (.docx) extraction via Mammoth
  if (fileType === '.docx') {
    let rawText = '';
    try {
      const result = await mammoth.extractRawText({ buffer: params.buffer });
      rawText = result.value.trim();
      if (result.messages?.length) {
        warnings.push(...result.messages.slice(0, 3).map((m) => m.message));
      }
    } catch {
      throw new Error(`Unable to read Word document "${filename}". File may be corrupted or an unsupported legacy .doc format.`);
    }

    if (!rawText) {
      throw new Error(`Word document "${filename}" contains no extractable text.`);
    }

    const chunks = splitLongBlock(rawText, 'DOCX Section');
    return {
      filename,
      fileType,
      fileSize,
      pageOrSheetCount: Math.max(1, Math.ceil(rawText.length / 3200)),
      ocrUsed: false,
      chunks,
      rawCharCount: rawText.length,
      warnings,
    };
  }

  // 7. Plain Text / Config Dumps / Logs / Markdown / JSON / XML with exact line numbers
  const rawText = params.buffer.toString('utf-8').replace(/^\uFEFF/, '');
  const lines = rawText.split(/\r?\n/);
  const chunks: ExtractedChunk[] = [];
  let acc = '';
  let startLine = 1;
  let lastLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = `L${lineNo}: ${lines[i]}\n`;
    if (acc.length + line.length > APP_CONFIG.chunkSizeChars && acc.length > 0) {
      chunks.push({
        location: `Lines ${startLine}-${lastLine}`,
        text: acc.trim(),
      });
      acc = line;
      startLine = lineNo;
      lastLine = lineNo;
    } else {
      if (!acc) startLine = lineNo;
      acc += line;
      lastLine = lineNo;
    }
  }
  if (acc.trim()) {
    chunks.push({
      location: `Lines ${startLine}-${lastLine}`,
      text: acc.trim(),
    });
  }

  if (chunks.length === 0) {
    throw new Error(`Document "${filename}" contains no readable text content.`);
  }

  return {
    filename,
    fileType,
    fileSize,
    pageOrSheetCount: Math.max(1, Math.ceil(lines.length / 60)),
    ocrUsed: false,
    chunks,
    rawCharCount: rawText.length,
    warnings,
  };
}
