/**
 * Joueurs factices, pour tester le multijoueur quand on est seul.
 *
 *   npm run bots -- K7QM3X        3 bots rejoignent ta partie (recommandé)
 *   npm run bots -- K7QM3X 5      5 bots
 *   npm run bots -- --create 3    les bots jouent une partie entière tout seuls
 *
 * Chaque bot est un vrai client Supabase avec sa propre session anonyme, donc
 * un `auth.uid()` distinct. C'est ce qui les rend différentiables, là où deux
 * onglets d'un même navigateur partageraient la même identité.
 *
 * Les bots jouent pour de bon : ils répondent aux devinettes, distribuent les
 * gorgées, annoncent, bluffent et accusent. Leurs décisions sont aléatoires,
 * l'objectif étant d'exercer le moteur, pas de gagner.
 *
 * Les sessions sont conservées dans `.bots/` : relancer réutilise les mêmes
 * comptes anonymes au lieu d'en créer de nouveaux. Ctrl+C les fait quitter.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';

import { createClient } from '@supabase/supabase-js';

const SESSION_DIR = path.join(process.cwd(), '.bots');

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error(
    'Configuration absente. Lance via `npm run bots`, qui charge le .env,\n' +
      'ou vérifie EXPO_PUBLIC_SUPABASE_URL et EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
  );
  process.exit(1);
}

// --- Arguments ---------------------------------------------------------------

const args = process.argv.slice(2);
const create = args.includes('--create');
const positional = args.filter((a) => !a.startsWith('--'));
const code = create ? null : positional[0]?.toUpperCase();
const count = Number(positional[create ? 0 : 1] ?? 3);

if (!create && !code) {
  console.error('Usage : npm run bots -- <CODE> [nombre]   ou   npm run bots -- --create [nombre]');
  process.exit(1);
}
if (!Number.isInteger(count) || count < 1 || count > 8) {
  console.error('Le nombre de bots doit être entre 1 et 8.');
  process.exit(1);
}

// --- Outils ------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chance = (p) => Math.random() < p;
const stamp = () => new Date().toLocaleTimeString();

const GUESS_OPTIONS = {
  1: ['red', 'black'],
  2: ['higher', 'lower'],
  3: ['inside', 'outside'],
  4: ['spades', 'hearts', 'diamonds', 'clubs'],
};

/** Stockage de session sur disque, un fichier par bot. */
function fileStorage(slot) {
  const file = path.join(SESSION_DIR, `${slot}.json`);
  return {
    async getItem() {
      try {
        return await readFile(file, 'utf8');
      } catch {
        return null;
      }
    },
    async setItem(_key, value) {
      await mkdir(SESSION_DIR, { recursive: true });
      await writeFile(file, value, 'utf8');
    },
    async removeItem() {
      await writeFile(file, '', 'utf8').catch(() => {});
    },
  };
}

