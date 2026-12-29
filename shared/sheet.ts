/** Lê a primeira aba de um .xlsx ou um .csv como linhas de texto. Funciona no navegador e no Node, sem biblioteca. */
const MAX_COLUMNS = 60;

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (xml: string) => xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex: string, dec: string, name: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : entities[name] ?? whole));
/** Junta os trechos de texto, sem a leitura fonética que o Excel guarda ao lado. */
const textOf = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(([, t]) => decode(t ?? '')).join('');

async function unzip(bytes: Uint8Array<ArrayBuffer>): Promise<(path: string) => Promise<string | null>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('O arquivo está incompleto ou não é uma planilha .xlsx.');
  const files = new Map<string, { method: number; size: number; full: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && view.getUint32(at, true) === 0x02014b50; n--) {
    const name = view.getUint16(at + 28, true);
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), full: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true) });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (path) => {
    const file = files.get(path);
    if (!file) return null;
    if (file.full > 100_000_000) throw new Error('A planilha é grande demais. Divida em arquivos menores.');
    const start = file.offset + 30 + view.getUint16(file.offset + 26, true) + view.getUint16(file.offset + 28, true);
    const data = bytes.slice(start, start + file.size);
    if (file.method === 0) return new TextDecoder().decode(data);
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

const columnIndex = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
/** Números saem com vírgula, como a pessoa os digitaria, para "12.5" não virar milhar. */
const numeric = (value: string) => { const n = Number(value); return value === '' || !Number.isFinite(n) ? value : (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)).replace('.', ','); };

async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<string[][]> {
  const open = await unzip(bytes);
  const book = await open('xl/workbook.xml');
  if (!book) throw new Error('O arquivo não é uma planilha .xlsx.');
  const relation = /<sheet\b[^>]*?r:id="([^"]+)"/.exec(book)?.[1];
  const relations = await open('xl/_rels/workbook.xml.rels') ?? '';
  const target = [...relations.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => tag).find((tag) => tag.includes(`Id="${relation}"`))?.match(/Target="([^"]+)"/)?.[1] ?? 'worksheets/sheet1.xml';
  const sheet = await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw new Error('Não foi possível abrir a primeira aba da planilha.');
  const shared = [...(await open('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(([, xml]) => textOf(xml ?? ''));
  return [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, row]) => {
    const cells: string[] = [];
    for (const [, attributes, inner] of (row ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(attributes!)?.[1];
      const index = ref ? columnIndex(ref) : cells.length;
      if (index >= MAX_COLUMNS) continue;
      const type = /\bt="(\w+)"/.exec(attributes!)?.[1];
      const value = decode(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner ?? '')?.[1] ?? '');
      while (cells.length < index) cells.push('');
      cells[index] = (type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? textOf(inner ?? '') : type === 'str' || type === 'e' ? value : numeric(value)).trim();
    }
    return cells;
  });
}

export function readCsv(content: string): string[][] {
  const source = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = source.split('\n', 1)[0]!;
  const separator = [';', '\t', ','].map((s) => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s;
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted) { if (char !== '"') cell += char; else if (source[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (char === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (char === separator) { rows.at(-1)!.push(cell.trim()); cell = ''; }
    else if (char === '\n') { rows.at(-1)!.push(cell.trim()); rows.push([]); cell = ''; }
    else cell += char;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.map((row) => row.slice(0, MAX_COLUMNS));
}

/** Linhas vazias saem, mas `line` guarda o número original, para a pessoa achar a linha na planilha. */
export async function readSheet(bytes: Uint8Array<ArrayBuffer>): Promise<{ line: number; cells: string[] }[]> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('Este é o formato antigo do Excel (.xls). Abra a planilha, salve como .xlsx ou CSV e escolha de novo.');
  let rows: string[][];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) rows = await readXlsx(bytes);
  else {
    let content: string;
    // O Excel em português salva CSV no padrão antigo do Windows.
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { content = new TextDecoder('windows-1252').decode(bytes); }
    if (content.includes('\0')) throw new Error('O arquivo não é uma planilha .xlsx nem um CSV.');
    rows = readCsv(content);
  }
  return rows.map((cells, i) => ({ line: i + 1, cells })).filter((r) => r.cells.some(Boolean));
}
