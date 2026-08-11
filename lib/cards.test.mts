/**
 * Tests des règles pures. Aucune dépendance : `node --test lib/cards.test.ts`
 * (Node 22.6+ retire les types nativement).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  type Card,
  type DealStep,
  type GuessValue,
  DEFAULT_BASE_SIZE,
  createDeck,
  createShuffledDeck,
  seededRng,
  shuffle,
  cardLabel,
  colorOf,
  pyramidSize,
  pyramidSlots,
  nextPyramidSlot,
  rowWidth,
  sipsForRow,
  sipsScalePreview,
  maxPlayers,
  dealGame,
  evaluateGuess,
  hasMatchingRank,
  matchingCards,
  resolveChallenge,
} from './cards.ts';

const key = (c: Card) => `${c.rank}${c.suit}`;

// --- Paquet ------------------------------------------------------------------

test('le paquet contient 52 cartes distinctes', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map(key)).size, 52);
});

test('le mélange conserve les cartes et attribue les deckIndex', () => {
  const deck = createShuffledDeck(seededRng(42));
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map(key)).size, 52);
  assert.deepEqual(
    deck.map((c) => c.deckIndex),
    Array.from({ length: 52 }, (_, i) => i),
  );
});

test('une même graine produit le même mélange, une autre non', () => {
  const a = createShuffledDeck(seededRng(7)).map(key);
  const b = createShuffledDeck(seededRng(7)).map(key);
  const c = createShuffledDeck(seededRng(8)).map(key);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('shuffle ne modifie pas le tableau source', () => {
  const source = createDeck();
  const before = source.map(key);
  shuffle(source, seededRng(1));
  assert.deepEqual(source.map(key), before);
});

// --- Pyramide ----------------------------------------------------------------

test('la pyramide compte 15 cartes pour une base de 5', () => {
  assert.equal(pyramidSize(DEFAULT_BASE_SIZE), 15);
  assert.equal(pyramidSlots().length, 15);
});

test('les étages vont de 5 cartes (base, 1 gorgée) à 1 carte (sommet, 5 gorgées)', () => {
  const slots = pyramidSlots();
  assert.equal(rowWidth(1, 5), 5);
  assert.equal(rowWidth(5, 5), 1);
  assert.equal(slots.filter((s) => s.row === 1).length, 5);
  assert.equal(slots.filter((s) => s.row === 5).length, 1);
  assert.equal(slots[0].sips, 1);
  assert.equal(slots.at(-1)!.sips, 5);
});

test('barème « row » : les gorgées valent le numéro d\'étage', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((r) => sipsForRow(r, 'row')), [1, 2, 3, 4, 5]);
  assert.equal(sipsScalePreview(5, 'row'), '1 · 2 · 3 · 4 · 5');
  // Le barème par défaut reste celui-là.
  assert.equal(sipsForRow(4), 4);
});

test('barème « double » : deux fois le numéro d\'étage, pas un doublement cumulatif', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((r) => sipsForRow(r, 'double')), [2, 4, 6, 8, 10]);
  assert.equal(sipsScalePreview(5, 'double'), '2 · 4 · 6 · 8 · 10');

  // Contre-exemple explicite : l'étage 5 ne vaut pas 2^4.
  assert.notEqual(sipsForRow(5, 'double'), 16);
  // Chaque étage vaut exactement le double du barème simple.
  for (const row of [1, 2, 3, 4, 5]) {
    assert.equal(sipsForRow(row, 'double'), sipsForRow(row, 'row') * 2);
  }
});

test('le barème se propage aux emplacements de la pyramide', () => {
  const slots = pyramidSlots(5, 'double');
  assert.equal(slots.find((s) => s.row === 1)!.sips, 2);
  assert.equal(slots.find((s) => s.row === 5)!.sips, 10);
  assert.equal(nextPyramidSlot(null, 5, 'double')!.sips, 2);

  // Le sommet reste atteignable et facturé au bon tarif.
  let slot = nextPyramidSlot(null, 5, 'double');
  let last = slot;
  while (slot) {
    last = slot;
    slot = nextPyramidSlot(slot, 5, 'double');
  }
  assert.equal(last!.row, 5);
  assert.equal(last!.sips, 10);
});

test("l'ordre de révélation part de la base, de gauche à droite", () => {
  const visited: string[] = [];
  let slot = nextPyramidSlot(null);
  while (slot) {
    visited.push(`${slot.row}-${slot.col}`);
    slot = nextPyramidSlot(slot);
  }
  assert.equal(visited.length, 15);
  assert.deepEqual(visited.slice(0, 6), ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1']);
  assert.equal(visited.at(-1), '5-1');
  assert.deepEqual(visited, pyramidSlots().map((s) => `${s.row}-${s.col}`));
});

// --- Distribution ------------------------------------------------------------

test('9 joueurs maximum avec une base de 5', () => {
  assert.equal(maxPlayers(5), 9);
  assert.ok(9 * 4 + pyramidSize(5) <= 52);
});

test('la distribution ne duplique aucune carte', () => {
  const deck = createShuffledDeck(seededRng(2024));
  const { hands, pyramid, stock } = dealGame(deck, 6);

  assert.equal(hands.length, 6);
  hands.forEach((hand) => assert.equal(hand.length, 4));
  assert.equal(pyramid.length, 15);
  assert.equal(stock.length, 52 - 24 - 15);

  const all = [...hands.flat(), ...pyramid.map((p) => p.card), ...stock];
  assert.equal(all.length, 52);
  assert.equal(new Set(all.map(key)).size, 52);
});

test('la distribution tourne carte par carte, pas quatre par joueur', () => {
  const deck = createShuffledDeck(seededRng(77));
  const players = 3;
  const { hands } = dealGame(deck, players);

  // La carte n de chaque joueur est prise dans le même tour de table.
  for (let slot = 0; slot < 4; slot++) {
    for (let seat = 0; seat < players; seat++) {
      assert.equal(
        key(hands[seat][slot]),
        key(deck[slot * players + seat]),
        `carte ${slot + 1} du joueur ${seat}`,
      );
    }
  }

  // Contrôle explicite du contre-exemple : le joueur 0 ne prend pas 4 cartes
  // consécutives du paquet.
  assert.notEqual(key(hands[0][1]), key(deck[1]));
});

test('la distribution refuse les effectifs impossibles', () => {
  const deck = createShuffledDeck(seededRng(1));
  assert.throws(() => dealGame(deck, 1), /au moins 2 joueurs/);
  assert.throws(() => dealGame(deck, 10), /Maximum 9/);
});

// --- Phase 1 : les 4 devinettes ---------------------------------------------

const c = (rank: number, suit: Card['suit']): Card => ({ rank: rank as Card['rank'], suit });

const check = (
  step: DealStep,
  guess: GuessValue,
  drawn: Card,
  previous: Card[] = [],
  tieLoses = true,
) => evaluateGuess(step, guess, drawn, previous, { tieLoses });

test('étape 1 : Rouge ou Noir', () => {
  assert.equal(colorOf('hearts'), 'red');
  assert.equal(check(1, 'red', c(7, 'hearts')).correct, true);
  assert.equal(check(1, 'red', c(7, 'spades')).correct, false);
  assert.equal(check(1, 'black', c(7, 'clubs')).correct, true);
  assert.equal(check(1, 'red', c(7, 'hearts')).sips, 1);
});

test('étape 2 : Plus ou Moins', () => {
  const first = [c(8, 'spades')];
  assert.equal(check(2, 'higher', c(10, 'hearts'), first).correct, true);
  assert.equal(check(2, 'higher', c(3, 'hearts'), first).correct, false);
  assert.equal(check(2, 'lower', c(3, 'hearts'), first).correct, true);
  assert.equal(check(2, 'higher', c(10, 'hearts'), first).sips, 2);
});

test("étape 2 : l'égalité fait boire, sauf si tie_loses est désactivé", () => {
  const first = [c(8, 'spades')];
  const strict = check(2, 'higher', c(8, 'hearts'), first, true);
  assert.equal(strict.correct, false);
  assert.equal(strict.tie, true);
  assert.equal(check(2, 'lower', c(8, 'hearts'), first, true).correct, false);
  assert.equal(check(2, 'higher', c(8, 'hearts'), first, false).correct, true);
});

test('étape 3 : Dans ou Dehors', () => {
  const two = [c(5, 'spades'), c(10, 'hearts')];
  assert.equal(check(3, 'inside', c(7, 'clubs'), two).correct, true);
  assert.equal(check(3, 'outside', c(7, 'clubs'), two).correct, false);
  assert.equal(check(3, 'outside', c(14, 'clubs'), two).correct, true);
  assert.equal(check(3, 'outside', c(2, 'clubs'), two).correct, true);
  assert.equal(check(3, 'inside', c(7, 'clubs'), two).sips, 3);
});

test("étape 3 : l'ordre des deux premières cartes n'importe pas", () => {
  assert.equal(check(3, 'inside', c(7, 'clubs'), [c(10, 'spades'), c(5, 'hearts')]).correct, true);
});

test('étape 3 : toucher une borne est une égalité', () => {
  const two = [c(5, 'spades'), c(10, 'hearts')];
  const low = check(3, 'inside', c(5, 'clubs'), two, true);
  assert.equal(low.correct, false);
  assert.equal(low.tie, true);
  assert.equal(check(3, 'outside', c(10, 'clubs'), two, true).correct, false);
  assert.equal(check(3, 'inside', c(10, 'clubs'), two, false).correct, true);
});

test('étape 3, deux premières cartes identiques : tout est dehors', () => {
  const pair = [c(9, 'spades'), c(9, 'hearts')];
  assert.equal(check(3, 'outside', c(2, 'clubs'), pair).correct, true);
  assert.equal(check(3, 'inside', c(9, 'clubs'), pair).tie, true);
});

test('étape 4 : Quel signe', () => {
  assert.equal(check(4, 'diamonds', c(4, 'diamonds')).correct, true);
  assert.equal(check(4, 'hearts', c(4, 'diamonds')).correct, false);
  assert.equal(check(4, 'diamonds', c(4, 'diamonds')).sips, 4);
});

test('une devinette sans les cartes précédentes est une erreur de programmation', () => {
  assert.throws(() => check(2, 'higher', c(5, 'clubs'), []), /Étape 2 : 1 carte/);
  assert.throws(() => check(3, 'inside', c(5, 'clubs'), [c(2, 'clubs')]), /Étape 3 : 2 carte/);
});

// --- Phase 3 : bluff ---------------------------------------------------------

test('la correspondance se fait sur la valeur, pas sur la couleur', () => {
  const hand = [c(9, 'spades'), c(3, 'hearts'), c(9, 'diamonds'), c(14, 'clubs')];
  assert.equal(hasMatchingRank(hand, c(9, 'hearts')), true);
  assert.equal(hasMatchingRank(hand, c(8, 'hearts')), false);
  assert.equal(matchingCards(hand, c(9, 'hearts')).length, 2);
  assert.deepEqual(matchingCards(hand, c(9, 'hearts')).map(cardLabel), ['9♠', '9♦']);
});

test('le bluffeur démasqué boit le double', () => {
  const r = resolveChallenge(c(4, 'spades'), c(9, 'hearts'), 'claimer', 'challenger', 3);
  assert.equal(r.isBluff, true);
  assert.equal(r.loserId, 'claimer');
  assert.equal(r.penaltySips, 6);
});

test("l'accusateur dans le tort boit le double", () => {
  const r = resolveChallenge(c(9, 'spades'), c(9, 'hearts'), 'claimer', 'challenger', 2);
  assert.equal(r.isBluff, false);
  assert.equal(r.loserId, 'challenger');
  assert.equal(r.penaltySips, 4);
});
