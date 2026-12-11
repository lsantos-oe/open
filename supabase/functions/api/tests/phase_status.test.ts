// Status por frente (saúde, situação, resumo, próximo passo, com quem está) pela API — SQL real (PGlite).
//   deno test -A tests/phase_status.test.ts
// deno-lint-ignore-file no-explicit-any
import { assertEquals, assertRejects } from "@std/assert";
import * as projects from "../services/projects.ts";
import { newHarness } from "./_pglite.ts";

Deno.test({ name: "[fase] status por frente", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const h = await newHarness();
  await h.db.exec(`
    create table phases (id uuid primary key default gen_random_uuid(), project_id uuid, name text, "order" int default 0, is_unassigned boolean default false, created_at timestamptz default now(),
      health text, situation text, status_summary text, next_step text, with_whom text[], status_updated_at timestamptz, status_updated_by uuid);
  `);
  const [{ id: proj }] = await h.q(`insert into projects (name) values ('Projeto de teste') returning id`);
  const [{ id: ph }] = await h.q(`insert into phases (project_id, name) values ($1, 'Fase 1') returning id`, [proj]);
  const row = async () => (await h.q(`select health, situation, status_summary, next_step, with_whom, status_updated_at, status_updated_by from phases where id = $1`, [ph]))[0];

  await t.step("grava o status e carimba quem/quando", async () => {
    await h.run((c) => projects.updatePhase(c, ph, {
      Health: "Yellow", Situation: "WaitingClient", StatusSummary: "  Aguardando acessos  ", NextStep: "Cliente libera o ambiente até 20/12", WithWhom: ["Client", "Ploomes"],
    }));
    const r = await row();
    assertEquals([r.health, r.situation, r.status_summary, r.next_step], ["yellow", "waiting_client", "Aguardando acessos", "Cliente libera o ambiente até 20/12"]);
    assertEquals(r.with_whom, ["client", "ploomes"]);
    assertEquals(r.status_updated_at !== null && r.status_updated_by !== null, true);
  });

  await t.step("null limpa o campo; o que não foi enviado fica como está", async () => {
    await h.run((c) => projects.updatePhase(c, ph, { Health: null, WithWhom: [] }));
    const r = await row();
    assertEquals([r.health, r.with_whom, r.situation], [null, null, "waiting_client"]);
  });

  await t.step("mudar só a ordem da fase não mexe no carimbo do status", async () => {
    await h.q(`update phases set status_updated_at = '2026-01-01', status_updated_by = null where id = $1`, [ph]);
    await h.run((c) => projects.updatePhase(c, ph, { Order: 3 }));
    const r = await row();
    assertEquals(new Date(r.status_updated_at).toISOString().startsWith("2026-01-01"), true);
  });

  await t.step("valores inválidos são recusados", async () => {
    await assertRejects(() => h.run((c) => projects.updatePhase(c, ph, { Health: "Purple" })), Error, "Use um de");
    await assertRejects(() => h.run((c) => projects.updatePhase(c, ph, { WithWhom: ["Client", "Client"] })), Error, "repete");
    await assertRejects(() => h.run((c) => projects.updatePhase(c, ph, { StatusSummary: "x".repeat(161) })), Error);
  });
} });
