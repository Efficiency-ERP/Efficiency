-- =====================================================================
-- V1, AI reading of documents. Design: docs/slices/slice-ai.md
-- Files kept with documents, what the AI read, and the supplier's wording
-- remembered. Nothing here calls the AI: the app's server does.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Files: a private bucket. Path: <who added it>/<random name>.<ext>
-- (not the company: it can be found or corrected after the upload)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp']);

-- ---------------------------------------------------------------------
-- attachments: a file, with or without a document. Without: it waits in
-- "À classer". Deleting a draft sends its file back there.
-- The company may be unknown at first: only the person who added the file
-- sees it, until the reading or a user gives the company.
-- ---------------------------------------------------------------------
create table public.attachments (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid references public.organizations(id) on delete cascade,   -- null = not known yet
  document_id      uuid references public.documents(id) on delete set null,
  storage_path     text not null unique,
  file_name        text not null,
  mime_type        text not null,
  size_bytes       int  not null check (size_bytes > 0),
  sha256           text not null,                    -- same file already added: warning
  check (document_id is null or organization_id is not null)
);
create index on public.attachments (organization_id);
create index on public.attachments (sha256);
create index on public.attachments (created_by) where organization_id is null;
create index on public.attachments (document_id);

-- The file itself never changes. Its company can, while it has no document.
-- Once its document is issued (or cancelled), the file stays with it.
create or replace function private.attachments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.document_id is not null
     and (tg_op = 'DELETE' or new.document_id is distinct from old.document_id)
     and exists (select 1 from public.organizations where id = old.organization_id)
     and exists (select 1 from public.documents where id = old.document_id and status <> 'draft') then
    raise exception 'attachments: the file of an issued document is kept';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if new.storage_path not like new.created_by::text || '/%' then
      raise exception 'attachments: a file is stored in the folder of the person who adds it';
    end if;
  else
    if (new.created_by, new.storage_path, new.mime_type, new.size_bytes, new.sha256)
         is distinct from (old.created_by, old.storage_path, old.mime_type, old.size_bytes, old.sha256) then
      raise exception 'attachments: a file cannot be changed, add another one';
    end if;
    if new.organization_id is distinct from old.organization_id
       and (new.organization_id is null or old.document_id is not null) then
      raise exception 'attachments: the company of a file changes only while it has no document';
    end if;
  end if;
  if new.document_id is not null
     and (select organization_id from public.documents where id = new.document_id) is distinct from new.organization_id then
    raise exception 'attachments: the file and the document must be in the same company';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.attachments
  for each row execute function private.attachments_guard();
create trigger touch before update on public.attachments
  for each row execute function private.touch_updated_at();
create trigger log after insert or update or delete on public.attachments
  for each row execute function private.log_change();

alter table public.attachments enable row level security;
create policy member_all on public.attachments for all to authenticated
  using (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())))
  with check (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())));

-- Stored files. Added in one's own folder; then read by whoever sees the row.
-- Removed before its row, unless the document is issued. A file without a row
-- (upload cut short) belongs to the person who sent it.
create or replace function private.attachment_exists(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments where storage_path = p_path)
$$;
create policy attachments_add on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and (exists (select 1 from public.attachments a where a.storage_path = objects.name)
              or ((storage.foldername(name))[1] = (select auth.uid())::text and not private.attachment_exists(name))));
create policy attachments_remove on storage.objects for delete to authenticated
  using (bucket_id = 'attachments'
         and (exists (select 1 from public.attachments a left join public.documents d on d.id = a.document_id
                       where a.storage_path = objects.name and coalesce(d.status, 'draft') = 'draft')
              or ((storage.foldername(name))[1] = (select auth.uid())::text and not private.attachment_exists(name))));

-- ---------------------------------------------------------------------
-- ai_readings: one row per attempt. Written by the app's server only
-- (service role), read by those who see the file. Kept when the file is
-- deleted, for the count. Its company is the file's.
-- ---------------------------------------------------------------------
create table public.ai_readings (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id),          -- given by the server
  updated_at       timestamptz not null default now(),
  organization_id  uuid references public.organizations(id) on delete cascade,   -- null = not known yet
  attachment_id    uuid references public.attachments(id) on delete set null,
  status           text not null default 'running' check (status in ('running','done','unusable','failed')),
  pages            int  not null check (pages > 0),
  credits          int  not null default 0,          -- pages counted, set by trigger
  usage            jsonb,                            -- tokens per model, for the real cost
  result           jsonb,                            -- what was read, the decisions and their probabilities
  error            text
);
create index on public.ai_readings (organization_id, created_at);
create index on public.ai_readings (attachment_id);

