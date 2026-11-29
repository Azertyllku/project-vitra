-- Migration 023 : identifiants PandaScore (appliquée sous le nom pandascore_ids).
-- Relie une équipe, un joueur ou un tournoi (série) de la plateforme à son équivalent PandaScore pour les resynchronisations.
alter table public.teams add column if not exists pandascore_id bigint;
alter table public.players add column if not exists pandascore_id bigint;
alter table public.tournaments add column if not exists pandascore_id bigint;
alter table public.teams add constraint teams_pandascore_id_unique unique (pandascore_id);
alter table public.players add constraint players_pandascore_id_unique unique (pandascore_id);
alter table public.tournaments add constraint tournaments_pandascore_id_unique unique (pandascore_id);
