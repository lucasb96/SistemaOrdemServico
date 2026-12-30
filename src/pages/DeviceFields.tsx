import { useState } from 'react';
import type { OrderDetail } from '../../shared/domain.ts';
import type { ApiError } from '../lib.ts';
import { Area, Field } from '../ui.tsx';
import { DeviceHistory } from './DeviceHistory.tsx';
import { ReadyText } from './ReadyText.tsx';

export function DeviceFields({ order, error }: { order?: Partial<Pick<OrderDetail, 'id' | 'deviceType' | 'brand' | 'model' | 'serial' | 'reportedIssue' | 'condition' | 'accessories' | 'dueDate'>> | undefined; error: ApiError | null }) {
  const [serial, setSerial] = useState('');
  return (
    <>
      <div className="grid">
        <Field label="Tipo de aparelho" name="deviceType" list="device-types" required maxLength={60} defaultValue={order?.deviceType} error={error} />
        <datalist id="device-types">{['Celular', 'Notebook', 'Computador', 'Tablet', 'Console', 'Impressora', 'TV'].map((t) => <option key={t} value={t} />)}</datalist>
        <Field label="Marca" name="brand" maxLength={60} defaultValue={order?.brand} error={error} />
        <Field label="Modelo" name="model" maxLength={100} defaultValue={order?.model} error={error} />
        <Field label="Número de série ou IMEI" name="serial" maxLength={100} defaultValue={order?.serial} hint="Mostra se o aparelho já passou pela loja" onChange={(e) => setSerial(e.target.value)} error={error} />
      </div>
      {serial && <DeviceHistory serial={serial} except={order?.id} />}
      <Area label="Defeito relatado" name="reportedIssue" required maxLength={1000} defaultValue={order?.reportedIssue} error={error} />
      <ReadyText kind="issue" name="reportedIssue" label="o defeito" />
      <div className="grid">
        <div className="stack tight"><Field label="Estado do aparelho" name="condition" maxLength={500} defaultValue={order?.condition} hint="Riscos, trincas, marcas de uso" error={error} />
          <ReadyText kind="condition" name="condition" label="o estado" /></div>
        <Field label="Acessórios deixados" name="accessories" maxLength={300} defaultValue={order?.accessories} hint="Carregador, capa, chip" error={error} />
        <Field label="Previsão de entrega" name="dueDate" type="date" defaultValue={order?.dueDate ?? ''} error={error} />
      </div>
    </>
  );
}
