import { CreditCard, DatabaseBackup, History, KeyRound, ListChecks, MessageCircle, Palette, Smartphone, Store } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { warrantyTerms, type BackupStatus, COMMISSION_BASE_LABEL, COMMISSION_BASES, creditBps, MAX_CARD_INSTALLMENTS, type NetworkStatus } from '../../shared/domain.ts';
import { PIX_KEY_LABEL, PIX_KEY_TYPES, pixKeyType } from '../../shared/pix.ts';
import { Link, useParams } from 'react-router';
import { useSession } from '../App.tsx';
import { api, ApiError, centsToInput, formatDateTime, formValues, percentToInput, readMoney, readPercent, useAction, useGet } from '../lib.ts';
import { program } from '../program.ts';
import { Qr } from '../Qr.tsx';
import { Alert, Area, Field, Loading, PageHead } from '../ui.tsx';
import { Appearance } from './Appearance.tsx';
import { Audit } from './Audit.tsx';
import { Messages } from './Messages.tsx';
import { Recovery } from './Recovery.tsx';
import { ServiceLists } from './ServiceLists.tsx';

const SECTIONS = [
  ['loja', 'Loja', Store], ['aparencia', 'Aparência', Palette], ['atendimento', 'Atendimento', ListChecks], ['cobranca', 'Cobrança', CreditCard], ['mensagens', 'Mensagens', MessageCircle],
  ['celulares', 'Celulares', Smartphone], ['backup', 'Backup', DatabaseBackup], ['seguranca', 'Segurança', KeyRound], ['mudancas', 'Mudanças', History],
] as const;

export function Settings() {
  const { user } = useSession();
  const { secao } = useParams();
  if (user.role !== 'admin') return <><PageHead title="Ajustes" /><div className="stack narrow"><Password /></div></>;
  const section = SECTIONS.find(([key]) => key === secao)?.[0] ?? 'loja';
  return (
    <>
      <PageHead title="Ajustes" />
      <div className="settings">
        <nav className="sections" aria-label="Seções dos ajustes">{SECTIONS.map(([key, label, Icon]) => (
          <Link key={key} to={`/ajustes/${key}`} className={key === section ? 'active' : undefined} aria-current={key === section ? 'page' : undefined}><Icon aria-hidden />{label}</Link>))}</nav>
        <div className="stack">{section === 'loja' ? <ShopForm /> : section === 'aparencia' ? <Appearance /> : section === 'atendimento' ? <ServiceLists /> : section === 'cobranca' ? <ChargeForm /> : section === 'mensagens' ? <Messages />
          : section === 'celulares' ? <NetworkAccess /> : section === 'backup' ? <Backup /> : section === 'seguranca' ? <><Password /><Recovery /></> : <Audit />}</div>
      </div>
    </>
  );
}

/** Loja e Cobrança são telas separadas do mesmo cadastro: cada uma envia o que mudou junto com o resto como está. */
function useShopForm() {
  const { shop, reload } = useSession();
  const { busy, error, run } = useAction();
  const submit = (read: (values: Record<string, string>) => object) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = formValues(e.currentTarget);
    void run(async () => {
      const { messages: _messages, reviewUrl: _reviewUrl, ...current } = shop;
      await api('PUT', '/admin/shop', { ...current, pixKeyType: shop.pixKey ? pixKeyType(shop.pixKey) : 'cnpj', ...values, ...read(values) });
      await reload();
    }, 'Alterações salvas');
  };
  return { shop, busy, error, submit };
}

function ShopForm() {
  const { shop, busy, error, submit } = useShopForm();
  return (
    <form className="card stack" onSubmit={submit((v) => ({ warrantyDays: Number(v.warrantyDays), saleWarrantyDays: Number(v.saleWarrantyDays), quoteDays: Number(v.quoteDays) }))}>
      <h2>Dados da loja</h2>
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} defaultValue={shop.name} error={error} />
        <Field label="Telefone" name="phone" type="tel" maxLength={30} defaultValue={shop.phone} error={error} />
        <Field label="Endereço" name="address" maxLength={200} defaultValue={shop.address} error={error} />
      </div>
      <h2>Prazos</h2>
      <div className="grid">
        <Field label="Garantia do conserto em dias" name="warrantyDays" type="number" min={0} max={3650} required defaultValue={shop.warrantyDays} error={error} />
        <Field label="Garantia da venda em dias" name="saleWarrantyDays" type="number" min={0} max={3650} required defaultValue={shop.saleWarrantyDays} hint="Sugerida em cada venda de balcão" error={error} />
        <Field label="Validade do orçamento em dias" name="quoteDays" type="number" min={0} max={365} required defaultValue={shop.quoteDays} hint="Use 0 para o orçamento não vencer" error={error} />
      </div>
      <Field label="Endereço do sistema na internet" name="publicUrl" type="url" placeholder="https://" defaultValue={shop.publicUrl} hint="Usado no link de acompanhamento enviado ao cliente" error={error} />
      <Area label="Condições impressas na ordem" name="terms" rows={5} maxLength={4000} defaultValue={shop.terms} error={error} />
      <Area label="Condições do termo de garantia" name="warrantyTerms" rows={9} maxLength={4000} defaultValue={warrantyTerms(shop)} hint="Apague tudo e salve para voltar ao texto do sistema. Confira com quem cuida da parte jurídica da loja." error={error} />
      <Alert error={error} />
      <div><button className="btn primary" disabled={busy}>Salvar</button></div>
    </form>
  );
}

