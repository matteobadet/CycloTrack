import { BleManager, Device, Characteristic, BleError, State } from 'react-native-ble-plx'
import { Platform, PermissionsAndroid } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

// ── GATT UUIDs ────────────────────────────────────────────────────────────────
const HR_SERVICE        = '0000180d-0000-1000-8000-00805f9b34fb'
const HR_MEASUREMENT    = '00002a37-0000-1000-8000-00805f9b34fb'
const POWER_SERVICE     = '00001818-0000-1000-8000-00805f9b34fb'
const POWER_MEASUREMENT = '00002a63-0000-1000-8000-00805f9b34fb'
const CSC_SERVICE       = '00001816-0000-1000-8000-00805f9b34fb'
const CSC_MEASUREMENT   = '00002a5b-0000-1000-8000-00805f9b34fb'
const BATTERY_SERVICE   = '0000180f-0000-1000-8000-00805f9b34fb'
const BATTERY_LEVEL     = '00002a19-0000-1000-8000-00805f9b34fb'

const STORAGE_KEY = 'cyclotrack-ble-slots'

const WHEEL_CIRC_M = 2.096

// ── Types ─────────────────────────────────────────────────────────────────────
export interface BleReadings {
  bpm: number | null
  watts: number | null
  cadenceRpm: number | null
  speedKmh: number | null
}

export interface FoundDevice {
  id: string
  name: string
  type: 'hr' | 'power' | 'csc' | 'unknown'
  rssi: number
}

export type Slot = 'hr' | 'speed' | 'cadence' | 'power' | 'gps'

type SlotState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

export interface ConnectionStatus {
  hr: SlotState;      hrDeviceName: string | null
  power: SlotState;   powerDeviceName: string | null
  cadence: SlotState; cadenceDeviceName: string | null
  speed: SlotState;   speedDeviceName: string | null
  batteryLevels: { hr?: number; power?: number; speed?: number; cadence?: number }
}

interface PersistedSlot { deviceId: string; deviceName: string }
type PersistedSlots = Partial<Record<Slot, PersistedSlot>>

export type StatusCallback   = (status: ConnectionStatus) => void
export type ReadingsCallback = (readings: Partial<BleReadings>) => void
type DeviceFoundCallback     = (device: FoundDevice) => void

interface CscState {
  lastCrankRevs: number; lastCrankTime: number
  lastWheelRevs: number; lastWheelTime: number
}

function newCscState(): CscState {
  return { lastCrankRevs: 0, lastCrankTime: 0, lastWheelRevs: 0, lastWheelTime: 0 }
}

// ── BLE Service ───────────────────────────────────────────────────────────────
class BleService {
  private manager: BleManager | null = null
  private scanActive = false

  // HR slot
  private hrDevice:  Device | null = null
  private hrSub:     { remove(): void } | null = null
  private hrStop = false

  // Power slot
  private powerDevice: Device | null = null
  private powerSub:    { remove(): void } | null = null
  private powerStop = false

  // Speed slot (CSC)
  private cscSpeedDevice:  Device | null = null
  private cscSpeedSub:     { remove(): void } | null = null
  private cscSpeedState:   CscState = newCscState()
  private speedStop = false

  // Cadence slot (CSC — may share the same physical device as speed)
  private cscCadenceDevice:  Device | null = null
  private cscCadenceSub:     { remove(): void } | null = null
  private cscCadenceState:   CscState = newCscState()
  private cadenceStop = false

  private listeners       = new Set<ReadingsCallback>()
  private statusListeners = new Set<StatusCallback>()
  private status: ConnectionStatus = {
    hr: 'disconnected',      hrDeviceName: null,
    power: 'disconnected',   powerDeviceName: null,
    cadence: 'disconnected', cadenceDeviceName: null,
    speed: 'disconnected',   speedDeviceName: null,
    batteryLevels: {},
  }

  get connectionStatus() { return { ...this.status } }

