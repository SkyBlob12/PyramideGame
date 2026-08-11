import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { NeonButton } from '@/components/NeonButton';
import { PlayerList } from '@/components/PlayerList';
import { PlayingCard } from '@/components/PlayingCard';
import { TargetPicker } from '@/components/TargetPicker';
import {
  type DealStep,
  type GuessValue,
  GUESS_OPTIONS,
  GUESS_PROMPTS,
  HAND_SIZE,
  SIPS_PER_DEAL_STEP,
  suitLabel,
  suitSymbol,
} from '@/lib/cards';
import { type GameState, nickname } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

const OPTION_LABELS: Record<string, string> = {
  red: 'Rouge',
  black: 'Noir',
  higher: 'Plus',
  lower: 'Moins',
  inside: 'Dans',
  outside: 'Dehors',
};

const optionLabel = (value: GuessValue): string =>
  OPTION_LABELS[value] ?? `${suitSymbol(value as never)} ${suitLabel(value as never)}`;

const plural = (n: number) => (n > 1 ? 's' : '');

interface DealingViewProps {
  state: GameState;
  onGuess: (value: GuessValue) => void;
  onAssignSips: (targetId: string) => void;
  busy?: boolean;
}

/** Phase 1 : le joueur actif répond, les autres regardent en direct. */
export function DealingView({ state, onGuess, onAssignSips, busy }: DealingViewProps) {
  const step = (state.currentDealStep ?? 1) as DealStep;
  const myTurn = state.currentPlayerId === state.myPlayerId;
  const who = nickname(state, state.currentPlayerId);
  const sips = SIPS_PER_DEAL_STEP[step - 1];
  const gift = state.pendingGift;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>
          Carte {step} sur {HAND_SIZE} · {sips} gorgée{plural(sips)} en jeu
        </Text>
        <Text style={styles.turn}>{myTurn ? 'À toi de jouer' : `Au tour de ${who}`}</Text>
      </View>

      {/* Les compteurs restent visibles dès la distribution : c'est là que les
          premières gorgées tombent. */}
      <PlayerList
        players={state.players}
        myPlayerId={state.myPlayerId}
        activePlayerId={state.currentPlayerId}
        showSips
        variant="chips"
      />

      {/* Les cartes déjà retournées du joueur actif : visibles par toute la table. */}
      <View style={styles.cards}>
        {Array.from({ length: HAND_SIZE }, (_, index) => {
          const slot = index + 1;
          const revealed = state.currentPlayerCards.find((c) => c.slot === slot);
          const pending = slot === step;

          return (
            <View key={slot} style={styles.slot}>
              <PlayingCard
                card={revealed?.card}
                faceUp={!!revealed}
                size="md"
                highlight={pending}
              />
              <Text style={[styles.slotLabel, pending && styles.slotLabelActive]}>{slot}</Text>
            </View>
          );
        })}
      </View>

      {state.lastGuess && !gift && (
        <View
          style={[
            styles.verdict,
            { borderColor: state.lastGuess.isCorrect ? colors.success : colors.danger },
          ]}
        >
          <Text
            style={[
              styles.verdictText,
              { color: state.lastGuess.isCorrect ? colors.success : colors.danger },
            ]}
          >
            {state.lastGuess.isCorrect
              ? `Bien vu, ${state.lastGuess.sips} gorgée${plural(state.lastGuess.sips)} distribuée${plural(state.lastGuess.sips)}`
              : `Raté, ${state.lastGuess.sips} gorgée${plural(state.lastGuess.sips)} pour ${nickname(state, state.lastGuess.playerId)}`}
          </Text>
        </View>
      )}

      <View style={styles.prompt}>
        {gift ? (
          <>
            <Text style={styles.question}>
              {myTurn
                ? `Bien vu. Qui boit ${gift.sips} gorgée${plural(gift.sips)} ?`
                : `${who} choisit qui boit ${gift.sips} gorgée${plural(gift.sips)}`}
            </Text>
            {myTurn && (
              <TargetPicker
                players={state.players}
                myPlayerId={state.myPlayerId}
                onSelect={onAssignSips}
                disabled={busy}
              />
            )}
          </>
        ) : (
          <>
            <Text style={styles.question}>{GUESS_PROMPTS[step]}</Text>
            {myTurn ? (
              <View style={[styles.options, step === 4 && styles.optionsGrid]}>
                {GUESS_OPTIONS[step].map((option) => (
                  <NeonButton
                    key={option}
                    label={optionLabel(option)}
                    variant={step === 4 ? 'secondary' : 'primary'}
                    onPress={() => onGuess(option)}
                    disabled={busy}
                    style={step === 4 ? styles.gridButton : styles.flexButton}
                  />
                ))}
              </View>
            ) : (
              <Text style={styles.waiting}>{who} réfléchit…</Text>
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, gap: spacing.xl, justifyContent: 'center', padding: spacing.lg },
  header: { alignItems: 'center', gap: spacing.xs },
  eyebrow: {
    ...typography.caption,
    color: colors.gold,
    textTransform: 'uppercase',
  },
  turn: { ...typography.title, color: colors.text },

  cards: { flexDirection: 'row', justifyContent: 'center', gap: spacing.md },
  slot: { alignItems: 'center', gap: spacing.xs },
  slotLabel: { ...typography.caption, color: colors.textFaint },
  slotLabelActive: { color: colors.gold },

  verdict: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  verdictText: { ...typography.label },

  prompt: { gap: spacing.lg, alignItems: 'center' },
  question: { ...typography.heading, color: colors.textMuted, textAlign: 'center' },
  options: { flexDirection: 'row', gap: spacing.md, alignSelf: 'stretch' },
  optionsGrid: { flexWrap: 'wrap', justifyContent: 'center' },
  flexButton: { flex: 1 },
  gridButton: { minWidth: '45%' },
  waiting: { ...typography.body, color: colors.textFaint },
});

export default DealingView;