const CARD_PARCELS = Array.from({ length: MAX_CARD_INSTALLMENTS - 1 }, (_, i) => i + 2);
function ChargeForm() {
  const { shop, busy, error, submit } = useShopForm();
  return (
    <form className="card stack" onSubmit={submit((v) => ({ diagnosticFeeCents: readMoney(v, 'diagnosticFeeCents'), debitFeeBps: readPercent(v, 'debitFeeBps'), creditFeeBps: readPercent(v, 'creditFeeBps'), installmentFees: CARD_PARCELS.map((n) => (v[`fee${n}`]?.trim() ? readPercent(v, `fee${n}`) : null)) }))}>
      <h2>Taxa da maquininha</h2>
      <p className="muted">O relatório desconta a taxa do lucro. Mudar o percentual vale para os próximos recebimentos.</p>
      <div className="grid">
        <Field label="Cartão de débito em %" name="debitFeeBps" inputMode="decimal" defaultValue={percentToInput(shop.debitFeeBps)} error={error} />
        <Field label="Cartão de crédito à vista em %" name="creditFeeBps" inputMode="decimal" defaultValue={percentToInput(shop.creditFeeBps)} error={error} />
      </div>
      <details open={shop.installmentFees.some((f) => f !== null)}><summary>Taxa do crédito parcelado</summary>
        <p className="muted">Copie da tabela da maquininha. Um campo vazio usa a taxa do número de parcelas anterior.</p>
        <div className="parcels">{CARD_PARCELS.map((n) => <Field key={n} label={`${n}x em %`} name={`fee${n}`} inputMode="decimal" placeholder={percentToInput(creditBps(shop, n))} defaultValue={shop.installmentFees[n - 2] == null ? '' : percentToInput(shop.installmentFees[n - 2]!)} error={error} />)}</div></details>
      <h2>Diagnóstico</h2>
      <div className="half"><Field label="Taxa de diagnóstico em reais" name="diagnosticFeeCents" inputMode="decimal" required defaultValue={centsToInput(shop.diagnosticFeeCents)}
        hint="Sugerida em cada nova ordem e cobrada só se o orçamento for recusado. Use 0,00 para não cobrar." error={error} /></div>
      <h2>Pix</h2>
      <div className="grid">
        <div className="field"><label htmlFor="pix-type">Tipo da chave Pix</label><select id="pix-type" name="pixKeyType" defaultValue={shop.pixKey ? pixKeyType(shop.pixKey) : 'cnpj'}>
          {PIX_KEY_TYPES.map((t) => <option key={t} value={t}>{PIX_KEY_LABEL[t]}</option>)}</select></div>
        <Field label="Chave Pix" name="pixKey" maxLength={100} autoComplete="off" defaultValue={shop.pixKey} hint="Aparece para o cliente. Deixe vazio para não usar Pix." error={error} />
        <Field label="Cidade da loja" name="pixCity" maxLength={60} defaultValue={shop.pixCity} hint="Exigida no código Pix" error={error} />
      </div>
      <h2>Comissão</h2>
      <div className="half field"><label htmlFor="commission-base">Calculada sobre</label><select id="commission-base" name="commissionBase" defaultValue={shop.commissionBase}>
        {COMMISSION_BASES.map((b) => <option key={b} value={b}>{COMMISSION_BASE_LABEL[b]}</option>)}</select><small>O percentual de cada pessoa fica em Funcionários. Mudanças valem para as próximas entregas.</small></div>
      <Alert error={error} />
      <div><button className="btn primary" disabled={busy}>Salvar</button></div>
    </form>
  );
}