  addReadingsListener(cb: ReadingsCallback)    { this.listeners.add(cb) }
  removeReadingsListener(cb: ReadingsCallback) { this.listeners.delete(cb) }
  private emit(r: Partial<BleReadings>)        { this.listeners.forEach(cb => cb(r)) }

  addStatusListener(cb: StatusCallback)    { this.statusListeners.add(cb); cb({ ...this.status }) }
  removeStatusListener(cb: StatusCallback) { this.statusListeners.delete(cb) }
  private emitStatus(patch: Partial<ConnectionStatus>) {
    this.status = { ...this.status, ...patch }
    this.statusListeners.forEach(cb => cb({ ...this.status }))
  }

  private getManager(): BleManager {
    if (!this.manager) this.manager = new BleManager()
    return this.manager
  }

  // ── Permissions ───────────────────────────────────────────────────────────
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'ios') return true
    if (Platform.Version >= 31) {
      const res = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ])
      return Object.values(res).every(r => r === PermissionsAndroid.RESULTS.GRANTED)
    }
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION)
    return r === PermissionsAndroid.RESULTS.GRANTED
  }

  private waitForPoweredOn(): Promise<void> {
    return new Promise((resolve, reject) => {
      const mgr = this.getManager()
      mgr.state().then(state => {
        if (state === State.PoweredOn) { resolve(); return }
        const sub = mgr.onStateChange(s => {
          if (s === State.PoweredOn) { sub.remove(); resolve() }
          if (s === State.PoweredOff || s === State.Unauthorized) { sub.remove(); reject(new Error('BT off')) }
        }, true)
        setTimeout(() => { sub.remove(); reject(new Error('BT timeout')) }, 10000)
      })
    })
  }

  // ── Scan (discovery only — no auto-connect) ───────────────────────────────
  async startScan(onReadings?: ReadingsCallback, onDeviceFound?: DeviceFoundCallback) {
    if (onReadings) this.addReadingsListener(onReadings)
    if (this.scanActive) return
    try { await this.waitForPoweredOn() } catch { return }

    const mgr = this.getManager()
    this.scanActive = true

    mgr.startDeviceScan([HR_SERVICE, POWER_SERVICE, CSC_SERVICE], { allowDuplicates: false }, (err, device) => {
      if (err) { this.scanActive = false; return }
      if (!device?.name) return
      const type = this.detectType(device)
      onDeviceFound?.({ id: device.id, name: device.name, type, rssi: device.rssi ?? -100 })
    })

    setTimeout(() => this.stopScan(), 20000)
  }

  stopScan() {
    if (!this.scanActive) return
    this.manager?.stopDeviceScan()
    this.scanActive = false
  }

  detectType(device: Device): FoundDevice['type'] {
    const uuids = device.serviceUUIDs ?? []
    if (uuids.some(u => u.toLowerCase().includes('180d'))) return 'hr'
    if (uuids.some(u => u.toLowerCase().includes('1818'))) return 'power'
    if (uuids.some(u => u.toLowerCase().includes('1816'))) return 'csc'
    const name = (device.name ?? '').toLowerCase()
    if (name.includes('h2') || name.includes('heart') || name.includes('hr')) return 'hr'
    if (name.includes('m1') || name.includes('power') || name.includes('pm')) return 'power'
    if (name.includes('s3') || name.includes('speed') || name.includes('cad')) return 'csc'
    return 'unknown'
  }

  // ── Connect for a specific slot ───────────────────────────────────────────
  async connectForSlot(slot: Slot, deviceId: string, deviceName: string) {
    const mgr = this.getManager()

    if (slot === 'hr') {
      this.hrStop = false
      this.emitStatus({ hr: 'connecting', hrDeviceName: deviceName })
      try {
        const d = await mgr.connectToDevice(deviceId, { autoConnect: false })
        await this.setupHr(d)
      } catch {
        this.emitStatus({ hr: 'disconnected', hrDeviceName: null })
      }
      return
    }

    if (slot === 'power') {
      this.powerStop = false
      this.emitStatus({ power: 'connecting', powerDeviceName: deviceName })
      try {
        const d = await mgr.connectToDevice(deviceId, { autoConnect: false })
        await this.setupPower(d)
      } catch {
        this.emitStatus({ power: 'disconnected', powerDeviceName: null })
      }
      return
    }

    if (slot === 'speed') {
      await this.disconnectSlot('speed')
      this.speedStop = false

      // Same physical device already connected for cadence → reuse connection
      if (this.cscCadenceDevice?.id === deviceId) {
        this.cscSpeedDevice = this.cscCadenceDevice
        this.cscSpeedState = newCscState()
        this.cscSpeedSub = this.cscCadenceDevice.monitorCharacteristicForService(
          CSC_SERVICE, CSC_MEASUREMENT,
          (err: BleError | null, char: Characteristic | null) => {
            if (err || !char?.value) return
            const { speedKmh } = parseCscMeasurement(char.value, this.cscSpeedState)
            if (speedKmh !== null) this.emit({ speedKmh })
          }
        )
        this.emitStatus({ speed: 'connected', speedDeviceName: deviceName })
        this.saveSlots()
        return
      }

      // Fresh connection for speed slot
      this.emitStatus({ speed: 'connecting', speedDeviceName: deviceName })
      try {
        const d = await mgr.connectToDevice(deviceId, { autoConnect: false })
        await d.discoverAllServicesAndCharacteristics()
        this.cscSpeedDevice = d
        this.cscSpeedState = newCscState()
        this.emitStatus({ speed: 'connected', speedDeviceName: deviceName })
        this.readBattery(d, 'speed')
        this.saveSlots()

        this.cscSpeedSub = d.monitorCharacteristicForService(
          CSC_SERVICE, CSC_MEASUREMENT,
          (err: BleError | null, char: Characteristic | null) => {
            if (err || !char?.value) return
            const { speedKmh } = parseCscMeasurement(char.value, this.cscSpeedState)
            if (speedKmh !== null) this.emit({ speedKmh })
          }
        )

        mgr.onDeviceDisconnected(d.id, () => {
          if (this.cscCadenceDevice?.id !== d.id) {
            this.cscSpeedSub?.remove(); this.cscSpeedSub = null
          }
          this.cscSpeedDevice = null
          if (this.speedStop) { this.emitStatus({ speed: 'disconnected', speedDeviceName: null }); return }
          this.emitStatus({ speed: 'reconnecting', speedDeviceName: deviceName })
          setTimeout(() => this.connectForSlot('speed', deviceId, deviceName), 3000)
        })
      } catch {
        this.emitStatus({ speed: 'disconnected', speedDeviceName: null })
      }
      return
    }

    if (slot === 'cadence') {
      await this.disconnectSlot('cadence')
      this.cadenceStop = false

      // Same physical device already connected for speed → reuse connection
      if (this.cscSpeedDevice?.id === deviceId) {
        this.cscCadenceDevice = this.cscSpeedDevice
        this.cscCadenceState = newCscState()
        this.cscCadenceSub = this.cscSpeedDevice.monitorCharacteristicForService(
          CSC_SERVICE, CSC_MEASUREMENT,
          (err: BleError | null, char: Characteristic | null) => {
            if (err || !char?.value) return
            const { cadenceRpm } = parseCscMeasurement(char.value, this.cscCadenceState)
            if (cadenceRpm !== null) this.emit({ cadenceRpm })
          }
        )
        this.emitStatus({ cadence: 'connected', cadenceDeviceName: deviceName })
        this.saveSlots()
        return
      }

      // Fresh connection for cadence slot
      this.emitStatus({ cadence: 'connecting', cadenceDeviceName: deviceName })
      try {
        const d = await mgr.connectToDevice(deviceId, { autoConnect: false })
        await d.discoverAllServicesAndCharacteristics()
        this.cscCadenceDevice = d
        this.cscCadenceState = newCscState()
        this.emitStatus({ cadence: 'connected', cadenceDeviceName: deviceName })
        this.readBattery(d, 'cadence')
        this.saveSlots()

        this.cscCadenceSub = d.monitorCharacteristicForService(
          CSC_SERVICE, CSC_MEASUREMENT,
          (err: BleError | null, char: Characteristic | null) => {
            if (err || !char?.value) return
            const { cadenceRpm } = parseCscMeasurement(char.value, this.cscCadenceState)
            if (cadenceRpm !== null) this.emit({ cadenceRpm })
          }
        )

        mgr.onDeviceDisconnected(d.id, () => {
          if (this.cscSpeedDevice?.id !== d.id) {
            this.cscCadenceSub?.remove(); this.cscCadenceSub = null
          }
          this.cscCadenceDevice = null
          if (this.cadenceStop) { this.emitStatus({ cadence: 'disconnected', cadenceDeviceName: null }); return }
          this.emitStatus({ cadence: 'reconnecting', cadenceDeviceName: deviceName })
          setTimeout(() => this.connectForSlot('cadence', deviceId, deviceName), 3000)
        })
      } catch {
        this.emitStatus({ cadence: 'disconnected', cadenceDeviceName: null })
      }
    }
  }

  // ── Disconnect a specific slot ─────────────────────────────────────────────
  async disconnectSlot(slot: Slot) {
    if (slot === 'hr') {
      this.hrStop = true
      this.hrSub?.remove(); this.hrSub = null
      await this.hrDevice?.cancelConnection().catch(() => {}); this.hrDevice = null
      this.emitStatus({ hr: 'disconnected', hrDeviceName: null })
      return
    }

    if (slot === 'power') {
      this.powerStop = true
      this.powerSub?.remove(); this.powerSub = null
      await this.powerDevice?.cancelConnection().catch(() => {}); this.powerDevice = null
      this.emitStatus({ power: 'disconnected', powerDeviceName: null })
      return
    }

    if (slot === 'speed') {
      this.speedStop = true
      this.cscSpeedSub?.remove(); this.cscSpeedSub = null
      // Only actually BLE-disconnect if cadence isn't on the same device
      if (this.cscSpeedDevice && this.cscSpeedDevice.id !== this.cscCadenceDevice?.id) {
        await this.cscSpeedDevice.cancelConnection().catch(() => {})
      }
      this.cscSpeedDevice = null
      this.emitStatus({ speed: 'disconnected', speedDeviceName: null })
      return
    }

    if (slot === 'cadence') {
      this.cadenceStop = true
      this.cscCadenceSub?.remove(); this.cscCadenceSub = null
      if (this.cscCadenceDevice && this.cscCadenceDevice.id !== this.cscSpeedDevice?.id) {
        await this.cscCadenceDevice.cancelConnection().catch(() => {})
      }
      this.cscCadenceDevice = null
      this.emitStatus({ cadence: 'disconnected', cadenceDeviceName: null })
    }
  }

  // ── HR setup ──────────────────────────────────────────────────────────────
  private async setupHr(connected: Device) {
    await connected.discoverAllServicesAndCharacteristics()
    this.hrDevice = connected
    this.emitStatus({ hr: 'connected', hrDeviceName: connected.name ?? null })
    this.readBattery(connected, 'hr')
    this.saveSlots()
    this.hrSub?.remove()
    this.hrSub = connected.monitorCharacteristicForService(
      HR_SERVICE, HR_MEASUREMENT,
      (err: BleError | null, char: Characteristic | null) => {
        if (err || !char?.value) return
        const bpm = parseHrMeasurement(char.value)
        if (bpm !== null) this.emit({ bpm })
      }
    )
    this.getManager().onDeviceDisconnected(connected.id, () => {
      this.hrDevice = null; this.hrSub?.remove(); this.hrSub = null
      if (this.hrStop) { this.emitStatus({ hr: 'disconnected', hrDeviceName: null }); return }
      this.emitStatus({ hr: 'reconnecting', hrDeviceName: connected.name ?? null })
      setTimeout(() => this.setupHr(connected), 3000)
    })
  }

  // ── Power setup ───────────────────────────────────────────────────────────
  private async setupPower(connected: Device) {
    await connected.discoverAllServicesAndCharacteristics()
    this.powerDevice = connected
    this.emitStatus({ power: 'connected', powerDeviceName: connected.name ?? null })
    this.readBattery(connected, 'power')
    this.saveSlots()
    this.powerSub?.remove()
    this.powerSub = connected.monitorCharacteristicForService(
      POWER_SERVICE, POWER_MEASUREMENT,
      (err: BleError | null, char: Characteristic | null) => {
        if (err || !char?.value) return
        const { watts, cadenceRpm } = parsePowerMeasurement(char.value)
        this.emit({ watts, ...(cadenceRpm !== null ? { cadenceRpm } : {}) })
        if (cadenceRpm !== null) this.emitStatus({ cadence: 'connected', cadenceDeviceName: connected.name ?? null })
      }
    )
    this.getManager().onDeviceDisconnected(connected.id, () => {
      this.powerDevice = null; this.powerSub?.remove(); this.powerSub = null
      if (this.powerStop) {
        this.emitStatus({ power: 'disconnected', powerDeviceName: null })
        return
      }
      this.emitStatus({ power: 'reconnecting', powerDeviceName: connected.name ?? null })
      setTimeout(() => this.setupPower(connected), 3000)
    })
  }

  // ── Battery level ─────────────────────────────────────────────────────────
  private async readBattery(device: Device, slot: keyof ConnectionStatus['batteryLevels']) {
    try {
      const char = await device.readCharacteristicForService(BATTERY_SERVICE, BATTERY_LEVEL)
      if (!char?.value) return
      const b = base64ToBytes(char.value)
      if (b.length > 0) {
        this.emitStatus({ batteryLevels: { ...this.status.batteryLevels, [slot]: b[0] } })
      }
    } catch {}
  }

  // ── Slot persistence ──────────────────────────────────────────────────────
  private async saveSlots() {
    const slots: PersistedSlots = {}
    if (this.hrDevice)          slots.hr      = { deviceId: this.hrDevice.id,         deviceName: this.status.hrDeviceName ?? '' }
    if (this.powerDevice)       slots.power   = { deviceId: this.powerDevice.id,       deviceName: this.status.powerDeviceName ?? '' }
    if (this.cscSpeedDevice)    slots.speed   = { deviceId: this.cscSpeedDevice.id,    deviceName: this.status.speedDeviceName ?? '' }
    if (this.cscCadenceDevice)  slots.cadence = { deviceId: this.cscCadenceDevice.id,  deviceName: this.status.cadenceDeviceName ?? '' }
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(slots))
  }

  async restoreSlots() {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const slots: PersistedSlots = JSON.parse(raw)
      for (const [slot, info] of Object.entries(slots) as [Slot, PersistedSlot][]) {
        if (info?.deviceId) {
          this.connectForSlot(slot, info.deviceId, info.deviceName).catch(() => {})
        }
      }
    } catch {}
  }

  // ── Disconnect all ────────────────────────────────────────────────────────
  async disconnect() {
    this.hrStop = true; this.powerStop = true; this.speedStop = true; this.cadenceStop = true
    this.stopScan()

    this.hrSub?.remove(); this.hrSub = null
    this.powerSub?.remove(); this.powerSub = null
    this.cscSpeedSub?.remove(); this.cscSpeedSub = null
    this.cscCadenceSub?.remove(); this.cscCadenceSub = null

    await this.hrDevice?.cancelConnection().catch(() => {}); this.hrDevice = null
    await this.powerDevice?.cancelConnection().catch(() => {}); this.powerDevice = null

    // Avoid double-disconnect if speed and cadence share the same device
    const speedId = this.cscSpeedDevice?.id
    await this.cscSpeedDevice?.cancelConnection().catch(() => {}); this.cscSpeedDevice = null
    if (this.cscCadenceDevice?.id !== speedId) {
      await this.cscCadenceDevice?.cancelConnection().catch(() => {})
    }
    this.cscCadenceDevice = null

    this.emitStatus({
      hr: 'disconnected', hrDeviceName: null,
      power: 'disconnected', powerDeviceName: null,
      cadence: 'disconnected', cadenceDeviceName: null,
      speed: 'disconnected', speedDeviceName: null,
      batteryLevels: {},
    })
  }

  destroy() { this.disconnect(); this.manager?.destroy(); this.manager = null }
}

