-- Purpose: files in the media storage bucket can be read and added only by their owner.
--   Part 1, in one all-or-nothing block:
--     a. INSERT policy "Users can upload to their own media folder": a signed-in user may
--        add files to media only under <their user id>/.
--     b. SELECT policy "Users can view their own media": a signed-in user may read a file
--        of media when it is in their own folder, or when they are its recorded owner
--        (older files have no folder).
--     c. The general SELECT and INSERT policies these two replace are dropped. One that
--        also serves other buckets is kept for those buckets and narrowed to exclude
--        media.
--     d. The bucket is set to private, so files open only through signed addresses.
--   Part 2: a read-only summary.
--
-- APPLY ORDER: C5, the LAST file. After C4 (20261125_04), and only AFTER the version of
-- the app that uploads to <user id>/<random name> and shows files through signed
-- addresses is deployed to production. An older version can neither upload nor show
-- files once this has run.
--
-- Apply by hand in the Supabase SQL editor. Idempotent: running it twice changes
-- nothing. Deletes no row and no file, and never changes a bookmark or an object. The
-- DELETE policy of C4 is not touched.
--
-- What it leaves alone and reports instead:
--   - A file with no recorded owner that a bookmark still uses could not be opened any
--     more. If there is one, only the INSERT part is applied: the read policies and the
--     bucket stay as they are. Fix those files (supabase/README.md), then run this again.
--   - Any policy on storage.objects whose text is not one of the known general forms. It
--     is listed in the summary: a permissive one adds access on top of the two above.
--
-- If the SQL editor role lacks a privilege on storage, the whole block is undone and a
-- notice says so: use the dashboard steps in supabase/README.md, then run only the
-- summary query. The editor may not show notices, so trust the summary: compare its
-- "actual" column with "expected".

begin;

do $$
declare
  c_prefix constant text := '/storage/v1/object/public/media/';
  c_insert_name constant text := 'Users can upload to their own media folder';
  c_select_name constant text := 'Users can view their own media';
  c_folder constant text := '(storage.foldername(name))[1] = (select auth.uid())::text';
  v_owner text := '';
  v_blocking bigint;
  v_other_buckets bigint;
  v_p record;
  v_expr text;
  v_norm text;
  v_clause text;
