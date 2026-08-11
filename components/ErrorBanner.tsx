import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, radius, spacing, typography } from '@/theme';

interface ErrorBannerProps {
  message: string | null;
  onDismiss: () => void;
}

/**
 * Bandeau d'erreur non bloquant. Les messages viennent des exceptions Postgres,
 * déjà rédigées pour l'utilisateur (« Le salon est complet. »).
 */
export function ErrorBanner({ message, onDismiss }: ErrorBannerProps) {
  if (!message) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Masquer l'erreur"
      onPress={onDismiss}
      style={styles.banner}
    >
      <Text style={styles.text}>{message}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  text: {
    ...typography.body,
    color: colors.danger,
    textAlign: 'center',
  },
});

export default ErrorBanner;
