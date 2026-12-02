# Tests et contrôles (phase 9)

## Ce qui existe

| Contrôle | Commande | Ce qu'il vérifie |
|---|---|---|
| Types | `npm run typecheck` | compilation TypeScript de tout le projet |
| Tests unitaires | `npm test` | lecture CSV, dates (heure de Paris, changements d'heure, dates inexistantes), références et URL de lecteurs vidéo |
| Les deux | `npm run check` | types puis tests |
| Compilation | `npm run build` | build de production |
| Sécurité base (RLS) | `supabase/tests/rls_smoke.sql` | 16 scénarios : droits des anonymes, membres, staff, administrateurs |

Les tests unitaires utilisent le lanceur de tests intégré à Node 22 : aucune dépendance à installer. Les fichiers importés par les tests utilisent donc des extensions `.ts` explicites (autorisées par `allowImportingTsExtensions`). Les 10 tests ont été exécutés avec succès (Node 22) sur des copies des modules avant d'être ajoutés.

## Intégration continue (à ajouter)

Le fichier `.github/workflows/ci.yml` n'a pas pu être poussé automatiquement (le connecteur GitHub n'a pas le droit de modifier les workflows). Créez-le à la main avec ce contenu :

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install --no-audit --no-fund
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
        env:
          NEXT_PUBLIC_SUPABASE_URL: https://example.supabase.co
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ci-placeholder
          NEXT_PUBLIC_SITE_URL: https://example.com
```

## Tests de sécurité de la base

Collez `supabase/tests/rls_smoke.sql` dans l'éditeur SQL Supabase. Le script se termine par une exception volontaire `RLS_RESULTS [...]` qui annule toutes ses écritures ; lisez dans le JSON que chaque entrée porte `"ok": true`. Rejouez-le après chaque migration qui touche aux politiques.

Dernier résultat (29/11/2026) : 16 sur 16 réussis.

## Audits Supabase

- Sécurité : seuls restent les avis attendus (partitions de l'historique, table des événements Stripe sans accès direct) et la protection contre les mots de passe compromis, à activer dans Supabase > Authentication > Providers > Email (réglage hors de portée du code).
- Performance : 45 index ajoutés sur les clés étrangères (migration 024) et 14 politiques « FOR ALL » scindées (migration 025). Les index signalés « inutilisés » sont normaux sur une base encore presque vide : à réévaluer après quelques semaines d'usage.

## En-têtes de sécurité

`next.config.ts` ajoute à toutes les réponses : nosniff, protection contre l'inclusion en cadre, politique de référent, restrictions de permissions du navigateur. En **production uniquement** : HSTS et une politique de sécurité du contenu (CSP) qui limite les lecteurs intégrés à Twitch et YouTube (nocookie), les connexions à https et au temps réel Supabase. La CSP autorise les scripts et styles en ligne (nécessaires à Next.js) : vérifiez la console du navigateur après la mise en ligne et ajustez la liste si un lecteur ou un service est bloqué.

## Pas encore fait

- Tests d'intégration des pages et des Server Actions, tests de formulaires et de permissions côté navigateur, tests responsive et de navigation : ils demandent un navigateur automatisé (par exemple Playwright) et un environnement de test dédié.
- Mesures de performance sur le site déployé (Lighthouse, temps de réponse réels).
- Limitation de débit côté web (en général confiée à l'hébergeur ou à un service dédié), cache des pages publiques, surveillance et alertes, sauvegardes (gérées dans les réglages Supabase), création automatique des partitions de l'historique au-delà de 2030.
