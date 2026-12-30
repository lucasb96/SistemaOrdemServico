/** Horários marcados na loja e visitas no endereço do cliente. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { Appointment, User } from '../shared/domain.ts';
import { transaction } from './db.ts';
import { body, fail, idParam, now, queries, required, text } from './http.ts';

export const appointmentsOf = (db: DatabaseSync, where: string, ...args: (string | number)[]) => queries(db).all<Appointment>(
  `SELECT a.id, a.kind, a.name, a.phone, a.address, a.device_type deviceType, a.model, a.notes, a.day, a.time, a.technician_id technicianId, t.name technicianName, a.status, a.order_id orderId, a.notified_at notifiedAt, a.created_at createdAt, u.name author
   FROM appointments a JOIN users u ON u.id = a.user_id LEFT JOIN users t ON t.id = a.technician_id WHERE ${where}`, ...args);

/** Chamada ao abrir a ordem de quem tinha horário marcado. */
export function attendAppointment(db: DatabaseSync, id: number, orderId: number) {
  const a = appointmentsOf(db, 'a.id = ?', id)[0] ?? fail(400, 'Horário marcado não encontrado.');
  if (a.orderId) fail(409, 'Este horário já tem uma ordem.');
  queries(db).run("UPDATE appointments SET status = 'done', order_id = ? WHERE id = ?", orderId, id);
}

export function registerAppointmentRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, technicianName: (id: number) => string) {
  const { run } = queries(db);
  const schema = z.object({
    kind: z.enum(['shop', 'visit']), name: required(120), phone: text(30).refine((v) => { const n = v.replace(/\D/g, '').length; return n >= 10 && n <= 13; }, 'Informe o telefone com DDD.'),
    address: text(300).default(''), deviceType: text(60).default(''), model: text(100).default(''), notes: text(1000).default(''),
    day: z.iso.date('Escolha o dia.'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe a hora.'), technicianId: z.int().nullable().default(null),
  }).refine((v) => v.kind === 'shop' || v.address, { path: ['address'], message: 'Informe o endereço da visita.' });
  const find = (id: number) => appointmentsOf(db, 'a.id = ?', id)[0] ?? fail(404, 'Horário marcado não encontrado.');

  api.get('/appointments/:id', (c) => c.json(find(idParam(c))));
  api.post('/appointments', async (c) => {
    const v = await body(c, schema);
    if (v.technicianId) technicianName(v.technicianId);
    const id = Number(run('INSERT INTO appointments (user_id, kind, name, phone, address, device_type, model, notes, day, time, technician_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      c.var.user.id, v.kind, v.name, v.phone, v.address, v.deviceType, v.model, v.notes, v.day, v.time, v.technicianId, now()).lastInsertRowid);
    return c.json(find(id), 201);
  });
  api.put('/appointments/:id', async (c) => {
    const v = await body(c, schema);
    const id = idParam(c);
    transaction(db, () => {
      const before = find(id);
      if (before.status === 'done') fail(409, 'Este horário já foi atendido.');
      if (v.technicianId && v.technicianId !== before.technicianId) technicianName(v.technicianId);
      // Remarcar pede um aviso novo e traz de volta quem não veio.
      const moved = before.day !== v.day || before.time !== v.time;
      run(`UPDATE appointments SET kind = ?, name = ?, phone = ?, address = ?, device_type = ?, model = ?, notes = ?, day = ?, time = ?, technician_id = ?${moved ? ", status = 'open', notified_at = NULL" : ''} WHERE id = ?`,
        v.kind, v.name, v.phone, v.address, v.deviceType, v.model, v.notes, v.day, v.time, v.technicianId, id);
    });
    return c.json(find(id));
  });
  api.post('/appointments/:id/notices', (c) => {
    const { id, status } = find(idParam(c));
    if (status !== 'open') fail(409, 'Este horário já foi encerrado.');
    run('UPDATE appointments SET notified_at = ? WHERE id = ?', now(), id);
    return c.json(find(id), 201);
  });
  api.post('/appointments/:id/status', async (c) => {
    const { status } = await body(c, z.object({ status: z.enum(['open', 'done', 'missed', 'canceled']) }));
    const a = find(idParam(c));
    if (a.orderId && status !== 'done') fail(409, 'Este horário já tem uma ordem.');
    run('UPDATE appointments SET status = ? WHERE id = ?', status, a.id);
    return c.json(find(a.id));
  });
}
