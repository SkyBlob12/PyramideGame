/**
 * La Pyramide : modèle de cartes et règles pures.
 *
 * Ce module est volontairement sans dépendance et 100 % déterministe :
 * aucune I/O, aucun accès réseau, aucun état global. Il est la référence
 * partagée entre le client (affichage, prévisualisation) et le serveur
 * (fonctions SQL de `0003_deck.sql`, qui miroitent ces règles).
 *
 * Rappel : le mélange fait foi côté serveur. `shuffle()` ici sert aux tests,
 * aux animations locales et au mode entraînement hors-ligne.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const;
export type Suit = (typeof SUITS)[number];

/** 11 = Valet, 12 = Dame, 13 = Roi, 14 = As (As haut). */
export const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
export type Rank = (typeof RANKS)[number];

export type CardColor = 'red' | 'black';

export interface Card {
  rank: Rank;
  suit: Suit;
}

/** Une carte à sa position dans le paquet mélangé (miroir de `cards.deck_index`). */
export interface DeckCard extends Card {
  deckIndex: number;
}

/**
 * Emplacement dans la pyramide.
 * Convention serveur : `row = 1` est la BASE (la plus large, 1 gorgée),
 * `row = baseSize` est le SOMMET (1 carte, `baseSize` gorgées).
 */
export interface PyramidSlot {
  row: number;
  col: number;
  /** Gorgées en jeu sur cet étage : vaut exactement `row`. */
  sips: number;
}

export interface PyramidCard extends PyramidSlot {
  card: DeckCard;
}

// ---------------------------------------------------------------------------
// Constantes de règles
// ---------------------------------------------------------------------------

export const HAND_SIZE = 4;
export const DEFAULT_BASE_SIZE = 5;

/** Gorgées en jeu à chaque étape de la Phase 1 (carte 1 → 1 gorgée, ... carte 4 → 4). */
export const SIPS_PER_DEAL_STEP = [1, 2, 3, 4] as const;

/**
 * Barème des gorgées par étage de pyramide.
 *   `row`    : 1, 2, 3, 4, 5   (le numéro de l'étage)
 *   `double` : 2, 4, 6, 8, 10  (deux fois le numéro de l'étage)
 */
export type SipsScale = 'row' | 'double';

export interface GameSettings {
  baseSize: number;
  /** `true` : le joueur peut consulter ses cartes, contre des gorgées. */
  peekAllowed: boolean;
  /** `true` : une égalité de valeur fait perdre le joueur. */
  tieLoses: boolean;
  sipsScale: SipsScale;
}

export const DEFAULT_SETTINGS: GameSettings = {
  baseSize: DEFAULT_BASE_SIZE,
  peekAllowed: true,
  tieLoses: true,
  sipsScale: 'row',
};

export const SIPS_SCALE_LABELS: Record<SipsScale, string> = {
  row: 'Le numéro de l\'étage',
  double: 'Deux fois le numéro de l\'étage',
};

// ---------------------------------------------------------------------------
// Helpers d'affichage
// ---------------------------------------------------------------------------

const RANK_LABELS: Record<Rank, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'V', 12: 'D', 13: 'R', 14: 'A',
};

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const SUIT_LABELS: Record<Suit, string> = {
  spades: 'Pique',
  hearts: 'Cœur',
  diamonds: 'Carreau',
  clubs: 'Trèfle',
};

export const rankLabel = (rank: Rank): string => RANK_LABELS[rank];
export const suitSymbol = (suit: Suit): string => SUIT_SYMBOLS[suit];
export const suitLabel = (suit: Suit): string => SUIT_LABELS[suit];

export const colorOf = (suit: Suit): CardColor =>
  suit === 'hearts' || suit === 'diamonds' ? 'red' : 'black';

export const isRed = (suit: Suit): boolean => colorOf(suit) === 'red';

/** Ex. « D♥ » : format compact pour les cartes affichées. */
export const cardLabel = (card: Card): string =>
  `${rankLabel(card.rank)}${suitSymbol(card.suit)}`;

/** Ex. « Dame de Cœur » : format long pour les annonces et notifications. */
export const cardName = (card: Card): string =>
  `${rankLabel(card.rank)} de ${suitLabel(card.suit)}`;

export const sameCard = (a: Card, b: Card): boolean =>
  a.rank === b.rank && a.suit === b.suit;

// ---------------------------------------------------------------------------
// Génération et mélange
// ---------------------------------------------------------------------------

/** Les 52 cartes, dans l'ordre canonique (non mélangé). */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

export type Rng = () => number;

/**
 * PRNG seedable (mulberry32). Sert aux tests reproductibles et au replay
 * d'une partie : pas à la sécurité.
 */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates. Ne modifie pas l'entrée. */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Mélange les 52 cartes et leur attribue leur `deckIndex` définitif. */
