import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ClaimModal } from '@/components/ClaimModal';
import { ErrorBanner } from '@/components/ErrorBanner';
import { DealingView } from '@/components/game/DealingView';
import { FinishedView } from '@/components/game/FinishedView';
import { PlayingView } from '@/components/game/PlayingView';
import { useGameConnection } from '@/hooks/useGameConnection';
import { nickname } from '@/lib/types';
import { useGameStore } from '@/stores/game';
import { colors, spacing, typography } from '@/theme';

/**
 * Écran de partie. Sa seule responsabilité est d'aiguiller vers la vue de la
 * phase courante : toutes les décisions de jeu sont prises par les RPC.
 */
export default function GameScreen() {
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();

  useGameConnection(code);

  const state = useGameStore((s) => s.state);
  const error = useGameStore((s) => s.error);
  const busy = useGameStore((s) => s.busy);
  const clearError = useGameStore((s) => s.clearError);
  const leave = useGameStore((s) => s.leave);
  const guess = useGameStore((s) => s.guess);
  const giveSips = useGameStore((s) => s.giveSips);
  const flipNext = useGameStore((s) => s.flipNext);
  const claim = useGameStore((s) => s.claim);
  const respond = useGameStore((s) => s.respond);
  const peek = useGameStore((s) => s.peek);

  // Un joueur qui rouvre l'app sur une partie revenue au salon est renvoyé
  // au bon écran plutôt que de rester sur une pyramide vide.
  useEffect(() => {
    if (state?.phase === 'lobby') router.replace(`/lobby/${state.code}`);
  }, [state, router]);

  const quit = async () => {
    await leave();
    router.replace('/');
  };

  if (!state) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.centered}>
          <ActivityIndicator color={colors.neon} />
          <Text style={styles.loading}>Connexion à la partie…</Text>
          <ErrorBanner message={error} onDismiss={clearError} />
        </View>
      </SafeAreaView>
    );
  }

  const pendingClaim =
    state.claims.find((c) => c.targetId === state.myPlayerId && c.status === 'pending') ?? null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={quit} hitSlop={12} accessibilityRole="button">
          <Text style={styles.leave}>← Quitter</Text>
        </Pressable>
        <Text style={styles.code}>{state.code}</Text>
      </View>

      <View style={styles.banner}>
        <ErrorBanner message={error} onDismiss={clearError} />
      </View>

      <View style={styles.body}>
        {state.phase === 'dealing' && (
          <DealingView
            state={state}
            busy={busy}
            onGuess={(value) => guess(value)}
            onAssignSips={giveSips}
          />
        )}
        {state.phase === 'playing' && (
          <PlayingView
            state={state}
            busy={busy}
            onFlipNext={flipNext}
            onClaim={claim}
            onPeek={peek}
          />
        )}
        {state.phase === 'finished' && <FinishedView state={state} onLeave={quit} />}
      </View>

      <ClaimModal
        claim={pendingClaim}
        claimerName={nickname(state, pendingClaim?.claimerId ?? null)}
        busy={busy}
        onAccept={() => pendingClaim && respond(pendingClaim.id, false)}
        onChallenge={() => pendingClaim && respond(pendingClaim.id, true)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  loading: { ...typography.body, color: colors.textMuted },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  leave: { ...typography.label, color: colors.textMuted },
  code: { ...typography.label, color: colors.gold, letterSpacing: 3 },

  banner: { paddingHorizontal: spacing.lg },
  body: { flex: 1 },
});
