/**
 * Une seule fenêtre enregistre la partie à la fois. Deux onglets (ou un onglet et l'app de l'écran
 * d'accueil) qui sauvegarderaient chacun leur état s'écraseraient mutuellement.
 *
 * La fenêtre la plus récente prend la main ; les autres s'arrêtent et le disent. On évite un verrou
 * (Web Locks) : un onglet oublié en arrière-plan bloquerait alors la nouvelle fenêtre.
 */
const CHANNEL = 'evolanders-instance';

export interface InstanceHandle {
  readonly id: string;
  close(): void;
}

export function claimInstance(onLost: () => void): InstanceHandle {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  if (typeof BroadcastChannel === 'undefined') return { id, close() {} };
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (ev: MessageEvent) => {
    const msg = ev.data as { type?: string; id?: string } | null;
    if (msg?.type === 'claim' && msg.id !== id) {
      channel.close();
      onLost();
    }
  };
  channel.postMessage({ type: 'claim', id });
  return { id, close: () => channel.close() };
}
