/** Leitura do XML da nota fiscal do fornecedor (NF-e). */
export interface InvoiceItem { name: string; code: string; supplierCode: string; unit: string; quantity: number; costCents: number }
export interface Invoice { key: string; number: string; supplier: string; issued: string; totalCents: number; items: InvoiceItem[]; installments: { due: string; amountCents: number }[] }

interface Node { name: string; attributes: string; text: string; children: Node[] }
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, e: string) => {
  if (e[0] !== '#') return ENTITIES[e] ?? whole;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
/** Leitor pequeno, só com o que a NF-e usa. Prefixos de namespace são ignorados. */
function readXml(xml: string): Node {
  const root: Node = { name: '', attributes: '', text: '', children: [] };
  const open = [root];
  for (const [, cdata, close, name, attributes, self, text] of xml.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const current = open.at(-1)!;
    if (cdata !== undefined) current.text += cdata;
    else if (text !== undefined) current.text += decode(text);
    else if (name && close) { if (open.length < 2 || open.pop()!.name !== name) throw new Error('XML'); }
    else if (name) {
      const node: Node = { name, attributes: attributes ?? '', text: '', children: [] };
      current.children.push(node);
      if (!self) open.push(node);
    }
  }
  if (open.length !== 1) throw new Error('XML');
  return root;
}
const find = (node: Node, name: string): Node | undefined => {
  for (const child of node.children) { const found = child.name === name ? child : find(child, name); if (found) return found; }
  return undefined;
};
const child = (node: Node | undefined, name: string) => node?.children.find((c) => c.name === name);
const value = (node: Node | undefined, name: string) => child(node, name)?.text.trim() ?? '';
const amount = (s: string) => { const n = Number(s.trim()); return Number.isFinite(n) ? n : 0; };
const sumOf = (node: Node | undefined, name: string): number => (node ? node.children.reduce((n, c) => n + (c.name === name ? amount(c.text) : sumOf(c, name)), 0) : 0);

/** Código de barras com 8, 12, 13 ou 14 números e o dígito verificador certo. */
export function isBarcode(code: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return false;
  const digits = [...code].map(Number).reverse();
  const sum = digits.slice(1).reduce((n, d, i) => n + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === digits[0];
}
/** "TELA LCD IPHONE 13" vira "Tela Lcd Iphone 13". Palavras com números ficam como vieram. */
const niceName = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => (/\d/.test(w) ? w : w[0]!.toUpperCase() + w.slice(1).toLowerCase())).join(' ');

export function readInvoice(xml: string): Invoice {
  let root: Node;
  try { root = readXml(xml.replace(/^\uFEFF/, '')); } catch { throw new Error('O arquivo não é um XML válido.'); }
  const info = find(root, 'infNFe');
  if (!info) throw new Error('Este arquivo não é o XML de uma nota fiscal de produtos (NF-e).');
  const [ide, issuer] = [child(info, 'ide'), child(info, 'emit')];
  const items = new Map<string, InvoiceItem & { total: number }>();
  for (const [index, line] of info.children.filter((c) => c.name === 'det').entries()) {
    const product = child(line, 'prod');
    if (!product) continue;
    // A nota pode vir em caixas: o código da unidade tributável costuma ser o da unidade vendida.
    const [unitCode, boxCode] = [value(product, 'cEANTrib'), value(product, 'cEAN')];
    const byUnit = isBarcode(unitCode);
    const code = byUnit ? unitCode : isBarcode(boxCode) ? boxCode : '';
    const quantity = amount(value(product, byUnit ? 'qTrib' : 'qCom'));
    const taxes = child(line, 'imposto');
    // Custo real: com frete, seguro, IPI e substituição tributária, menos o desconto.
    const total = Math.max(0, amount(value(product, 'vProd')) - amount(value(product, 'vDesc')) + amount(value(product, 'vFrete')) + amount(value(product, 'vSeg'))
      + amount(value(product, 'vOutro')) + sumOf(taxes, 'vIPI') + sumOf(taxes, 'vICMSST'));
    const same = items.get(code || `linha ${index}`);
    items.set(code || `linha ${index}`, {
      name: same?.name ?? niceName(value(product, 'xProd')), code, supplierCode: value(product, 'cProd'), unit: value(product, byUnit ? 'uTrib' : 'uCom').toUpperCase(),
      quantity: quantity + (same?.quantity ?? 0), total: total + (same?.total ?? 0), costCents: 0,
    });
  }
  if (!items.size) throw new Error('A nota não tem nenhum produto.');
  return {
    key: (/\bId\s*=\s*["']NFe(\d{44})["']/.exec(info.attributes)?.[1] ?? ''), number: value(ide, 'nNF'), supplier: value(issuer, 'xFant') || value(issuer, 'xNome'),
    issued: (value(ide, 'dhEmi') || value(ide, 'dEmi')).slice(0, 10), totalCents: Math.round(sumOf(child(child(info, 'total'), 'ICMSTot'), 'vNF') * 100),
    items: [...items.values()].map(({ total, ...i }) => ({ ...i, costCents: i.quantity > 0 ? Math.round(total * 100 / i.quantity) : 0 })),
    installments: (child(info, 'cobr')?.children ?? []).filter((c) => c.name === 'dup')
      .map((d) => ({ due: value(d, 'dVenc').slice(0, 10), amountCents: Math.round(amount(value(d, 'vDup')) * 100) })).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.due) && d.amountCents > 0),
  };
}
