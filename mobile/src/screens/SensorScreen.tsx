import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, ScrollView, Animated,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { bleService, FoundDevice, ConnectionStatus, Slot } from '../services/bleService'
import { useTheme, Theme } from '../theme'

// ── Slot definitions ──────────────────────────────────────────────────────────

type SlotState = ConnectionStatus['hr']
type BleFilter = 'hr' | 'csc' | 'power' | 'gps'

interface Category {
  slot:    Slot
  filter:  BleFilter
  icon:    string
  label:   string
}

const CATEGORIES: Category[] = [
  { slot: 'hr',      filter: 'hr',    icon: '❤️',  label: 'Cardio (BPM)' },
  { slot: 'speed',   filter: 'csc',   icon: '💨',  label: 'Vitesse' },
  { slot: 'cadence', filter: 'csc',   icon: '🔄',  label: 'Cadence (RPM)' },
  { slot: 'power',   filter: 'power', icon: '⚡',  label: 'Puissance (Watts)' },
  { slot: 'gps',     filter: 'gps',   icon: '📍',  label: 'GPS' },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATE_LABEL: Record<SlotState, string> = {
  disconnected: 'Aucun', connecting: 'Connexion…',
  connected: 'Connecté', reconnecting: 'Reconnexion…',
}
const STATE_COLOR: Record<SlotState, string> = {
  disconnected: '#6b7280', connecting: '#d97706',
  connected: '#16a34a', reconnecting: '#ea580c',
}
const STATE_DOT: Record<SlotState, string> = {
  disconnected: '⚫', connecting: '🟡', connected: '🟢', reconnecting: '🟡',
}

function rssiBar(rssi: number) {
  if (rssi >= -60) return '▂▄▆█'
  if (rssi >= -75) return '▂▄▆·'
  if (rssi >= -85) return '▂▄··'
  return '▂···'
}

function slotStatusLabel(cat: Category, conn: ConnectionStatus): string {
  if (cat.slot === 'gps') return 'GPS téléphone'
  const s = conn[cat.slot as keyof ConnectionStatus]
  if (typeof s !== 'string') return 'Aucun'
  const name = conn[`${cat.slot}DeviceName` as keyof ConnectionStatus] as string | null
  if ((s === 'connected' || s === 'reconnecting') && name) return name
  return STATE_LABEL[s as SlotState]
}

function slotState(cat: Category, conn: ConnectionStatus): SlotState {
  if (cat.slot === 'gps') return 'connected'
  const v = conn[cat.slot as keyof ConnectionStatus]
  return typeof v === 'string' ? v as SlotState : 'disconnected'
}

function deviceMatchesFilter(device: FoundDevice, filter: BleFilter): boolean {
  if (filter === 'hr')    return device.type === 'hr'
  if (filter === 'power') return device.type === 'power'
  if (filter === 'csc')   return device.type === 'csc'
  return false
}

// ── SensorScreen ─────────────────────────────────────────────────────────────

export default function SensorScreen() {
  const t = useTheme()
  const s = styles(t)

  const [conn, setConn]       = useState<ConnectionStatus>(bleService.connectionStatus)
  const [openSlot, setOpen]   = useState<Slot | null>(null)
  const [scanning, setScanning] = useState(false)
  const [discovered, setDiscovered] = useState<FoundDevice[]>([])
  const scanTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    bleService.requestPermissions().then(ok => {
      if (!ok) Alert.alert('Bluetooth requis', 'Active le Bluetooth et la localisation pour scanner les capteurs.')
    })
    bleService.addStatusListener(setConn)
    return () => {
      bleService.removeStatusListener(setConn)
      bleService.stopScan()
    }
  }, [])

  const onDeviceFound = useCallback((device: FoundDevice) => {
    setDiscovered(prev => {
      const existing = prev.find(d => d.id === device.id)
      if (existing) return prev.map(d => d.id === device.id ? { ...d, rssi: device.rssi } : d)
      return [...prev, device].sort((a, b) => b.rssi - a.rssi)
    })
  }, [])

  async function openCategory(slot: Slot) {
    if (openSlot === slot) {
      // Close
      bleService.stopScan()
      if (scanTimeout.current) clearTimeout(scanTimeout.current)
      setOpen(null)
      setScanning(false)
      setDiscovered([])
      return
    }

    setOpen(slot)
    setDiscovered([])

    if (slot === 'gps') return // GPS uses phone, no scan needed

    setScanning(true)
    await bleService.startScan(undefined, onDeviceFound)
    scanTimeout.current = setTimeout(() => setScanning(false), 20000)
  }

  async function handleConnect(cat: Category, device: FoundDevice) {
    const currentState = slotState(cat, conn)
    const currentName  = conn[`${cat.slot}DeviceName` as keyof ConnectionStatus] as string | null

    if (currentState === 'connected' || currentState === 'reconnecting') {
      Alert.alert(
        'Remplacer le capteur ?',
        `Le slot "${cat.label}" utilise actuellement "${currentName}".\nVoudrais-tu le remplacer par "${device.name}" ?`,
        [
          { text: 'Annuler', style: 'cancel' },
          {
            text: 'Remplacer',
            style: 'destructive',
            onPress: () => doConnect(cat, device),
          },
        ]
      )
      return
    }

    doConnect(cat, device)
  }

  function doConnect(cat: Category, device: FoundDevice) {
    bleService.stopScan()
    if (scanTimeout.current) clearTimeout(scanTimeout.current)
    setScanning(false)
    bleService.connectForSlot(cat.slot, device.id, device.name)
  }

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={s.container}>
        <Text style={s.title}>Capteurs</Text>
        <Text style={s.subtitle}>Sélectionne une catégorie pour associer un capteur</Text>

        {CATEGORIES.map(cat => {
          const st    = slotState(cat, conn)
          const label = slotStatusLabel(cat, conn)
          const isOpen = openSlot === cat.slot
          const active = st === 'connected' || st === 'reconnecting'

          return (
            <View key={cat.slot} style={s.accordion}>
              {/* Header row */}
              <TouchableOpacity
                style={[s.accHeader, isOpen && s.accHeaderOpen]}
                onPress={() => openCategory(cat.slot)}
                activeOpacity={0.8}
              >
                <Text style={s.accIcon}>{cat.icon}</Text>
                <View style={s.accHeaderInfo}>
                  <Text style={s.accLabel}>{cat.label}</Text>
                  <View style={s.accStatus}>
                    <Text style={{ fontSize: 10, marginRight: 4 }}>{STATE_DOT[st]}</Text>
                    <Text style={[s.accStatusText, { color: STATE_COLOR[st] }]}>{label}</Text>
                    {st === 'connected' && cat.slot !== 'gps' && (() => {
                      const batt = conn.batteryLevels?.[cat.slot as keyof typeof conn.batteryLevels]
                      if (batt == null) return null
                      const battColor = batt <= 20 ? '#ef4444' : batt <= 50 ? '#f59e0b' : '#22c55e'
                      return <Text style={{ fontSize: 10, color: battColor, marginLeft: 6 }}>🔋{batt}%</Text>
                    })()}
                  </View>
                </View>

                {/* Disconnect button */}
                {active && cat.slot !== 'gps' && (
                  <TouchableOpacity
                    style={s.disconnBtn}
                    onPress={() => bleService.disconnectSlot(cat.slot)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={s.disconnText}>✕</Text>
                  </TouchableOpacity>
                )}

                {/* Chevron */}
                {cat.slot !== 'gps' && (
                  <Text style={[s.chevron, isOpen && s.chevronOpen]}>›</Text>
                )}
              </TouchableOpacity>

              {/* GPS: static info, no scan */}
              {isOpen && cat.slot === 'gps' && (
                <View style={s.gpsPanel}>
                  <Text style={s.gpsPanelText}>📍 GPS intégré du téléphone utilisé</Text>
                  <Text style={s.gpsPanelHint}>La position GPS est fournie automatiquement par expo-location. Aucun capteur externe requis.</Text>
                </View>
              )}

              {/* Accordion body: scan list */}
              {isOpen && cat.slot !== 'gps' && (
                <View style={s.accBody}>
                  {scanning ? (
                    <View style={s.scanRow}>
                      <ActivityIndicator size="small" color="#2563eb" />
                      <Text style={s.scanText}>Recherche en cours…</Text>
                    </View>
                  ) : (
                    <TouchableOpacity style={s.rescanBtn} onPress={() => {
                      setDiscovered([])
                      setScanning(true)
                      bleService.startScan(undefined, onDeviceFound)
                      scanTimeout.current = setTimeout(() => setScanning(false), 20000)
                    }}>
                      <Text style={s.rescanText}>🔄 Relancer le scan</Text>
                    </TouchableOpacity>
                  )}

                  {/* Filtered device list */}
                  {discovered.filter(d => deviceMatchesFilter(d, cat.filter)).length === 0 && !scanning ? (
                    <View style={s.emptyPanel}>
                      <Text style={s.emptyText}>Aucun capteur détecté.</Text>
                      <Text style={s.emptyHint}>Assure-toi que le capteur est allumé et en mode d'appairage.</Text>
                    </View>
                  ) : (
                    discovered
                      .filter(d => deviceMatchesFilter(d, cat.filter))
                      .map(device => (
                        <TouchableOpacity
                          key={device.id}
                          style={s.deviceRow}
                          onPress={() => handleConnect(cat, device)}
                          activeOpacity={0.7}
                        >
                          <View style={s.deviceInfo}>
                            <Text style={s.deviceName}>{device.name}</Text>
                            <Text style={s.deviceType}>
                              {device.type === 'csc' ? 'Vitesse + Cadence' : device.type === 'hr' ? 'Cardio' : 'Puissance'}
                            </Text>
                          </View>
                          <View style={s.deviceRight}>
                            <Text style={s.rssiBar}>{rssiBar(device.rssi)}</Text>
                            <Text style={s.rssiVal}>{device.rssi} dBm</Text>
                            <View style={s.connectChip}>
                              <Text style={s.connectChipText}>Connecter</Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      ))
                  )}
                </View>
              )}
            </View>
          )
        })}

        {/* Tips */}
        <View style={s.tipsBox}>
          <Text style={s.tipsTitle}>💡 Conseils</Text>
          <Text style={s.tip}>• CYCPLUS H2PRO : maintiens le bouton 3s, LED rouge clignotante</Text>
          <Text style={s.tip}>• CYCPLUS M1 : pédale légèrement pour activer, LED bleue</Text>
          <Text style={s.tip}>• Un capteur CSC peut être assigné séparément à Vitesse et à Cadence</Text>
          <Text style={s.tip}>• Si rien ne s'affiche : désactive/réactive le Bluetooth</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = (t: Theme) => StyleSheet.create({
  safe:          { flex: 1, backgroundColor: t.bg ?? t.background },
  container:     { padding: 20, paddingBottom: 40 },
  title:         { fontSize: 22, fontWeight: 'bold', color: t.text, marginBottom: 4 },
  subtitle:      { fontSize: 13, color: t.textMuted, marginBottom: 20 },

  accordion:     { marginBottom: 10, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: t.border ?? '#374151' },

  accHeader:     { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: t.card, gap: 10 },
  accHeaderOpen: { borderBottomWidth: 1, borderBottomColor: t.border ?? '#374151' },
  accIcon:       { fontSize: 20 },
  accHeaderInfo: { flex: 1 },
  accLabel:      { fontSize: 15, fontWeight: '600', color: t.text },
  accStatus:     { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  accStatusText: { fontSize: 12 },

  chevron:       { fontSize: 22, color: t.textMuted, transform: [{ rotate: '90deg' }] },
  chevronOpen:   { transform: [{ rotate: '-90deg' }] },

  disconnBtn:    { padding: 6, borderRadius: 8, backgroundColor: 'rgba(220,38,38,0.12)', marginRight: 4 },
  disconnText:   { fontSize: 13, color: '#dc2626', fontWeight: '700' },

  accBody:       { backgroundColor: t.bg ?? t.background, padding: 12, gap: 8 },

  scanRow:       { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  scanText:      { color: t.textMuted, fontSize: 13 },

  rescanBtn:     { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12,
                   backgroundColor: 'rgba(37,99,235,0.1)', borderRadius: 8 },
  rescanText:    { color: '#2563eb', fontSize: 13, fontWeight: '600' },

  emptyPanel:    { paddingVertical: 20, alignItems: 'center' },
  emptyText:     { color: t.textMuted, fontWeight: '600', marginBottom: 4 },
  emptyHint:     { color: t.textMuted, fontSize: 12, textAlign: 'center' },

  deviceRow:     { flexDirection: 'row', alignItems: 'center', backgroundColor: t.card,
                   borderRadius: 10, padding: 12 },
  deviceInfo:    { flex: 1 },
  deviceName:    { fontSize: 14, fontWeight: '600', color: t.text },
  deviceType:    { fontSize: 11, color: t.textMuted, marginTop: 2 },
  deviceRight:   { alignItems: 'flex-end', gap: 3 },
  rssiBar:       { fontSize: 12, color: '#2563eb', letterSpacing: 1 },
  rssiVal:       { fontSize: 10, color: t.textMuted },
  connectChip:   { backgroundColor: '#2563eb', borderRadius: 6, paddingVertical: 4, paddingHorizontal: 10, marginTop: 2 },
  connectChipText: { color: '#fff', fontSize: 11, fontWeight: '700' },

  gpsPanel:      { backgroundColor: t.bg ?? t.background, padding: 16, gap: 8 },
  gpsPanelText:  { color: t.text, fontWeight: '600', fontSize: 14 },
  gpsPanelHint:  { color: t.textMuted, fontSize: 12, lineHeight: 18 },

  tipsBox:       { backgroundColor: t.card, borderRadius: 14, padding: 16, marginTop: 12 },
  tipsTitle:     { fontWeight: '600', color: t.text, marginBottom: 10 },
  tip:           { fontSize: 12, color: t.textMuted, lineHeight: 20, marginBottom: 2 },
})
