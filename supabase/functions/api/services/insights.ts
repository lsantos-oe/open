// Leituras analíticas para agentes: status report (markdown) e carga por pessoa.
import type { Ctx } from "../lib/context.ts";
import { uiLink } from "../lib/context.ts";
import { notFound, validation } from "../lib/errors.ts";
import { getSet } from "../odata/entities.ts";
import { readCollection, readOne } from "../odata/read.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const STATUS_PT: Record<string, string> = {
  Pending: "Backlog",
  Todo: "To Do",
  InProgress: "Em andamento",
  Validation: "Validação",
  Done: "Concluído",
  Blocked: "Bloqueado",
  Backlog: "Backlog",
  Planning: "Planejamento",
};

const cell = (s: unknown) => String(s ?? "—").replace(/\|/g, "\\|").replace(/\n/g, " ");

const HEALTH_PT: Record<string, string> = { Green: "🟢 Verde", Yellow: "🟡 Amarelo", Red: "🔴 Vermelho" };
const SITUATION_PT: Record<string, string> = {
  InProduction: "Em produção",
  InDevelopment: "Em desenvolvimento",
  InValidation: "Em validação",
  WaitingClient: "Aguardando cliente",
  WaitingThirdParty: "Aguardando terceiro",
  OutOfScope: "Fora de escopo",
};
const KIND_PT: Record<string, string> = { Blocker: "Bloqueio", Decision: "Decisão", Info: "Informativo" };
const SIDE_PT: Record<string, string> = { Ploomes: "Ploomes", Client: "Cliente", ThirdParty: "Terceiro" };

export const REPORT_SECTIONS = ["statusByFront", "phases", "openPoints", "risks", "delays"] as const;
export type ReportSection = typeof REPORT_SECTIONS[number];

export interface StatusReportOpts {
  /** Nome de um modelo salvo do projeto (os mesmos da tela de status report): usa as seções e as frentes dele. */
  model?: string;
  /** Seções a incluir; sem isso: as do modelo, ou todas. */
  sections?: ReportSection[];
  /** Comentário do período, em Markdown (vem logo após o cabeçalho). */
  comment?: string;
  /** Só estas frentes (fases) nas seções por frente; sem isso: as do modelo, ou todas. */
  phaseIds?: string[];
}

/** Seções do modelo da tela → seções do relatório em Markdown. */
/** Parte da configuração de um modelo salvo que a API usa. */
interface ModelConfig {
  sections?: Record<string, unknown>;
  phaseIds?: unknown;
}

function modelSections(cfg: ModelConfig): ReportSection[] {
  const on = (k: string) => cfg?.sections?.[k] === true;
  const out: ReportSection[] = [];
  if (on("phaseStatus")) out.push("statusByFront");
  if (on("milestones") || on("plan")) out.push("phases");
  if (on("openPoints")) out.push("openPoints");
  if (on("risks")) out.push("risks");
  if (on("delayLog")) out.push("delays");
  return out;
}