export function createShuffledDeck(rng: Rng = Math.random): DeckCard[] {
  return shuffle(createDeck(), rng).map((card, deckIndex) => ({ ...card, deckIndex }));
}

// ---------------------------------------------------------------------------
// Pyramide
// ---------------------------------------------------------------------------

/** 5 + 4 + 3 + 2 + 1 = 15 cartes pour une base de 5. */
export const pyramidSize = (baseSize: number): number => (baseSize * (baseSize + 1)) / 2;

/** Nombre de cartes sur un étage : la base en a `baseSize`, le sommet 1. */
export const rowWidth = (row: number, baseSize: number): number => baseSize - row + 1;

/** Gorgées en jeu sur un étage, selon le barème de la partie. */
export const sipsForRow = (row: number, scale: SipsScale = 'row'): number =>
  scale === 'double' ? row * 2 : row;

/** Le barème complet, pour l'afficher dans les règles du salon. Ex. « 1 · 2 · 4 · 8 · 16 ». */
export const sipsScalePreview = (baseSize: number, scale: SipsScale): string =>
  Array.from({ length: baseSize }, (_, i) => sipsForRow(i + 1, scale)).join(' · ');

/**
 * Les emplacements dans l'ordre exact de révélation :
 * toute la base de gauche à droite, puis l'étage suivant, etc.
 */
export function pyramidSlots(
  baseSize: number = DEFAULT_BASE_SIZE,
  scale: SipsScale = 'row',
): PyramidSlot[] {
  const slots: PyramidSlot[] = [];
  for (let row = 1; row <= baseSize; row++) {
    for (let col = 1; col <= rowWidth(row, baseSize); col++) {
      slots.push({ row, col, sips: sipsForRow(row, scale) });
    }
  }
  return slots;
}

/** Emplacement suivant à retourner, ou `null` si la pyramide est épuisée. */
export function nextPyramidSlot(
  current: PyramidSlot | null,
  baseSize: number = DEFAULT_BASE_SIZE,
  scale: SipsScale = 'row',
): PyramidSlot | null {
  if (!current) return { row: 1, col: 1, sips: sipsForRow(1, scale) };
  if (current.col < rowWidth(current.row, baseSize)) {
    return { row: current.row, col: current.col + 1, sips: sipsForRow(current.row, scale) };
  }
  const row = current.row + 1;
  if (row > baseSize) return null;
  return { row, col: 1, sips: sipsForRow(row, scale) };
}

// ---------------------------------------------------------------------------
// Distribution
// ---------------------------------------------------------------------------

/** Nombre de joueurs supportés : 52 cartes − la pyramide, à 4 cartes chacun. */
export const maxPlayers = (baseSize: number = DEFAULT_BASE_SIZE): number =>
  Math.floor((52 - pyramidSize(baseSize)) / HAND_SIZE);

export interface Deal {
  /** Les mains, indexées par `seat`. Chaque main est dans l'ordre de distribution. */
  hands: DeckCard[][];
  pyramid: PyramidCard[];
  /** Cartes restantes, non utilisées. */
  stock: DeckCard[];
}

/**
 * Découpe un paquet mélangé pour une partie complète.
 *
 * L'ordre reproduit celui du jeu réel : la Phase 1 distribue carte par carte, à
 * tour de rôle (la carte 1 de chacun, puis la carte 2 de chacun, etc.), et la
 * pyramide est bâtie ensuite avec le talon restant.
 *
 * En ligne, le serveur ne matérialise pas ce découpage d'un coup : les cartes
 * passent en `location = 'hand'` au fil des devinettes. Cette fonction sert au
 * mode hors-ligne, aux tests et à la prévisualisation.
 */
export function dealGame(
  deck: readonly DeckCard[],
  playerCount: number,
  baseSize: number = DEFAULT_BASE_SIZE,
): Deal {
  if (playerCount < 2) {
    throw new Error('Il faut au moins 2 joueurs.');
  }
  if (playerCount > maxPlayers(baseSize)) {
    throw new Error(
      `${playerCount} joueurs : impossible. Maximum ${maxPlayers(baseSize)} avec une base de ${baseSize}.`,
    );
  }

  const needed = playerCount * HAND_SIZE + pyramidSize(baseSize);
  if (deck.length < needed) {
    throw new Error(`Paquet trop petit : ${needed} cartes nécessaires, ${deck.length} fournies.`);
  }

  let cursor = 0;
  const hands: DeckCard[][] = Array.from({ length: playerCount }, () => []);

  // Tour de table par carte, pas quatre cartes d'affilée par joueur.
  for (let slot = 0; slot < HAND_SIZE; slot++) {
    for (let seat = 0; seat < playerCount; seat++) {
      hands[seat].push(deck[cursor++]);
    }
  }

  const pyramid = pyramidSlots(baseSize).map((slot) => ({
    ...slot,
    card: deck[cursor++],
  }));

  return { hands, pyramid, stock: deck.slice(cursor) };
}

