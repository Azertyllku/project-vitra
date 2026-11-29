import type { Metadata } from 'next';
import { PandaScoreSync } from '@/components/pandascore-sync';
import { Card, PageHeader } from '@/components/ui';

export const metadata: Metadata = { title: 'Synchronisation PandaScore' };

export default function AdminSyncPage() {
  return (
    <>
      <PageHeader title="Synchronisation PandaScore" subtitle="Importe automatiquement les matchs, équipes, joueurs et tournois d’un jeu pour une année. Réservé aux administrateurs." />
      <Card className="p-6">
        <PandaScoreSync />
      </Card>
      <div className="mt-6 space-y-2 text-sm text-zinc-400">
        <p><strong className="text-zinc-300">Prérequis :</strong> le secret <code>PANDASCORE_TOKEN</code> doit exister dans Supabase (Edge Functions, Secrets). La clé n’est jamais saisie ni affichée ici.</p>
        <p>Les données sont enregistrées avec la provenance « import ». Relancer la synchronisation met à jour sans créer de doublons ; les équipes et joueurs saisis à la main sont rattachés à leur équivalent PandaScore (même nom d’équipe, ou même pseudo dans la même équipe).</p>
        <p>Les effectifs importés sont les compositions <strong>actuelles</strong> des équipes, sans date d’arrivée : un joueur parti depuis ne les change pas. Les matchs dont les équipes ne sont pas encore connues sont ignorés.</p>
        <p>Les tournois créés correspondent aux « séries » PandaScore : un tournoi saisi à la main peut exister en double sous un autre nom, à fusionner ou supprimer dans la section Tournois.</p>
        <p>PandaScore fournit des liens de diffusion mais pas de vidéos de rediffusion : celles-ci restent à ajouter dans Rediffusions, avec leurs droits.</p>
        <p>L’offre gratuite limite le nombre de requêtes par heure : en cas de limite atteinte, la synchronisation s’arrête proprement et peut reprendre à la page indiquée. Chaque lot est consigné dans le Journal des synchronisations.</p>
      </div>
    </>
  );
}
