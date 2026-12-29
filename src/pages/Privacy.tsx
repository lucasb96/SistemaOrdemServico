import { Download, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { Customer } from '../../shared/domain.ts';
import { api, downloadFile, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

/** Pedidos do cliente sobre os próprios dados. */
export function Privacy({ customer, onErased }: { customer: Customer; onErased: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  return (
    <section className="card stack">
      <h2>Privacidade</h2>
      <p className="muted">Pela LGPD, o cliente pode pedir uma cópia do que a loja guarda sobre ele, ou pedir para apagar.</p>
      <div className="actions"><button className="btn" disabled={busy} onClick={() => void run(() => downloadFile(`/admin/customers/${customer.id}/export`, 'dados.zip'), 'Cópia salva na pasta Downloads')}><Download aria-hidden />Baixar cópia dos dados</button>
        {!open && <button className="btn quiet danger" onClick={() => setOpen(true)}><ShieldCheck aria-hidden />Apagar dados do cliente</button>}</div>
      {open && <div className="note stack"><p><strong>Isto não pode ser desfeito.</strong> Somem o nome, o telefone, o documento, as fotos, as assinaturas, o número de série e as anotações das ordens. O link de acompanhamento para de abrir. Valores, peças e datas continuam nos relatórios, sem ligação com a pessoa.</p>
        <p>Antes de apagar, veja se não há uma garantia em andamento. As cópias de segurança já feitas ainda guardam os dados, até serem trocadas pelas novas.</p>
        <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>O cliente pediu para apagar os dados</span></label>
        <div className="actions"><button className="btn danger" disabled={busy || !sure} onClick={() => void run(async () => { await api('POST', `/admin/customers/${customer.id}/erase`); await onErased(); }, 'Dados do cliente apagados')}>Apagar os dados de {customer.name}</button><button className="btn" onClick={() => { setOpen(false); setSure(false); }}>Manter</button></div></div>}
      <Alert error={error} />
    </section>
  );
}
