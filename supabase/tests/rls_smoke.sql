-- Tests de sécurité (RLS) rejouables : à exécuter dans l'éditeur SQL Supabase ou via psql.
-- Le bloc se termine volontairement par une exception « RLS_RESULTS [...] » : cela annule toutes les écritures de test.
-- Chaque entrée du JSON indique le test, la valeur attendue, la valeur obtenue et "ok": true|false.
-- Condition : au moins un super administrateur doit exister (user_roles).

create or replace function pg_temp.try_as(role_name text, claims text, stmt text) returns text language plpgsql as $f$
declare n bigint; out text;
begin
  perform set_config('role', role_name, true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  begin
    execute stmt;
    get diagnostics n = row_count;
    out := 'ok:' || n;
  exception when others then
    out := 'err:' || sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return out;
end $f$;

create or replace function pg_temp.count_as(role_name text, claims text, q text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  perform set_config('role', role_name, true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  begin
    execute q into n;
  exception when others then
    n := -1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return n;
end $f$;

do $t$
declare
  staff uuid;
  stranger uuid := gen_random_uuid();
  c_staff text; c_stranger text;
  res jsonb := '[]'::jsonb;
  v text; n bigint; gid uuid;
begin
  select user_id into staff from public.user_roles where role = 'super_admin' limit 1;
  c_staff := json_build_object('sub', staff::text, 'role', 'authenticated')::text;
  c_stranger := json_build_object('sub', stranger::text, 'role', 'authenticated')::text;

  v := pg_temp.try_as('anon', null, $$insert into public.teams(slug,name) values ('rls-anon','x')$$);
  res := res || jsonb_build_object('test','anonyme ne peut pas créer une équipe','attendu','err:42501','obtenu',v,'ok', v = 'err:42501');
  v := pg_temp.try_as('authenticated', c_stranger, $$insert into public.teams(slug,name) values ('rls-member','x')$$);
  res := res || jsonb_build_object('test','membre ne peut pas créer une équipe','attendu','err:42501','obtenu',v,'ok', v = 'err:42501');
  v := pg_temp.try_as('authenticated', c_staff, $$insert into public.teams(slug,name) values ('rls-staff','x')$$);
  res := res || jsonb_build_object('test','staff peut créer une équipe','attendu','ok:1','obtenu',v,'ok', v = 'ok:1');
  v := pg_temp.try_as('authenticated', c_stranger, $$update public.games set name = name$$);
  res := res || jsonb_build_object('test','membre ne peut pas modifier un jeu','attendu','ok:0 ou err:42501','obtenu',v,'ok', v in ('ok:0','err:42501'));

  insert into public.articles(slug,title,body,status,published_at) values ('rls-draft','Brouillon test','x','draft',null), ('rls-pub','Publié test','x','published', now() - interval '1 day');
  n := pg_temp.count_as('anon', null, $$select count(*) from public.articles where slug in ('rls-draft','rls-pub')$$);
  res := res || jsonb_build_object('test','anonyme ne voit que les articles publiés','attendu','1','obtenu',n,'ok', n = 1);
  n := pg_temp.count_as('authenticated', c_staff, $$select count(*) from public.articles where slug in ('rls-draft','rls-pub')$$);
  res := res || jsonb_build_object('test','staff voit brouillons et publiés','attendu','2','obtenu',n,'ok', n = 2);

  n := pg_temp.count_as('authenticated', c_stranger, $$select count(*) from public.admin_logs$$);
  res := res || jsonb_build_object('test','membre ne voit pas le journal d''administration','attendu','0','obtenu',n,'ok', n in (0,-1));
  n := pg_temp.count_as('authenticated', c_staff, $$select count(*) from public.admin_logs$$);
  res := res || jsonb_build_object('test','administrateur voit le journal','attendu','>=1','obtenu',n,'ok', n >= 1);
  v := pg_temp.try_as('authenticated', c_stranger, format($$insert into public.admin_logs(actor_id, action, target_type) values (%L, 'create', 'test')$$, stranger));
  res := res || jsonb_build_object('test','membre ne peut pas écrire dans le journal','attendu','err:42501','obtenu',v,'ok', v = 'err:42501');
  v := pg_temp.try_as('authenticated', c_stranger, format($$insert into public.user_roles(user_id, role) values (%L, 'super_admin')$$, stranger));
  res := res || jsonb_build_object('test','membre ne peut pas s''attribuer un rôle','attendu','err:42501','obtenu',v,'ok', v = 'err:42501');
  v := pg_temp.try_as('authenticated', c_stranger, $$update public.platform_settings set value = 'true'::jsonb$$);
  res := res || jsonb_build_object('test','membre ne peut pas modifier les réglages','attendu','ok:0 ou err:42501','obtenu',v,'ok', v in ('ok:0','err:42501'));
  n := pg_temp.count_as('anon', null, $$select count(*) from public.user_sanctions$$);
  res := res || jsonb_build_object('test','anonyme ne voit pas les sanctions','attendu','0 ou refus','obtenu',n,'ok', n in (0,-1));
  n := pg_temp.count_as('anon', null, $$select count(*) from public.subscription_plans$$);
  res := res || jsonb_build_object('test','offres désactivées invisibles du public','attendu','0','obtenu',n,'ok', n in (0,-1));

  select id into gid from public.games limit 1;
  begin
    insert into public.player_game_accounts(profile_id, game_id, provider, external_id) values (staff, gid, 'manual', 'rls-test');
    n := pg_temp.count_as('authenticated', c_stranger, $$select count(*) from public.player_game_accounts where external_id = 'rls-test'$$);
    res := res || jsonb_build_object('test','compte de jeu non vérifié invisible pour un autre membre','attendu','0','obtenu',n,'ok', n = 0);
    n := pg_temp.count_as('anon', null, $$select count(*) from public.player_game_accounts where external_id = 'rls-test'$$);
    res := res || jsonb_build_object('test','compte de jeu non vérifié invisible pour un anonyme','attendu','0','obtenu',n,'ok', n in (0,-1));
    n := pg_temp.count_as('authenticated', c_staff, $$select count(*) from public.player_game_accounts where external_id = 'rls-test'$$);
    res := res || jsonb_build_object('test','le propriétaire voit son compte de jeu','attendu','1','obtenu',n,'ok', n = 1);
  exception when others then
    res := res || jsonb_build_object('test','préparation du compte de jeu','attendu','ok','obtenu',sqlstate || ' ' || sqlerrm,'ok', false);
  end;

  raise exception 'RLS_RESULTS %', res::text;
end $t$;
