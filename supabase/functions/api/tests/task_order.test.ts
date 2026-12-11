// Ordem de exibição das tarefas dentro da fase: PATCH Order e ReorderTasks — SQL real (PGlite).
//   deno test -A tests/task_order.test.ts
// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertRejects } from "@std/assert";
import * as tasks from "../services/tasks.ts";
import { newHarness } from "./_pglite.ts";

Deno.test({ name: "[tarefa] ordem dentro da fase", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const h = await newHarness();
  await h.db.exec(`
    create table phases (id uuid primary key default gen_random_uuid(), project_id uuid, name text, "order" int default 0, is_unassigned boolean default false, created_at timestamptz default now());
    alter table entries add column description text, add column client_id uuid, add column responsible_member_id uuid, add column owners jsonb,
      add column depends_on jsonb, add column duration_days int, add column duration_hours numeric, add column risk_flag text, add column status_override boolean,
      add column actual_start date, add column is_critical boolean, add column created_by uuid, add column updated_by uuid, add column last_activity_at timestamptz;
  `);
  const [{ id: proj }] = await h.q(`insert into projects (name) values ('Projeto de teste') returning id`);
  const [{ id: ph1 }] = await h.q(`insert into phases (project_id, name, "order") values ($1, 'Fase 1', 0) returning id`, [proj]);
  const [{ id: ph2 }] = await h.q(`insert into phases (project_id, name, "order") values ($1, 'Fase 2', 1) returning id`, [proj]);
  const mk = (name: string, PhaseId: string) =>
    h.run((c) => tasks.createTask(c, { Name: name, ProjectId: proj, PhaseId, Owners: [{ Name: "Bruno Teste" }] }));
  const [a, b, c, d] = [await mk("A", ph1), await mk("B", ph1), await mk("C", ph1), await mk("D", ph1)];
  const e = await mk("E", ph2);
  const names = async (phase: string) => (await h.q(`select name from entries where phase_id = $1 order by "order", id`, [phase])).map((r: any) => r.name).join("");
  const orders = async (phase: string) => (await h.q(`select "order" from entries where phase_id = $1 order by "order"`, [phase])).map((r: any) => r.order);

  await t.step("tarefas novas entram no fim", async () => assertEquals(await names(ph1), "ABCD"));

  await t.step("PATCH Order move uma tarefa e reajusta as outras (sem buracos nem repetição)", async () => {
    await h.run((x) => tasks.updateTask(x, d, { Order: 0 }));
    assertEquals(await names(ph1), "DABC");
    assertEquals(await orders(ph1), [0, 1, 2, 3]);
    await h.run((x) => tasks.updateTask(x, d, { Order: 2 }));
    assertEquals(await names(ph1), "ABDC");
  });

  await t.step("Order acima do total vai para o fim", async () => {
    await h.run((x) => tasks.updateTask(x, a, { Order: 99 }));
    assertEquals(await names(ph1), "BDCA");
  });

  await t.step("trocar de fase com Order entra na posição pedida da fase nova", async () => {
    await h.run((x) => tasks.updateTask(x, a, { PhaseId: ph2, Order: 0 }));
    assertEquals(await names(ph2), "AE");
    assertEquals(await names(ph1), "BDC");
  });

  await t.step("ReorderTasks com a lista completa define a ordem", async () => {
    const r = await h.run((x) => tasks.reorderTasks(x, { PhaseId: ph1, TaskIds: [c, d, b] }));
    assertEquals(await names(ph1), "CDB");
    assertEquals((r as any).Moved, 2); // BDC → CDB: D já estava no lugar
    assertEquals(await orders(ph1), [0, 1, 2]);
  });

  await t.step("ReorderTasks parcial: as citadas trocam de lugar entre si", async () => {
    await h.run((x) => tasks.reorderTasks(x, { PhaseId: ph1, TaskIds: [b, c] })); // C D B → B D C
    assertEquals(await names(ph1), "BDC");
  });

  await t.step("recusa tarefa de outra fase, repetida ou escopo ambíguo", async () => {
    await assertRejects(() => h.run((x) => tasks.reorderTasks(x, { PhaseId: ph1, TaskIds: [b, e] })), Error, "nesta fase");
    await assertRejects(() => h.run((x) => tasks.reorderTasks(x, { PhaseId: ph1, TaskIds: [b, b] })), Error, "repete");
    await assertRejects(() => h.run((x) => tasks.reorderTasks(x, { TaskIds: [b, c] })), Error, "PhaseId");
  });
} });