function NetworkAccess() {
  const { data, error: loadError, reload, setData } = useGet<NetworkStatus | null>('/network');
  const { busy, error, run } = useAction();
  const set = (enabled: boolean) => run(async () => setData(await api('PUT', '/admin/network', { enabled })));
  return (
    <section className="card stack">
      <h2>Celulares na rede da loja</h2>
      {data === undefined ? <Loading error={loadError} retry={reload} /> : data === null ? <p className="muted">A demonstração só abre neste computador.</p> : <>
        <p>{data.enabled ? 'Ligado. Celulares no mesmo Wi-Fi abrem o sistema enquanto ele estiver aberto neste computador.' : 'Desligado. Ligue para ler o QR Code das etiquetas e tirar fotos com o celular.'}</p>
        {data.enabled && (data.url ? <div className="pix"><Qr text={data.url} label="QR Code do endereço do sistema" /><div className="stack"><p className="wrap"><strong>{data.url}</strong></p>
          <p className="muted">Reserve este endereço para o computador no roteador. Se ele mudar, as etiquetas já impressas deixam de abrir.</p></div></div>
          : <p className="alert" role="alert">Este computador está sem rede.</p>)}
        <p className="note">Use só no Wi-Fi da equipe, não no Wi-Fi dos clientes, porque a senha trafega sem criptografia. Se o Windows perguntar, permita o acesso em redes privadas.</p>
        {data.fixed ? <p className="muted">Definido pela variável HOST.</p>
          : <div><button className={data.enabled ? 'btn' : 'btn primary'} disabled={busy} onClick={() => void set(!data.enabled)}>{data.enabled ? 'Desligar acesso' : 'Ligar acesso'}</button></div>}
      </>}
      <Alert error={error} />
    </section>
  );
}

const fileLabel = (name: string) => {
  const [, before, y, m, d, time] = /(antes-de-restaurar-|ja-estava-aqui-)?(\d{4})-(\d{2})-(\d{2})(?:-(\d{6}))?\.(?:db|bancada)$/.exec(name) ?? [];
  if (before === 'ja-estava-aqui-') return `Cópia que já estava na pasta em ${d}/${m}/${y}, ${time?.slice(0, 2)}:${time?.slice(2, 4)}`;
  return before ? `Dados de antes da restauração de ${d}/${m}/${y}, ${time?.slice(0, 2)}:${time?.slice(2, 4)}` : `Cópia de ${d}/${m}/${y}`;
};