async function spawnBot(slot) {
  const name = `Bot-${slot}`;
  const client = createClient(url, key, {
    auth: {
      storage: fileStorage(slot),
      storageKey: `bot-${slot}`,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });

  const { data: existing } = await client.auth.getSession();
  if (!existing.session) {
    const { error } = await client.auth.signInAnonymously();
    if (error) throw new Error(`${name} : ${error.message}`);
  }

  return { name, client, playerId: null, claimedCards: new Set() };
}

// --- État partagé ------------------------------------------------------------

const bots = [];
let gameId = null;
let gameCode = code;
let running = true;
let lastLogged = -1;

async function call(bot, fn, params) {
  const { data, error } = await bot.client.rpc(fn, params);
  if (error) {
    // Les courses sont normales : deux bots peuvent viser le même coup.
    // On n'affiche que ce qui n'est pas un simple « trop tard ».
    const benign = /tour|réglée|attente|annonce|commencé/i.test(error.message);
    if (!benign) console.log(`  ${bot.name} : ${error.message}`);
    return null;
  }
  return data;
}

/** Un tour de décision pour un bot, à partir de sa propre vue de l'état. */
async function act(bot) {
  const state = await call(bot, 'get_game_state', { p_game_id: gameId });
  if (!state) return;

  if (state.stateVersion > lastLogged) {
    lastLogged = state.stateVersion;
    console.log(
      `[${stamp()}] v${state.stateVersion} phase=${state.phase} ` +
        `joueurs=${state.players.length} talon=${state.deckRemaining}`,
    );
  }

  // Toujours répondre en premier à ce qui me vise : une annonce en attente
  // bloque le retournement suivant pour toute la table.
  const against = state.claims.find(
    (claim) => claim.targetId === bot.playerId && claim.status === 'pending',
  );
  if (against) {
    const challenge = chance(0.5);
    const result = await call(bot, 'respond_claim', {
      p_claim_id: against.id,
      p_challenge: challenge,
    });
    if (result) {
      console.log(
        challenge
          ? `  ${bot.name} accuse. Bluff : ${result.isBluff ? 'oui' : 'non'}, ${result.sips} gorgées`
          : `  ${bot.name} accepte et boit ${result.sips}`,
      );
    }
    return;
  }

  if (state.phase === 'dealing' && state.currentPlayerId === bot.playerId) {
    if (state.pendingGift) {
      const target = pick(state.players.filter((p) => p.id !== bot.playerId));
      if (target) {
        await call(bot, 'assign_sips', { p_game_id: gameId, p_target_id: target.id });
        console.log(
          `  ${bot.name} donne ${state.pendingGift.sips} gorgées à ${target.nickname}`,
        );
      }
      return;
    }

    const answer = pick(GUESS_OPTIONS[state.currentDealStep] ?? GUESS_OPTIONS[1]);
    const result = await call(bot, 'submit_guess', { p_game_id: gameId, p_value: answer });
    if (result) {
      console.log(
        `  ${bot.name} répond « ${answer} » : ${result.correct ? 'juste' : 'raté'} ` +
          `(${result.card.rank}${result.card.suit[0]})`,
      );
    }
    return;
  }

  if (state.phase !== 'playing') return;

  const active = state.currentSlot
    ? state.pyramid.find(
        (c) => c.row === state.currentSlot.row && c.col === state.currentSlot.col,
      )
    : null;

  // Annoncer, parfois. Une seule fois par carte de pyramide.
  if (active?.card && !bot.claimedCards.has(active.id) && state.myHand.length > 0 && chance(0.4)) {
    bot.claimedCards.add(active.id);
    const target = pick(state.players.filter((p) => p.id !== bot.playerId));
    const card = pick(state.myHand);
    if (target && card) {
      const claimId = await call(bot, 'create_claim', {
        p_game_id: gameId,
        p_target_id: target.id,
        p_hand_card_id: card.id,
      });
      if (claimId) {
        console.log(`  ${bot.name} annonce à ${target.nickname} pour ${active.sips} gorgées`);
      }
    }
    return;
  }

  // Le bot hôte fait avancer la pyramide tout seul, pour que la partie
  // puisse se dérouler sans intervention humaine.
  if (create && bot.playerId === state.hostPlayerId) {
    if (state.claims.length === 0) {
      await call(bot, 'flip_next_pyramid_card', { p_game_id: gameId });
    }
  }
}

async function loop(bot, stagger) {
  await sleep(stagger);
  while (running) {
    try {
      await act(bot);
    } catch (error) {
      console.log(`  ${bot.name} : ${error.message}`);
    }
    await sleep(1400 + Math.random() * 700);
  }
}

async function join(bot, targetCode) {
  const { data, error } = await bot.client.rpc('join_game', {
    p_code: targetCode,
    p_nickname: bot.name,
  });
  if (error) throw new Error(`${bot.name} n'a pas pu rejoindre : ${error.message}`);
  bot.playerId = data.playerId;
  return data;
}

/** Un bot suit la partie par Realtime, ce qui vérifie le canal côté serveur. */
function watch(bot) {
  bot.client
    .channel(`game:${gameId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
      () => {
        void act(bot);
      },
    )
    .subscribe();
}

async function main() {
  for (let slot = 1; slot <= count; slot++) {
    bots.push(await spawnBot(slot));
  }

  if (create) {
    const host = bots[0];
    const { data, error } = await host.client.rpc('create_game', { p_nickname: host.name });
    if (error) throw new Error(`Création impossible : ${error.message}`);

    gameId = data.gameId;
    gameCode = data.code;
    host.playerId = data.playerId;

    console.log(`\n  Code du salon : ${gameCode}\n`);
    console.log(`  ${host.name} est l'hôte. Rejoins avec ce code depuis Expo Go si tu veux,`);
    console.log('  puis appuie sur Entrée ici pour lancer la partie.\n');

    for (const bot of bots.slice(1)) {
      await join(bot, gameCode);
      console.log(`  ${bot.name} a rejoint`);
    }

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on('line', async () => {
      const { error: startError } = await host.client.rpc('start_game', { p_game_id: gameId });
      console.log(startError ? `  Échec du lancement : ${startError.message}` : '  Partie lancée.');
    });
  } else {
    for (const bot of bots) {
      const membership = await join(bot, gameCode);
      gameId = membership.gameId;
      console.log(`  ${bot.name} a rejoint ${gameCode}`);
    }
  }

  watch(bots[0]);
  console.log('\n  Les bots jouent. Ctrl+C pour les faire quitter.\n');

  await Promise.all(bots.map((bot, index) => loop(bot, index * 400)));
}

async function shutdown() {
  running = false;
  console.log('\n  Sortie des bots...');
  await Promise.all(
    bots.map((bot) =>
      gameId
        ? bot.client.rpc('leave_game', { p_game_id: gameId }).catch(() => {})
        : Promise.resolve(),
    ),
  );
  process.exit(0);
}

process.on('SIGINT', shutdown);

main().catch((error) => {
  console.error(`\n  ${error.message}\n`);
  process.exit(1);
});
