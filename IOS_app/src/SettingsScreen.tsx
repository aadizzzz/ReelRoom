import React from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { LiquidGlassButton } from './components/liquid-glass/LiquidGlassSurface'
import type { GlassPrefs } from './storage'
import { colors, radius } from './theme'
import type { Connection } from './types'

export function SettingsScreen({
  conn,
  totalTitles,
  glassPrefs,
  onGlassPrefsChange,
  onRefresh,
  onClearHistory,
  onDisconnect,
  onBack,
}: {
  conn: Connection
  totalTitles: number
  glassPrefs: GlassPrefs
  onGlassPrefsChange: (prefs: GlassPrefs) => void
  onRefresh: () => void
  onClearHistory: () => void
  onDisconnect: () => void
  onBack: () => void
}) {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <LiquidGlassButton
            onPress={onBack}
            reducedTransparency={glassPrefs.reducedTransparency}
            accessibilityLabel="Back"
            style={styles.backBtn}
          >
            <Ionicons name="chevron-back" size={22} color={colors.white} />
          </LiquidGlassButton>
          <Text style={styles.title}>Settings</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Ionicons name="laptop-outline" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Connected Laptop Server</Text>
              <Text style={styles.value}>{conn.serverUrl}</Text>
            </View>
            <View style={styles.dot} />
          </View>

          <View style={styles.sep} />

          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Ionicons name="phone-portrait-outline" size={20} color={colors.textSoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Device Name</Text>
              <Text style={styles.value}>{conn.deviceName}</Text>
            </View>
          </View>

          <View style={styles.sep} />

          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Ionicons name="film-outline" size={20} color={colors.textSoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Library Items</Text>
              <Text style={styles.value}>{totalTitles} videos ready</Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionLabel}>Liquid Glass & Accessibility</Text>
        <View style={styles.card}>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.actionText}>Compact Bar on Scroll</Text>
              <Text style={styles.toggleSub}>
                Minimize the floating navigation bar while scrolling through titles
              </Text>
            </View>
            <Switch
              value={glassPrefs.compactOnScroll}
              onValueChange={(v) => onGlassPrefsChange({ ...glassPrefs, compactOnScroll: v })}
              trackColor={{ false: colors.surfaceElevated, true: colors.accent }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.sep} />

          <View style={styles.toggleRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.actionText}>Reduced Transparency</Text>
              <Text style={styles.toggleSub}>
                Use higher-contrast frosted surfaces instead of optical glass
              </Text>
            </View>
            <Switch
              value={glassPrefs.reducedTransparency}
              onValueChange={(v) => onGlassPrefsChange({ ...glassPrefs, reducedTransparency: v })}
              trackColor={{ false: colors.surfaceElevated, true: colors.accent }}
              thumbColor={colors.white}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Pressable style={styles.actionRow} onPress={onRefresh}>
            <Ionicons name="refresh-outline" size={20} color={colors.text} />
            <Text style={styles.actionText}>Sync Library Now</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>

          <View style={styles.sep} />

          <Pressable
            style={styles.actionRow}
            onPress={() =>
              Alert.alert('Clear watch history?', 'This resets Continue Watching on this phone.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: onClearHistory },
              ])
            }
          >
            <Ionicons name="trash-outline" size={20} color={colors.warning} />
            <Text style={styles.actionText}>Clear Watch History</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <Pressable
          style={styles.disconnectBtn}
          onPress={() =>
            Alert.alert('Disconnect from laptop?', 'You will need to pair again to browse.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Disconnect', style: 'destructive', onPress: onDisconnect },
            ])
          }
        >
          <Ionicons name="log-out-outline" size={20} color={colors.accent} />
          <Text style={styles.disconnectText}>Disconnect Laptop</Text>
        </Pressable>

        <Text style={styles.footer}>ReelRoom iOS · Liquid Glass Edition</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { width: 42, height: 42 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 4,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2 },
  toggleSub: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.textMuted, fontSize: 12 },
  value: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 1 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.success },
  sep: { height: 1, backgroundColor: colors.border },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  actionText: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  disconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: 'rgba(255,92,70,0.35)',
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  disconnectText: { color: colors.accent, fontSize: 15, fontWeight: '800' },
  footer: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 8 },
})
