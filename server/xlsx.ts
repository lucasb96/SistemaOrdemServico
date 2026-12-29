/** Gera uma planilha .xlsx simples: um cabeçalho por aba, textos, números, valores em reais e datas. */
import { crc32, deflateRawSync } from 'node:zlib';

/** `money` recebe centavos e `date`, um dia AAAA-MM-DD. */
export type Cell = string | number | null | { money: number } | { date: string };
export interface Sheet { name: string; header: string[]; widths: number[]; rows: Cell[][] }

const STYLE = { header: 1, money: 2, date: 3 };
const escape = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const columnName = (index: number): string => (index < 26 ? '' : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
/** O Excel conta os dias a partir de 30/12/1899. */
const serial = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);

function cellXml(value: Cell, ref: string, style = 0) {
  if (value === null || value === '') return '';
  // Texto sempre vai como texto, então um nome que comece com "=" não vira fórmula.
  if (typeof value === 'string') return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
  return 'money' in value ? `<c r="${ref}" s="${STYLE.money}"><v>${value.money / 100}</v></c>` : `<c r="${ref}" s="${STYLE.date}"><v>${serial(value.date)}</v></c>`;
}
function sheetXml({ header, widths, rows }: Sheet) {
  const row = (cells: Cell[], n: number, style?: number) => `<row r="${n}">${cells.map((c, i) => cellXml(c, `${columnName(i)}${n}`, style)).join('')}</row>`;
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${row(header, 1, STYLE.header)}${rows.map((r, i) => row(r, i + 2)).join('')}</sheetData></worksheet>`;
}

const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;[Red]\\-&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>';

export function workbook(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const each = (f: (n: number, sheet: Sheet) => string) => sheets.map((s, i) => f(i + 1, s)).join('');
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const xml: [string, string][] = [
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${type}.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${relations}"><sheets>${each((n, s) => `<sheet name="${escape(s.name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${packageRelations}">${each((n) => `<Relationship Id="rId${n}" Type="${relations}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${relations}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(xml.map(([path, content]) => [path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`]));
}

/** Um .xlsx é um zip de arquivos XML. Também serve para juntar outros arquivos. */
export function zip(files: [string, string | Uint8Array][]): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const [path, data] of files) {
    const name = Buffer.from(path);
    const content = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const packed = deflateRawSync(content);
    // Versão 2.0, nomes em UTF-8, compressão deflate, 01/01/1980.
    const info = Buffer.alloc(26);
    [20, 0x0800, 8, 0, 0x21].forEach((v, i) => info.writeUInt16LE(v, i * 2));
    [crc32(content), packed.length, content.length].forEach((v, i) => info.writeUInt32LE(v, 10 + i * 4));
    info.writeUInt16LE(name.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04'), info, name, packed);
    index.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), info, place, name);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}
