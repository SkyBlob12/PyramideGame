/**
 * Store de partie : session, snapshot courant, abonnement temps réel.
 *
 * Modèle de synchronisation, volontairement simple :
 *   1. On s'abonne au seul enregistrement `games` de la partie.
 *   2. Toute mutation serveur incrémente `state_version`, ce qui produit un
 *      UPDATE sur cette ligne.
 *   3. À la réception, on rappelle `get_game_state()` pour obtenir un snapshot
 *      redacté pour NOUS.
 *
 * Le payload Realtime n'est jamais utilisé comme donnée de jeu, uniquement
 * comme signal. C'est ce qui garantit qu'aucune carte cachée ne transite : la
 * ligne `games` n'en contient aucune.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { create } from 'zustand';

import {
  createGame,
  fetchGameState,
  joinGame,
  leaveGame,
  startGame,
  touchPresence,
  type Membership,
} from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { GameState } from '@/lib/types';

const NICKNAME_KEY = 'pyramide.nickname';

export type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'error';

interface GameStore {
  nickname: string;
  membership: Membership | null;
  state: GameState | null;
  status: ConnectionStatus;
  error: string | null;
  /** Une action utilisateur est en cours : sert à désarmer les boutons. */
  busy: boolean;
  /** Joueurs vus par Realtime Presence, plus frais que `players.is_connected`. */
  onlineIds: string[];

  loadNickname: () => Promise<void>;
  setNickname: (value: string) => Promise<void>;

  host: () => Promise<string>;
  connect: (code: string) => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
  start: () => Promise<void>;
  leave: () => Promise<void>;
  clearError: () => void;
}

/**
 * Le canal vit hors du store : c'est une ressource impérative, pas un état
 * rendu. Le garder dans le store forcerait des rendus inutiles et compliquerait
 * le nettoyage.
 */
let channel: RealtimeChannel | null = null;
/** Version déjà appliquée, pour ignorer les snapshots arrivés dans le désordre. */
let appliedVersion = -1;
/** Un refetch est en vol ; un signal reçu entre-temps en redéclenchera un seul. */
let refreshing = false;
let refreshQueued = false;

export const useGameStore = create<GameStore>((set, get) => ({
  nickname: '',
  membership: null,
  state: null,
  status: 'idle',
  error: null,
  busy: false,
  onlineIds: [],

  loadNickname: async () => {
    const stored = await AsyncStorage.getItem(NICKNAME_KEY);
    if (stored) set({ nickname: stored });
  },

  setNickname: async (value) => {
    set({ nickname: value });
    await AsyncStorage.setItem(NICKNAME_KEY, value);
  },

  clearError: () => set({ error: null }),

  /** Crée la partie et renvoie son code, sans encore s'y abonner. */
  host: async () => {
    set({ busy: true, error: null });
    try {
      const membership = await createGame(get().nickname.trim());
      set({ membership });
      return membership.code;
    } catch (e) {
      set({ error: (e as Error).message });
      throw e;
    } finally {
      set({ busy: false });
    }
  },

  /**
   * Rejoint (ou rerejoint) la partie et ouvre le canal temps réel.
   * `join_game` étant idempotent côté serveur, appeler `connect` au montage de
   * chaque écran est sans effet de bord.
   */
  connect: async (code) => {
    const current = get();
    if (current.status === 'connecting') return;
    if (current.membership?.code === code && channel) {
      await current.refresh();
      return;
    }

    get().disconnect();
    set({ status: 'connecting', error: null });

    try {
      const membership = await joinGame(code, get().nickname.trim());
      set({ membership });

      const state = await fetchGameState(membership.gameId);
      appliedVersion = state.stateVersion;
      set({ state, status: 'ready' });

      channel = supabase
        .channel(`game:${membership.gameId}`, {
          config: { presence: { key: membership.playerId } },
        })
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'games',
            filter: `id=eq.${membership.gameId}`,
          },
          (payload) => {
            const version = (payload.new as { state_version?: number }).state_version;
            if (typeof version === 'number' && version <= appliedVersion) return;
            void get().refresh();
          },
        )
        .on('presence', { event: 'sync' }, () => {
          const presence = channel?.presenceState() ?? {};
          set({ onlineIds: Object.keys(presence) });
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            void channel?.track({ playerId: membership.playerId });
            void touchPresence(membership.gameId, true).catch(() => {});
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            set({ error: 'Connexion temps réel perdue.' });
          }
        });
    } catch (e) {
      set({ status: 'error', error: (e as Error).message });
    }
  },

  /**
   * Refetch coalescé : plusieurs signaux rapprochés (une action qui touche
   * plusieurs tables) ne produisent qu'un aller-retour de plus.
   */
  refresh: async () => {
    const membership = get().membership;
    if (!membership) return;

    if (refreshing) {
      refreshQueued = true;
      return;
    }
    refreshing = true;

    try {
      do {
        refreshQueued = false;
        const state = await fetchGameState(membership.gameId);
        if (state.stateVersion >= appliedVersion) {
          appliedVersion = state.stateVersion;
          set({ state, status: 'ready' });
        }
      } while (refreshQueued);
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      refreshing = false;
    }
  },

  start: async () => {
    const membership = get().membership;
    if (!membership) return;
    set({ busy: true, error: null });
    try {
      await startGame(membership.gameId);
      await get().refresh();
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ busy: false });
    }
  },

  leave: async () => {
    const membership = get().membership;
    if (membership) {
      await leaveGame(membership.gameId).catch(() => {});
    }
    get().disconnect();
    set({ membership: null, state: null, status: 'idle', onlineIds: [] });
  },

  disconnect: () => {
    if (channel) {
      void supabase.removeChannel(channel);
      channel = null;
    }
    appliedVersion = -1;
    refreshing = false;
    refreshQueued = false;
  },
}));
