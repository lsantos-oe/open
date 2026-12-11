// Tarefa criada já Em andamento/Concluída com datas reais próprias, e ponto em aberto editável — SQL real (PGlite).
//   deno test -A tests/task_actual_dates.test.ts
// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertRejects } from "@std/assert";
import * as tasks from "../services/tasks.ts";
import * as diary from "../services/diary.ts";
import { newHarness } from "./_pglite.ts";

Deno.test({ name: "[tarefa] datas reais na criação", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const h = await newHarness();
  await h.db.exec(`
    alter table incidents add column description text, add column owner jsonb, add column created_by uuid, add column updated_by uuid;
    alter table entries add column description text, add column client_id uuid, add column responsible_member_id uuid, add column owners jsonb,
      add column depends_on jsonb, add column duration_days int, add column duration_hours numeric, add column risk_flag text, add column status_override boolean,
      add column actual_start date, add column is_critical boolean, add column created_by uuid, add column updated_by uuid, add column last_activity_at timestamptz;
    create table open_points (id uuid primary key default gen_random_uuid(), project_id uuid, incident_id uuid, title text, description text not null, status text default 'open',
      priority text default 'medium', owner text, owner_user_id uuid, due_date date, linked_entry_id uuid, linked_phase_id uuid, side text, kind text, created_by uuid, created_by_name text, created_by_avatar text, created_at timestamptz default now());
  `);
  const [{ id: inc }] = await h.q(`insert into incidents (title) values ('Incidente de teste') returning id`);
  const create = (body: any) => h.run((c) => tasks.createTask(c, { Name: "Tarefa", IncidentId: inc, Owners: [{ Name: "Bruno Teste" }], ...body }));
  const row = async (id: string) => (await h.q(`select status, actual_start, actual_end from entries where id = $1`, [id]))[0];

  await t.step("Concluída sem datas: início e fim reais = hoje (como sempre foi)", async () => {
    const r = await row(await create({ Status: "Done" }));
    assertEquals([r.status, r.actual_start, r.actual_end], ["done", "2026-10-30", "2026-10-30"]);
  });

  await t.step("Concluída com ActualStart e ActualEnd: grava as datas informadas", async () => {
    const r = await row(await create({ Status: "Done", ActualStart: "2026-07-01", ActualEnd: "2026-07-08" }));
    assertEquals([r.actual_start, r.actual_end], ["2026-07-01", "2026-07-08"]);
  });

  await t.step("Concluída só com ActualEnd: o início acompanha o fim, nunca fica depois dele", async () => {
    const r = await row(await create({ Status: "Done", ActualEnd: "2026-07-08" }));
    assertEquals([r.actual_start, r.actual_end], ["2026-07-08", "2026-07-08"]);
  });

  await t.step("Em andamento com ActualStart: sem fim real", async () => {
    const r = await row(await create({ Status: "InProgress", ActualStart: "2026-10-01" }));
    assertEquals([r.status, r.actual_start, r.actual_end], ["in_progress", "2026-10-01", null]);
  });

  await t.step("datas reais fora de contexto são recusadas", async () => {
    await assertRejects(() => create({ ActualStart: "2026-07-01" }), Error, "ActualStart");
    await assertRejects(() => create({ Status: "InProgress", ActualEnd: "2026-07-08" }), Error, "ActualEnd");
    await assertRejects(() => create({ Status: "Done", ActualStart: "2026-07-09", ActualEnd: "2026-07-08" }), Error, "ActualEnd");
  });

  await t.step("ponto em aberto: editar mantém o ponto (e o id) e não mexe no que não foi enviado", async () => {
    const id = await h.run((c) => diary.createOpenPoint(c, { IncidentId: inc, Title: "Peru | VoBo", Priority: "High" }));
    await h.run((c) => diary.updateOpenPoint(c, id, { Title: "Peru | VoBo e dados de produção", DueDate: "2026-12-20" }));
    const [p] = await h.q(`select title, priority, due_date, status from open_points where id = $1`, [id]);
    assertEquals([p.title, p.priority, p.due_date, p.status], ["Peru | VoBo e dados de produção", "high", "2026-12-20", "open"]);
  });
} });