// ── Parsers ───────────────────────────────────────────────────────────────────

function parseHrMeasurement(base64: string): number | null {
  const b = base64ToBytes(base64)
  if (b.length < 2) return null
  const bpm = (b[0] & 0x01) === 0 ? b[1] : (b[1] | (b[2] << 8))
  return bpm > 0 && bpm < 250 ? bpm : null
}

function parsePowerMeasurement(base64: string): { watts: number; cadenceRpm: number | null } {
  const b = base64ToBytes(base64)
  if (b.length < 4) return { watts: 0, cadenceRpm: null }
  const watts = signedInt16(b[2], b[3])
  return { watts: Math.max(0, watts), cadenceRpm: null }
}

function parseCscMeasurement(base64: string, state: CscState): { cadenceRpm: number | null; speedKmh: number | null } {
  const b = base64ToBytes(base64)
  if (b.length < 1) return { cadenceRpm: null, speedKmh: null }

  const flags = b[0]
  let offset = 1
  let speedKmh: number | null = null
  let cadenceRpm: number | null = null

  if ((flags & 0x01) && b.length >= offset + 6) {
    const wheelRevs = b[offset] | (b[offset+1] << 8) | (b[offset+2] << 16) | (b[offset+3] << 24)
    const wheelTime = b[offset+4] | (b[offset+5] << 8)
    offset += 6
    if (state.lastWheelRevs !== 0 || state.lastWheelTime !== 0) {
      const deltaRevs = (wheelRevs - state.lastWheelRevs + 0x100000000) % 0x100000000
      const deltaTime = (wheelTime - state.lastWheelTime + 65536) % 65536
      if (deltaTime > 0) {
        const v = (deltaRevs * WHEEL_CIRC_M) / (deltaTime / 1024) * 3.6
        if (v >= 0 && v < 120) speedKmh = Math.round(v * 10) / 10
      }
    }
    state.lastWheelRevs = wheelRevs
    state.lastWheelTime = wheelTime
  }

  if ((flags & 0x02) && b.length >= offset + 4) {
    const crankRevs = b[offset] | (b[offset+1] << 8)
    const crankTime = b[offset+2] | (b[offset+3] << 8)
    if (state.lastCrankRevs !== 0 || state.lastCrankTime !== 0) {
      const deltaRevs = (crankRevs - state.lastCrankRevs + 65536) % 65536
      const deltaTime = (crankTime - state.lastCrankTime + 65536) % 65536
      if (deltaTime > 0) {
        const rpm = (deltaRevs / deltaTime) * 1024 * 60
        if (rpm >= 0 && rpm < 200) cadenceRpm = Math.round(rpm)
      }
    }
    state.lastCrankRevs = crankRevs
    state.lastCrankTime = crankTime
  }

  return { cadenceRpm, speedKmh }
}

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64)
  const b = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i)
  return b
}

function signedInt16(lo: number, hi: number): number {
  const v = lo | (hi << 8)
  return v >= 32768 ? v - 65536 : v
}

export const bleService = new BleService()
