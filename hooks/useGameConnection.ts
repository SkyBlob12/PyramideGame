import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useGameStore } from '@/stores/game';

/**
 * Branche un écran sur la partie `code` et garde le lien vivant.
 *
 * Le retour de veille est le cas qui compte : iOS et Android suspendent le
 * WebSocket, et l'app peut se réveiller avec plusieurs coups de retard. On
 * refetch systématiquement au premier plan plutôt que de faire confiance au
 * canal, quitte à payer un aller-retour de trop.
 */
export function useGameConnection(code: string | undefined): void {
  const connect = useGameStore((s) => s.connect);
  const refresh = useGameStore((s) => s.refresh);

  useEffect(() => {
    if (!code) return;
    void connect(code);
  }, [code, connect]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
}
