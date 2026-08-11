import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ClaimComposer } from '@/components/ClaimComposer';
import { NeonButton } from '@/components/NeonButton';
import { PeekBanner } from '@/components/PeekBanner';
import { PlayerHand } from '@/components/PlayerHand';
import { PlayerList } from '@/components/PlayerList';
import { PlayingCard } from '@/components/PlayingCard';
import { Pyramid } from '@/components/Pyramid';
import { cardLabel, rankLabel, sipsForRow } from '@/lib/cards';
import { activePyramidCard, type GameState, nickname } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

/** Durée pendant laquelle la main reste visible après une consultation payée. */
const PEEK_SECONDS = 6;

interface PlayingViewProps {
  state: GameState;
  onFlipNext: () => void;
  onClaim: (targetId: string, handCardId: string) => void;
  onPeek: () => Promise<number | undefined>;
  busy?: boolean;
}

/** Phase 3 : pyramide au centre, main en bas, action contextuelle. */
export function PlayingView({ state, onFlipNext, onClaim, onPeek, busy }: PlayingViewProps) {
  const [composing, setComposing] = useState(false);
  const [peekLeft, setPeekLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Le décompte n'est que de l'affichage : la facturation, elle, a déjà eu lieu
  // côté serveur au moment de l'appel.
  useEffect(() => {
    if (peekLeft <= 0) return;
    timer.current = setInterval(() => setPeekLeft((left) => Math.max(0, left - 1)), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [peekLeft > 0]);

  const isHost = state.hostPlayerId === state.myPlayerId;
  const active = activePyramidCard(state);
  const remaining = state.pyramid.filter((card) => !card.faceUp).length;

  // Ce que coûte un coup d'oeil, au tarif de l'étage en cours.
  const peekCost = sipsForRow(state.currentSlot?.row ?? 1, state.settings.sipsScale);

  const peek = async () => {
    const sips = await onPeek();
    if (sips !== undefined) setPeekLeft(PEEK_SECONDS);
  };

  // Une annonce que j'ai lancée et qui attend encore sa réponse.
  const myPending = state.claims.find((claim) => claim.claimerId === state.myPlayerId);
  const canClaim = !!active?.card && !myPending && state.myHand.length > 0;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.status}>
          {active?.card ? (
            <>
              <Text style={styles.eyebrow}>
                Étage {active.row} · {active.sips} gorgée{active.sips > 1 ? 's' : ''}
              </Text>
              <Text style={styles.headline}>Un {rankLabel(active.card.rank)} est tombé</Text>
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
          canFlip={isHost && !busy}
          onFlipNext={onFlipNext}
        />

        <Text style={styles.remaining}>
          {remaining === 0 ? 'Pyramide terminée' : `${remaining} cartes encore cachées`}
        </Text>

        <PeekBanner state={state} />

        <ClaimResult state={state} />

        <View style={styles.scores}>
          <PlayerList players={state.players} myPlayerId={state.myPlayerId} showSips />
        </View>
      </ScrollView>

      <View style={styles.bottom}>
        <PlayerHand
          hand={state.myHand}
          revealed={peekLeft > 0}
          secondsLeft={peekLeft}
          hint={
            state.settings.peekAllowed
              ? 'Regarder coûte des gorgées, et ça se voit'
              : 'Mémoire pure, à toi de te souvenir'
          }
        />

        {myPending ? (
          <Text style={styles.pending}>
            En attente de {nickname(state, myPending.targetId)}…
          </Text>
        ) : (
          <NeonButton
            label="J'ai cette carte, ou je bluffe"
            onPress={() => setComposing(true)}
            disabled={!canClaim || busy}
            block
          />
        )}

        {state.settings.peekAllowed && (
          <NeonButton
            label={
              peekLeft > 0
                ? 'Cartes visibles…'
                : `Regarder ma main (${peekCost} gorgée${peekCost > 1 ? 's' : ''})`
            }
            variant="ghost"
            onPress={peek}
            disabled={busy || peekLeft > 0 || state.myHand.length === 0}
            block
          />
        )}
      </View>

      {active?.card && (
        <ClaimComposer
          visible={composing}
          pyramidCard={active.card}
          sips={active.sips}
          hand={state.myHand}
          players={state.players}
          myPlayerId={state.myPlayerId}
          busy={busy}
          onCancel={() => setComposing(false)}
          onConfirm={(targetId, handCardId) => {
            setComposing(false);
            onClaim(targetId, handCardId);
          }}
        />
      )}
    </View>
  );
}

/** Issue de la dernière annonce réglée, annoncée à toute la table. */
function ClaimResult({ state }: { state: GameState }) {
  const claim = state.lastClaim;
  if (!claim) return null;

  const claimer = nickname(state, claim.claimerId);
  const target = nickname(state, claim.targetId);

  if (claim.status === 'accepted') {
    return (
      <View style={[styles.result, { borderColor: colors.border }]}>
        <Text style={styles.resultText}>
          {target} a bu {claim.sips} gorgée{claim.sips > 1 ? 's' : ''} sans discuter.
        </Text>
      </View>
    );
  }

  const loser = nickname(state, claim.loserId ?? null);
  const tint = claim.isBluff ? colors.danger : colors.success;

  return (
    <View style={[styles.result, { borderColor: tint }]}>
      <View style={styles.resultRow}>
        {claim.revealedCard && <PlayingCard card={claim.revealedCard} faceUp size="sm" />}
        <Text style={[styles.resultText, { color: tint }]}>
          {claim.isBluff
            ? `${claimer} bluffait avec un ${claim.revealedCard ? cardLabel(claim.revealedCard) : '?'}.`
            : `${claimer} disait vrai.`}
          {'\n'}
          {loser} boit {claim.penaltySips} gorgées.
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

  result: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  resultText: { ...typography.body, color: colors.textMuted, flex: 1 },

  bottom: {
    padding: spacing.lg,
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  pending: {
    ...typography.body,
    color: colors.gold,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
});

export default PlayingView;
