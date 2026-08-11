import { ActivityIndicator, Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';

import { colors, glow, radius, spacing, typography } from '@/theme';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const TINTS: Record<Variant, string> = {
  primary: colors.neon,
  secondary: colors.cyan,
  ghost: colors.textMuted,
  danger: colors.danger,
};

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  /** Occupe toute la largeur disponible. */
  block?: boolean;
  style?: ViewStyle;
}

export function NeonButton({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  block,
  style,
}: Props) {
  const tint = TINTS[variant];
  const inert = disabled || loading;
  const filled = variant === 'primary';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inert, busy: !!loading }}
      disabled={inert}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        { borderColor: tint },
        filled && { backgroundColor: colors.neonSoft },
        !inert && glow(tint, pressed ? 0.4 : 1),
        block && styles.block,
        pressed && styles.pressed,
        inert && styles.inert,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={tint} size="small" />
      ) : (
        <Text style={[styles.label, { color: filled ? colors.text : tint }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  block: { alignSelf: 'stretch' },
  pressed: { transform: [{ scale: 0.97 }] },
  inert: { opacity: 0.4 },
  label: {
    ...typography.heading,
    textAlign: 'center',
  },
});
