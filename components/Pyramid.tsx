import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PlayingCard } from '@/components/PlayingCard';
import type { PyramidCardView } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface Props {
  cards: PyramidCardView[];
  baseSize: number;
  currentSlot: { row: number; col: number } | null;
  /** Seul l'hôte retourne les cartes. */
  canFlip: boolean;
  onFlipNext: () => void;
}

/**
 * La pyramide. Attention à l'orientation : `row = 1` est la base (5 cartes,
 * 1 gorgée) et s'affiche EN BAS ; le sommet est en haut. On parcourt donc les
 * étages à l'envers pour le rendu.
 */
export function Pyramid({ cards, baseSize, currentSlot, canFlip, onFlipNext }: Props) {
  const rows = Array.from({ length: baseSize }, (_, i) => baseSize - i); // sommet -> base
  const allFlipped = cards.length > 0 && cards.every((c) => c.faceUp);

  return (
    <View style={styles.container}>
      {rows.map((row) => {
        const rowCards = cards
          .filter((c) => c.row === row)
          .sort((a, b) => a.col - b.col);

        return (
          <View key={row} style={styles.row}>
            <Text style={styles.rowBadge}>{row}</Text>
            {rowCards.map((card) => (
              <PlayingCard
                key={card.id}
                card={card.card}
                faceUp={card.faceUp}
                size="sm"
                highlight={currentSlot?.row === card.row && currentSlot?.col === card.col}
                style={styles.card}
              />
            ))}
          </View>
        );
      })}

      {canFlip && !allFlipped && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retourner la carte suivante"
          onPress={onFlipNext}
          style={({ pressed }) => [styles.flipHint, pressed && styles.flipHintPressed]}
        >
          <Text style={styles.flipHintText}>Retourner la carte suivante</Text>
        </Pressable>
      )}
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
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowBadge: {
    ...typography.caption,
    color: colors.textFaint,
    width: 14,
    textAlign: 'right',
  },
  card: {
    // Compense le badge d'étage pour garder la pyramide centrée.
    marginLeft: 0,
  },
  flipHint: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: colors.surface,
  },
  flipHintPressed: { opacity: 0.6 },
  flipHintText: {
    ...typography.label,
    color: colors.gold,
  },
});
