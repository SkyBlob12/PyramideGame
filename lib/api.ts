/**
 * Enveloppes typées autour des RPC Postgres.
 *
 * Le client ne fait jamais de `.from('table')` : toute lecture passe par
 * `fetchGameState`, toute écriture par une RPC qui valide les règles côté
 * serveur. Ce fichier est la seule frontière réseau de l'app.
 */
import { ensureSession, supabase } from './supabase.ts';
import type { GameState } from './types.ts';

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
