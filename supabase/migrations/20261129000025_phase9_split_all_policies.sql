-- Migration 025 : politiques « FOR ALL » scindées en insertion / modification / suppression (appliquée sous le nom phase9_split_all_policies).
-- Une politique FOR ALL s'applique aussi à la lecture et doublait la politique de lecture existante (alerte « multiple permissive policies »).
-- Les règles d'écriture restent strictement équivalentes ; supabase/tests/rls_smoke.sql le vérifie.
do $$
declare r record;
begin
  for r in
    select tablename, policyname, roles, qual, with_check
    from pg_policies
    where schemaname = 'public' and cmd = 'ALL'
      and tablename in ('communities','external_refs','platform_settings','player_achievements','player_rank_history','player_statistics',
                        'playlist_items','playlists','reactions','subscription_plans','user_dashboards','user_roles','user_sanctions','vod_chapters')
  loop
    execute format('create policy %I on public.%I for insert to %s with check (%s)',
      r.policyname || '_insert', r.tablename, array_to_string(r.roles, ', '), coalesce(r.with_check, r.qual));
    execute format('create policy %I on public.%I for update to %s using (%s) with check (%s)',
      r.policyname || '_update', r.tablename, array_to_string(r.roles, ', '), r.qual, coalesce(r.with_check, r.qual));
    execute format('create policy %I on public.%I for delete to %s using (%s)',
      r.policyname || '_delete', r.tablename, array_to_string(r.roles, ', '), r.qual);
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
