import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { NeonButton } from '@/components/NeonButton';
import type { GameState } from '@/lib/types';
import { colors, glow, radius, spacing, typography } from '@/theme';

interface FinishedViewProps {
  state: GameState;
  onLeave: () => void;
}

/** Récapitulatif de fin de partie, classé par gorgées bues. */
export function FinishedView({ state, onLeave }: FinishedViewProps) {
  const ranking = [...state.players].sort((a, b) => b.sipsTaken - a.sipsTaken);
  const total = ranking.reduce((sum, player) => sum + player.sipsTaken, 0);
  const most = ranking[0];
  const best = [...state.players].sort((a, b) => b.sipsGiven - a.sipsGiven)[0];

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Pyramide épuisée</Text>
        <Text style={styles.title}>Fin de partie</Text>
        <Text style={styles.total}>
          {total} gorgée{total > 1 ? 's' : ''} distribuée{total > 1 ? 's' : ''} en tout
        </Text>
      </View>

      {most && best && (
        <View style={styles.awards}>
          <Award label="A le plus bu" name={most.nickname} value={most.sipsTaken} tint={colors.danger} />
          <Award label="A le plus donné" name={best.nickname} value={best.sipsGiven} tint={colors.cyan} />
        </View>
      )}

      <View style={styles.table}>
        {ranking.map((player, index) => (
          <View key={player.id} style={styles.row}>
            <Text style={styles.rank}>{index + 1}</Text>
            <Text
              style={[styles.name, player.id === state.myPlayerId && styles.nameMe]}
              numberOfLines={1}
            >
              {player.nickname}
              {player.id === state.myPlayerId ? ' (toi)' : ''}
            </Text>
            <Text style={styles.sips}>{player.sipsTaken} bues</Text>
            <Text style={styles.given}>{player.sipsGiven} données</Text>
          </View>
        ))}
      </View>

      <NeonButton label="Retour à l'accueil" onPress={onLeave} block />
      <Text style={styles.footer}>Buvez avec modération. L'abus d'alcool est dangereux.</Text>
    </ScrollView>
  );
}

function Award({
  label,
  name,
  value,
  tint,
}: {
  label: string;
  name: string;
  value: number;
  tint: string;
}) {
  return (
    <View style={[styles.award, { borderColor: tint }, glow(tint, 0.6)]}>
      <Text style={[styles.awardLabel, { color: tint }]}>{label}</Text>
      <Text style={styles.awardName} numberOfLines={1}>
        {name}
      </Text>
      <Text style={styles.awardValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.xl, gap: spacing.xl, flexGrow: 1, justifyContent: 'center' },
  header: { alignItems: 'center', gap: spacing.xs },
  eyebrow: { ...typography.caption, color: colors.gold, textTransform: 'uppercase' },
  title: { ...typography.display, color: colors.text, textAlign: 'center' },
  total: { ...typography.body, color: colors.textMuted },

  awards: { flexDirection: 'row', gap: spacing.md },
  award: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs,
  },
  awardLabel: { ...typography.caption, textTransform: 'uppercase', textAlign: 'center' },
  awardName: { ...typography.heading, color: colors.text },
  awardValue: { ...typography.title, color: colors.gold },

  table: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rank: { ...typography.label, color: colors.textFaint, width: 18 },
  name: { ...typography.body, color: colors.text, flex: 1 },
  nameMe: { color: colors.cyan },
  sips: { ...typography.label, color: colors.danger },
  given: { ...typography.caption, color: colors.textMuted, width: 76, textAlign: 'right' },

  footer: { ...typography.caption, color: colors.textFaint, textAlign: 'center' },
});

export default FinishedView;
