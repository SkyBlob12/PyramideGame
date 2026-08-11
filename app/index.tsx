import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErrorBanner } from '@/components/ErrorBanner';
import { NeonButton } from '@/components/NeonButton';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useGameStore } from '@/stores/game';
import { colors, glow, radius, spacing, typography } from '@/theme';

const CODE_LENGTH = 6;

export default function HomeScreen() {
  const router = useRouter();

  const nickname = useGameStore((s) => s.nickname);
  const setNickname = useGameStore((s) => s.setNickname);
  const loadNickname = useGameStore((s) => s.loadNickname);
  const host = useGameStore((s) => s.host);
  const busy = useGameStore((s) => s.busy);
  const error = useGameStore((s) => s.error);
  const clearError = useGameStore((s) => s.clearError);

  const [code, setCode] = useState('');

  useEffect(() => {
    void loadNickname();
  }, [loadNickname]);

  const trimmed = nickname.trim();
  const ready = isSupabaseConfigured && trimmed.length >= 2;
  const canJoin = ready && code.length === CODE_LENGTH;

  const createGame = async () => {
    try {
      const created = await host();
      router.push(`/lobby/${created}`);
    } catch {
      // Le message est déjà dans le store, affiché par le bandeau.
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>Jeu de soirée</Text>
            <Text style={styles.title}>LA{'\n'}PYRAMIDE</Text>
            <Text style={styles.tagline}>Mémoire, bluff et mauvaise foi.</Text>
          </View>

          <ErrorBanner message={error} onDismiss={clearError} />

          {!isSupabaseConfigured && (
            <View style={styles.setup}>
              <Text style={styles.setupTitle}>Configuration manquante</Text>
              <Text style={styles.setupText}>
                Copie `.env.example` vers `.env`, renseigne l'URL et la clé publishable de
                ton projet Supabase, puis relance `npm start`.
              </Text>
            </View>
          )}

          <View style={styles.form}>
            <Text style={styles.label}>Ton pseudo</Text>
            <TextInput
              value={nickname}
              onChangeText={setNickname}
              placeholder="Comment on t'appelle ?"
              placeholderTextColor={colors.textFaint}
              maxLength={16}
              autoCapitalize="words"
              autoCorrect={false}
              style={styles.input}
            />

            <NeonButton
              label="Créer une partie"
              onPress={createGame}
              disabled={!ready}
              loading={busy}
              block
            />

            <View style={styles.separator}>
              <View style={styles.line} />
              <Text style={styles.separatorText}>ou</Text>
              <View style={styles.line} />
            </View>

            <Text style={styles.label}>Code du salon</Text>
            <TextInput
              value={code}
              onChangeText={(value) => setCode(value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="ABC123"
              placeholderTextColor={colors.textFaint}
              maxLength={CODE_LENGTH}
              autoCapitalize="characters"
              autoCorrect={false}
              style={[styles.input, styles.codeInput]}
            />

            <NeonButton
              label="Rejoindre"
              variant="secondary"
              onPress={() => router.push(`/lobby/${code}`)}
              disabled={!canJoin}
              block
            />
          </View>

          <Text style={styles.footer}>Buvez avec modération. L'abus d'alcool est dangereux.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    padding: spacing.xl,
    gap: spacing.xl,
    justifyContent: 'center',
  },
  hero: { alignItems: 'center', gap: spacing.sm },
  eyebrow: {
    ...typography.caption,
    color: colors.cyan,
    textTransform: 'uppercase',
  },
  title: {
    ...typography.display,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 44,
    textShadowColor: colors.neon,
    textShadowRadius: 24,
  },
  tagline: { ...typography.body, color: colors.textMuted },

  setup: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  setupTitle: { ...typography.label, color: colors.gold },
  setupText: { ...typography.body, color: colors.textMuted },

  form: { gap: spacing.md },
  label: {
    ...typography.label,
    color: colors.textMuted,
    marginLeft: spacing.sm,
  },
  input: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    ...glow(colors.neon, 0.3),
  },
  codeInput: {
    ...typography.mono,
    textAlign: 'center',
    color: colors.gold,
  },
  separator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.sm,
  },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  separatorText: {
    ...typography.caption,
    color: colors.textFaint,
    textTransform: 'uppercase',
  },
  footer: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
  },
});
