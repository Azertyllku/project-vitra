import { corsHeaders, json } from './cors.ts';
import { adminClient, userClient } from './clients.ts';

/**
 * Synchronisation PandaScore (réservée aux administrateurs) : matchs d'un jeu pour une année, avec les équipes, joueurs (effectifs actuels)
 * et tournois (séries) associés. Traitement par lots de pages : la réponse indique `next_page` tant qu'il reste des données.
 * La clé vient du secret PANDASCORE_TOKEN, jamais du navigateur ni de la requête. Provenance enregistrée : « imported ».
 */
const API = 'https://api.pandascore.co';
const PAGE_SIZE = 100;
const GAMES: Record<string, string> = { 'counter-strike-2': 'csgo', valorant: 'valorant', 'league-of-legends': 'lol', 'rocket-league': 'rl' };
const STATUS: Record<string, string> = { finished: 'finished', not_started: 'scheduled', running: 'live', canceled: 'cancelled', postponed: 'postponed' };

interface PsPlayer { id: number; name: string; first_name?: string | null; last_name?: string | null; nationality?: string | null }
interface PsTeam { id: number; name: string; acronym?: string | null; location?: string | null; players?: PsPlayer[] }
interface PsMatch {
  id: number;
  name?: string | null;
  status: string;
  scheduled_at: string | null;
  begin_at: string | null;
  number_of_games: number | null;
  match_type: string | null;
  opponents: { type: string; opponent: PsTeam }[];
  results: { team_id: number; score: number }[];
  winner_id: number | null;
  serie: { id: number; full_name?: string | null; begin_at: string | null; end_at: string | null } | null;
  league: { name?: string | null } | null;
}
interface Row { id: string; slug?: string; name?: string; pandascore_id: number | null }

const slugify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const chunk = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const iso2 = (value?: string | null) => (value && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null);

