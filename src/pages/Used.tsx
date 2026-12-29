import { FileSignature, Plus, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { type Customer, METHOD_LABEL, METHODS, money, type Part, type UsedDetail, type UsedDevice } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, type ApiError, centsToInput, deviceName, formatDate, formValues, osNumber, readMoney, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Field, Loading, PageHead } from '../ui.tsx';
import { CustomerPicker, customerBody } from './CustomerPicker.tsx';

const spent = (d: UsedDevice) => d.buyCents + d.costsCents;
/** Sem forma escolhida, o valor só entra na conta do aparelho. */
const PayMethod = ({ id, label }: { id: string; label: string }) => (
  <div className="field"><label htmlFor={id}>{label}</label><select id={id} name="method" defaultValue="cash">{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}, sai do caixa de hoje</option>)}<option value="">Já pago antes, não lançar no caixa</option></select></div>
);

export function UsedList() {
  const { data, error, reload } = useGet<UsedDevice[]>('/used');
  const { can } = useSession();
  const [sold, setSold] = useState(false);
  const [buying, setBuying] = useState(false);
  const stock = data?.filter((d) => !d.saleId) ?? [];
  const gone = data?.filter((d) => d.saleId) ?? [];
  const shown = sold ? gone : stock;
  return (
    <>
      <PageHead title="Aparelhos usados" subtitle="Compra, conserto e revenda, com o lucro de cada um.">{can('used') && !buying && <button className="btn primary" onClick={() => setBuying(true)}><Plus aria-hidden />Comprar aparelho</button>}</PageHead>
      {buying && <Buy onClose={() => setBuying(false)} />}
      {!data ? <Loading error={error} retry={reload} /> : <>
        <div className="filters" role="group" aria-label="Filtrar aparelhos"><button aria-pressed={!sold} onClick={() => setSold(false)}>À venda <b>{stock.length}</b></button><button aria-pressed={sold} onClick={() => setSold(true)}>Vendidos <b>{gone.length}</b></button></div>
        {!sold && stock.length > 0 && <p className="muted">Investido: {money(stock.reduce((n, d) => n + spent(d), 0))}. Se vender tudo pelo preço marcado: {money(stock.reduce((n, d) => n + d.priceCents, 0))}.</p>}
        {shown.length ? <ul className="list sales-list">{shown.map((d) => { const profit = (d.soldCents ?? d.priceCents) - spent(d); return (
          <li key={d.id}><Link to={`/usados/${d.id}`}><div><strong>{deviceName(d)}</strong><small>Série {d.serial}</small><small>{d.saleId ? `Vendido em ${formatDate(d.soldDay!)}` : `Comprado ${ago(d.day)}`}, custo de {money(spent(d))}</small></div>
            <div className="num"><strong>{money(d.soldCents ?? d.priceCents)}</strong><small className={profit < 0 ? 'field-error' : undefined}>{profit < 0 ? 'Prejuízo' : 'Lucro'} de {money(Math.abs(profit))}</small></div></Link></li>); })}</ul>
          : !buying && <Empty icon={<Smartphone />}><p>{sold ? 'Nenhum aparelho vendido ainda.' : 'Nenhum aparelho à venda. Ao comprar um usado, ele entra aqui com o custo e fica disponível na venda de balcão.'}</p></Empty>}
      </>}
    </>
  );
}

const DeviceInputs = ({ device, error }: { device?: UsedDevice; error: ApiError | null }) => (
  <div className="grid">
    <Field label="Tipo de aparelho" name="deviceType" required maxLength={60} defaultValue={device?.deviceType ?? 'Celular'} error={error} />
    <Field label="Marca" name="brand" maxLength={60} defaultValue={device?.brand} error={error} />
    <Field label="Modelo" name="model" required maxLength={100} defaultValue={device?.model} error={error} />
    <Field label="IMEI ou número de série" name="serial" required maxLength={100} defaultValue={device?.serial} hint="No celular, digite *#06# para ver o IMEI" error={error} />
    <Field label="Estado" name="condition" maxLength={500} defaultValue={device?.condition} hint="Riscos, bateria, defeitos" error={error} />
    <Field label="Acessórios" name="accessories" maxLength={300} defaultValue={device?.accessories} error={error} />
    <Field label="Preço de venda em reais" name="priceCents" inputMode="decimal" required defaultValue={device && centsToInput(device.priceCents)} placeholder="0,00" error={error} />
  </div>
);

