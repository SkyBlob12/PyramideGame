import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PlayerView } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface TargetPickerProps {
  players: PlayerView[];
  /** Exclu de la liste : on ne se désigne jamais soi-même. */
  myPlayerId: string;
  selectedId?: string | null;
  onSelect: (playerId: string) => void;
  disabled?: boolean;
}

/** Choix d'une victime, en Phase 1 comme en Phase 3. */
export function TargetPicker({
  players,
  myPlayerId,
  selectedId,
  onSelect,
  disabled,
}: TargetPickerProps) {
  const targets = players.filter((player) => player.id !== myPlayerId);

  return (
    <View style={styles.row}>
      {targets.map((player) => {
        const selected = player.id === selectedId;
        return (
          <Pressable
            key={player.id}
            accessibilityRole="button"
            accessibilityLabel={`Désigner ${player.nickname}`}
            accessibilityState={{ selected }}
            disabled={disabled}
            onPress={() => onSelect(player.id)}
            style={({ pressed }) => [
              styles.chip,
              selected && styles.chipSelected,
              pressed && styles.chipPressed,
              disabled && styles.chipDisabled,
            ]}
          >
            <Text style={[styles.name, selected && styles.nameSelected]} numberOfLines={1}>
              {player.nickname}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minWidth: 96,
    alignItems: 'center',
  },
  chipSelected: {
    borderColor: colors.hot,
    backgroundColor: colors.surfaceAlt,
  },
  chipPressed: { opacity: 0.7 },
  chipDisabled: { opacity: 0.4 },
  name: { ...typography.body, color: colors.text },
  nameSelected: { color: colors.hot },
});

export default TargetPicker;
