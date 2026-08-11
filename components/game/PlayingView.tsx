import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { NeonButton } from '@/components/NeonButton';
import { PlayerHand } from '@/components/PlayerHand';
import { PlayerList } from '@/components/PlayerList';
import { Pyramid } from '@/components/Pyramid';
import { rankLabel } from '@/lib/cards';
import { activePyramidCard, type GameState } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface Props {
  state: GameState;
  onFlipNext: () => void;
  /** Ouvre le sélecteur de cible : « j'ai cette carte » ou bluff. */
  onClaim: () => void;
  busy?: boolean;
}

/** Phase 3 : pyramide au centre, main en bas, action contextuelle. */
export function PlayingView({ state, onFlipNext, onClaim, busy }: Props) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  const isHost = state.hostPlayerId === state.myPlayerId;
  const active = activePyramidCard(state);
  const remaining = state.pyramid.filter((c) => !c.faceUp).length;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.status}>
          {active?.card ? (
            <>
              <Text style={styles.eyebrow}>
                Étage {active.row} · {active.sips} gorgée{active.sips > 1 ? 's' : ''}
              </Text>
              <Text style={styles.headline}>
                Un {rankLabel(active.card.rank)} est tombé
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.eyebrow}>Pyramide intacte</Text>
              <Text style={styles.headline}>
                {isHost ? 'Retourne la première carte' : "L'hôte va retourner la première carte"}
              </Text>
            </>
          )}
        </View>

        <Pyramid
          cards={state.pyramid}
          baseSize={state.settings.baseSize}
          currentSlot={state.currentSlot}
          canFlip={isHost}
          onFlipNext={onFlipNext}
        />

        <Text style={styles.remaining}>
          {remaining === 0 ? 'Pyramide terminée' : `${remaining} cartes encore cachées`}
        </Text>

        <View style={styles.scores}>
          <PlayerList
            players={state.players}
            myPlayerId={state.myPlayerId}
            showSips
          />
        </View>
      </ScrollView>

      <View style={styles.bottom}>
        <PlayerHand
          hand={state.myHand}
          peekAllowed={state.settings.peekAllowed}
          selectable={!!active}
          selectedId={selectedCardId}
          onSelect={(id) => setSelectedCardId((prev) => (prev === id ? null : id))}
        />

        <NeonButton
          label={selectedCardId ? "J'ai cette carte" : 'Je veux bluffer'}
          variant={selectedCardId ? 'primary' : 'secondary'}
          onPress={onClaim}
          disabled={!active || busy}
          block
        />
        <Text style={styles.hint}>
          Personne ne voit ta carte tant qu'on ne t'accuse pas.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: spacing.lg, gap: spacing.lg, alignItems: 'center' },
  status: { alignItems: 'center', gap: spacing.xs },
  eyebrow: { ...typography.caption, color: colors.gold, textTransform: 'uppercase' },
  headline: { ...typography.title, color: colors.text, textAlign: 'center' },
  remaining: { ...typography.caption, color: colors.textFaint },
  scores: { alignSelf: 'stretch' },

  bottom: {
    padding: spacing.lg,
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  hint: { ...typography.caption, color: colors.textFaint, textAlign: 'center' },
});
