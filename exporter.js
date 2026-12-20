import { formatChineseDate, formatCurrency, formatPlainAmount, formatPercent, formatDateTimeCN } from './core.js';

const PAGE = { width: 595.28, height: 841.89, margin: 42, bottom: 58 };
const PDF_COLORS = {
  ink: [0.11, 0.16, 0.14],
  muted: [0.39, 0.45, 0.42],
  green: [0.06, 0.39, 0.29],
  greenSoft: [0.91, 0.96, 0.93],
  cream: [0.98, 0.97, 0.94],
  line: [0.88, 0.90, 0.88],
  white: [1, 1, 1],
  amber: [0.79, 0.45, 0.04],
  amberSoft: [1, 0.96, 0.87],
  rowAlt: [0.973, 0.985, 0.978],
};

let cachedFontBytes = null;
let pdfRuntimePromise = null;
let xlsxRuntimePromise = null;

async function loadPdfRuntime() {
  if (!pdfRuntimePromise) pdfRuntimePromise = import('./pdf-runtime.js');
  try {
    const runtime = await pdfRuntimePromise;
    if (!runtime?.PDFLib?.PDFDocument || !runtime?.fontkit?.create) throw new Error('missing exports');
    return runtime;
  } catch (error) {
    pdfRuntimePromise = null;
    const wrapped = new Error('导出组件加载失败，请检查网络后重试');
    wrapped.code = 'EXPORT_COMPONENT_LOAD_FAILED';
    wrapped.cause = error;
    throw wrapped;
  }
}

async function loadXlsxRuntime() {
  if (!xlsxRuntimePromise) xlsxRuntimePromise = import('./xlsx.mjs');
  try {
    const moduleNamespace = await xlsxRuntimePromise;
    const runtime = moduleNamespace.default || moduleNamespace;
    if (!runtime?.utils?.aoa_to_sheet || typeof runtime.write !== 'function') throw new Error('missing exports');
    return runtime;
  } catch (error) {
    xlsxRuntimePromise = null;
    const wrapped = new Error('导出组件加载失败，请检查网络后重试');
    wrapped.code = 'EXPORT_COMPONENT_LOAD_FAILED';
    wrapped.cause = error;
    throw wrapped;
  }
}

function rgb(PDFLib, channels) {
  return PDFLib.rgb(channels[0], channels[1], channels[2]);
}

