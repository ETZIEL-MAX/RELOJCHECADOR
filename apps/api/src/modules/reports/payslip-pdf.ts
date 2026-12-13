import PDFDocument from 'pdfkit';
import type { FiscalLine, PeriodRangeQuery } from '@relochecador/shared';

const margin = 48;
const ink = '#182b2c';
const teal = '#0b6559';
const muted = '#496263';
const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export async function buildPayslipPdf(input: {
  companyName: string;
  range: PeriodRangeQuery;
  paymentDate: string;
  line: FiscalLine;
}): Promise<Buffer> {
  const { companyName, range, paymentDate, line } = input;
  const doc = new PDFDocument({
    size: 'LETTER', margin, bufferPages: true,
    info: { Title: 'Recibo de nómina', Author: companyName, Subject: 'Recibo sin valor fiscal' },
  });
  const chunks: Buffer[] = [];
  const file = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const width = doc.page.width - margin * 2;
  const bottom = doc.page.height - 67;
  const amountWidth = 112;
  const labelWidth = width - amountWidth - 29;
  let y = margin;
  function header(continuation = false) {
    doc.rect(margin, margin, 34, 4).fill(teal);
    doc.font('Helvetica-Bold').fontSize(24).fillColor(ink).text('Recibo de nómina', margin, 64, { width });
    doc.font('Helvetica').fontSize(11).fillColor(muted).text('Recibo sin valor fiscal', margin, 94, { width });
    doc.moveDown(.65);
    doc.font('Helvetica-Bold').fontSize(12).fillColor(ink).text(companyName, { width });
    doc.font('Helvetica').fontSize(10).text(`Empleado ${line.employeeNumber}  |  ${line.employeeName}`, { width });
    doc.text(`Periodo: ${range.start} a ${range.end}   |   Fecha de pago: ${paymentDate}`, { width });
    if (continuation) doc.fillColor(muted).text('Continuación', { width });
    y = doc.y + 17;
  }
  function keep(height: number) {
    if (y + height <= bottom) return false;
    doc.addPage();
    header(true);
    return true;
  }
  function sectionTitle(title: string) {
    doc.rect(margin, y, width, 25).fill('#e7f2ed');
    doc.font('Helvetica-Bold').fontSize(10).fillColor(teal).text(title, margin + 10, y + 8);
    doc.text('Importe (MXN)', margin + width - amountWidth - 10, y + 8, { width: amountWidth, align: 'right' });
    y += 28;
  }
  function section(title: string, items: { label: string; amount: number }[]) {
    keep(65);
    sectionTitle(title);
    if (!items.length) {
      doc.font('Helvetica').fontSize(10).fillColor(muted).text('Sin movimientos', margin + 10, y + 5);
      y += 25;
      return;
    }
    for (const item of items) {
      doc.font('Helvetica').fontSize(10);
      const height = Math.max(25, doc.heightOfString(item.label, { width: labelWidth }) + 13);
      if (keep(height)) sectionTitle(title);
      doc.font('Helvetica').fontSize(10).fillColor(ink).text(item.label, margin + 10, y + 6, { width: labelWidth });
      doc.text(currency.format(item.amount), margin + width - amountWidth - 10, y + 6, { width: amountWidth, align: 'right' });
      doc.moveTo(margin, y + height).lineTo(margin + width, y + height).strokeColor('#c6d7d3').lineWidth(.5).stroke();
      y += height;
    }
    y += 12;
  }

  header();
  section('Percepciones', line.perceptions);
  section('Deducciones', line.deductions);
  keep(88);
  doc.rect(margin, y, width, 82).fill('#173d37');
  doc.font('Helvetica').fontSize(10).fillColor('#eff8f5').text(`Percepciones: ${currency.format(line.gross)}    Deducciones: ${currency.format(line.totalDeductions)}`,
    margin + 13, y + 15, { width: width - 26 });
  doc.font('Helvetica-Bold').fontSize(21).fillColor('#ffffff').text(`Neto: ${currency.format(line.net)} MXN`,
    margin + 13, y + 42, { width: width - 26 });

  const pages = doc.bufferedPageRange();
  for (let page = pages.start; page < pages.start + pages.count; page++) {
    doc.switchToPage(page);
    doc.font('Helvetica').fontSize(9).fillColor(muted).text(`Recibo sin valor fiscal  |  ${page + 1} / ${pages.count}`,
      margin, doc.page.height - 63, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return file;
}