begin
  if not exists (select 1 from storage.buckets where id = 'media') then
    raise notice 'storage: bucket media not found (or not visible to this role): NOTHING changed; ask the owner';
    return;
  end if;

  -- The recorded owner: owner_id (text) today, the older owner column (uuid) on old rows.
  if exists (select 1 from pg_attribute
              where attrelid = 'storage.objects'::regclass and attname = 'owner_id' and not attisdropped) then
    v_owner := v_owner || ' or owner_id = (select auth.uid())::text';
  end if;
  if exists (select 1 from pg_attribute
              where attrelid = 'storage.objects'::regclass and attname = 'owner' and not attisdropped) then
    v_owner := v_owner || ' or owner = (select auth.uid())';
  end if;
  if v_owner = '' then
    raise notice 'storage.objects has neither owner_id nor owner: NOTHING changed; ask the owner';
    return;
  end if;

  -- Files with no recorded owner that a bookmark uses and that are not in that user's
  -- folder. A stored address with percent-encoded characters cannot be compared by name,
  -- so it counts as using every such file: that can only make this step more careful.
  select count(*) into v_blocking
    from storage.objects o
   where o.bucket_id = 'media'
     and nullif(to_jsonb(o) ->> 'owner_id', '') is null
     and nullif(to_jsonb(o) ->> 'owner', '') is null
     and exists (
       select 1
         from public.bookmarks b
        cross join lateral (
          select regexp_replace(substring(b.media_url from position(c_prefix in b.media_url) + length(c_prefix)),
                                '[?#].*$', '') as path) n
        where position(c_prefix in b.media_url) > 0
          and (n.path = o.name or position('%' in n.path) > 0)
          and (storage.foldername(o.name))[1] is distinct from b.user_id::text);

  select count(*) into v_other_buckets from storage.buckets where id <> 'media';

  -- Everything that changes something is in this inner block: a missing privilege undoes
  -- all of it, never a part.
  begin
    -- a, b: the two owner policies come first, before anything is dropped.
    for v_p in
      select * from (values
        (c_insert_name, 'INSERT', 'bucket_id = ''media'' and ' || c_folder),
        (c_select_name, 'SELECT', 'bucket_id = ''media'' and (' || c_folder || v_owner || ')')
      ) as t(policyname, cmd, expr)
    loop
      if v_p.cmd = 'SELECT' and v_blocking > 0 then
        continue;
      end if;
      v_clause := case when v_p.cmd = 'INSERT' then 'with check' else 'using' end;

      if exists (select 1 from pg_policies pp
                  where pp.schemaname = 'storage' and pp.tablename = 'objects'
                    and pp.policyname = v_p.policyname and pp.cmd = v_p.cmd
                    and pp.permissive = 'PERMISSIVE') then
        execute format('alter policy %I on storage.objects to authenticated %s (%s)',
                       v_p.policyname, v_clause, v_p.expr);
        raise notice 'storage.objects: policy "%" already existed: its text is set again', v_p.policyname;
      elsif exists (select 1 from pg_policies pp
                     where pp.schemaname = 'storage' and pp.tablename = 'objects'
                       and pp.policyname = v_p.policyname) then
        raise exception 'storage.objects: a policy named "%" exists but is not a permissive % policy: NOTHING changed; rename or remove it first',
          v_p.policyname, v_p.cmd;
      else
        execute format('create policy %I on storage.objects for %s to authenticated %s (%s)',
                       v_p.policyname, v_p.cmd, v_clause, v_p.expr);
        raise notice 'storage.objects: created % policy "%"', v_p.cmd, v_p.policyname;
      end if;
    end loop;

    -- c: the general policies, recognised by their exact text (spaces and brackets
    -- ignored), not by name. Anything else is left alone and listed in the summary.
    for v_p in
      select pp.policyname, pp.cmd, pp.qual, pp.with_check
        from pg_policies pp
       where pp.schemaname = 'storage' and pp.tablename = 'objects'
         and pp.permissive = 'PERMISSIVE' and pp.cmd in ('SELECT', 'INSERT')
         and pp.policyname not in (c_insert_name, c_select_name)
       order by pp.policyname
    loop
      if v_p.cmd = 'SELECT' and v_blocking > 0 then
        continue;
      end if;
      v_expr := coalesce(case when v_p.cmd = 'INSERT' then v_p.with_check else v_p.qual end, 'true');
      v_norm := lower(regexp_replace(v_expr, '[\s()]', '', 'g'));

      if v_norm in ('bucket_id=''media''::text',
                    'bucket_id=''media''::textandauth.role=''authenticated''::text',
                    'auth.role=''authenticated''::textandbucket_id=''media''::text')
         or (v_norm in ('true', 'auth.role=''authenticated''::text') and v_other_buckets = 0) then
        execute format('drop policy %I on storage.objects', v_p.policyname);
        raise notice 'storage.objects: dropped % policy "%" (was: %)', v_p.cmd, v_p.policyname, v_expr;
      elsif v_norm in ('true', 'auth.role=''authenticated''::text') then
        v_clause := case when v_p.cmd = 'INSERT' then 'with check' else 'using' end;
        execute format('alter policy %I on storage.objects %s ((%s) and bucket_id <> ''media'')',
                       v_p.policyname, v_clause, v_expr);
        raise notice 'storage.objects: % policy "%" no longer covers media; it still covers the other % bucket(s)',
          v_p.cmd, v_p.policyname, v_other_buckets;
      end if;
    end loop;

    -- d: the bucket.
    if v_blocking > 0 then
      raise notice 'storage: % file(s) in media have no recorded owner but a bookmark uses them: read policies and bucket NOT changed; see supabase/README.md, then run this file again', v_blocking;
    else
      update storage.buckets set public = false where id = 'media' and public;
      -- Row level security can turn an update into a silent no-op, so look again.
      if exists (select 1 from storage.buckets where id = 'media' and public) then
        raise insufficient_privilege using message = 'the media bucket could not be updated';
      end if;
      raise notice 'storage: bucket media is private';
    end if;
  exception when insufficient_privilege then
    raise notice 'storage: this role lacks a privilege (%): NOTHING changed by this file; use the dashboard steps in supabase/README.md', sqlerrm;
  end;
end $$;

commit;

