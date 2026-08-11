/**
 * Contrat d'état partagé client / serveur.
 *
 * `GameState` est la forme exacte renvoyée par le RPC `get_game_state()`.
 * C'est un snapshot **redacté pour l'appelant** : une carte que le joueur n'a
 * pas le droit de voir arrive sans son champ `card`. L'absence de la donnée est
 * la sécurité : l'UI n'a jamais à décider quoi masquer.
 */
import type { Card, DealStep, GuessKind, GuessValue, SipsScale } from './cards.ts';

export type Phase = 'lobby' | 'dealing' | 'building' | 'playing' | 'finished';

export type ClaimStatus = 'pending' | 'accepted' | 'challenged' | 'resolved';

export interface GameSettingsView {
  baseSize: number;
  peekAllowed: boolean;
  tieLoses: boolean;
  challengeSecs: number;
  sipsScale: SipsScale;
}

/** Réglages modifiables par l'hôte, dans le salon uniquement. */
export interface SettingsPatch {
  peek_allowed?: boolean;
  tie_loses?: boolean;
  sips_scale?: SipsScale;
}

export interface PlayerView {
  id: string;
  nickname: string;
  seat: number;
  isHost: boolean;
  isConnected: boolean;
  sipsTaken: number;
  sipsGiven: number;
}

/** Une carte de la main du joueur courant. `card` absent = non consultable. */
export interface HandCardView {
  id: string;
  slot: number;
  card?: Card;
}

export interface PyramidCardView {
  id: string;
  row: number;
  col: number;
  /** Gorgées en jeu sur cet étage (= `row`). */
  sips: number;
  faceUp: boolean;
  card?: Card;
}

/** Une devinette de Phase 1 : publique, tout le monde a vu la carte tomber. */
export interface GuessView {
  id: string;
  playerId: string;
  step: DealStep;
  kind: GuessKind;
  value: GuessValue;
  isCorrect: boolean;
  sips: number;
  card: Card;
}

export interface ClaimView {
  id: string;
  pyramidCardId: string;
  /** La carte de pyramide concernée : toujours visible, elle est retournée. */
  pyramidCard: Card;
  claimerId: string;
  targetId: string;
  sips: number;
  status: ClaimStatus;
  expiresAt: string;
  /** Renseignés après un « Tu mens ! ». */
  isBluff?: boolean;
  revealedCard?: Card;
  loserId?: string;
  penaltySips?: number;
}

export interface GameState {
  id: string;
  code: string;
  phase: Phase;
  /** Version incrémentée à chaque mutation : sert à ignorer les snapshots périmés. */
  stateVersion: number;
  settings: GameSettingsView;

  hostPlayerId: string | null;
  players: PlayerView[];

  /** Le joueur qui consulte. */
  myPlayerId: string;
  myHand: HandCardView[];

  /** Phase 1 : à qui le tour, et quelle carte il est en train de tirer. */
  currentPlayerId: string | null;
  currentDealStep: DealStep | null;
  /**
   * Les cartes déjà retournées du joueur en cours de distribution.
   * Publiques : toute la table les voit tomber, c'est ce qui rend les
   * questions « Plus ou Moins » et « Dans ou Dehors » jouables par tous.
   * Elles redeviennent secrètes dès que le tour passe au joueur suivant.
   */
  currentPlayerCards: { slot: number; card: Card }[];
  /** La dernière devinette résolue, pour l'affichage du verdict. */
  lastGuess: GuessView | null;

  /** Phase 3. Vide avant la construction de la pyramide. */
  pyramid: PyramidCardView[];
  /** Dernière carte retournée, ou `null` si la pyramide est intacte. */
  currentSlot: { row: number; col: number } | null;

  /**
   * Phase 1 : gorgées gagnées par le joueur actif, en attente d'un destinataire.
   * Tant que ce champ est renseigné, le tour n'avance pas.
   */
  pendingGift: { sips: number } | null;

  /** Annonces encore ouvertes. Jamais la carte misée, ce serait vendre le bluff. */
  claims: ClaimView[];

  /** Dernière annonce réglée, pour annoncer le résultat à toute la table. */
  lastClaim: ClaimView | null;

  /**
   * Dernière consultation de main. Personne ne regarde ses cartes en douce :
   * l'évènement est public. `at` sert au client à n'afficher la notification
   * que quelques secondes.
   */
  lastPeek: { playerId: string; sips: number; at: string } | null;

  /** Cartes restantes dans le talon (indicatif, aucune valeur exposée). */
  deckRemaining: number;
}

export const isMyTurn = (state: GameState): boolean =>
  state.currentPlayerId === state.myPlayerId;

export const playerById = (state: GameState, id: string | null): PlayerView | undefined =>
  id ? state.players.find((p) => p.id === id) : undefined;

export const nickname = (state: GameState, id: string | null): string =>
  playerById(state, id)?.nickname ?? '?';

/** La carte de pyramide actuellement en jeu (la dernière retournée). */
export const activePyramidCard = (state: GameState): PyramidCardView | undefined =>
  state.currentSlot
    ? state.pyramid.find(
        (c) => c.row === state.currentSlot!.row && c.col === state.currentSlot!.col,
      )
    : undefined;