export async function statusReport(ctx: Ctx, projectId: string, opts: StatusReportOpts = {}): Promise<string> {
  let sections: ReportSection[] = [...REPORT_SECTIONS];
  let phaseIds = opts.phaseIds;
  if (opts.model) {
    const rows = await ctx.tx<{ name: string; config: ModelConfig | null }[]>`
      select name, config from report_models where project_id = ${projectId} order by name`;
    const m = rows.find((r) => r.name.trim().toLowerCase() === opts.model!.trim().toLowerCase());
    if (!m) throw validation(`Modelo não encontrado neste projeto. Disponíveis: ${rows.map((r) => r.name).join(", ") || "nenhum"}.`, "model");
    sections = modelSections(m.config ?? {});
    const saved = m.config?.phaseIds;
    if (!phaseIds && Array.isArray(saved)) phaseIds = saved.filter((x): x is string => typeof x === "string");
  }
  if (opts.sections) sections = opts.sections;
  const has = (k: ReportSection) => sections.includes(k);
  const p = await readOne(ctx, getSet("Projects"), projectId, {
    expand: [
      { nav: "Clients", select: ["Name"] },
      {
        nav: "Phases",
        orderby: [{ path: ["Order"], desc: false }],
        expand: [{ nav: "Tasks", select: ["Name", "Type", "Status", "DueDate", "IsOverdue", "Responsible", "HiddenFromPlan", "Order"], orderby: [{ path: ["Order"], desc: false }], top: 200 }],
      },
      { nav: "Risks", select: ["Description", "Probability", "Impact", "Score", "Status", "Owner"], top: 20 },
      { nav: "DelayLogs", select: ["TaskName", "Days", "Responsibility", "Description", "CreatedAt"], top: 10 },
      { nav: "OpenPoints", select: ["Title", "Description", "Status", "Owner", "DueDate", "IsOverdue", "Side", "Kind", "LinkedPhaseId", "DaysOpen"], filter: undefined, top: 30 },
    ],
  }) as Row;
  if (!p) throw notFound();
  const lines: string[] = [];
  lines.push(`# Status report — ${p.Name}`);
  lines.push("");
  lines.push(`**Clientes:** ${(p.Clients ?? []).map((c: Row) => c.Name).join(", ") || "—"}  `);
  lines.push(`**Líder:** ${p.Pm ?? "—"} · **Status:** ${STATUS_PT[p.Status] ?? p.Status} · **Progresso:** ${p.Progress ?? 0}%  `);
  lines.push(`**Início:** ${p.PlannedStart ?? "—"} · **Fim planejado:** ${p.PlannedEnd ?? "—"} · **Go-live:** ${p.GoLiveDate ?? "—"}  `);
  if (p.VarianceDays != null) lines.push(`**Desvio vs. baseline:** ${p.VarianceDays > 0 ? "+" : ""}${p.VarianceDays} dia(s) útil(eis)${p.IsDelayed ? " ⚠️ atrasado" : ""}  `);
  lines.push(`**Tarefas atrasadas:** ${p.OverdueCount ?? 0}  `);
  lines.push(`[Abrir no Open](${uiLink.project(projectId)})`);
  lines.push("");
  if (opts.comment?.trim()) lines.push("## Comentário do período", opts.comment.trim(), "");
  const inFront = (ph: Row) => !phaseIds || phaseIds.includes(ph.Id);
  const withStatus = !has("statusByFront") ? [] : (p.Phases ?? []).filter((ph: Row) =>
    inFront(ph) && !ph.IsUnassigned && (ph.Health || ph.Situation || ph.StatusSummary || ph.NextStep || (ph.WithWhom ?? []).length));
  if (withStatus.length) {
    lines.push("## Status por frente");
    lines.push("| Frente | Saúde | Situação | Resumo | Próximo passo | Com quem está |");
    lines.push("|---|---|---|---|---|---|");
    for (const ph of withStatus) {
      lines.push(`| ${cell(ph.Name)} | ${HEALTH_PT[ph.Health] ?? "—"} | ${SITUATION_PT[ph.Situation] ?? "—"} | ${cell(ph.StatusSummary)} | ${cell(ph.NextStep)} | ${(ph.WithWhom ?? []).map((w: string) => SIDE_PT[w] ?? w).join(" → ") || "—"} |`);
    }
    lines.push("");
  }
  if (has("phases")) lines.push("## Fases");
  for (const ph of has("phases") ? p.Phases ?? [] : []) {
    if (ph.IsUnassigned || !inFront(ph)) continue;
    const tasks = (ph.Tasks ?? []).filter((t: Row) => !t.HiddenFromPlan);
    const done = tasks.filter((t: Row) => t.Status === "Done").length;
    lines.push(`### ${ph.Name} (${done}/${tasks.length})`);
    if (!tasks.length) continue;
    lines.push("| Entrega | Responsável | Prazo | Etapa |");
    lines.push("|---|---|---|---|");
    for (const t of tasks) {
      lines.push(`| ${cell(t.Name)}${t.Type === "Milestone" ? " ◆" : ""} | ${cell(t.Responsible)} | ${cell(t.DueDate)}${t.IsOverdue ? " ⚠️" : ""} | ${STATUS_PT[t.Status] ?? t.Status} |`);
    }
  }
  const risks = !has("risks") ? [] : (p.Risks ?? []).filter((r: Row) => (r.Status ?? "open") !== "closed");
  if (risks.length) {
    lines.push("", "## Riscos", "| Risco | P × I | Responsável |", "|---|---|---|");
    for (const r of risks) lines.push(`| ${cell(r.Description)} | ${r.Probability ?? "—"} × ${r.Impact ?? "—"} (${r.Score ?? "—"}) | ${cell(r.Owner)} |`);
  }
  const ops = !has("openPoints") ? [] : (p.OpenPoints ?? []).filter((o: Row) =>
    o.Status === "Open" && (!phaseIds || !o.LinkedPhaseId || phaseIds.includes(o.LinkedPhaseId)));
  if (ops.length) {
    lines.push("", "## Pontos em aberto");
    const frontName = new Map((p.Phases ?? []).map((ph: Row) => [ph.Id, ph.Name]));
    for (const o of ops) {
      const tags = [KIND_PT[o.Kind], o.Side ? `lado: ${SIDE_PT[o.Side] ?? o.Side}` : "", frontName.get(o.LinkedPhaseId), o.DaysOpen != null ? `${o.DaysOpen}d em aberto` : ""].filter(Boolean);
      lines.push(`- ${o.Title}${o.Owner ? ` — ${o.Owner}` : ""}${o.DueDate ? ` (até ${o.DueDate}${o.IsOverdue ? " ⚠️" : ""})` : ""}${tags.length ? ` [${tags.join(" · ")}]` : ""}`);
      const desc = String(o.Description ?? "").trim();
      if (desc) for (const l of desc.split(/\r?\n/)) if (l.trim()) lines.push(`  > ${l.trim()}`);
    }
  }
  if (has("delays") && (p.DelayLogs ?? []).length) {
    lines.push("", "## Atrasos registrados");
    for (const d of p.DelayLogs) lines.push(`- ${d.TaskName}: ${d.Days > 0 ? "+" : ""}${d.Days}d (${d.Responsibility}) — ${d.Description ?? ""}`);
  }
  return lines.join("\n");
}