function hexToRgb(PDFLib, hex) {
  const clean = String(hex || '#667085').replace('#', '');
  const value = clean.length === 3 ? clean.split('').map((part) => part + part).join('') : clean;
  const number = Number.parseInt(value, 16);
  if (!Number.isFinite(number)) return rgb(PDFLib, PDF_COLORS.muted);
  return PDFLib.rgb(((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255);
}

async function getFontBytes() {
  if (!cachedFontBytes) {
    const response = await fetch(new URL('./NotoSansSC-Regular.ttf', import.meta.url));
    if (!response.ok) throw new Error('中文字体加载失败，请联网后重试');
    cachedFontBytes = await response.arrayBuffer();
  }
  return cachedFontBytes.slice(0);
}

function sanitizePdfText(text, rawFont, fallbackChar = '□') {
  let output = '';
  for (const char of String(text ?? '').replace(/\r\n?/g, '\n')) {
    if (char === '\n' || char === '\t') {
      output += char === '\t' ? ' ' : '\n';
      continue;
    }
    const codePoint = char.codePointAt(0);
    if (codePoint < 32 || (codePoint >= 0xD800 && codePoint <= 0xDFFF)) continue;
    output += rawFont.hasGlyphForCodePoint(codePoint) ? char : fallbackChar;
  }
  return output;
}

function wrapPdfText(PDFLib, text, font, size, maxWidth) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    if (!paragraph) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const char of paragraph) {
      const candidate = line + char;
      if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

function drawRightText(page, PDFLib, text, rightX, y, options) {
  const width = options.font.widthOfTextAtSize(text, options.size);
  page.drawText(text, { ...options, x: rightX - width, y });
}

function addPdfTitleBlock({ PDFLib, pdfDoc, report, font }) {
  const pages = [];
  let page = pdfDoc.addPage([PAGE.width, PAGE.height]);
  pages.push(page);
  const ink = rgb(PDFLib, PDF_COLORS.ink);
  const green = rgb(PDFLib, PDF_COLORS.green);
  const muted = rgb(PDFLib, PDF_COLORS.muted);

  page.drawRectangle({ x: 0, y: PAGE.height - 142, width: PAGE.width, height: 142, color: rgb(PDFLib, PDF_COLORS.cream) });
  page.drawRectangle({ x: PAGE.margin, y: PAGE.height - 78, width: 34, height: 34, color: green, borderColor: green });
  page.drawText('账', { x: PAGE.margin + 7.5, y: PAGE.height - 67, size: 17, font, color: rgb(PDFLib, PDF_COLORS.white) });
  page.drawText('日常账本', { x: PAGE.margin + 45, y: PAGE.height - 58, size: 11, font, color: green });
  page.drawText(report.title, { x: PAGE.margin, y: PAGE.height - 104, size: 25, font, color: ink });
  page.drawText(report.periodLabel, { x: PAGE.margin, y: PAGE.height - 125, size: 12, font, color: muted });
  drawRightText(page, PDFLib, `生成于 ${report.generatedAtLabel}`, PAGE.width - PAGE.margin, PAGE.height - 70, { font, size: 8.5, color: muted });

  const cardY = PAGE.height - 245;
  page.drawRectangle({ x: PAGE.margin, y: cardY, width: PAGE.width - PAGE.margin * 2, height: 82, color: rgb(PDFLib, PDF_COLORS.greenSoft), borderColor: rgb(PDFLib, PDF_COLORS.greenSoft) });
  page.drawText('周期总花费', { x: PAGE.margin + 18, y: cardY + 58, size: 9.5, font, color: muted });
  page.drawText(formatCurrency(report.totalCents), { x: PAGE.margin + 18, y: cardY + 24, size: 25, font, color: green });
  const countX = PAGE.width - PAGE.margin - 112;
  page.drawText('账目笔数', { x: countX, y: cardY + 58, size: 9.5, font, color: muted });
  page.drawText(`${report.count} 笔`, { x: countX, y: cardY + 27, size: 20, font, color: ink });

  return { pages, page, y: cardY - 30 };
}

function addPdfPage(pdfDoc, pages) {
  const page = pdfDoc.addPage([PAGE.width, PAGE.height]);
  pages.push(page);
  return page;
}

function drawSectionHeading(page, PDFLib, font, y, title, subtitle = '') {
  page.drawRectangle({ x: PAGE.margin, y: y - 1, width: 4, height: 16, color: rgb(PDFLib, PDF_COLORS.green) });
  page.drawText(title, { x: PAGE.margin + 12, y: y + 1, size: 13, font, color: rgb(PDFLib, PDF_COLORS.ink) });
  if (subtitle) drawRightText(page, PDFLib, subtitle, PAGE.width - PAGE.margin, y + 3, { font, size: 8.5, color: rgb(PDFLib, PDF_COLORS.muted) });
}

function drawTableHeader(page, PDFLib, font, y, columns, height, firstColumnX, totalWidth) {
  page.drawRectangle({ x: firstColumnX, y: y - height, width: totalWidth, height, color: rgb(PDFLib, PDF_COLORS.green) });
  let x = firstColumnX;
  for (const column of columns) {
    if (column.align === 'right') {
      drawRightText(page, PDFLib, column.label, x + column.width - 8, y - height + 7.5, { font, size: 8.5, color: rgb(PDFLib, PDF_COLORS.white) });
    } else {
      page.drawText(column.label, { x: x + 8, y: y - height + 7.5, size: 8.5, font, color: rgb(PDFLib, PDF_COLORS.white) });
    }
    x += column.width;
  }
}

function drawCategorySummary({ PDFLib, pdfDoc, pages, state, report, font }) {
  let { page, y } = state;
  drawSectionHeading(page, PDFLib, font, y, '用途汇总', `${report.categorySummary.length} 个用途`);
  y -= 26;
  const columns = [
    { key: 'categoryName', label: '用途', width: 180, align: 'left' },
    { key: 'count', label: '笔数', width: 70, align: 'right' },
    { key: 'amount', label: '金额', width: 110, align: 'right' },
    { key: 'percentage', label: '占比', width: PAGE.width - PAGE.margin * 2 - 360, align: 'right' },
  ];
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  drawTableHeader(page, PDFLib, font, y, columns, 25, PAGE.margin, totalWidth);
  y -= 25;

  report.categorySummary.forEach((item, rowIndex) => {
    if (y - 28 < PAGE.bottom) {
      page = addPdfPage(pdfDoc, pages);
      drawContinuationHeader(page, PDFLib, font, report, '用途汇总（续）');
      y = PAGE.height - 108;
      drawTableHeader(page, PDFLib, font, y, columns, 25, PAGE.margin, totalWidth);
      y -= 25;
    }
    page.drawRectangle({ x: PAGE.margin, y: y - 28, width: totalWidth, height: 28, color: rgb(PDFLib, rowIndex % 2 === 0 ? PDF_COLORS.white : PDF_COLORS.rowAlt) });
    page.drawLine({ start: { x: PAGE.margin, y: y - 28 }, end: { x: PAGE.margin + totalWidth, y: y - 28 }, thickness: 0.5, color: rgb(PDFLib, PDF_COLORS.line) });
    if (item.categoryColor) {
      page.drawCircle({ x: PAGE.margin + 13, y: y - 14, size: 3.2, color: hexToRgb(PDFLib, item.categoryColor) });
      page.drawText(item.categoryName, { x: PAGE.margin + 23, y: y - 18, size: 9, font, color: rgb(PDFLib, PDF_COLORS.ink) });
    } else {
      page.drawText(item.categoryName, { x: PAGE.margin + 8, y: y - 18, size: 9, font, color: rgb(PDFLib, PDF_COLORS.ink) });
    }
    drawRightText(page, PDFLib, `${item.count}`, PAGE.margin + columns[0].width + columns[1].width - 8, y - 18, { font, size: 9, color: rgb(PDFLib, PDF_COLORS.muted) });
    drawRightText(page, PDFLib, formatCurrency(item.amountCents), PAGE.margin + columns[0].width + columns[1].width + columns[2].width - 8, y - 18, { font, size: 9, color: rgb(PDFLib, PDF_COLORS.ink) });
    const share = report.totalCents > 0 ? (item.amountCents / report.totalCents) * 100 : 0;
    drawRightText(page, PDFLib, formatPercent(share), PAGE.margin + totalWidth - 8, y - 18, { font, size: 9, color: rgb(PDFLib, PDF_COLORS.muted) });
    y -= 28;
  });
  return { page, y: y - 25 };
}

function detailColumns(scope) {
  const width = PAGE.width - PAGE.margin * 2;
  return scope === 'month'
    ? [
        { key: 'date', label: '日期', width: 92 },
        { key: 'category', label: '用途', width: 82 },
        { key: 'amount', label: '金额', width: 82, align: 'right' },
        { key: 'note', label: '备注', width: width - 256 },
      ]
    : [
        { key: 'category', label: '用途', width: 112 },
        { key: 'amount', label: '金额', width: 92, align: 'right' },
        { key: 'note', label: '备注', width: width - 204 },
      ];
}

function drawContinuationHeader(page, PDFLib, font, report, title) {
  page.drawText(`日常账本 · ${report.title}`, { x: PAGE.margin, y: PAGE.height - 40, size: 8.5, font, color: rgb(PDFLib, PDF_COLORS.green) });
  drawRightText(page, PDFLib, report.periodLabel, PAGE.width - PAGE.margin, PAGE.height - 40, { font, size: 8.5, color: rgb(PDFLib, PDF_COLORS.muted) });
  page.drawLine({ start: { x: PAGE.margin, y: PAGE.height - 50 }, end: { x: PAGE.width - PAGE.margin, y: PAGE.height - 50 }, thickness: 0.5, color: rgb(PDFLib, PDF_COLORS.line) });
  page.drawText(title, { x: PAGE.margin, y: PAGE.height - 78, size: 14, font, color: rgb(PDFLib, PDF_COLORS.ink) });
}

function drawDetailRow({ PDFLib, page, font, row, columns, y, scope, isLastOfGroup, rowIndex = 0 }) {
  const size = 8.7;
  const lineHeight = 12.4;
  const paddingX = 8;
  const paddingY = 8;
  const wrapped = {};
  for (const column of columns) {
    let value = '';
    if (column.key === 'date') value = formatChineseDate(row.expenseDate, true);
    if (column.key === 'category') value = row.categoryName;
    if (column.key === 'amount') value = formatCurrency(row.amountCents);
    if (column.key === 'note') value = row.note || '—';
    wrapped[column.key] = wrapPdfText(PDFLib, value, font, size, column.width - paddingX * 2);
  }
  const maxLines = Math.max(...Object.values(wrapped).map((lines) => lines.length));
  const rowHeight = Math.max(29, maxLines * lineHeight + paddingY * 2);
  page.drawRectangle({ x: PAGE.margin, y: y - rowHeight, width: PAGE.width - PAGE.margin * 2, height: rowHeight, color: rgb(PDFLib, rowIndex % 2 === 0 ? PDF_COLORS.white : PDF_COLORS.rowAlt) });
  let x = PAGE.margin;
  for (const column of columns) {
    const lines = wrapped[column.key];
    lines.forEach((line, index) => {
      const lineY = y - paddingY - 8.5 - index * lineHeight;
      if (column.align === 'right') {
        drawRightText(page, PDFLib, line, x + column.width - paddingX, lineY, { font, size, color: rgb(PDFLib, PDF_COLORS.ink) });
      } else {
        page.drawText(line, { x: x + paddingX, y: lineY, size, font, color: rgb(PDFLib, PDF_COLORS.ink) });
      }
    });
    x += column.width;
  }
  page.drawLine({
    start: { x: PAGE.margin, y: y - rowHeight },
    end: { x: PAGE.width - PAGE.margin, y: y - rowHeight },
    thickness: isLastOfGroup ? 0.8 : 0.35,
    color: rgb(PDFLib, isLastOfGroup ? PDF_COLORS.line : PDF_COLORS.cream),
  });
  return rowHeight;
}

function measureDetailRow(font, row, columns, scope) {
  const size = 8.7;
  const lineHeight = 12.4;
  const paddingX = 8;
  const paddingY = 8;
  let maxLines = 1;
  for (const column of columns) {
    let value = '';
    if (column.key === 'date') value = formatChineseDate(row.expenseDate, true);
    if (column.key === 'category') value = row.categoryName;
    if (column.key === 'amount') value = formatCurrency(row.amountCents);
    if (column.key === 'note') value = row.note || '—';
    maxLines = Math.max(maxLines, wrapPdfText(null, value, font, size, column.width - paddingX * 2).length);
  }
  return Math.max(29, maxLines * lineHeight + paddingY * 2);
}

function drawDetails({ PDFLib, pdfDoc, pages, state, report, font }) {
  let { page, y } = state;
  if (y < 145) {
    page = addPdfPage(pdfDoc, pages);
    y = PAGE.height - 62;
  }
  drawSectionHeading(page, PDFLib, font, y, '账目明细', report.scope === 'month' ? '按日期分组' : `${report.count} 笔`);
  y -= 26;
  const columns = detailColumns(report.scope);
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const startFreshTable = (title) => {
    page = addPdfPage(pdfDoc, pages);
    drawContinuationHeader(page, PDFLib, font, report, title);
    y = PAGE.height - 108;
    drawTableHeader(page, PDFLib, font, y, columns, 25, PAGE.margin, totalWidth);
    y -= 25;
  };

  const drawGrandTotal = () => {
    const totalHeight = 38;
    if (y - totalHeight < PAGE.bottom + 3) startFreshTable('账目明细（续）');
    page.drawRectangle({ x: PAGE.margin, y: y - totalHeight, width: totalWidth, height: totalHeight, color: rgb(PDFLib, PDF_COLORS.greenSoft), borderColor: rgb(PDFLib, PDF_COLORS.greenSoft) });
    page.drawText('本期合计', { x: PAGE.margin + 11, y: y - 24, size: 10.5, font, color: rgb(PDFLib, PDF_COLORS.green) });
    drawRightText(page, PDFLib, `共 ${report.count} 笔 · ${formatCurrency(report.totalCents)}`, PAGE.margin + totalWidth - 11, y - 24, { font, size: 11, color: rgb(PDFLib, PDF_COLORS.green) });
    y -= totalHeight;
  };

  if (report.scope === 'day') {
    drawTableHeader(page, PDFLib, font, y, columns, 25, PAGE.margin, totalWidth);
    y -= 25;
    report.rows.forEach((row, index) => {
      const rowHeight = measureDetailRow(font, row, columns, report.scope);
      if (y - rowHeight < PAGE.bottom + 3) startFreshTable('账目明细（续）');
      y -= drawDetailRow({ PDFLib, page, font, row, columns, y, scope: report.scope, isLastOfGroup: index === report.rows.length - 1, rowIndex: index });
    });
    drawGrandTotal();
    return { page, y };
  }

  const groups = new Map();
  for (const row of report.rows) {
    const list = groups.get(row.expenseDate) || [];
    list.push(row);
    groups.set(row.expenseDate, list);
  }
  const orderedDates = [...groups.keys()].sort((a, b) => b.localeCompare(a));

  for (let groupIndex = 0; groupIndex < orderedDates.length; groupIndex += 1) {
    const date = orderedDates[groupIndex];
    const rows = groups.get(date);
    const groupTotal = rows.reduce((sum, row) => sum + row.amountCents, 0);
    if (y - (32 + 25 + 29) < PAGE.bottom + 3) {
      page = addPdfPage(pdfDoc, pages);
      drawContinuationHeader(page, PDFLib, font, report, '账目明细（续）');
      y = PAGE.height - 108;
    }
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][new Date(`${date}T12:00:00`).getDay()];
    page.drawRectangle({ x: PAGE.margin, y: y - 30, width: totalWidth, height: 30, color: rgb(PDFLib, PDF_COLORS.amberSoft) });
    page.drawText(`${formatChineseDate(date, true)} · 周${weekday}`, { x: PAGE.margin + 9, y: y - 19, size: 9, font, color: rgb(PDFLib, PDF_COLORS.ink) });
    drawRightText(page, PDFLib, `${rows.length} 笔 · 小计 ${formatCurrency(groupTotal)}`, PAGE.margin + totalWidth - 9, y - 19, { font, size: 9, color: rgb(PDFLib, PDF_COLORS.amber) });
    y -= 30;
    drawTableHeader(page, PDFLib, font, y, columns, 25, PAGE.margin, totalWidth);
    y -= 25;
    rows.forEach((row, index) => {
      const rowHeight = measureDetailRow(font, row, columns, report.scope);
      if (y - rowHeight < PAGE.bottom + 3) {
        startFreshTable(`${formatChineseDate(date, true)} · 账目明细（续）`);
      }
      y -= drawDetailRow({ PDFLib, page, font, row, columns, y, scope: report.scope, isLastOfGroup: index === rows.length - 1, rowIndex: index });
    });
    y -= 17;
  }
  drawGrandTotal();
  return { page, y };
}

function drawFooters(pdfDoc, pages, PDFLib, font) {
  pages.forEach((page, index) => {
    page.drawLine({
      start: { x: PAGE.margin, y: 39 },
      end: { x: PAGE.width - PAGE.margin, y: 39 },
      thickness: 0.5,
      color: rgb(PDFLib, PDF_COLORS.line),
    });
    page.drawText('本报告由设备本地生成，请妥善保管', { x: PAGE.margin, y: 25, size: 7.5, font, color: rgb(PDFLib, PDF_COLORS.muted) });
    drawRightText(page, PDFLib, `第 ${index + 1} / ${pages.length} 页`, PAGE.width - PAGE.margin, 25, { font, size: 7.5, color: rgb(PDFLib, PDF_COLORS.muted) });
  });
}

async function generatePdf(report) {
  const { PDFLib, fontkit: fontkitLib } = await loadPdfRuntime();
  const fontBytes = await getFontBytes();
  const rawFont = fontkitLib.create(new Uint8Array(fontBytes.slice(0)));
  const pdfDoc = await PDFLib.PDFDocument.create();
  pdfDoc.registerFontkit(fontkitLib);
  pdfDoc.setTitle(`${report.title} · ${report.periodLabel}`);
  pdfDoc.setSubject('日常账本导出报告');
  pdfDoc.setCreator('日常账本 PWA');
  pdfDoc.setProducer('PDF-lib');
  const regularFont = await pdfDoc.embedFont(new Uint8Array(fontBytes), { subset: false });

  const base = addPdfTitleBlock({ PDFLib, pdfDoc, report, font: regularFont });
  const pages = base.pages;

  // Sanitize before measuring or drawing so missing emoji never break subsetting.
  const safeReport = {
    ...report,
    categorySummary: report.categorySummary.map((row) => ({ ...row, categoryName: sanitizePdfText(row.categoryName, rawFont) })),
    rows: report.rows.map((row) => ({
      ...row,
      categoryName: sanitizePdfText(row.categoryName, rawFont),
      note: sanitizePdfText(row.note || '', rawFont),
    })),
  };

  let state = { page: base.page, y: base.y };
  state = drawCategorySummary({ PDFLib, pdfDoc, pages, state, report: safeReport, font: regularFont });
  state = drawDetails({ PDFLib, pdfDoc, pages, state, report: safeReport, font: regularFont });
  drawFooters(pdfDoc, pages, PDFLib, regularFont);
  const bytes = await pdfDoc.save({ useObjectStreams: false });
  if (bytes.byteLength < 500) throw new Error('PDF 生成结果异常，请重试');
  const structure = new TextDecoder('latin1').decode(bytes);
  if (!structure.startsWith('%PDF-1.7') || !structure.includes('/FontFile2') || !structure.includes('/ToUnicode')) {
    throw new Error('PDF 字体结构不完整，请重试');
  }
  const verified = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  if (verified.getPageCount() < 1) throw new Error('PDF 页数异常，请重试');
  return new Blob([bytes], { type: 'application/pdf' });
}

const XLSX_COLORS = {
  green: 'FF0F7654',
  greenDeep: 'FF09583F',
  white: 'FFFFFFFF',
  ink: 'FF18352B',
  muted: 'FF718078',
  line: 'FFD9E2DD',
  pale: 'FFF0F7F3',
  light: 'FFF9FCFA',
};
const CURRENCY_FORMAT = '¥#,##0.00';
const DATE_FORMAT = 'yyyy-mm-dd';
const PERCENT_FORMAT = '0.0%';

function excelDateSerial(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000) + 25_569;
}

