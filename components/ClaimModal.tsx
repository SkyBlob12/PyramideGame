import { Modal, StyleSheet, Text, View } from 'react-native';

import { NeonButton } from '@/components/NeonButton';
import { PlayingCard } from '@/components/PlayingCard';
import { cardName } from '@/lib/cards';
import type { ClaimView } from '@/lib/types';
import { colors, glow, radius, spacing, typography } from '@/theme';

interface Props {
  claim: ClaimView | null;
  claimerName: string;
  onAccept: () => void;
  onChallenge: () => void;
  busy?: boolean;
}

/**
 * Pop-up temps réel : quelqu'un me distribue des gorgées.
 *
 * Non annulable (`onRequestClose` ignoré) : la seule sortie est de boire ou
 * d'accuser. Le serveur accepte automatiquement à l'expiration du délai.
 */
export function ClaimModal({ claim, claimerName, onAccept, onChallenge, busy }: Props) {
  const open = claim !== null && claim.status === 'pending';

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        {claim && (
          <View style={[styles.sheet, glow(colors.hot, 1.2)]}>
            <Text style={styles.eyebrow}>Tu es visé</Text>

            <Text style={styles.title}>
              <Text style={styles.name}>{claimerName}</Text> te donne{' '}
              <Text style={styles.sips}>
                {claim.sips} gorgée{claim.sips > 1 ? 's' : ''}
              </Text>
            </Text>

            <View style={styles.cardRow}>
              <PlayingCard card={claim.pyramidCard} faceUp size="lg" />
            </View>

            <Text style={styles.subtitle}>
              Il prétend avoir un {cardName(claim.pyramidCard).split(' de ')[0]}.
            </Text>

            <View style={styles.actions}>
              <NeonButton label="J'accepte, je bois" onPress={onAccept} loading={busy} block />
              <NeonButton
                label="Tu mens !"
                variant="danger"
                onPress={onChallenge}
                loading={busy}
                block
              />
            </View>

            <Text style={styles.warning}>
              S'il bluffait, il boit le double. Sinon, c'est toi.
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 6, 15, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.hot,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  eyebrow: {
    ...typography.caption,
    color: colors.hot,
    textTransform: 'uppercase',
  },
  title: {
    ...typography.title,
    color: colors.text,
    textAlign: 'center',
  },
  name: { color: colors.cyan },
  sips: { color: colors.gold },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  cardRow: {
    marginVertical: spacing.sm,
    alignItems: 'center',
  },
  actions: {
    alignSelf: 'stretch',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  warning: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
  },
});
