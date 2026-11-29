-- Migration 022 : date d'arrivée inconnue autorisée dans les effectifs (appliquée sous le nom team_members_joined_at_nullable).
-- On ne force plus une date inventée quand l'arrivée d'un joueur dans une équipe n'est pas documentée.
alter table public.team_members alter column joined_at drop not null;