-- One credit per page of a finished reading. Free: a failed or unusable
-- file, and the first "Relire" of a file.
create or replace function private.ai_readings_credits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.credits := case when (select count(*) from public.ai_readings r
                               where r.attachment_id = new.attachment_id and r.id <> new.id
                                 and r.status = 'done') = 1
                        then 0 else new.pages end;
  elsif new.status <> 'done' then
    new.credits := 0;
  end if;
  return new;
end $$;
create trigger credits before insert or update of status on public.ai_readings
  for each row execute function private.ai_readings_credits();
create trigger touch before update on public.ai_readings
  for each row execute function private.touch_updated_at();

alter table public.ai_readings enable row level security;
create policy read on public.ai_readings for select to authenticated
  using (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())));

-- The company found or corrected on a file is also its readings'.
create or replace function private.ai_readings_follow_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_readings set organization_id = new.organization_id where attachment_id = new.id;
  return null;
end $$;
create trigger readings_follow after update of organization_id on public.attachments
  for each row when (new.organization_id is distinct from old.organization_id)
  execute function private.ai_readings_follow_file();

-- ---------------------------------------------------------------------
-- Documents: where they come from, and what the paper says on each line
-- ---------------------------------------------------------------------
alter table public.documents
  add column origin text not null default 'manual' check (origin in ('manual','ai','import','generated'));

alter table public.document_lines
  add column printed_code  text,                     -- the other party's code on their document
  add column printed_label text;                     -- and their wording

-- ---------------------------------------------------------------------
-- supplier_article_refs: several codes and wordings per article. The same
-- code and wording of a supplier mean one article: the latest choice wins.
-- ---------------------------------------------------------------------
-- Lower case, no accents, no punctuation: "Lait 1/2 écr." = "LAIT 1 2 ECR".
create or replace function private.normalize_label(p_text text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(
           translate(lower(p_text), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
           '[[:space:][:punct:]]+', ' ', 'g')), '')
$$;

alter table public.supplier_article_refs
  add column normalized_label text generated always as (private.normalize_label(raw_label)) stored,
  drop constraint supplier_article_refs_supplier_id_article_id_key;
create index on public.supplier_article_refs (supplier_id, article_id);
create unique index supplier_article_refs_meaning_key on public.supplier_article_refs
  (supplier_id, (lower(coalesce(supplier_code, ''))), (coalesce(normalized_label, '')))
  where supplier_code is not null or normalized_label is not null;

-- When a supplier's document is validated, what it printed is remembered
-- for the articles chosen.
create or replace function private.learn_supplier_refs()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.supplier_article_refs (tenant_id, supplier_id, article_id, supplier_code, raw_label)
  select distinct on (lower(coalesce(x.code, '')), coalesce(private.normalize_label(x.label), ''))
         o.tenant_id, new.contact_id, x.article_id, x.code, x.label
    from (select l.article_id, l.position, nullif(btrim(l.printed_code), '') as code,
                 nullif(btrim(l.printed_label), '') as label
            from public.document_lines l
           where l.document_id = new.id and l.article_id is not null) x
    join public.organizations o on o.id = new.organization_id
   where x.code is not null or private.normalize_label(x.label) is not null
   order by lower(coalesce(x.code, '')), coalesce(private.normalize_label(x.label), ''), x.position
  on conflict (supplier_id, (lower(coalesce(supplier_code, ''))), (coalesce(normalized_label, '')))
     where supplier_code is not null or normalized_label is not null
  do update set article_id = excluded.article_id
     where supplier_article_refs.article_id <> excluded.article_id;
  return null;
end $$;
create trigger learn_supplier_refs after update of status on public.documents
  for each row when (old.status = 'draft' and new.status = 'issued'
                     and new.flow = 'purchase' and new.contact_id is not null)
  execute function private.learn_supplier_refs();

grant execute on all functions in schema private to authenticated;
