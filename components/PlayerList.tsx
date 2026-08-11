import { StyleSheet, Text, View } from 'react-native';

import type { PlayerView } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface Props {
  players: PlayerView[];
  myPlayerId: string;
  /** Met en avant le joueur dont c'est le tour (Phase 1). */
  activePlayerId?: string | null;
  /** Affiche le compteur de gorgées (inutile dans le lobby). */
  showSips?: boolean;
}

export function PlayerList({ players, myPlayerId, activePlayerId, showSips }: Props) {
  const ordered = [...players].sort((a, b) => a.seat - b.seat);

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

            {showSips && (
              <Text style={styles.sips}>
                {player.sipsTaken} bues · {player.sipsGiven} données
              </Text>
            )}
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
  sips: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