function Backup() {
  const { data, error: loadError, reload, setData } = useGet<BackupStatus | null>('/admin/backup');
  const { busy, error, run } = useAction();
  const [folder, setFolder] = useState('');
  const [chosen, setChosen] = useState('');
  const [secret, setSecret] = useState(false);
  useEffect(() => program?.onFolder(setFolder), []);
  const copy = (dir: string, password = '') => run(async () => { setData(await api('PUT', '/admin/backup/copy', { dir, password })); setFolder(''); });
  const protect = (password: string, message: string) => run(async () => { setData(await api('PUT', '/admin/backup/password', { password })); setSecret(false); }, message);
  /** Uma letra trocada tornaria as cópias inúteis, então a senha é digitada duas vezes. */
  const readSecret = (values: Record<string, string>) => { if (values.password !== values.again) throw new ApiError(0, 'As duas senhas estão diferentes.', { again: 'Digite a mesma senha.' }); return values.password ?? ''; };
  if (!data) return <section className="card stack"><h2>Backup</h2>{data === null ? <p className="muted">A demonstração não faz backup.</p> : <Loading error={loadError} retry={reload} />}</section>;
  const options = ([['local', 'Neste computador', data], ['copy', 'Segunda cópia', data.copy]] as const).filter(([, , place]) => place?.files.length);
  return (
    <section className="card stack">
      <h2>Backup</h2>
      <p>{data.last ? `Última cópia: ${formatDateTime(data.last)}` : 'Nenhuma cópia ainda'}. O sistema faz uma por dia e outra ao fechar o programa, e guarda as dos 7 últimos dias.</p>
      <p className="muted wrap">Pasta: {data.dir}</p>
      {data.error && <p className="alert" role="alert">A última tentativa falhou: {data.error}</p>}
      <div><button className="btn" disabled={busy} onClick={() => run(async () => setData(await api('POST', '/admin/backup')), 'Cópia feita')}>Fazer cópia agora</button></div>

      <h3>Segunda cópia</h3>
      {data.copy ? <>
        <p className="wrap">{data.copy.last ? `Última: ${formatDateTime(data.copy.last)}` : 'Ainda sem cópia'}, em {data.copy.dir}</p>
        {data.copy.error && <p className="alert" role="alert">{data.copy.error}</p>}
        <p className={data.copy.protected ? undefined : 'note'}>{data.copy.protected ? 'Protegida por senha. Quem achar o pendrive ou entrar na pasta não consegue ler os dados.' : 'Sem senha: quem pegar o pendrive ou entrar na pasta consegue ler os dados dos clientes.'}</p>
        {secret && <form className="stack" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { readSecret(values); }).then((ok) => { if (ok) void protect(values.password!, 'Segunda cópia protegida'); }); }}>
          <SecretFields error={error} required /><div className="actions"><button className="btn primary" disabled={busy}>Proteger cópias</button><button type="button" className="btn" onClick={() => setSecret(false)}>Descartar</button></div></form>}
        <div className="actions">{!secret && <button className={data.copy.protected ? 'btn' : 'btn primary'} disabled={busy} onClick={() => setSecret(true)}>{data.copy.protected ? 'Trocar a senha' : 'Proteger com senha'}</button>}
          {data.copy.protected && <button className="btn" disabled={busy} onClick={() => { if (confirm('Tirar a senha? As cópias da pasta voltam a poder ser lidas por qualquer pessoa.')) void protect('', 'Senha retirada'); }}>Tirar a senha</button>}
          <button className="btn" disabled={busy} onClick={() => { if (confirm('Parar de fazer a segunda cópia? Os arquivos que já estão lá continuam.')) void copy(''); }}>Parar segunda cópia</button></div>
      </> : <>
        <p className="note">Se este computador estragar, as cópias daqui se perdem junto. Escolha um pendrive ou uma pasta do OneDrive ou Google Drive. Os arquivos têm os dados dos clientes, então proteja com uma senha.</p>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { readSecret(values); }).then((ok) => { if (ok) void copy(folder.trim(), values.password); }); }}>
          <Field label="Pasta neste computador" name="dir" required maxLength={500} placeholder="E:\\Backup" value={folder} onChange={(e) => setFolder(e.target.value)} error={error} />
          <SecretFields error={error} />
          <div className="actions">{program && <button type="button" className="btn" onClick={() => program?.send('escolher-pasta')}>Escolher pasta</button>}<button className="btn primary" disabled={busy || !folder.trim()}>Usar esta pasta</button></div>
        </form></>}

      <h3>Restaurar</h3>
      {options.length ? <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const [source, name] = chosen.split('|');
        const { restorePassword: password } = formValues(e.currentTarget);
        if (!name || !confirm(`Trocar todos os dados pelos da ${fileLabel(name).toLowerCase()}? Os dados de agora são guardados antes, e todos precisam entrar de novo.`)) return;
        void run(async () => { await api('POST', '/admin/backup/restore', { source, name, password }); location.assign('/'); });
      }}>
        <div className="field"><label htmlFor="restore">Cópia</label><select id="restore" value={chosen} required onChange={(e) => setChosen(e.target.value)}><option value="">Escolha…</option>
          {options.map(([source, label, place]) => <optgroup key={source} label={label}>{place!.files.map((f) => <option key={f} value={`${source}|${f}`}>{fileLabel(f)}</option>)}</optgroup>)}</select></div>
        {data.copy?.locked.includes(chosen.split('|')[1] ?? '') && <div className="half"><Field label="Senha desta cópia" name="restorePassword" type="password" required autoComplete="off" hint="A senha usada quando a cópia foi feita" error={error} /></div>}
        <div><button className="btn danger" disabled={busy || !chosen}>Restaurar esta cópia</button></div>
      </form> : <p className="muted">Ainda não há cópias para restaurar.</p>}
      <Alert error={error} />
    </section>
  );
}

const SecretFields = ({ error, required }: { error: ApiError | null; required?: boolean }) => (
  <div className="stack tight"><div className="grid">
    <Field label={required ? 'Senha das cópias' : 'Senha das cópias (opcional)'} name="password" type="password" required={required} minLength={8} autoComplete="new-password" error={error} />
    <Field label="Repita a senha" name="again" type="password" required={required} autoComplete="new-password" error={error} /></div>
    <p className="muted">Anote e guarde fora deste computador. Sem ela, ninguém abre as cópias protegidas, nem nós. As cópias deste computador continuam sem senha.</p></div>
);

function Password() {
  const { busy, error, run } = useAction();
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const values = formValues(form);
      void run(async () => { await api('POST', '/password', values); form.reset(); }, 'Senha alterada');
    }}>
      <h2>Sua senha</h2>
      <div className="grid">
        <Field label="Senha atual" name="current" type="password" required autoComplete="current-password" error={error} />
        <Field label="Nova senha" name="password" type="password" required minLength={8} autoComplete="new-password" error={error} />
      </div>
      <Alert error={error} />
      <div><button className="btn" disabled={busy}>Trocar senha</button></div>
    </form>
  );
}