export interface WorkloadFilter {
  projectId?: string;
  incidentId?: string;
  from?: string;
  to?: string;
}

/** Carga por executor: tarefas abertas por etapa, atrasadas, paradas e dias planejados no período. */
export async function workload(ctx: Ctx, f: WorkloadFilter) {
  const page = await readCollection(ctx, getSet("Tasks"), {
    select: ["Id", "Status", "IsOverdue", "IsStalled", "DurationDays", "Owners", "DueDate", "Type"],
    top: 200,
  }, {
    where: (a, params) => {
      const parts = [`${a}.type = 'task'`];
      if (f.projectId) parts.push(`${a}.project_id = ${params.add(f.projectId)}::uuid`);
      if (f.incidentId) parts.push(`${a}.incident_id = ${params.add(f.incidentId)}::uuid`);
      if (f.from) parts.push(`coalesce(${a}.planned_end, ${a}.planned_date) >= ${params.add(f.from)}::date`);
      if (f.to) parts.push(`coalesce(${a}.planned_start, ${a}.planned_date) <= ${params.add(f.to)}::date`);
      return parts.join(" and ");
    },
  });
  const people = new Map<string, Row>();
  for (const t of page.rows as Row[]) {
    for (const o of (t.Owners ?? []) as Row[]) {
      if ((o.Kind ?? "Executor") !== "Executor") continue;
      const key = o.UserId ?? `texto:${o.Name}`;
      const p = people.get(key) ?? { UserId: o.UserId ?? null, Name: o.Name, Open: 0, Done: 0, Overdue: 0, Stalled: 0, PlannedDays: 0, ByStatus: {} as Record<string, number> };
      p.ByStatus[t.Status] = (p.ByStatus[t.Status] ?? 0) + 1;
      if (t.Status === "Done") p.Done++;
      else {
        p.Open++;
        p.PlannedDays += t.DurationDays ?? 0;
      }
      if (t.IsOverdue) p.Overdue++;
      if (t.IsStalled) p.Stalled++;
      people.set(key, p);
    }
  }
  const total = [...people.values()].reduce((s, p) => s + p.Open, 0) || 1;
  return [...people.values()]
    .map((p): Row => ({ ...p, SharePct: Math.round((p.Open / total) * 100) }))
    .sort((a, b) => b.Open - a.Open);
}