function Buy({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [customer, setCustomer] = useState<Customer | null>(null);
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const { name: _name, phone: _phone, samePhone: _same, ...values } = formValues(e.currentTarget);
      const seller = customerBody(customer, formValues(e.currentTarget));
      void run(async () => {
        const { id } = await api<{ id: number }>('POST', '/used', { ...values, ...seller, method: values.method || null, buyCents: readMoney(values, 'buyCents'), priceCents: readMoney(values, 'priceCents') });
        void navigate(`/usados/${id}`);
      }, 'Compra registrada');
    }}>
      <h2>Quem está vendendo</h2>
      <CustomerPicker value={customer} error={error} onPick={setCustomer} />
      <div className="half"><Field key={customer?.id} label="CPF ou CNPJ do vendedor" name="document" required maxLength={30} defaultValue={customer?.document} hint="Obrigatório, para comprovar a origem do aparelho" error={error} /></div>
      <h2>Aparelho</h2>
      <DeviceInputs error={error} />
      <h2>Pagamento ao vendedor</h2>
      <div className="grid"><Field label="Valor pago em reais" name="buyCents" inputMode="decimal" required placeholder="0,00" error={error} /><PayMethod id="buy-method" label="Forma" /></div>
      <p className="note">Consulte o IMEI antes de pagar, para não comprar um aparelho bloqueado, e peça para a pessoa sair das contas dela.</p>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Registrar compra</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

