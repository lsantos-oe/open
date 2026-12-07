// Incidente novo com tarefa-espelho da resolução — SQL real num Postgres em memória (PGlite).
//   deno test -A tests/incident_mirror.test.ts
// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals, assertRejects } from "@std/assert";
import * as incidents from "../services/incidents.ts";
import { A, C, newHarness } from "./_pglite.ts";

Deno.test({ name: "[incidente] tarefa-espelho da resolução", sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  const h = await newHarness();
  // colunas que o schema enxuto dos outros testes não tem e que criar incidente/tarefa gravam
  await h.db.exec(`
    alter table incidents add column description text, add column owner jsonb, add column created_by uuid, add column updated_by uuid;
    alter table entries add column description text, add column client_id uuid, add column responsible_member_id uuid, add column owners jsonb,
      add column depends_on jsonb, add column duration_days int, add column duration_hours numeric, add column risk_flag text, add column status_override boolean,
      add column actual_start date, add column is_critical boolean, add column created_by uuid, add column updated_by uuid, add column last_activity_at timestamptz;
    create table incident_projects (incident_id uuid references incidents(id) on delete cascade, project_id uuid references projects(id) on delete cascade);
  `);
  const create = (body: any) => h.run((c) => incidents.createIncident(c, body));
  const tasksOf = (id: string) => h.q(`select * from entries where incident_id = $1`, [id]);
  const base = { Title: "Integração com ERP parada", Priority: "High", Impact: "High", Owner: { Name: "Bruno Teste" }, ClientIds: [C[0]] };

  await t.step("MirrorTask=true: nasce uma tarefa no incidente com o mesmo responsável, prazo e descrição", async () => {
    const id = await create({ ...base, Description: "ERP não sincroniza pedidos", Deadline: "2026-12-18", MirrorTask: true });
    const rows = await tasksOf(id);
    assertEquals(rows.length, 1);
    const r = rows[0];
    assertEquals([r.name, r.type, r.incident_id, r.project_id], ["Resolver incidente: Integração com ERP parada", "task", id, null]);
    assertEquals([r.description, r.responsible], ["ERP não sincroniza pedidos", "Bruno Teste"]);
    assertEquals(r.owners.map((o: any) => [o.name, o.kind]), [["Bruno Teste", "executor"]]);
    // hoje (2026-10-30 no harness) é antes do prazo: começa hoje e termina no prazo
    assertEquals([r.planned_start, r.planned_end], ["2026-10-30", "2026-12-18"]);
  });

  await t.step("prazo já vencido: começa e termina no prazo", async () => {
    const id = await create({ ...base, Deadline: "2026-10-01", MirrorTask: true });
    const [r] = await tasksOf(id);
    assertEquals([r.planned_start, r.planned_end], ["2026-10-01", "2026-10-01"]);
  });

  await t.step("sem prazo: a tarefa nasce sem datas", async () => {
    const id = await create({ ...base, MirrorTask: true });
    const [r] = await tasksOf(id);
    assertEquals([r.planned_start, r.planned_end], [null, null]);
  });

  await t.step("MirrorTask=false ou omitido: nenhuma tarefa", async () => {
    assertEquals((await tasksOf(await create({ ...base, MirrorTask: false }))).length, 0);
    assertEquals((await tasksOf(await create({ ...base }))).length, 0);
  });

  await t.step("prévia (dry-run) não grava nada, nem o incidente nem a tarefa", async () => {
    const before = (await h.q(`select count(*)::int n from entries`))[0].n;
    await h.run((c) => incidents.createIncident(c, { ...base, MirrorTask: true }), { dryRun: true });
    assertEquals((await h.q(`select count(*)::int n from entries`))[0].n, before);
  });

  await t.step("Owner inválido derruba tudo (incidente e tarefa na mesma transação)", async () => {
    const before = (await h.q(`select count(*)::int n from incidents`))[0].n;
    await assertRejects(() => create({ ...base, Owner: { ContactId: "00000000-0000-4000-8000-0000000000ff" }, MirrorTask: true }));
    assertEquals((await h.q(`select count(*)::int n from incidents`))[0].n, before);
  });

  assert(A);
}});
