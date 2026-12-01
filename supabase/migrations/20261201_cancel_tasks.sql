-- ═══════════════════════════════════════════════════════════════════════════
-- Cancelar tarefas.
--
-- Uma tarefa cancelada sai do kanban, da tabela, da carga, do plano do projeto e dos números (progresso, atrasos,
-- relatórios), mas continua inteira na tabela entries — datas, responsáveis, comentários, subtarefas, vínculos,
-- dependências — e pode voltar: para a etapa em que estava ou para outra escolhida.
--
--   cancelled_at           quando foi cancelada (nula = tarefa normal; é isto que a esconde dos demais lugares)
--   cancelled_by           quem cancelou
--   cancel_reason          motivo, uma chave da lista do app (duplicate, scope_change, client_request, …)
--   cancel_note            detalhe livre (obrigatório no motivo "other")
--   cancelled_from_status  etapa que a tarefa tinha ao ser cancelada (a coluna status não é mexida)
--
-- Não há CHECK no motivo: a lista mora no app e pode crescer sem migração.
-- ═══════════════════════════════════════════════════════════════════════════

alter table entries add column if not exists cancelled_at           timestamptz;
alter table entries add column if not exists cancelled_by           uuid references profiles(id) on delete set null;
alter table entries add column if not exists cancel_reason          text;
alter table entries add column if not exists cancel_note            text;
alter table entries add column if not exists cancelled_from_status  text;

-- A lista de canceladas lê só estas linhas.
create index if not exists entries_cancelled_idx on entries(cancelled_at desc) where cancelled_at is not null;

-- ─── Avisos de vencimento do Discord: cancelada não vence ──────────────────
-- (mesma função da migração do Discord; só ganha o filtro de cancelada)

create or replace function public.discord_enqueue_due()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_count integer;
begin
  with t as (
    select e.id, e.name, e.planned_end, e.project_id, e.incident_id, e.owners, e.responsible_member_id
    from entries e
    left join projects pr on pr.id = e.project_id
    where e.type = 'task'
      and e.cancelled_at is null
      and e.planned_end in (v_today, v_today + 1)
      and coalesce(e.status, 'pending') <> 'done'
      and (e.project_id is null or coalesce(pr.archived, false) = false)
  ), ins as (
    insert into discord_outbox (user_id, kind, entry_id, task_name, link, ref_date)
    select p.id,
           case when t.planned_end = v_today then 'due_today' else 'due_tomorrow' end,
           t.id, t.name,
           case
             when t.project_id is not null then '/projects/' || t.project_id || '?task=' || t.id
             when t.incident_id is not null then '/support/' || t.incident_id || '?task=' || t.id
             else '/tasks?task=' || t.id
           end,
           t.planned_end
    from t
    cross join lateral unnest(public.discord_entry_members(t.owners, t.responsible_member_id, true)) as u(uid)
    join profiles p on p.id::text = u.uid
    where p.active
      and p.discord_user_id is not null
      and coalesce(p.discord_prefs->>'due', 'true') <> 'false'
    on conflict do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;

revoke all on function public.discord_enqueue_due() from public, anon, authenticated;
