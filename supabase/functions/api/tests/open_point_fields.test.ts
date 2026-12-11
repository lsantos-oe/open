// Ponto em aberto com frente, lado e tipo pela API — SQL real (PGlite).
//   deno test -A tests/open_point_fields.test.ts
// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertRejects } from "@std/assert";
import * as diary from "../services/diary.ts";
import { newHarness } from "./_pglite.ts";

Deno.test({ name: "[ponto em aberto] frente, lado e tipo", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const h = await newHarness();
  await h.db.exec(`
    create table phases (id uuid primary key default gen_random_uuid(), project_id uuid, name text, "order" int default 0, is_unassigned boolean default false);
    create table open_points (id uuid primary key default gen_random_uuid(), project_id uuid, incident_id uuid, title text, description text not null, status text default 'open',
      priority text default 'medium', owner text, owner_user_id uuid, due_date date, linked_entry_id uuid, linked_phase_id uuid, side text, kind text,
      created_by uuid, created_by_name text, created_by_avatar text, created_at timestamptz default now());
  `);
  const [{ id: proj }] = await h.q(`insert into projects (name) values ('A') returning id`);
  const [{ id: other }] = await h.q(`insert into projects (name) values ('B') returning id`);
  const [{ id: ph }] = await h.q(`insert into phases (project_id, name) values ($1, 'Fase 1') returning id`, [proj]);
  const [{ id: phOther }] = await h.q(`insert into phases (project_id, name) values ($1, 'Fase B') returning id`, [other]);
  const row = async (id: string) => (await h.q(`select linked_phase_id, side, kind from open_points where id = $1`, [id]))[0];

  await t.step("cria com frente, lado e tipo", async () => {
    const id = await h.run((c) => diary.createOpenPoint(c, { ProjectId: proj, Title: "VoBo Peru", LinkedPhaseId: ph, Side: "Client", Kind: "Blocker" }));
    const r = await row(id);
    assertEquals([r.linked_phase_id, r.side, r.kind], [ph, "client", "blocker"]);
  });

  await t.step("PATCH altera e limpa sem tocar no resto", async () => {
    const id = await h.run((c) => diary.createOpenPoint(c, { ProjectId: proj, Title: "Decidir escopo", Side: "Ploomes" }));
    await h.run((c) => diary.updateOpenPoint(c, id, { Kind: "Decision", LinkedPhaseId: ph }));
    assertEquals(Object.values(await row(id)), [ph, "ploomes", "decision"]);
    await h.run((c) => diary.updateOpenPoint(c, id, { Side: null, LinkedPhaseId: null }));
    assertEquals(Object.values(await row(id)), [null, null, "decision"]);
  });

  await t.step("recusa frente de outro projeto, frente em incidente e valores inválidos", async () => {
    await assertRejects(() => h.run((c) => diary.createOpenPoint(c, { ProjectId: proj, Title: "x", LinkedPhaseId: phOther })), Error, "não é uma fase deste projeto");
    const [{ id: inc }] = await h.q(`insert into incidents (title) values ('I') returning id`);
    await assertRejects(() => h.run((c) => diary.createOpenPoint(c, { IncidentId: inc, Title: "x", LinkedPhaseId: ph })), Error, "só vale para ponto de projeto");
    await assertRejects(() => h.run((c) => diary.createOpenPoint(c, { ProjectId: proj, Title: "x", Kind: "Urgente" })), Error, "Use um de");
  });
} });
