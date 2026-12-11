-- Pontos em aberto: lado responsável (quem precisa agir) e tipo. A frente (linked_phase_id) já existia.
alter table public.open_points
  add column if not exists side text check (side in ('ploomes', 'client', 'third_party')),
  add column if not exists kind text check (kind in ('blocker', 'decision', 'info'));
