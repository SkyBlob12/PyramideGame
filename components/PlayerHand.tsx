import { StyleSheet, Text, View } from 'react-native';

import { PlayingCard } from '@/components/PlayingCard';
import { HAND_SIZE } from '@/lib/cards';
import type { HandCardView } from '@/lib/types';
import { colors, spacing, typography } from '@/theme';

interface PlayerHandProps {
  hand: HandCardView[];
  /**
   * Révélation en cours, décidée par le parent après une consultation payée.
   * Il n'existe pas de révélation gratuite : regarder sa main passe par la RPC
   * `peek_hand`, qui facture les gorgées de l'étage et prévient la table.
   */
  revealed?: boolean;
  /** Secondes restantes de révélation. */
  secondsLeft?: number;
  /** Texte affiché sous la main quand rien n'est révélé. */
  hint?: string;
}

/** La main du joueur, en bas de l'écran. Face cachée : c'est un jeu de mémoire. */
export function PlayerHand({ hand, revealed, secondsLeft, hint }: PlayerHandProps) {
  const slots = Array.from({ length: HAND_SIZE }, (_, index) => {
    const slot = index + 1;
    return hand.find((card) => card.slot === slot) ?? null;
  });

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {slots.map((card, index) => {
          if (!card) {
            return <View key={`empty-${index}`} style={styles.placeholder} />;
          }
          return (
            <View
              key={card.id}
              accessible
              accessibilityLabel={
                revealed && card.card
                  ? `Carte ${card.slot}, révélée`
                  : `Carte ${card.slot}, face cachée`
              }
            >
              <PlayingCard card={card.card} faceUp={!!revealed} size="md" />
            </View>
          );
        })}
      </View>

      {revealed && secondsLeft !== undefined ? (
        <Text style={styles.countdown}>Caché dans {secondsLeft} s</Text>
      ) : (
        hint && <Text style={styles.hint}>{hint}</Text>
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
  hint: {
    ...typography.caption,
    color: colors.textFaint,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  countdown: {
    ...typography.caption,
    color: colors.gold,
    textTransform: 'uppercase',
  },
});

export default PlayerHand;
