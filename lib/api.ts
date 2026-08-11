/**
 * Enveloppes typées autour des RPC Postgres.
 *
 * Le client ne fait jamais de `.from('table')` : toute lecture passe par
 * `fetchGameState`, toute écriture par une RPC qui valide les règles côté
 * serveur. Ce fichier est la seule frontière réseau de l'app.
 */
import { ensureSession, supabase } from './supabase.ts';
import type { GameState, SettingsPatch } from './types.ts';

export interface Membership {
  gameId: string;
  code: string;
  playerId: string;
}

/**
 * Les RPC lèvent des exceptions Postgres dont le message est déjà rédigé pour
 * l'utilisateur (« Le salon est complet. »). On les laisse remonter telles
 * quelles, en repliant sur un message générique si Supabase renvoie autre chose.
 */
function fail(context: string, error: { message?: string } | null): never {
  const message = error?.message?.trim();
  throw new Error(message && message.length > 0 ? message : `${context} a échoué.`);
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  await ensureSession();
  const { data, error } = await supabase.rpc(name, args);
  if (error) fail(name, error);
  return data as T;
}

export const createGame = (nickname: string): Promise<Membership> =>
  rpc<Membership>('create_game', { p_nickname: nickname });

export const joinGame = (code: string, nickname: string): Promise<Membership> =>
  rpc<Membership>('join_game', { p_code: code, p_nickname: nickname });

export const leaveGame = (gameId: string): Promise<void> =>
  rpc<void>('leave_game', { p_game_id: gameId });

export const startGame = (gameId: string): Promise<void> =>
  rpc<void>('start_game', { p_game_id: gameId });

export const fetchGameState = (gameId: string): Promise<GameState> =>
  rpc<GameState>('get_game_state', { p_game_id: gameId });

export const touchPresence = (gameId: string, connected: boolean): Promise<void> =>
  rpc<void>('touch_presence', { p_game_id: gameId, p_connected: connected });

// --- Moteur de jeu ----------------------------------------------------------

export interface GuessOutcomeDto {
  correct: boolean;
  sips: number;
  card: { rank: number; suit: string };
}

/** Phase 1. Le serveur tire la carte, tranche, et renvoie l'issue. */
export const submitGuess = (gameId: string, value: string): Promise<GuessOutcomeDto> =>
  rpc<GuessOutcomeDto>('submit_guess', { p_game_id: gameId, p_value: value });

/** Phase 1, après une bonne réponse : désigner qui boit. */
export const assignSips = (gameId: string, targetId: string): Promise<void> =>
  rpc<void>('assign_sips', { p_game_id: gameId, p_target_id: targetId });

export const flipNextPyramidCard = (gameId: string): Promise<void> =>
  rpc<void>('flip_next_pyramid_card', { p_game_id: gameId });

/**
 * Phase 3. `handCardId` est la carte que le joueur mise. Le serveur ne vérifie
 * pas qu'elle correspond : c'est précisément ce qui permet de bluffer.
 */
export const createClaim = (
  gameId: string,
  targetId: string,
  handCardId: string,
): Promise<string> =>
  rpc<string>('create_claim', {
    p_game_id: gameId,
    p_target_id: targetId,
    p_hand_card_id: handCardId,
  });

export interface ClaimOutcomeDto {
  challenged: boolean;
  isBluff?: boolean;
  loserId?: string;
  sips: number;
}

/** Accepter et boire, ou accuser. L'accusation est résolue dans la foulée. */
export const respondClaim = (claimId: string, challenge: boolean): Promise<ClaimOutcomeDto> =>
  rpc<ClaimOutcomeDto>('respond_claim', { p_claim_id: claimId, p_challenge: challenge });

/**
 * Consulter sa main. Coûte les gorgées de l'étage en cours et prévient la
 * table : le serveur inscrit l'évènement, il n'y a pas de consultation discrète.
 */
export const peekHand = (gameId: string): Promise<{ sips: number }> =>
  rpc<{ sips: number }>('peek_hand', { p_game_id: gameId });

/** Réglages de partie, hôte et salon uniquement. */
export const updateGameSettings = (gameId: string, patch: SettingsPatch): Promise<void> =>
  rpc<void>('update_game_settings', { p_game_id: gameId, p_patch: patch });