function thinBorder() {
  const side = () => ({ style: 'thin', color: { rgb: XLSX_COLORS.line } });
  return { top: side(), bottom: side(), left: side(), right: side() };
}

function headerStyle() {
  return {
    font: { name: 'Microsoft YaHei', sz: 11, bold: true, color: { rgb: XLSX_COLORS.white } },
    fill: { patternType: 'solid', fgColor: { rgb: XLSX_COLORS.green } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: thinBorder(),
  };
}

function bodyStyle(rowIndex, overrides = {}) {
  const style = {
    font: { name: 'Microsoft YaHei', sz: 10.5, color: { rgb: XLSX_COLORS.ink } },
    fill: { patternType: 'solid', fgColor: { rgb: rowIndex % 2 === 0 ? XLSX_COLORS.light : XLSX_COLORS.white } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder(),
  };
  if (overrides.alignment) style.alignment = { ...style.alignment, ...overrides.alignment };
  if (overrides.font) style.font = { ...style.font, ...overrides.font };
  if (overrides.fill) style.fill = overrides.fill;
  if (overrides.numFmt) style.numFmt = overrides.numFmt;
  return style;
}

function setCellStyle(sheet, address, style = null, numberFormat = '') {
  const cell = sheet[address];
  if (!cell) return;
  if (style) cell.s = style;
  if (numberFormat) {
    cell.z = numberFormat;
    if (cell.s) cell.s.numFmt = numberFormat;
  }
}

function estimateRowHeight(note) {
  const paragraphs = String(note || '').split('\n');
  let lines = 0;
  for (const paragraph of paragraphs) {
    let units = 0;
    for (const char of paragraph) units += char.codePointAt(0) > 255 ? 2 : 1;
    lines += Math.max(1, Math.ceil(units / 50));
  }
  return Math.min(409, Math.max(27, lines * 17 + 9));
}

function styleDetailSheet(sheet, rows) {
  setCellStyle(sheet, 'A1', headerStyle());
  setCellStyle(sheet, 'B1', headerStyle());
  setCellStyle(sheet, 'C1', headerStyle());
  setCellStyle(sheet, 'D1', headerStyle());
  rows.forEach((row, index) => {
    const sheetRow = index + 2;
    setCellStyle(sheet, `A${sheetRow}`, bodyStyle(sheetRow, { alignment: { horizontal: 'center' } }), DATE_FORMAT);
    setCellStyle(sheet, `B${sheetRow}`, bodyStyle(sheetRow, { alignment: { horizontal: 'left' } }));
    setCellStyle(sheet, `C${sheetRow}`, bodyStyle(sheetRow, { alignment: { horizontal: 'right' } }), CURRENCY_FORMAT);
    setCellStyle(sheet, `D${sheetRow}`, bodyStyle(sheetRow, { alignment: { horizontal: 'left', wrapText: true } }));
  });
  sheet['!rows'] = [{ hpt: 28 }, ...rows.map((row) => ({ hpt: estimateRowHeight(row.note) }))];
  sheet['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 48 }];
  sheet['!autofilter'] = { ref: `A1:D${rows.length + 1}` };
}

function styleSummarySheet(sheet, categoryCount) {
  for (const address of ['A1']) setCellStyle(sheet, address, {
    font: { name: 'Microsoft YaHei', sz: 18, bold: true, color: { rgb: XLSX_COLORS.white } },
    fill: { patternType: 'solid', fgColor: { rgb: XLSX_COLORS.greenDeep } },
    alignment: { horizontal: 'left', vertical: 'center' },
  });
  const labelStyle = (row) => ({
    font: { name: 'Microsoft YaHei', sz: 10.5, bold: true, color: { rgb: XLSX_COLORS.muted } },
    fill: { patternType: 'solid', fgColor: { rgb: row % 2 === 0 ? XLSX_COLORS.pale : XLSX_COLORS.white } },
    alignment: { vertical: 'center' },
    border: thinBorder(),
  });
  const valueStyle = (row, overrides = {}) => ({
    font: { name: 'Microsoft YaHei', sz: 11, bold: true, color: { rgb: XLSX_COLORS.ink }, ...(overrides.font || {}) },
    fill: { patternType: 'solid', fgColor: { rgb: row % 2 === 0 ? XLSX_COLORS.pale : XLSX_COLORS.white } },
    alignment: { horizontal: 'left', vertical: 'center', ...(overrides.alignment || {}) },
    border: thinBorder(),
  });
  for (let row = 2; row <= 5; row += 1) {
    setCellStyle(sheet, `A${row}`, labelStyle(row));
    setCellStyle(sheet, `B${row}`, valueStyle(row), row === 3 ? CURRENCY_FORMAT : '');
  }
  setCellStyle(sheet, 'B3', valueStyle(3, { font: { color: { rgb: XLSX_COLORS.greenDeep }, sz: 15 } }), CURRENCY_FORMAT);
  for (const address of ['A7', 'B7', 'C7', 'D7']) setCellStyle(sheet, address, headerStyle());
  for (let index = 0; index < categoryCount; index += 1) {
    const row = index + 8;
    setCellStyle(sheet, `A${row}`, bodyStyle(row, { alignment: { horizontal: 'left' } }));
    setCellStyle(sheet, `B${row}`, bodyStyle(row, { alignment: { horizontal: 'right' } }));
    setCellStyle(sheet, `C${row}`, bodyStyle(row, { alignment: { horizontal: 'right' } }), CURRENCY_FORMAT);
    setCellStyle(sheet, `D${row}`, bodyStyle(row, { alignment: { horizontal: 'right' } }), PERCENT_FORMAT);
  }
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 3 } },
    { s: { r: 2, c: 1 }, e: { r: 2, c: 3 } },
    { s: { r: 3, c: 1 }, e: { r: 3, c: 3 } },
    { s: { r: 4, c: 1 }, e: { r: 4, c: 3 } },
  ];
  sheet['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 14 }];
  sheet['!rows'] = [{ hpt: 34 }, { hpt: 25 }, { hpt: 27 }, { hpt: 25 }, { hpt: 25 }, { hpt: 10 }, { hpt: 27 }];
}

function styleDailySheet(sheet, dailyCount) {
  for (const address of ['A1', 'B1', 'C1']) setCellStyle(sheet, address, headerStyle());
  for (let index = 0; index < dailyCount; index += 1) {
    const row = index + 2;
    setCellStyle(sheet, `A${row}`, bodyStyle(row, { alignment: { horizontal: 'center' } }), DATE_FORMAT);
    setCellStyle(sheet, `B${row}`, bodyStyle(row, { alignment: { horizontal: 'right' } }));
    setCellStyle(sheet, `C${row}`, bodyStyle(row, { alignment: { horizontal: 'right' } }), CURRENCY_FORMAT);
  }
  const totalRow = dailyCount + 2;
  const totalStyle = (align) => ({
    font: { name: 'Microsoft YaHei', sz: 11, bold: true, color: { rgb: XLSX_COLORS.greenDeep } },
    fill: { patternType: 'solid', fgColor: { rgb: XLSX_COLORS.pale } },
    alignment: { horizontal: align, vertical: 'center' },
    border: thinBorder(),
  });
  setCellStyle(sheet, `A${totalRow}`, totalStyle('left'));
  setCellStyle(sheet, `B${totalRow}`, totalStyle('right'));
  setCellStyle(sheet, `C${totalRow}`, totalStyle('right'), CURRENCY_FORMAT);
  sheet['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 18 }];
  sheet['!rows'] = [{ hpt: 28 }, ...Array.from({ length: dailyCount }, () => ({ hpt: 25 })), { hpt: 27 }];
  if (dailyCount > 0) sheet['!autofilter'] = { ref: `A1:C${dailyCount + 1}` };
}

function generateXlsx(report, XLSX) {
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: `${report.title} · ${report.periodLabel}`,
    Subject: '日常账本导出报告',
    Author: '日常账本 PWA',
    CreatedDate: new Date(report.generatedAt),
  };

  const sortedRows = report.rows
    .slice()
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const detailRows = [
    ['日期', '用途名称', '金额（元）', '备注'],
    ...sortedRows.map((row) => [excelDateSerial(row.expenseDate), row.categoryName, row.amountCents / 100, row.note || '']),
  ];
  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  styleDetailSheet(detailSheet, sortedRows);
  XLSX.utils.book_append_sheet(workbook, detailSheet, '账目明细');

  const summaryRows = [
    [report.title],
    ['统计周期', report.periodLabel],
    ['总花费（元）', report.totalCents / 100],
    ['账目笔数', report.count],
    ['生成时间', formatDateTimeCN(report.generatedAt)],
    [],
    ['用途名称', '笔数', '金额（元）', '占比'],
    ...report.categorySummary.map((item) => [
      item.categoryName,
      item.count,
      item.amountCents / 100,
      report.totalCents > 0 ? item.amountCents / report.totalCents : 0,
    ]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  styleSummarySheet(summarySheet, report.categorySummary.length);
  XLSX.utils.book_append_sheet(workbook, summarySheet, '汇总');

  if (report.scope === 'month') {
    const dailyRows = [
      ['日期', '笔数', '金额（元）'],
      ...report.dailySummary.map((item) => [excelDateSerial(item.date), item.count, item.amountCents / 100]),
      ['本月合计', report.count, report.totalCents / 100],
    ];
    const dailySheet = XLSX.utils.aoa_to_sheet(dailyRows);
    styleDailySheet(dailySheet, report.dailySummary.length);
    XLSX.utils.book_append_sheet(workbook, dailySheet, '每日汇总');
  }

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', compression: true });
  return new Blob([output], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
export async function generateReportFile(report, format) {
  if (!report || !report.count) throw new Error('该周期没有可导出的账目');
  if (!['pdf', 'xlsx'].includes(format)) throw new Error('不支持的导出格式');
  if (format === 'pdf') {
    const blob = await generatePdf(report);
    return { blob, format, mime: 'application/pdf', filename: `${report.filenameBase}.pdf` };
  }
  const XLSX = await loadXlsxRuntime();
  const blob = generateXlsx(report, XLSX);
  return {
    blob,
    format,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${report.filenameBase}.xlsx`,
  };
}

export function toShareFile(exported) {
  return new File([exported.blob], exported.filename, { type: exported.mime, lastModified: Date.now() });
}

export function formatReportRowAmount(row) {
  return formatCurrency(row.amountCents);
}

export function formatReportPlainAmount(row) {
  return formatPlainAmount(row.amountCents);
}