/** Liga as colunas de uma planilha aos campos do sistema. */
import { parseMoney, plain } from './domain.ts';

export const MAX_IMPORT_ROWS = 5000;
export interface ImportResult { created: number; updated: number; skipped: { line: number; name: string; reason: string }[] }
export type ImportKind = 'customers' | 'parts';
/** Nomes que os outros sistemas costumam dar à coluna. O primeiro que servir ganha. */
export const IMPORT_FIELDS = {
  customers: {
    name: { label: 'Nome', required: true, match: [/^(nome|cliente|razao)/, /nome/] }, phone: { label: 'Telefone', required: true, match: [/(celular|whats)/, /(telefone|fone|contato)/] },
    email: { label: 'E-mail', required: false, match: [/e-?mail/] }, document: { label: 'CPF ou CNPJ', required: false, match: [/(cpf|cnpj|documento)/] }, notes: { label: 'Observações', required: false, match: [/(obs|nota|anota)/] },
  },
  parts: {
    name: { label: 'Nome', required: true, match: [/^(nome|produto|descricao|peca|item)/, /(nome|descricao)/] }, sku: { label: 'Código', required: false, match: [/(barra|ean|gtin)/, /(codigo|sku|cod\b|referencia)/] },
    quantity: { label: 'Quantidade', required: false, match: [/^(quant|qtd|estoque|saldo)(?!.*min)/] }, minQuantity: { label: 'Avisar quando chegar a', required: false, match: [/min/] },
    costCents: { label: 'Custo', required: false, match: [/(custo|compra)/] }, priceCents: { label: 'Preço de venda', required: false, match: [/(venda|preco|valor)(?!.*(custo|compra))/] },
    supplier: { label: 'Fornecedor', required: false, match: [/fornecedor/] },
  },
} as const satisfies Record<ImportKind, Record<string, { label: string; required: boolean; match: RegExp[] }>>;
/** Número da coluna de cada campo, ou -1 para não importar. */
export type Columns = Record<string, number>;

export function guessColumns(kind: ImportKind, header: string[]): Columns {
  const names = header.map((h) => plain(h).trim());
  const taken = new Set<number>();
  return Object.fromEntries(Object.entries(IMPORT_FIELDS[kind]).map(([field, { match }]) => {
    const found = (match as readonly RegExp[]).map((m) => names.findIndex((n, i) => !taken.has(i) && m.test(n))).find((i) => i >= 0) ?? -1;
    if (found >= 0) taken.add(found);
    return [field, found];
  }));
}

type Line = { line: number; cells: string[] };
/** `areaCode` completa telefones de 8 ou 9 números, comuns em cadastros antigos. */
export function customerRows(lines: Line[], columns: Columns, areaCode: string) {
  const read = (row: Line, field: string) => row.cells[columns[field] ?? -1]?.trim() ?? '';
  return lines.map((row) => {
    const raw = read(row, 'phone');
    const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
    const email = read(row, 'email').toLowerCase();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    return {
      line: row.line, name: read(row, 'name').slice(0, 120), phone: /^\d{8,9}$/.test(digits) && areaCode ? `(${areaCode}) ${digits.slice(0, -4)}-${digits.slice(-4)}` : raw.slice(0, 30),
      email: valid ? email : '', document: read(row, 'document').slice(0, 30),
      // Um e-mail escrito errado não impede de trazer o cliente.
      notes: [read(row, 'notes'), email && !valid && `E-mail na planilha: ${email}`].filter(Boolean).join('\n').slice(0, 1000),
    };
  });
}
export function partRows(lines: Line[], columns: Columns) {
  const read = (row: Line, field: string) => row.cells[columns[field] ?? -1]?.trim() ?? '';
  // Valor ilegível vira -1, que o servidor recusa com o número da linha, em vez de importar um preço errado.
  const cents = (value: string) => (value === '' ? null : parseMoney(value) ?? -1);
  const units = (value: string) => { if (value === '') return 0; const n = Number(value.replace(/,0+$/, '').replace(',', '.')); return Number.isInteger(n) ? Math.max(0, n) : -1; };
  return lines.map((row) => ({
    line: row.line, name: read(row, 'name').slice(0, 200), sku: read(row, 'sku').slice(0, 60), supplier: read(row, 'supplier').slice(0, 200),
    quantity: units(read(row, 'quantity')), minQuantity: units(read(row, 'minQuantity')), costCents: cents(read(row, 'costCents')), priceCents: cents(read(row, 'priceCents')),
  }));
}
