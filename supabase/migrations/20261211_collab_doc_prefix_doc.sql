-- ═══════════════════════════════════════════════════════════════════════════
-- Documentos colaborativos da Documentação (textos de projeto e de cliente) não abriam.
--
-- O texto da documentação usa o id de documento "doc_<uuid>_body" (docFields.ts e collab_field_doc), mas o CHECK de
-- collab_doc_updates.doc_id, criado na migração do charter, só aceitava os prefixos project, incident, entry, client e
-- diary. Ao abrir o texto pela primeira vez, collab_init tentava gravar a semente, o banco recusava e o editor mostrava
-- "Não foi possível abrir o documento colaborativo".
--
-- Aqui o CHECK passa a aceitar também o prefixo "doc". Linhas existentes continuam válidas.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  c text;
begin
  -- o nome do CHECK nasce do banco; acha pelo conteúdo para não depender dele
  select conname into c
  from pg_constraint
  where conrelid = 'public.collab_doc_updates'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%doc_id ~%';
  if c is not null then
    execute format('alter table public.collab_doc_updates drop constraint %I', c);
  end if;
  alter table public.collab_doc_updates add constraint collab_doc_updates_doc_id_check
    check (doc_id ~ '^(project|incident|entry|client|diary|doc)_[0-9a-fA-F-]{36}_[a-z_]{1,40}$');
end $$;
