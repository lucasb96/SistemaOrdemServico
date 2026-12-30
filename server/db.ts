import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { plain } from '../shared/domain.ts';

/** Cada item é uma versão do esquema. Nunca edite um já publicado: acrescente outro. */
const MIGRATIONS = [`
CREATE TABLE shop (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Minha assistência', phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', warranty_days INTEGER NOT NULL DEFAULT 90,
  terms TEXT NOT NULL DEFAULT '', public_url TEXT NOT NULL DEFAULT ''
);
INSERT INTO shop (id) VALUES (1);
CREATE TABLE users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','technician')),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL
);
CREATE TABLE customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
  document TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id),
  token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'received',
  device_type TEXT NOT NULL, brand TEXT NOT NULL, model TEXT NOT NULL, serial TEXT NOT NULL,
  accessories TEXT NOT NULL, condition TEXT NOT NULL, reported_issue TEXT NOT NULL,
  diagnosis TEXT NOT NULL DEFAULT '', due_date TEXT,
  quote_status TEXT NOT NULL DEFAULT 'none', quote_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, delivered_at TEXT
);
CREATE INDEX orders_status ON orders(status);
CREATE INDEX orders_customer ON orders(customer_id);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL CHECK (kind IN ('service','part')), description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0), unit_cents INTEGER NOT NULL CHECK (unit_cents >= 0)
);
CREATE INDEX items_order ON order_items(order_id);
CREATE TABLE order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  user_id INTEGER REFERENCES users(id), message TEXT NOT NULL,
  public INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX events_order ON order_events(order_id);
`, `
CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
  stage TEXT NOT NULL CHECK (stage IN ('in','out')), user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL, jpeg BLOB NOT NULL
);
CREATE INDEX photos_order ON photos(order_id);
`, `
ALTER TABLE orders ADD COLUMN technician_id INTEGER REFERENCES users(id);
ALTER TABLE orders ADD COLUMN warranty_of INTEGER REFERENCES orders(id);
ALTER TABLE orders ADD COLUMN warranty_until TEXT;
ALTER TABLE orders ADD COLUMN quote_decided_at TEXT;
UPDATE orders SET quote_decided_at = (
  SELECT MAX(created_at) FROM order_events WHERE order_id = orders.id
  AND (message LIKE 'Orçamento aprovado%' OR message LIKE 'Orçamento recusado%')
) WHERE quote_status IN ('approved', 'rejected');
UPDATE orders SET warranty_until = date(delivered_at, '+' || (SELECT warranty_days FROM shop) || ' days')
  WHERE status = 'delivered' AND quote_status <> 'rejected' AND (SELECT warranty_days FROM shop) > 0;
CREATE INDEX orders_warranty ON orders(warranty_of);
CREATE TABLE parts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0), min_quantity INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL, price_cents INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
ALTER TABLE order_items ADD COLUMN part_id INTEGER REFERENCES parts(id);
ALTER TABLE order_items ADD COLUMN cost_cents INTEGER NOT NULL DEFAULT 0;
CREATE TABLE stock_movements (
  id INTEGER PRIMARY KEY, part_id INTEGER NOT NULL REFERENCES parts(id), order_id INTEGER REFERENCES orders(id),
  user_id INTEGER NOT NULL REFERENCES users(id), delta INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX movements_part ON stock_movements(part_id);
CREATE INDEX movements_order ON stock_movements(order_id);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund')), method TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), day TEXT NOT NULL, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX payments_order ON payments(order_id);
CREATE INDEX payments_day ON payments(day);
CREATE TABLE cash_closings (
  day TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), opening_cents INTEGER NOT NULL,
  expected_cents INTEGER NOT NULL, counted_cents INTEGER NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL
);
`, `
ALTER TABLE shop ADD COLUMN pix_key TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN pix_city TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN diagnostic_fee_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN lan_access INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN diagnostic_fee_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN checklist TEXT NOT NULL DEFAULT '';
`, `
ALTER TABLE shop ADD COLUMN backup_copy_dir TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN unlock TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN quote_sent_at TEXT;
ALTER TABLE orders ADD COLUMN ready_at TEXT;
UPDATE orders SET
  quote_sent_at = (SELECT MAX(created_at) FROM order_events WHERE order_id = orders.id AND message = 'Orçamento disponível para aprovação'),
  ready_at = (SELECT MAX(created_at) FROM order_events WHERE order_id = orders.id AND message = 'Pronto para retirada');
CREATE TABLE signatures (
  order_id INTEGER NOT NULL REFERENCES orders(id), stage TEXT NOT NULL CHECK (stage IN ('in','out')), name TEXT NOT NULL,
  png BLOB NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, PRIMARY KEY (order_id, stage)
);
CREATE TABLE sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), method TEXT NOT NULL, note TEXT NOT NULL,
  day TEXT NOT NULL, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX sales_day ON sales(day);
CREATE TABLE sale_items (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), part_id INTEGER REFERENCES parts(id), description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0), unit_cents INTEGER NOT NULL CHECK (unit_cents >= 0), cost_cents INTEGER NOT NULL
);
CREATE INDEX sale_items_sale ON sale_items(sale_id);
CREATE TABLE expenses (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, description TEXT NOT NULL, method TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), day TEXT NOT NULL, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX expenses_day ON expenses(day);
CREATE TABLE services (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL, part_id INTEGER REFERENCES parts(id), active INTEGER NOT NULL DEFAULT 1
);
`, `
ALTER TABLE users ADD COLUMN recovery_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN commission_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN commission_base TEXT NOT NULL DEFAULT 'total';
ALTER TABLE shop ADD COLUMN messages TEXT NOT NULL DEFAULT '{}';
ALTER TABLE shop ADD COLUMN review_url TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN commission_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN part_description TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN part_supplier TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN part_eta TEXT;
`, `
ALTER TABLE shop ADD COLUMN debit_fee_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN credit_fee_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN theme_color TEXT NOT NULL DEFAULT '#0b5d4b';
ALTER TABLE payments ADD COLUMN fee_cents INTEGER NOT NULL DEFAULT 0;
CREATE TABLE sale_payments (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), method TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), fee_cents INTEGER NOT NULL DEFAULT 0
);
INSERT INTO sale_payments (sale_id, method, amount_cents)
  SELECT s.id, s.method, SUM(i.quantity * i.unit_cents) FROM sales s JOIN sale_items i ON i.sale_id = s.id GROUP BY s.id;
CREATE INDEX sale_payments_sale ON sale_payments(sale_id);
ALTER TABLE sales DROP COLUMN method;
CREATE TABLE invoices (
  id INTEGER PRIMARY KEY, key TEXT UNIQUE, number TEXT NOT NULL, supplier TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE TABLE bills (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), due TEXT NOT NULL, monthly INTEGER NOT NULL, day INTEGER NOT NULL,
  expense_id INTEGER REFERENCES expenses(id), next_id INTEGER REFERENCES bills(id), created_at TEXT NOT NULL, canceled_at TEXT
);
CREATE INDEX bills_due ON bills(due);
CREATE TABLE notices (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), kind TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX notices_order ON notices(order_id);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), area TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
);
`, `
ALTER TABLE shop ADD COLUMN quote_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE shop ADD COLUMN sale_warranty_days INTEGER NOT NULL DEFAULT 90;
ALTER TABLE shop ADD COLUMN backup_salt TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN backup_key TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN quote_until TEXT;
ALTER TABLE orders ADD COLUMN part_ordered_at TEXT;
-- A coluna antiga só aceitava dois tipos de acesso.
ALTER TABLE users ADD COLUMN access TEXT NOT NULL DEFAULT 'technician' CHECK (access IN ('admin','technician','attendant'));
UPDATE users SET access = role;
ALTER TABLE users DROP COLUMN role;
ALTER TABLE users RENAME COLUMN access TO role;
ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]';
UPDATE users SET permissions = '["refund","discount","prices","stock"]' WHERE role = 'technician';
ALTER TABLE parts ADD COLUMN supplier TEXT NOT NULL DEFAULT '';
ALTER TABLE parts ADD COLUMN ordered_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE parts ADD COLUMN ordered_at TEXT;
CREATE TABLE suppliers (name TEXT PRIMARY KEY COLLATE NOCASE, phone TEXT NOT NULL);
CREATE TABLE used_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), seller_id INTEGER NOT NULL REFERENCES customers(id),
  device_type TEXT NOT NULL, brand TEXT NOT NULL, model TEXT NOT NULL, serial TEXT NOT NULL, condition TEXT NOT NULL, accessories TEXT NOT NULL,
  buy_cents INTEGER NOT NULL CHECK (buy_cents >= 0), price_cents INTEGER NOT NULL, day TEXT NOT NULL, expense_id INTEGER REFERENCES expenses(id),
  sale_id INTEGER REFERENCES sales(id), created_at TEXT NOT NULL, canceled_at TEXT
);
CREATE TABLE used_costs (
  id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES used_devices(id), user_id INTEGER NOT NULL REFERENCES users(id),
  part_id INTEGER REFERENCES parts(id), description TEXT NOT NULL, quantity INTEGER NOT NULL CHECK (quantity > 0), amount_cents INTEGER NOT NULL,
  expense_id INTEGER REFERENCES expenses(id), created_at TEXT NOT NULL
);
CREATE INDEX used_costs_device ON used_costs(device_id);
ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers(id);
ALTER TABLE sales ADD COLUMN warranty_until TEXT;
ALTER TABLE sales ADD COLUMN credit_cents INTEGER NOT NULL DEFAULT 0;
CREATE INDEX sales_customer ON sales(customer_id);
ALTER TABLE sale_items ADD COLUMN device_id INTEGER REFERENCES used_devices(id);
CREATE TABLE sale_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales(id), user_id INTEGER NOT NULL REFERENCES users(id),
  exchange_sale_id INTEGER REFERENCES sales(id), reason TEXT NOT NULL, method TEXT, amount_cents INTEGER NOT NULL, fee_cents INTEGER NOT NULL DEFAULT 0,
  day TEXT NOT NULL, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX sale_returns_sale ON sale_returns(sale_id);
CREATE INDEX sale_returns_day ON sale_returns(day);
CREATE TABLE sale_return_items (
  return_id INTEGER NOT NULL REFERENCES sale_returns(id), sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0), restock INTEGER NOT NULL, PRIMARY KEY (return_id, sale_item_id)
);
CREATE INDEX sale_return_items_item ON sale_return_items(sale_item_id);
`, `
-- choice: grupo em que o cliente escolhe um item. optional: item que o cliente pode deixar de fora.
ALTER TABLE order_items ADD COLUMN choice TEXT NOT NULL DEFAULT '';
ALTER TABLE order_items ADD COLUMN optional INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN chosen INTEGER NOT NULL DEFAULT 1;
-- O que vale na ordem. Toda soma usa esta lista, para uma opção não escolhida nunca ser cobrada.
CREATE VIEW order_lines AS SELECT * FROM order_items WHERE chosen = 1;
ALTER TABLE orders ADD COLUMN checklist_out TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN installment_fees TEXT NOT NULL DEFAULT '[]';
ALTER TABLE shop ADD COLUMN goal_revenue_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN goal_profit_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop ADD COLUMN goal_orders INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN installments INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sale_payments ADD COLUMN installments INTEGER NOT NULL DEFAULT 1;
CREATE TABLE sale_installments (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), number INTEGER NOT NULL, due TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
);
CREATE INDEX sale_installments_sale ON sale_installments(sale_id);
-- Com return_id, a parcela foi abatida por uma devolução: não entrou dinheiro.
CREATE TABLE installment_payments (
  id INTEGER PRIMARY KEY, installment_id INTEGER NOT NULL REFERENCES sale_installments(id), user_id INTEGER NOT NULL REFERENCES users(id),
  method TEXT NOT NULL, installments INTEGER NOT NULL DEFAULT 1, amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), fee_cents INTEGER NOT NULL DEFAULT 0,
  day TEXT NOT NULL, return_id INTEGER REFERENCES sale_returns(id), created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX installment_payments_installment ON installment_payments(installment_id);
CREATE INDEX installment_payments_day ON installment_payments(day);
CREATE TABLE sale_notices (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), kind TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX sale_notices_sale ON sale_notices(sale_id);
CREATE TABLE commission_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, technician_id INTEGER NOT NULL REFERENCES users(id), user_id INTEGER NOT NULL REFERENCES users(id),
  until_day TEXT NOT NULL, amount_cents INTEGER NOT NULL, expense_id INTEGER REFERENCES expenses(id), created_at TEXT NOT NULL, voided_at TEXT
);
ALTER TABLE orders ADD COLUMN commission_payment_id INTEGER REFERENCES commission_payments(id);
CREATE INDEX orders_commission ON orders(commission_payment_id);
ALTER TABLE customers ADD COLUMN erased_at TEXT;
`, `
-- Desconto da ordem: percentual ou valor fixo. O valor em reais fica dividido entre os itens, para relatórios e comissão somarem certo.
ALTER TABLE orders ADD COLUMN discount_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN discount_user_id INTEGER REFERENCES users(id);
ALTER TABLE order_items ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sale_items ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sale_return_items ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN max_discount_bps INTEGER NOT NULL DEFAULT 10000;
DROP VIEW order_lines;
CREATE VIEW order_lines AS SELECT *, quantity * unit_cents - discount_cents AS total_cents FROM order_items WHERE chosen = 1;
-- Dinheiro que entra ou sai da gaveta sem ser venda nem despesa.
CREATE TABLE cash_movements (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK (kind IN ('in','out')), reason TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), day TEXT NOT NULL, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX cash_movements_day ON cash_movements(day);
-- Peça com defeito, até o fornecedor resolver. from_stock: saiu do estoque agora, então o custo ainda não estava em nenhuma ordem ou venda.
CREATE TABLE claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), part_id INTEGER NOT NULL REFERENCES parts(id), supplier TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0), cost_cents INTEGER NOT NULL, from_stock INTEGER NOT NULL, order_id INTEGER REFERENCES orders(id), return_id INTEGER REFERENCES sale_returns(id),
  reason TEXT NOT NULL, day TEXT NOT NULL, sent_day TEXT, outcome TEXT CHECK (outcome IN ('replaced','credited','refused')), recovered_cents INTEGER NOT NULL DEFAULT 0, resolved_day TEXT,
  created_at TEXT NOT NULL, canceled_at TEXT
);
CREATE INDEX claims_order ON claims(order_id);
CREATE INDEX claims_return ON claims(return_id);
CREATE TABLE outsourced (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id), provider TEXT NOT NULL, description TEXT NOT NULL,
  cost_cents INTEGER NOT NULL, sent_day TEXT NOT NULL, due TEXT, returned_day TEXT, paid_day TEXT, expense_id INTEGER REFERENCES expenses(id), created_at TEXT NOT NULL, canceled_at TEXT
);
CREATE INDEX outsourced_order ON outsourced(order_id);
CREATE TABLE loaners (id INTEGER PRIMARY KEY, name TEXT NOT NULL, serial TEXT NOT NULL, notes TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, loaner_id INTEGER NOT NULL REFERENCES loaners(id), order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id),
  day TEXT NOT NULL, due TEXT, condition TEXT NOT NULL, accessories TEXT NOT NULL, returned_day TEXT, returned_note TEXT NOT NULL DEFAULT '',
  signed_name TEXT NOT NULL DEFAULT '', signed_at TEXT, png BLOB, created_at TEXT NOT NULL
);
CREATE INDEX loans_order ON loans(order_id);
CREATE UNIQUE INDEX loans_out ON loans(loaner_id) WHERE returned_day IS NULL;
-- Preço passado no balcão ou no WhatsApp, sem ordem.
CREATE TABLE estimates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, phone TEXT NOT NULL, device_type TEXT NOT NULL, brand TEXT NOT NULL, model TEXT NOT NULL,
  issue TEXT NOT NULL, service TEXT NOT NULL, price_cents INTEGER NOT NULL, until TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','converted','lost')),
  order_id INTEGER REFERENCES orders(id), lost_reason TEXT NOT NULL DEFAULT '', notified_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX estimates_status ON estimates(status);
-- Empresa com fatura: em quantos dias ela vence. Vazio nos outros clientes.
ALTER TABLE customers ADD COLUMN billing_days INTEGER;
CREATE TABLE company_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id), user_id INTEGER NOT NULL REFERENCES users(id), until_day TEXT NOT NULL, due TEXT NOT NULL,
  total_cents INTEGER NOT NULL, notified_at TEXT, created_at TEXT NOT NULL, voided_at TEXT
);
CREATE INDEX company_invoices_customer ON company_invoices(customer_id);
ALTER TABLE orders ADD COLUMN company_invoice_id INTEGER REFERENCES company_invoices(id);
CREATE INDEX orders_company_invoice ON orders(company_invoice_id);
ALTER TABLE payments ADD COLUMN company_invoice_id INTEGER REFERENCES company_invoices(id);
-- O que cada planilha criou ou mudou. De clientes fica só um resumo criptográfico, para não guardar os dados duas vezes.
CREATE TABLE imports (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, updated INTEGER NOT NULL, created_at TEXT NOT NULL, undone_at TEXT
);
CREATE TABLE import_rows (import_id INTEGER NOT NULL REFERENCES imports(id), ref_id INTEGER NOT NULL, before TEXT NOT NULL DEFAULT '', after TEXT NOT NULL);
CREATE INDEX import_rows_import ON import_rows(import_id);
-- Quando a ordem entrou em cada situação. O gatilho garante que nenhuma mudança fique de fora.
CREATE TABLE order_stages (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), status TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX order_stages_order ON order_stages(order_id);
INSERT INTO order_stages (order_id, status, at) SELECT id, 'received', created_at FROM orders ORDER BY id;
INSERT INTO order_stages (order_id, status, at) SELECT order_id, status, created_at FROM (
  SELECT id, order_id, created_at, CASE WHEN message = 'Em análise' OR message = 'Orçamento em revisão' THEN 'diagnosing' WHEN message = 'Orçamento disponível para aprovação' THEN 'awaiting_approval'
    WHEN message LIKE 'Orçamento aprovado%' THEN 'approved' WHEN message LIKE 'Orçamento recusado%' THEN 'rejected' WHEN message = 'Aguardando peça' THEN 'waiting_part' WHEN message = 'Em conserto' THEN 'repairing'
    WHEN message = 'Pronto para retirada' THEN 'ready' WHEN message = 'Entregue' THEN 'delivered' WHEN message = 'Cancelado' THEN 'canceled' END status FROM order_events WHERE public = 1
) WHERE status IS NOT NULL ORDER BY id;
CREATE TRIGGER orders_first_stage AFTER INSERT ON orders BEGIN INSERT INTO order_stages (order_id, status, at) VALUES (new.id, new.status, new.created_at); END;
CREATE TRIGGER orders_next_stage AFTER UPDATE OF status ON orders WHEN old.status <> new.status
  BEGIN INSERT INTO order_stages (order_id, status, at) VALUES (new.id, new.status, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
`, `
-- Logo dos impressos. \`logo_at\` muda a cada troca, para o navegador não usar a antiga.
ALTER TABLE shop ADD COLUMN logo BLOB;
ALTER TABLE shop ADD COLUMN logo_at TEXT NOT NULL DEFAULT '';
-- Vazio usa o que vem com o sistema.
ALTER TABLE shop ADD COLUMN warranty_terms TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN checklists TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN ready_texts TEXT NOT NULL DEFAULT '';
ALTER TABLE shop ADD COLUMN sources TEXT NOT NULL DEFAULT '';
-- Prateleira ou caixa em que o aparelho está guardado.
ALTER TABLE orders ADD COLUMN shelf TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN report_text TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN report_verdict TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN report_day TEXT;
ALTER TABLE orders ADD COLUMN report_user_id INTEGER REFERENCES users(id);
CREATE INDEX orders_warranty_until ON orders(warranty_until) WHERE warranty_until IS NOT NULL;
-- Modelos em que a peça serve, separados por vírgula.
ALTER TABLE parts ADD COLUMN fits TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN source TEXT NOT NULL DEFAULT '';
-- Horário marcado na loja ou visita. Quem marca pode ainda não ter cadastro.
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK (kind IN ('shop','visit')), name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  device_type TEXT NOT NULL, model TEXT NOT NULL, notes TEXT NOT NULL, day TEXT NOT NULL, time TEXT NOT NULL, technician_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','missed','canceled')), order_id INTEGER REFERENCES orders(id), notified_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX appointments_day ON appointments(day);
`];
export const SCHEMA_VERSION = MIGRATIONS.length;

/** `target` só é usado nos testes, para criar bancos de versões antigas. */
export function openDb(path: string, target = MIGRATIONS.length): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  // Busca sem diferenciar acentos, que o LIKE do SQLite não ignora.
  db.function('plain', { deterministic: true }, (value) => plain(String(value ?? '')));
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  // Guarda uma cópia antes de mudar o esquema de um banco em uso.
  const copy = `${path}.v${user_version}.bak`;
  if (user_version > 0 && user_version < target && !existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
  migrate(db, target);
  return db;
}

export function migrate(db: DatabaseSync, target = MIGRATIONS.length) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let version = user_version; version < target; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
