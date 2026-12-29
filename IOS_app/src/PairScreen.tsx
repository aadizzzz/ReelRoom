import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { Ionicons } from '@expo/vector-icons'
import { fetchStatus, leaveServer, normalizeServerUrl, requestAccess } from './api'
import { colors, radius } from './theme'
import type { Connection } from './types'

type Props = {
  initialServerUrl?: string
  initialDeviceName?: string
  pendingConnection: { serverUrl: string; cookie: string; code: string; deviceName: string } | null
  onPending: (
    pending: { serverUrl: string; cookie: string; code: string; deviceName: string } | null,
  ) => void
  onApproved: (conn: Connection) => void
}

export function PairScreen({
  initialServerUrl = '',
  initialDeviceName = Platform.OS === 'ios' ? 'iPhone' : 'Mobile',
  pendingConnection,
  onPending,
  onApproved,
}: Props) {
  const [address, setAddress] = useState(initialServerUrl)
  const [deviceName, setDeviceName] = useState(initialDeviceName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [permission, requestPermission] = useCameraPermissions()
  const scannedRef = useRef(false)
  const connectingRef = useRef(false)

  useEffect(() => {
    if (!pendingConnection) return
    let active = true
    const poll = async () => {
      try {
        const st = await fetchStatus(pendingConnection.serverUrl, pendingConnection.cookie)
        if (!active) return
        if (st.role === 'viewer' || st.role === 'host') {
          onApproved({
            serverUrl: pendingConnection.serverUrl,
            cookie: pendingConnection.cookie,
            deviceName: pendingConnection.deviceName,
          })
        } else if (st.role === 'guest') {
          onPending(null)
          setError('Access request was declined or expired. Try again.')
        }
      } catch {
        // Keep polling while on LAN
      }
    }
    const id = setInterval(poll, 1600)
    poll()
    return () => {
      active = false
      clearInterval(id)
    }
  }, [pendingConnection, onApproved, onPending])

  const connect = async (rawAddr?: string) => {
    if (connectingRef.current) return
    setError('')
    const url = normalizeServerUrl(rawAddr ?? address)
    if (!url) {
      setError('Enter your laptop address, e.g. 192.168.1.50:4747')
      return
    }
    connectingRef.current = true
    setBusy(true)
    try {
      // First check if the server is reachable
      const st = await fetchStatus(url, '')
      if (st.role === 'host' || st.role === 'viewer') {
        onApproved({ serverUrl: url, cookie: '', deviceName: deviceName.trim() || 'iPhone' })
        return
      }
      const { code, cookie } = await requestAccess(url, deviceName.trim() || 'iPhone')
      onPending({
        serverUrl: url,
        cookie,
        code,
        deviceName: deviceName.trim() || 'iPhone',
      })
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not reach ReelRoom. Make sure your phone and laptop are on the same Wi-Fi.',
      )
    } finally {
      connectingRef.current = false
      setBusy(false)
    }
  }

  const openScanner = async () => {
    setError('')
    if (!permission?.granted) {
      const res = await requestPermission()
      if (!res.granted) {
        setError('Camera permission is needed to scan the ReelRoom QR code.')
        return
      }
    }
    scannedRef.current = false
    setScannerOpen(true)
  }

  const handleBarcode = ({ data }: { data: string }) => {
    if (scannedRef.current || connectingRef.current) return
    const url = normalizeServerUrl(data)
    if (!url) return
    scannedRef.current = true
    setScannerOpen(false)
    setAddress(url)
    void connect(url)
  }

  const cancelPending = async () => {
    if (pendingConnection) {
      await leaveServer(pendingConnection.serverUrl, pendingConnection.cookie)
    }
    onPending(null)
  }

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandRow}>
            <View style={styles.logoMark}>
              <Text style={styles.logoR}>R</Text>
            </View>
            <View>
              <Text style={styles.brand}>ReelRoom</Text>
              <Text style={styles.tagline}>Private Wi-Fi Cinema</Text>
            </View>
          </View>

          {pendingConnection ? (
            <View style={styles.card}>
              <View style={styles.badgeRow}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={styles.badgeText}>Waiting for approval on laptop</Text>
              </View>
              <Text style={styles.heading}>Approve on your laptop</Text>
              <Text style={styles.sub}>
                Open ReelRoom on your laptop → Share → approve{' '}
                <Text style={{ color: colors.text, fontWeight: '600' }}>
                  {pendingConnection.deviceName}
                </Text>{' '}
                with this code:
              </Text>
              <View style={styles.codeBox}>
                <Text style={styles.codeText}>
                  {pendingConnection.code.replace(/(\d{3})(\d{3})/, '$1  $2') || '------'}
                </Text>
              </View>
              <Text style={styles.serverPill}>{pendingConnection.serverUrl}</Text>
              <Pressable style={styles.secondaryBtn} onPress={cancelPending}>
                <Text style={styles.secondaryBtnText}>Cancel request</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.heading}>Connect to your laptop</Text>
              <Text style={styles.sub}>
                Open ReelRoom on your laptop and click Share to reveal your Wi-Fi QR code or address.
              </Text>

              <Pressable style={styles.qrBtn} onPress={openScanner}>
                <Ionicons name="qr-code-outline" size={22} color={colors.white} />
                <Text style={styles.qrBtnText}>Scan ReelRoom QR Code</Text>
              </Pressable>

              <View style={styles.dividerRow}>
                <View style={styles.divider} />
                <Text style={styles.dividerText}>or enter address</Text>
                <View style={styles.divider} />
              </View>

              <Text style={styles.label}>Laptop Address</Text>
              <TextInput
                style={styles.input}
                placeholder="192.168.1.50:4747"
                placeholderTextColor={colors.textMuted}
                value={address}
                onChangeText={setAddress}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                onSubmitEditing={() => connect()}
              />

              <Text style={styles.label}>This Device Name</Text>
              <TextInput
                style={styles.input}
                placeholder="iPhone"
                placeholderTextColor={colors.textMuted}
                value={deviceName}
                onChangeText={setDeviceName}
                returnKeyType="done"
                onSubmitEditing={() => connect()}
              />

              {!!error && (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={16} color={colors.accent} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}

              <Pressable
                style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
                onPress={() => connect()}
                disabled={busy}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.primaryBtnText}>Connect</Text>
                )}
              </Pressable>
            </View>
          )}

          <View style={styles.tips}>
            <Text style={styles.tipTitle}>Features ready on iPhone</Text>
            <Text style={styles.tipItem}>• 4K HEVC passthrough with instant AAC audio</Text>
            <Text style={styles.tipItem}>• Full audio track & subtitle switcher</Text>
            <Text style={styles.tipItem}>• Native landscape mode with all controls kept</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={styles.scannerRoot}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={handleBarcode}
          />
          <SafeAreaView style={styles.scannerOverlay}>
            <View style={styles.scannerTop}>
              <Text style={styles.scannerTitle}>Scan Laptop QR Code</Text>
              <Pressable style={styles.closeIcon} onPress={() => setScannerOpen(false)}>
                <Ionicons name="close" size={24} color={colors.white} />
              </Pressable>
            </View>
            <View style={styles.reticle} />
            <Text style={styles.scannerHint}>
              Point at the QR code shown in ReelRoom → Share on your laptop
            </Text>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 22, paddingTop: 32, gap: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logoMark: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoR: { color: colors.white, fontSize: 26, fontWeight: '900' },
  brand: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  tagline: { color: colors.textSoft, fontSize: 13, marginTop: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  heading: { color: colors.text, fontSize: 20, fontWeight: '700' },
  sub: { color: colors.textSoft, fontSize: 14, lineHeight: 20 },
  qrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.accent,
    paddingVertical: 14,
    borderRadius: radius.md,
    marginTop: 4,
  },
  qrBtnText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  divider: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.textMuted, fontSize: 12 },
  label: { color: colors.textSoft, fontSize: 12, fontWeight: '600', marginTop: 2 },
  input: {
    backgroundColor: colors.bgRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.accentSoft,
    padding: 12,
    borderRadius: radius.sm,
  },
  errorText: { color: '#ff9b8e', fontSize: 13, flex: 1 },
  primaryBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badgeText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  codeBox: {
    backgroundColor: colors.bgRaised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 22,
    alignItems: 'center',
    marginVertical: 4,
  },
  codeText: { color: colors.white, fontSize: 36, fontWeight: '800', letterSpacing: 4 },
  serverPill: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
  secondaryBtn: {
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: { color: colors.textSoft, fontSize: 14, fontWeight: '600' },
  tips: { paddingHorizontal: 4, gap: 6 },
  tipTitle: { color: colors.textSoft, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  tipItem: { color: colors.textMuted, fontSize: 13 },
  scannerRoot: { flex: 1, backgroundColor: colors.black },
  scannerOverlay: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  scannerTop: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  scannerTitle: { color: colors.white, fontSize: 18, fontWeight: '700' },
  closeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticle: {
    width: 240,
    height: 240,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: colors.accent,
    backgroundColor: 'transparent',
  },
  scannerHint: {
    color: colors.white,
    fontSize: 14,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
})