export function UsedPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useSession();
  const { data: d, error, reload, setData } = useGet<UsedDetail>(`/used/${id}`);
  const { busy, error: actionError, run } = useAction();
  const [editing, setEditing] = useState(false);
  if (!d || String(d.id) !== id) return <Loading error={error} retry={reload} />;
  const open = !d.saleId && !d.canceled && can('used');
  const profit = (d.soldCents ?? d.priceCents) - spent(d);
  return (
    <>
      <PageHead title={deviceName(d)} subtitle={d.canceled ? 'Compra cancelada' : d.saleId ? 'Vendido' : 'À venda'}><Link className="btn" to={`/usados/${d.id}/recibo`}><FileSignature aria-hidden />Declaração do vendedor</Link></PageHead>
      <div className="columns">
        <div className="stack">
          {editing ? <form className="card stack" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { setData(await api('PUT', `/used/${d.id}`, { ...values, priceCents: readMoney(values, 'priceCents') })); setEditing(false); }, 'Alterações salvas'); }}>
            <h2>Aparelho</h2><DeviceInputs device={d} error={actionError} /><div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div></form>
            : <section className="card stack"><div className="split"><h2>Aparelho</h2>{open && <button className="btn" onClick={() => setEditing(true)}>Editar</button>}</div>
              <dl>{([['Tipo', d.deviceType], ['Série ou IMEI', d.serial], ['Estado', d.condition], ['Acessórios', d.accessories]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
          <section className="card stack"><h2>Gastos com o aparelho</h2>
            {d.costs.length ? <ul className="team">{d.costs.map((k) => <li key={k.id}><div><strong>{money(k.amountCents)}</strong><span className="block">{k.quantity > 1 && `${k.quantity} × `}{k.description}</span><small>{k.partId ? 'Peça do estoque' : k.paid ? 'Saiu do caixa' : 'Fora do caixa'}, {formatDate(k.createdAt)}, {k.author}</small></div>
              {open && <button className="btn" disabled={busy} aria-label={`Retirar ${k.description}`} onClick={() => { if (confirm('Retirar este gasto? Peça do estoque volta, e dinheiro volta ao caixa.')) void run(async () => setData(await api('POST', `/used/${d.id}/costs/${k.id}/remove`)), 'Gasto retirado'); }}>Retirar</button>}</li>)}</ul> : <p className="muted">Peças e serviços usados para deixar o aparelho pronto para a venda.</p>}
            {open && <AddCost key={d.costs.length} onAdd={(body) => run(async () => setData(await api('POST', `/used/${d.id}/costs`, body)), 'Gasto lançado')} read={run} busy={busy} />}
          </section>
          <Alert error={actionError} />
        </div>
        <div className="stack">
          <section className="card stack"><h2>Conta do aparelho</h2><table className="lines"><tbody><tr><td>Compra<small>{formatDate(d.day)}{d.method && `, ${METHOD_LABEL[d.method]}`}</small></td><td className="num">{money(d.buyCents)}</td></tr><tr><td>Gastos</td><td className="num">{money(d.costsCents)}</td></tr>
            <tr><td>{d.saleId ? 'Vendido por' : 'Preço de venda'}</td><td className="num">{money(d.soldCents ?? d.priceCents)}</td></tr></tbody><tfoot><tr><th scope="row">{profit < 0 ? 'Prejuízo' : 'Lucro'}{!d.saleId && ' esperado'}</th><td className={profit < 0 ? 'num late' : 'num'}>{money(Math.abs(profit))}</td></tr></tfoot></table>
            {d.saleId ? <p>Venda <Link to={`/vendas/${d.saleId}`}>{osNumber(d.saleId)}</Link>, em {formatDate(d.soldDay!)}.</p> : !d.canceled && <Link className="btn primary" to="/vendas">Vender no balcão</Link>}</section>
          <section className="card stack"><h2>Comprado de</h2><p><Link to={`/clientes/${d.sellerId}`}><strong>{d.seller.name}</strong></Link><br />{d.seller.phone}<br />{d.seller.document}</p><p className="muted">Registrado por {d.author}</p></section>
          {open && !d.costs.length && <div><button className="btn danger" disabled={busy} onClick={() => { if (confirm('Cancelar esta compra? Use só para corrigir um erro. O dinheiro volta ao caixa.')) void run(async () => { await api('POST', `/used/${d.id}/cancel`); void navigate('/usados'); }, 'Compra cancelada'); }}>Cancelar compra</button></div>}
        </div>
      </div>
    </>
  );
}

function AddCost({ onAdd, read, busy }: { onAdd: (body: object) => Promise<boolean>; read: ReturnType<typeof useAction>['run']; busy: boolean }) {
  const parts = useGet<Part[]>('/parts');
  const [kind, setKind] = useState<'part' | 'other' | null>(null);
  if (!kind) return <div className="actions"><button className="btn" onClick={() => setKind('part')}>Usar peça do estoque</button><button className="btn" onClick={() => setKind('other')}>Lançar outro gasto</button></div>;
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const v = formValues(e.currentTarget);
      if (kind === 'part') {
        const part = parts.data?.find((p) => p.id === Number(v.partId));
        const useReserved = !!part && Number(v.quantity) > part.quantity - part.reserved && Number(v.quantity) <= part.quantity;
        if (useReserved && !confirm(`${part.name} está separada para uma ordem aprovada. Usar mesmo assim?`)) return;
        return void onAdd({ kind, partId: Number(v.partId), quantity: Number(v.quantity), useReserved });
      }
      let amountCents = 0;
      void read(async () => { amountCents = readMoney(v, 'amountCents'); }).then((ok) => { if (ok) void onAdd({ kind, description: v.description, amountCents, method: v.method || null }); });
    }}>
      {kind === 'part' ? <div className="grid"><div className="field"><label htmlFor="cost-part">Peça</label><select id="cost-part" name="partId" required defaultValue=""><option value="">Escolha…</option>{parts.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id} disabled={!p.quantity}>{p.name}, custo {money(p.costCents)} ({p.quantity} em estoque{p.reserved > 0 && `, ${p.reserved} para ordens`})</option>)}</select></div>
        <Field label="Quantidade" name="quantity" type="number" min={1} max={999} required defaultValue={1} /></div>
        : <div className="grid"><Field label="Descrição" name="description" required maxLength={200} placeholder="Troca de vidro terceirizada" /><Field label="Valor em reais" name="amountCents" inputMode="decimal" required placeholder="0,00" /><PayMethod id="cost-method" label="Forma" /></div>}
      <div className="actions"><button className="btn primary" disabled={busy}>Lançar gasto</button><button type="button" className="btn" onClick={() => setKind(null)}>Descartar</button></div>
    </form>
  );
}
