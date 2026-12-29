import type { OrderDetail } from '../../shared/domain.ts';
import type { ApiError } from '../lib.ts';
import { Area, Field } from '../ui.tsx';

export function DeviceFields({ order, error }: { order?: OrderDetail; error: ApiError | null }) {
  return (
    <>
      <div className="grid">
        <Field label="Tipo de aparelho" name="deviceType" list="device-types" required maxLength={60} defaultValue={order?.deviceType} error={error} />
        <datalist id="device-types">{['Celular', 'Notebook', 'Computador', 'Tablet', 'Console', 'Impressora', 'TV'].map((t) => <option key={t} value={t} />)}</datalist>
        <Field label="Marca" name="brand" maxLength={60} defaultValue={order?.brand} error={error} />
        <Field label="Modelo" name="model" maxLength={100} defaultValue={order?.model} error={error} />
        <Field label="Número de série ou IMEI" name="serial" maxLength={100} defaultValue={order?.serial} error={error} />
      </div>
      <Area label="Defeito relatado" name="reportedIssue" required maxLength={1000} defaultValue={order?.reportedIssue} error={error} />
      <div className="grid">
        <Field label="Estado do aparelho" name="condition" maxLength={500} defaultValue={order?.condition} hint="Riscos, trincas, marcas de uso" error={error} />
        <Field label="Acessórios deixados" name="accessories" maxLength={300} defaultValue={order?.accessories} hint="Carregador, capa, chip" error={error} />
        <Field label="Previsão de entrega" name="dueDate" type="date" defaultValue={order?.dueDate ?? ''} error={error} />
      </div>
    </>
  );
}
