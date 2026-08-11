import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { PlayingCard } from '@/components/PlayingCard';
import { HAND_SIZE } from '@/lib/cards';
import type { HandCardView } from '@/lib/types';
import { colors, spacing, typography } from '@/theme';

interface Props {
  hand: HandCardView[];
  /** Mode assisté : maintenir le doigt révèle la carte à son propriétaire. */
  peekAllowed: boolean;
  /** En Phase 3, sélectionner une carte sert à la jouer ou à bluffer. */
  selectable?: boolean;
  selectedId?: string | null;
  onSelect?: (cardId: string) => void;
}

/**
 * La main du joueur, en bas de l'écran.
 *
 * Les cartes restent face cachée par défaut : c'est un jeu de mémoire. En mode
 * assisté (`peekAllowed`), un appui maintenu les retourne le temps de la
 * pression : jamais un simple tap, pour éviter de les exposer par accident.
 */
export function PlayerHand({
  hand,
  peekAllowed,
  selectable,
  selectedId,
  onSelect,
}: Props) {
  const [peekingId, setPeekingId] = useState<string | null>(null);

  const slots = Array.from({ length: HAND_SIZE }, (_, i) => {
    const slot = i + 1;
    return hand.find((c) => c.slot === slot) ?? null;
  });

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {slots.map((card, i) => {
          if (!card) {
            return <View key={`empty-${i}`} style={styles.placeholder} />;
          }

          const peeking = peekingId === card.id;
          const selected = selectedId === card.id;

          return (
            <Pressable
              key={card.id}
              accessibilityRole="button"
              accessibilityLabel={`Carte ${card.slot}`}
              accessibilityHint={
                peekAllowed ? 'Maintenir pour regarder la carte' : undefined
              }
              delayLongPress={120}
              onLongPress={() => {
                if (!peekAllowed || !card.card) return;
                Haptics.selectionAsync().catch(() => {});
                setPeekingId(card.id);
              }}
              onPressOut={() => setPeekingId(null)}
              onPress={() => selectable && onSelect?.(card.id)}
              style={selected && styles.selected}
            >
              <PlayingCard card={card.card} faceUp={peeking} size="md" highlight={selected} />
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.hint}>
        {peekAllowed
          ? 'Maintiens une carte pour la revoir'
          : 'Mémoire pure, à toi de te souvenir'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  placeholder: {
    width: 68,
    height: 96,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  selected: {
    transform: [{ translateY: -10 }],
  },
  hint: {
    ...typography.caption,
    color: colors.textFaint,
    textTransform: 'uppercase',
  },
});