async function ps(path: string, params: Record<string, string>, token: string) {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (response.status === 429) return { status: 429, data: [] as unknown[], total: null as number | null };
  if (!response.ok) throw new Error(`PandaScore a répondu ${response.status}`);
  const total = Number(response.headers.get('x-total'));
  return { status: 200, data: (await response.json()) as unknown[], total: Number.isFinite(total) && total > 0 ? total : null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed', message: 'Méthode non autorisée.' }, 405);

  const uc = userClient(req);
  const { data: auth, error: authError } = await uc.auth.getUser();
  if (authError || !auth.user) return json({ error: 'unauthorized', message: 'Connexion requise.' }, 401);
  const admin = adminClient();
  const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', auth.user.id).in('role', ['admin', 'super_admin']);
  if (!roles || roles.length === 0) return json({ error: 'forbidden', message: 'Réservé aux administrateurs.' }, 403);

  const token = Deno.env.get('PANDASCORE_TOKEN');
  if (!token) return json({ error: 'not_configured', message: 'Le secret PANDASCORE_TOKEN n\u2019est pas configuré (Supabase > Edge Functions > Secrets).' }, 503);

  const body = await req.json().catch(() => ({}));
  const gameSlug = String(body.game ?? '');
  const psGame = GAMES[gameSlug];
  if (!psGame) return json({ error: 'bad_request', message: 'Jeu non pris en charge.' }, 400);
  const year = Number.isInteger(body.year) ? Number(body.year) : new Date().getUTCFullYear();
  if (year < 2010 || year > 2100) return json({ error: 'bad_request', message: 'Année invalide.' }, 400);
  const scope = body.scope === 'upcoming' ? 'upcoming' : 'past';
  const page = Math.max(1, Math.min(10_000, Number.isInteger(body.page) ? Number(body.page) : 1));
  const pages = Math.max(1, Math.min(5, Number.isInteger(body.pages) ? Number(body.pages) : 3));

  const { data: game } = await admin.from('games').select('id').eq('slug', gameSlug).maybeSingle();
  if (!game) return json({ error: 'bad_request', message: 'Jeu inconnu de la plateforme.' }, 400);

  const { data: log } = await admin.from('data_sync_logs').insert({ provider: 'pandascore', status: 'running', profile_id: auth.user.id }).select('id').single();
  const finish = async (status: 'success' | 'error', fetched: number, inserted: number, message: string | null) => {
    if (log) await admin.from('data_sync_logs').update({ status, fetched_count: fetched, inserted_count: inserted, error_message: message, finished_at: new Date().toISOString() }).eq('id', log.id);
  };

  try {
    /* ---- 1. Matchs ---- */
    const matches: PsMatch[] = [];
    let total: number | null = null;
    let lastPage = page - 1;
    let exhausted = false;
    let rateLimited = false;
    for (let n = page; n < page + pages; n++) {
      const result = await ps(`/${psGame}/matches/${scope}`, { 'range[begin_at]': `${year}-01-01T00:00:00Z,${year}-12-31T23:59:59Z`, sort: 'begin_at', 'page[size]': String(PAGE_SIZE), 'page[number]': String(n) }, token);
      if (result.status === 429) {
        rateLimited = true;
        break;
      }
      total = result.total ?? total;
      matches.push(...(result.data as PsMatch[]));
      lastPage = n;
      if (result.data.length < PAGE_SIZE) {
        exhausted = true;
        break;
      }
    }
    const done = exhausted || (total !== null && lastPage * PAGE_SIZE >= total);

    const usable = matches.filter((m) => STATUS[m.status] && m.opponents.filter((o) => o.type === 'Team' && o.opponent?.id).length === 2);
    const skipped = matches.length - usable.length;

    /* ---- 2. Équipes (avec effectifs actuels) ---- */
    const psTeams = new Map<number, PsTeam>();
    for (const m of usable) for (const o of m.opponents) psTeams.set(o.opponent.id, o.opponent);
    for (const part of chunk([...psTeams.keys()], 50)) {
      const result = await ps('/teams', { 'filter[id]': part.join(','), 'page[size]': '100' }, token);
      if (result.status === 429) {
        rateLimited = true;
        break;
      }
      for (const t of result.data as PsTeam[]) psTeams.set(t.id, { ...psTeams.get(t.id), ...t });
    }

    const ourTeams: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await admin.from('teams').select('id, slug, name, pandascore_id').order('id').range(from, from + 999);
      ourTeams.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }
    const teamByPs = new Map<number, Row>();
    const teamBySlug = new Map<string, Row>();
    const teamByName = new Map<string, Row>();
    const usedTeamSlugs = new Set<string>();
    for (const t of ourTeams) {
      if (t.pandascore_id !== null) teamByPs.set(Number(t.pandascore_id), t);
      teamBySlug.set(t.slug as string, t);
      teamByName.set((t.name as string).toLowerCase(), t);
      usedTeamSlugs.add(t.slug as string);
    }
    const teamId = new Map<number, string>();
    const newTeams: Record<string, unknown>[] = [];
    const adoptTeams: { id: string; psId: number }[] = [];
    for (const [psId, team] of psTeams) {
      const known = teamByPs.get(psId);
      if (known) {
        teamId.set(psId, known.id);
        continue;
      }
      const base = slugify(team.name) || `equipe-${psId}`;
      const sameSlug = teamBySlug.get(base);
      const sameName = teamByName.get(team.name.toLowerCase());
      const adoptable = [sameSlug, sameName].find((r) => r && r.pandascore_id === null);
      if (adoptable) {
        teamId.set(psId, adoptable.id);
        adoptTeams.push({ id: adoptable.id, psId });
        adoptable.pandascore_id = psId;
        continue;
      }
      const slug = usedTeamSlugs.has(base) ? `${base}-${psId}`.slice(0, 80) : base;
      usedTeamSlugs.add(slug);
      newTeams.push({ slug, name: team.name.slice(0, 80), tag: team.acronym?.slice(0, 10) ?? null, country_code: iso2(team.location), pandascore_id: psId, is_active: true });
    }
    for (const part of chunk(adoptTeams, 10)) await Promise.all(part.map((a) => admin.from('teams').update({ pandascore_id: a.psId }).eq('id', a.id)));
    for (const part of chunk(newTeams, 200)) {
      const { data, error } = await admin.from('teams').insert(part).select('id, pandascore_id');
      if (error) throw new Error(`Équipes refusées : ${error.message}`);
      for (const row of (data ?? []) as Row[]) teamId.set(Number(row.pandascore_id), row.id);
    }

    /* ---- 3. Joueurs et effectifs ---- */
    const psPlayers = new Map<number, { player: PsPlayer; teams: number[] }>();
    for (const [psTeamId, team] of psTeams) {
      for (const p of team.players ?? []) {
        const entry = psPlayers.get(p.id) ?? { player: p, teams: [] };
        entry.teams.push(psTeamId);
        psPlayers.set(p.id, entry);
      }
    }
    const playerId = new Map<number, string>();
    for (const part of chunk([...psPlayers.keys()], 200)) {
      const { data } = await admin.from('players').select('id, pandascore_id').in('pandascore_id', part);
      for (const row of (data ?? []) as Row[]) playerId.set(Number(row.pandascore_id), row.id);
    }
    const internalTeamIds = [...new Set([...teamId.values()])];
    const memberSlug = new Map<string, Row>();
    for (const part of chunk(internalTeamIds, 50)) {
      for (let from = 0; ; from += 1000) {
        const { data } = await admin.from('team_members').select('team_id, player:players(id, slug, pandascore_id)').in('team_id', part).order('id').range(from, from + 999);
        for (const m of (data ?? []) as unknown as { team_id: string; player: Row | Row[] | null }[]) {
          const p = Array.isArray(m.player) ? m.player[0] : m.player;
          if (p) memberSlug.set(`${m.team_id}|${p.slug}`, p);
        }
        if (!data || data.length < 1000) break;
      }
    }
    const toCreate: PsPlayer[] = [];
    const adoptPlayers: { id: string; psId: number }[] = [];
    for (const [psId, { player, teams }] of psPlayers) {
      if (playerId.has(psId)) continue;
      const slug = slugify(player.name);
      let adopted: Row | undefined;
      for (const t of teams) {
        const internal = teamId.get(t);
        const candidate = internal ? memberSlug.get(`${internal}|${slug}`) : undefined;
        if (candidate && candidate.pandascore_id === null) {
          adopted = candidate;
          break;
        }
      }
      if (adopted) {
        playerId.set(psId, adopted.id);
        adoptPlayers.push({ id: adopted.id, psId });
        adopted.pandascore_id = psId;
      } else toCreate.push(player);
    }
    for (const part of chunk(adoptPlayers, 10)) await Promise.all(part.map((a) => admin.from('players').update({ pandascore_id: a.psId }).eq('id', a.id)));
    const candidates = toCreate.map((p) => slugify(p.name) || `joueur-${p.id}`);
    const takenSlugs = new Set<string>();
    for (const part of chunk(candidates, 200)) {
      const { data } = await admin.from('players').select('slug').in('slug', part);
      for (const row of (data ?? []) as { slug: string }[]) takenSlugs.add(row.slug);
    }
    const newPlayers = toCreate.map((p, index) => {
      let slug = candidates[index];
      if (takenSlugs.has(slug)) slug = `${slug}-${p.id}`.slice(0, 80);
      takenSlugs.add(slug);
      const realName = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim();
      return { slug, nickname: p.name.slice(0, 40), real_name: realName ? realName.slice(0, 80) : null, country_code: iso2(p.nationality), is_professional: true, is_active: true, pandascore_id: p.id };
    });
    for (const part of chunk(newPlayers, 200)) {
      const { data, error } = await admin.from('players').insert(part).select('id, pandascore_id');
      if (error) throw new Error(`Joueurs refusés : ${error.message}`);
      for (const row of (data ?? []) as Row[]) playerId.set(Number(row.pandascore_id), row.id);
    }

    const existingLinks = new Set<string>();
    for (const part of chunk(internalTeamIds, 50)) {
      for (let from = 0; ; from += 1000) {
        const { data } = await admin.from('team_members').select('team_id, player_id').eq('game_id', game.id).in('team_id', part).order('id').range(from, from + 999);
        for (const m of (data ?? []) as { team_id: string; player_id: string }[]) existingLinks.add(`${m.team_id}|${m.player_id}`);
        if (!data || data.length < 1000) break;
      }
    }
    const links: Record<string, unknown>[] = [];
    for (const [psId, { teams }] of psPlayers) {
      const pid = playerId.get(psId);
      if (!pid) continue;
      for (const t of teams) {
        const tid = teamId.get(t);
        if (tid && !existingLinks.has(`${tid}|${pid}`)) {
          existingLinks.add(`${tid}|${pid}`);
          links.push({ team_id: tid, player_id: pid, game_id: game.id, role: 'player', joined_at: null });
        }
      }
    }
    for (const part of chunk(links, 200)) {
      const { error } = await admin.from('team_members').insert(part);
      if (error) throw new Error(`Effectifs refusés : ${error.message}`);
    }

    /* ---- 4. Tournois (séries) ---- */
    const series = new Map<number, { serie: NonNullable<PsMatch['serie']>; league: string }>();
    for (const m of usable) if (m.serie) series.set(m.serie.id, { serie: m.serie, league: m.league?.name ?? '' });
    const tournamentId = new Map<number, string>();
    for (const part of chunk([...series.keys()], 200)) {
      const { data } = await admin.from('tournaments').select('id, pandascore_id').in('pandascore_id', part);
      for (const row of (data ?? []) as Row[]) tournamentId.set(Number(row.pandascore_id), row.id);
    }
    const now = Date.now();
    const statusOf = (s: { begin_at: string | null; end_at: string | null }) =>
      s.end_at && new Date(s.end_at).getTime() < now ? 'finished' : s.begin_at && new Date(s.begin_at).getTime() > now ? 'upcoming' : 'ongoing';
    const missing = [...series].filter(([id]) => !tournamentId.has(id));
    const tCandidates = missing.map(([id, { serie, league }]) => slugify(`${league} ${serie.full_name ?? ''}`) || `serie-${id}`);
    const takenT = new Set<string>();
    for (const part of chunk(tCandidates, 200)) {
      const { data } = await admin.from('tournaments').select('slug').in('slug', part);
      for (const row of (data ?? []) as { slug: string }[]) takenT.add(row.slug);
    }
    const newTournaments = missing.map(([id, { serie, league }], index) => {
      let slug = tCandidates[index];
      if (takenT.has(slug)) slug = `${slug}-${id}`.slice(0, 80);
      takenT.add(slug);
      return {
        slug, name: `${league} ${serie.full_name ?? ''}`.trim().slice(0, 120) || `Série ${id}`, game_id: game.id, organizer: league ? league.slice(0, 80) : null, format: 'other',
        status: statusOf(serie), starts_at: serie.begin_at, ends_at: serie.end_at, data_source: 'imported', pandascore_id: id,
      };
    });
    for (const part of chunk(newTournaments, 200)) {
      const { data, error } = await admin.from('tournaments').insert(part).select('id, pandascore_id');
      if (error) throw new Error(`Tournois refusés : ${error.message}`);
      for (const row of (data ?? []) as Row[]) tournamentId.set(Number(row.pandascore_id), row.id);
    }

    /* ---- 5. Matchs ---- */
    let upserted = 0;
    for (const part of chunk(usable, 100)) {
      const rows = part.map((m) => ({
        import_key: `ps:${m.id}`,
        game_id: game.id,
        tournament_id: m.serie ? (tournamentId.get(m.serie.id) ?? null) : null,
        status: STATUS[m.status],
        scheduled_at: m.scheduled_at ?? m.begin_at,
        best_of: m.match_type === 'best_of' && m.number_of_games && m.number_of_games >= 1 && m.number_of_games <= 9 ? m.number_of_games : null,
        round_label: m.name ? m.name.split(':')[0].trim().slice(0, 60) || null : null,
        data_source: 'imported',
      }));
      const { data, error } = await admin.from('matches').upsert(rows, { onConflict: 'import_key' }).select('id, import_key');
      if (error || !data) throw new Error(`Matchs refusés : ${error?.message ?? 'réponse vide'}`);
      const byKey = new Map((data as { id: string; import_key: string }[]).map((r) => [r.import_key, r.id]));
      const slots: Record<string, unknown>[] = [];
      for (const m of part) {
        const matchId = byKey.get(`ps:${m.id}`);
        const teams = m.opponents.filter((o) => o.type === 'Team').map((o) => o.opponent.id);
        if (!matchId || teams.length !== 2) continue;
        teams.forEach((psId, index) => {
          const internal = teamId.get(psId);
          if (!internal) return;
          const score = m.results.find((r) => r.team_id === psId)?.score ?? null;
          slots.push({ match_id: matchId, slot: index + 1, team_id: internal, score, is_winner: m.winner_id === psId });
        });
      }
      const { error: slotError } = await admin.from('match_teams').upsert(slots, { onConflict: 'match_id,slot' });
      if (slotError) throw new Error(`Équipes des matchs refusées : ${slotError.message}`);
      upserted += data.length;
    }

    await admin.from('game_api_integrations').upsert({ game_id: game.id, provider: 'pandascore', status: 'active', secret_name: 'PANDASCORE_TOKEN', last_synced_at: new Date().toISOString() }, { onConflict: 'game_id,provider' });
    await finish('success', matches.length, upserted, rateLimited ? 'Limite de requêtes atteinte : reprendre plus tard.' : null);
    return json({
      ok: true, game: gameSlug, year, scope, first_page: page, last_page: lastPage, total, fetched: matches.length, matches: upserted, skipped_without_two_teams: skipped,
      teams_created: newTeams.length, teams_linked: adoptTeams.length, players_created: newPlayers.length, players_linked: adoptPlayers.length, roster_links: links.length,
      tournaments_created: newTournaments.length, rate_limited: rateLimited, done: done && !rateLimited, next_page: done && !rateLimited ? null : lastPage + 1,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : 'Erreur inconnue';
    await finish('error', 0, 0, message);
    return json({ error: 'sync_failed', message }, 502);
  }
});
