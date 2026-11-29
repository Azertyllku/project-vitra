'use client';

import { useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { readFunctionError } from '@/lib/function-error';

const GAMES = [
  { slug: 'counter-strike-2', label: 'Counter-Strike 2' },
  { slug: 'valorant', label: 'Valorant' },
  { slug: 'league-of-legends', label: 'League of Legends' },
  { slug: 'rocket-league', label: 'Rocket League' },
];

interface SyncResult {
  first_page: number;
  last_page: number;
  total: number | null;
  matches: number;
  skipped_without_two_teams: number;
  teams_created: number;
  players_created: number;
  roster_links: number;
  tournaments_created: number;
  rate_limited: boolean;
  done: boolean;
  next_page: number | null;
}

const field = 'w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 outline-none focus:border-[var(--accent)]';

/** Lance la synchronisation PandaScore page par page (la clé reste côté serveur, dans un secret Supabase). */
export function PandaScoreSync() {
  const [game, setGame] = useState(GAMES[0].slug);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [scope, setScope] = useState<'past' | 'upcoming'>('past');
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  async function run() {
    setRunning(true);
    setError(null);
    setLines([]);
    stop.current = false;
    const supabase = createClient();
    let page = 1;
    for (let guard = 0; guard < 200 && !stop.current; guard++) {
      const { data, error: failure } = await supabase.functions.invoke('sync-pandascore', { body: { game, year: Number(year), scope, page, pages: 3 } });
      if (failure) {
        setError(`${await readFunctionError(failure)} (reprise possible à la page ${page}).`);
        break;
      }
      const result = data as SyncResult;
      setLines((previous) => [
        ...previous,
        `Pages ${result.first_page}–${result.last_page}${result.total ? ` sur ${Math.ceil(result.total / 100)}` : ''} : ${result.matches} matchs, ${result.teams_created} équipes, ${result.players_created} joueurs, ${result.tournaments_created} tournois créés${result.skipped_without_two_teams ? `, ${result.skipped_without_two_teams} sans deux équipes connues ignorés` : ''}.`,
      ]);
      if (result.rate_limited) {
        setError(`Limite de requêtes PandaScore atteinte : relancez plus tard, en repartant de la page ${result.next_page ?? page}. Les pages déjà traitées sont enregistrées.`);
        break;
      }
      if (result.done || !result.next_page) {
        setLines((previous) => [...previous, 'Terminé.']);
        break;
      }
      page = result.next_page;
    }
    setRunning(false);
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="mb-1 block text-zinc-300">Jeu</span>
          <select value={game} onChange={(event) => setGame(event.target.value)} disabled={running} className={field}>
            {GAMES.map((item) => <option key={item.slug} value={item.slug}>{item.label}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-zinc-300">Année</span>
          <input type="number" min={2010} max={2100} value={year} onChange={(event) => setYear(event.target.value)} disabled={running} className={field} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-zinc-300">Matchs</span>
          <select value={scope} onChange={(event) => setScope(event.target.value as 'past' | 'upcoming')} disabled={running} className={field}>
            <option value="past">Passés (résultats)</option>
            <option value="upcoming">À venir (programme)</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={run} disabled={running} className="rounded-lg bg-[var(--accent)] px-5 py-2 font-medium hover:brightness-110 disabled:opacity-60">
          {running ? 'Synchronisation…' : 'Lancer la synchronisation'}
        </button>
        {running && (
          <button type="button" onClick={() => { stop.current = true; }} className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm hover:bg-white/5">
            Arrêter après ce lot
          </button>
        )}
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      {lines.length > 0 && (
        <ul role="status" className="space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-zinc-300">
          {lines.map((line, index) => <li key={index}>{line}</li>)}
        </ul>
      )}
    </div>
  );
}
