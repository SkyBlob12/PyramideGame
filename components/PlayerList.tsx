import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { PlayerView } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface PlayerListProps {
  players: PlayerView[];
  myPlayerId: string;
  /** Met en avant le joueur dont c'est le tour (Phase 1). */
  activePlayerId?: string | null;
  /** Affiche les compteurs de gorgées. Inutile dans le salon, tout est à zéro. */
  showSips?: boolean;
  /**
   * `rows` : une ligne par joueur, pour un écran qui a la place.
   * `chips` : bande horizontale compacte, pour la Phase 1 déjà chargée.
   */
  variant?: 'rows' | 'chips';
}

/** Reçues et données, côte à côte. Les deux chiffres se lisent d'un coup d'oeil. */
function SipCounters({ player, compact }: { player: PlayerView; compact?: boolean }) {
  const taken = `${player.sipsTaken} bue${player.sipsTaken > 1 ? 's' : ''}`;
  const given = `${player.sipsGiven} donnée${player.sipsGiven > 1 ? 's' : ''}`;

  return (
    <View style={styles.counters}>
      <Text
        accessibilityLabel={`${player.nickname} a bu ${player.sipsTaken} gorgées`}
        style={[styles.counter, styles.taken, compact && styles.counterCompact]}
      >
        {compact ? player.sipsTaken : taken}
      </Text>
      <Text
        accessibilityLabel={`${player.nickname} a distribué ${player.sipsGiven} gorgées`}
        style={[styles.counter, styles.given, compact && styles.counterCompact]}
      >
        {compact ? player.sipsGiven : given}
      </Text>
    </View>
  );
}

export function PlayerList({
  players,
  myPlayerId,
  activePlayerId,
  showSips,
  variant = 'rows',
}: PlayerListProps) {
  const ordered = [...players].sort((a, b) => a.seat - b.seat);

  if (variant === 'chips') {
    return (
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {ordered.map((player) => {
            const isActive = player.id === activePlayerId;
            return (
              <View key={player.id} style={[styles.chip, isActive && styles.chipActive]}>
                <Text
                  style={[styles.chipName, player.id === myPlayerId && styles.nameMe]}
                  numberOfLines={1}
                >
                  {player.nickname}
                </Text>
                {showSips && <SipCounters player={player} compact />}
              </View>
            );
          })}
        </ScrollView>
        {showSips && (
          <Text style={styles.legend}>
            <Text style={styles.taken}>bues</Text> · <Text style={styles.given}>données</Text>
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {ordered.map((player) => {
        const isMe = player.id === myPlayerId;
        const isActive = player.id === activePlayerId;

        return (
          <View key={player.id} style={[styles.row, isActive && styles.rowActive]}>
            <View
              style={[
                styles.dot,
                { backgroundColor: player.isConnected ? colors.success : colors.textFaint },
              ]}
            />

            <Text style={[styles.name, isMe && styles.nameMe]} numberOfLines={1}>
              {player.nickname}
              {isMe ? ' (toi)' : ''}
            </Text>

            {player.isHost && <Text style={styles.badge}>HÔTE</Text>}

            {showSips && <SipCounters player={player} />}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowActive: {
    borderColor: colors.gold,
    backgroundColor: colors.surfaceAlt,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: {
    ...typography.body,
    color: colors.text,
    flex: 1,
  },
  nameMe: { color: colors.cyan },
  badge: {
    ...typography.caption,
    color: colors.gold,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },

  counters: { flexDirection: 'row', gap: spacing.xs },
  counter: {
    ...typography.caption,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  counterCompact: { minWidth: 26, textAlign: 'center' },
  taken: { color: colors.danger, borderColor: colors.danger },
  given: { color: colors.cyan, borderColor: colors.cyan },

  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.xs },
  chip: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minWidth: 88,
  },
  chipActive: { borderColor: colors.gold, backgroundColor: colors.surfaceAlt },
  chipName: { ...typography.label, color: colors.text, maxWidth: 96 },
  legend: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
});

export default PlayerList;