// ---------------------------------------------------------------------------
// Phase 1 : les 4 devinettes
// ---------------------------------------------------------------------------

export type DealStep = 1 | 2 | 3 | 4;

export type ColorGuess = 'red' | 'black';
export type HighLowGuess = 'higher' | 'lower';
export type InOutGuess = 'inside' | 'outside';
export type SuitGuess = Suit;

export type GuessValue = ColorGuess | HighLowGuess | InOutGuess | SuitGuess;

export const GUESS_KIND_BY_STEP = {
  1: 'color',
  2: 'higher_lower',
  3: 'inside_outside',
  4: 'suit',
} as const;

export type GuessKind = (typeof GUESS_KIND_BY_STEP)[DealStep];

/** Options proposées à l'écran pour une étape donnée. */
export const GUESS_OPTIONS: Record<DealStep, readonly GuessValue[]> = {
  1: ['red', 'black'],
  2: ['higher', 'lower'],
  3: ['inside', 'outside'],
  4: SUITS,
};

export const GUESS_PROMPTS: Record<DealStep, string> = {
  1: 'Rouge ou Noir ?',
  2: 'Plus ou Moins ?',
  3: 'Dans ou Dehors ?',
  4: 'Quel signe ?',
};

export interface GuessOutcome {
  correct: boolean;
  /** Gorgées en jeu : bues par le joueur si faux, distribuées par lui si juste. */
  sips: number;
  /** `true` si le résultat s'est joué sur une égalité de valeur. */
  tie: boolean;
}

/**
 * Évalue une devinette de Phase 1.
 *
 * @param step     étape 1 à 4 (détermine la question posée)
 * @param guess    la réponse du joueur
 * @param drawn    la carte qui vient d'être tirée
 * @param previous les cartes déjà en main, dans l'ordre de distribution
 */
export function evaluateGuess(
  step: DealStep,
  guess: GuessValue,
  drawn: Card,
  previous: readonly Card[],
  settings: Pick<GameSettings, 'tieLoses'> = DEFAULT_SETTINGS,
): GuessOutcome {
  const sips = SIPS_PER_DEAL_STEP[step - 1];
  const onTie = !settings.tieLoses;

  switch (step) {
    case 1:
      return { correct: guess === colorOf(drawn.suit), sips, tie: false };

    case 2: {
      const [first] = requirePrevious(previous, 1, step);
      if (drawn.rank === first.rank) return { correct: onTie, sips, tie: true };
      const actual: HighLowGuess = drawn.rank > first.rank ? 'higher' : 'lower';
      return { correct: guess === actual, sips, tie: false };
    }

    case 3: {
      const [first, second] = requirePrevious(previous, 2, step);
      const low = Math.min(first.rank, second.rank);
      const high = Math.max(first.rank, second.rank);
      // Toucher une borne est une égalité : ni vraiment dedans, ni dehors.
      if (drawn.rank === low || drawn.rank === high) {
        return { correct: onTie, sips, tie: true };
      }
      const actual: InOutGuess = drawn.rank > low && drawn.rank < high ? 'inside' : 'outside';
      return { correct: guess === actual, sips, tie: false };
    }

    case 4:
      return { correct: guess === drawn.suit, sips, tie: false };
  }
}

function requirePrevious(previous: readonly Card[], count: number, step: DealStep): Card[] {
  if (previous.length < count) {
    throw new Error(
      `Étape ${step} : ${count} carte(s) déjà en main attendue(s), ${previous.length} reçue(s).`,
    );
  }
  return previous.slice(0, count) as Card[];
}

// ---------------------------------------------------------------------------
// Phase 3 : annonces et bluff
// ---------------------------------------------------------------------------

/** Le joueur possède-t-il réellement la valeur retournée ? (bluff = `false`) */
export const hasMatchingRank = (hand: readonly Card[], pyramidCard: Card): boolean =>
  hand.some((card) => card.rank === pyramidCard.rank);

/** Les cartes de la main jouables sur la carte retournée. */
export const matchingCards = (hand: readonly Card[], pyramidCard: Card): Card[] =>
  hand.filter((card) => card.rank === pyramidCard.rank);

/**
 * Résolution d'un « Tu mens ! ».
 * Le perdant boit le double des gorgées annoncées.
 */
export function resolveChallenge(
  revealed: Card,
  pyramidCard: Card,
  claimerId: string,
  challengerId: string,
  sips: number,
): { isBluff: boolean; loserId: string; penaltySips: number } {
  const isBluff = revealed.rank !== pyramidCard.rank;
  return {
    isBluff,
    loserId: isBluff ? claimerId : challengerId,
    penaltySips: sips * 2,
  };
}