-- Read-only summary. The SQL editor may hide NOTICE lines and shows only the last result
-- set. It reads the live state, so it is also the check after the dashboard steps.
with objects as (
  select o.name,
         (storage.foldername(o.name))[1] as folder,
         coalesce(nullif(to_jsonb(o) ->> 'owner_id', ''), nullif(to_jsonb(o) ->> 'owner', '')) as owner
    from storage.objects o
   where o.bucket_id = 'media'
), used as (
  select b.user_id::text as user_id,
         regexp_replace(substring(b.media_url from position('/storage/v1/object/public/media/' in b.media_url) + 32),
                        '[?#].*$', '') as path
    from public.bookmarks b
   where position('/storage/v1/object/public/media/' in b.media_url) > 0
), policies as (
  select pp.policyname, pp.cmd, pp.roles, pp.qual, pp.with_check,
         lower(regexp_replace(coalesce(case when pp.cmd = 'INSERT' then pp.with_check else pp.qual end, 'true'),
                              '[\s()]', '', 'g')) as norm
    from pg_catalog.pg_policies pp
   where pp.schemaname = 'storage' and pp.tablename = 'objects' and pp.permissive = 'PERMISSIVE'
), general as (
  select policyname, cmd from policies
   where norm in ('true', 'auth.role=''authenticated''::text', 'bucket_id=''media''::text',
                  'bucket_id=''media''::textandauth.role=''authenticated''::text',
                  'auth.role=''authenticated''::textandbucket_id=''media''::text')
)
select item, actual, expected
  from (values
    (1, 'C5 fully applied',
        (coalesce((select not public from storage.buckets where id = 'media'), false)
         and exists (select 1 from policies where cmd = 'SELECT' and policyname = 'Users can view their own media')
         and exists (select 1 from policies where cmd = 'INSERT' and policyname = 'Users can upload to their own media folder')
         and not exists (select 1 from general))::text,
        'true (false: a row below says which part is missing)'),
    (2, 'bucket media is public',
        coalesce((select public::text from storage.buckets where id = 'media'), 'bucket not found'),
        'false'),
    (3, 'row level security on storage.objects',
        (select relrowsecurity::text from pg_catalog.pg_class where oid = 'storage.objects'::regclass),
        'true'),
    (4, 'SELECT policy "Users can view their own media"',
        coalesce((select roles::text || ' ' || qual from policies
                   where cmd = 'SELECT' and policyname = 'Users can view their own media'), 'missing'),
        'roles {authenticated}; bucket_id = media AND (first folder, owner_id or owner is auth.uid())'),
    (5, 'INSERT policy "Users can upload to their own media folder"',
        coalesce((select roles::text || ' ' || with_check from policies
                   where cmd = 'INSERT' and policyname = 'Users can upload to their own media folder'), 'missing'),
        'roles {authenticated}; bucket_id = media AND first folder is auth.uid()'),
    (6, 'DELETE policy "Users can delete their own media" (from C4)',
        (exists (select 1 from policies
                  where cmd = 'DELETE' and policyname = 'Users can delete their own media'))::text,
        'true (false: apply C4)'),
    (7, 'general policies that still cover media',
        coalesce((select string_agg(policyname || ' [' || cmd || ']', '; ' order by policyname) from general), 'none'),
        'none'),
    (8, 'other permissive policies on storage.objects (review each one)',
        coalesce((select string_agg(policyname || ' [' || cmd || '] '
                                    || coalesce('using ' || qual, '') || coalesce(' check ' || with_check, ''),
                                    '; ' order by policyname)
                    from policies
                   where policyname not in ('Users can view their own media',
                                            'Users can upload to their own media folder',
                                            'Users can delete their own media')
                     and policyname not in (select policyname from general)), 'none'),
        'none, or only policies that cannot match bucket media (another bucket_id, or bucket_id <> media)'),
    (9, 'media files with no recorded owner that a bookmark uses',
        (select count(*)::text from objects o
          where o.owner is null
            and exists (select 1 from used u
                         where (u.path = o.name or position('%' in u.path) > 0)
                           and o.folder is distinct from u.user_id)),
        '0 (more: the read policies and the bucket were left as they were; see supabase/README.md)'),
    (10, 'bookmarks whose file belongs to another user',
        (select count(*)::text from used u join objects o on o.name = u.path
          where o.owner is not null and o.owner <> u.user_id and o.folder is distinct from u.user_id),
        '0 (more: those bookmarks show a placeholder instead of the file)'),
    (11, 'media files: total / in a user folder / older files without a folder',
        (select count(*)::text || ' / ' || count(folder)::text || ' / ' || (count(*) - count(folder))::text from objects),
        'information only')
  ) as summary(n, item, actual, expected)
 order by n;
