/**
 * Client Supabase et session anonyme.
 *
 * L'app n'a pas de compte utilisateur : chaque appareil signe anonymement au
 * premier lancement et garde son `auth.uid()` dans AsyncStorage. C'est cet uid
 * qui identifie le joueur dans toutes les policies RLS, et qui permet de
 * retrouver son siège après un crash ou un changement de réseau.
 */
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Faux si le `.env` n'est pas rempli. L'app affiche alors un écran
 * d'explication au lieu de planter sur un `createClient` invalide.
 */
export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase = createClient(
  url ?? 'http://localhost:54321',
  anonKey ?? 'anon-key-absente',
  {
    auth: {
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      // Pas de redirection OAuth dans cette app : inutile de lire l'URL.
      detectSessionInUrl: false,
    },
    realtime: {
      // La partie ne génère qu'un évènement par action : 10/s est large.
      params: { eventsPerSecond: 10 },
    },
  },
);

let sessionPromise: Promise<Session> | null = null;

/**
 * Garantit une session anonyme. Les appels concurrents partagent la même
 * promesse : sans ça, deux écrans montés en parallèle créeraient deux comptes.
 */
export function ensureSession(): Promise<Session> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) return data.session;

      const { data: signed, error } = await supabase.auth.signInAnonymously();
      if (error || !signed.session) {
        sessionPromise = null;
        throw new Error(error?.message ?? 'Session anonyme impossible.');
      }
      return signed.session;
    })();
  }
  return sessionPromise;
}
