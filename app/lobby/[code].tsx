import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import { ErrorBanner } from '@/components/ErrorBanner';
import { NeonButton } from '@/components/NeonButton';
import { PlayerList } from '@/components/PlayerList';
import { useGameConnection } from '@/hooks/useGameConnection';
import { maxPlayers, SIPS_SCALE_LABELS, sipsScalePreview } from '@/lib/cards';
import { useGameStore } from '@/stores/game';
import { colors, glow, radius, spacing, typography } from '@/theme';

export default function LobbyScreen() {
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();

  useGameConnection(code);

  const state = useGameStore((s) => s.state);
  const status = useGameStore((s) => s.status);
  const error = useGameStore((s) => s.error);
  const busy = useGameStore((s) => s.busy);
  const onlineIds = useGameStore((s) => s.onlineIds);
  const clearError = useGameStore((s) => s.clearError);
  const start = useGameStore((s) => s.start);
  const leave = useGameStore((s) => s.leave);
  const setSettings = useGameStore((s) => s.setSettings);

  // Le lancement par l'hôte se propage aux autres via `state_version` : tout le
  // monde bascule sur le même changement de phase, sans notification dédiée.
  useEffect(() => {
    if (state && state.phase !== 'lobby' && state.phase !== 'finished') {
      router.replace(`/game/${state.code}`);
    }
  }, [state, router]);

  const quit = async () => {
    await leave();
    router.replace('/');
  };

  if (!state) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.centered}>
          {status === 'error' ? (
            <>
              <ErrorBanner message={error} onDismiss={clearError} />
              <NeonButton label="Retour" variant="ghost" onPress={quit} />
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.neon} />
              <Text style={styles.loading}>Connexion au salon…</Text>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const isHost = state.hostPlayerId === state.myPlayerId;
  const players = state.players.map((player) => ({
    ...player,
    // Presence est plus frais que la colonne : un joueur qui vient de fermer
    // l'app disparaît du canal avant que son heartbeat n'expire.
    isConnected: onlineIds.length > 0 ? onlineIds.includes(player.id) : player.isConnected,
  }));
  const limit = maxPlayers(state.settings.baseSize);
  const canStart = isHost && players.length >= 2 && players.length <= limit;

  const copyCode = async () => {
    await Clipboard.setStringAsync(state.code);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable onPress={quit} hitSlop={12} accessibilityRole="button">
            <Text style={styles.back}>← Quitter</Text>
          </Pressable>
        </View>

        <ErrorBanner message={error} onDismiss={clearError} />

        <View style={styles.codeBlock}>
          <Text style={styles.codeLabel}>Code du salon</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copier le code du salon"
            onPress={copyCode}
            style={({ pressed }) => [styles.codeBox, pressed && styles.codeBoxPressed]}
          >
            <Text style={styles.code}>{state.code}</Text>
          </Pressable>
          <Text style={styles.codeHint}>Touche pour copier, ou dicte-le aux autres</Text>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Joueurs</Text>
            <Text style={styles.counter}>
              {players.length} / {limit}
            </Text>
          </View>
          <PlayerList players={players} myPlayerId={state.myPlayerId} />
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Règles</Text>
            {isHost && <Text style={styles.counter}>Touche pour changer</Text>}
          </View>
          <View style={styles.settings}>
            <SettingRow
              label="Gorgées par étage"
              value={sipsScalePreview(state.settings.baseSize, state.settings.sipsScale)}
              hint={SIPS_SCALE_LABELS[state.settings.sipsScale]}
              editable={isHost}
              onPress={() =>
                setSettings({
                  sips_scale: state.settings.sipsScale === 'row' ? 'double' : 'row',
                })
              }
            />
            <SettingRow
              label="Consulter ses cartes"
              value={state.settings.peekAllowed ? 'Autorisé' : 'Mémoire pure'}
              hint={
                state.settings.peekAllowed
                  ? 'Regarder coûte les gorgées de l\'étage, et ça se voit'
                  : 'Personne ne peut revoir sa main'
              }
              editable={isHost}
              onPress={() => setSettings({ peek_allowed: !state.settings.peekAllowed })}
            />
            <SettingRow
              label="Égalité de valeur"
              value={state.settings.tieLoses ? 'Tu bois' : 'Ça passe'}
              editable={isHost}
              onPress={() => setSettings({ tie_loses: !state.settings.tieLoses })}
            />
            <SettingRow label="Base de la pyramide" value={`${state.settings.baseSize} cartes`} />
          </View>
        </View>

        <View style={styles.footer}>
          {isHost ? (
            <NeonButton
              label="Lancer la partie"
              onPress={start}
              disabled={!canStart}
              loading={busy}
              block
            />
          ) : (
            <Text style={styles.waiting}>En attente du lancement par l'hôte…</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

interface SettingRowProps {
  label: string;
  value: string;
  hint?: string;
  editable?: boolean;
  onPress?: () => void;
}

function SettingRow({ label, value, hint, editable, onPress }: SettingRowProps) {
  return (
    <Pressable
      accessibilityRole={editable ? 'button' : undefined}
      accessibilityLabel={editable ? `${label} : ${value}, toucher pour changer` : undefined}
      disabled={!editable}
      onPress={onPress}
      style={({ pressed }) => [styles.settingRow, pressed && styles.settingRowPressed]}
    >
      <View style={styles.settingText}>
        <Text style={styles.settingLabel}>{label}</Text>
        {hint && <Text style={styles.settingHint}>{hint}</Text>}
      </View>
      <Text style={[styles.settingValue, editable && styles.settingValueEditable]}>
        {value}
        {editable ? '  ›' : ''}
      </Text>
    </Pressable>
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

  content: { padding: spacing.xl, gap: spacing.xl, flexGrow: 1 },
  header: { flexDirection: 'row' },
  back: { ...typography.label, color: colors.textMuted },

  codeBlock: { alignItems: 'center', gap: spacing.sm },
  codeLabel: {
    ...typography.caption,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  codeBox: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.gold,
    backgroundColor: colors.surface,
    ...glow(colors.gold, 0.8),
  },
  codeBoxPressed: { opacity: 0.7 },
  code: { ...typography.mono, color: colors.gold },
  codeHint: { ...typography.caption, color: colors.textFaint },

  section: { gap: spacing.md },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { ...typography.heading, color: colors.text },
  counter: { ...typography.label, color: colors.textMuted },

  settings: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  settingRowPressed: { backgroundColor: colors.surfaceAlt },
  settingText: { flex: 1, gap: 2 },
  settingLabel: { ...typography.body, color: colors.textMuted },
  settingHint: { ...typography.caption, color: colors.textFaint },
  settingValue: { ...typography.body, color: colors.text, textAlign: 'right' },
  settingValueEditable: { color: colors.cyan },

  footer: { marginTop: 'auto', gap: spacing.md },
  waiting: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
});
