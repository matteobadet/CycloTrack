import React, { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, KeyboardAvoidingView, Platform, Modal } from 'react-native'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { useTheme, Theme } from '../theme'

export default function LoginScreen({ navigation }: any) {
  const t = useTheme()
  const s = styles(t)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const setAuth = useAuthStore(st => st.setAuth)

  // Forgot password state
  const [forgotVisible, setForgotVisible] = useState(false)
  const [forgotStep, setForgotStep] = useState<'email' | 'code'>('email')
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotCode, setForgotCode] = useState('')
  const [forgotNewPwd, setForgotNewPwd] = useState('')
  const [forgotLoading, setForgotLoading] = useState(false)

  async function handleLogin() {
    if (!email.trim() || !password) return
    setLoading(true)
    try {
      const { data } = await api.post('/auth/login', { email: email.trim(), password })
      setAuth(data.user, data.accessToken)
    } catch {
      Alert.alert('Erreur', 'Email ou mot de passe incorrect.')
    } finally {
      setLoading(false)
    }
  }

  async function handleForgotSendCode() {
    if (!forgotEmail.trim()) return
    setForgotLoading(true)
    try {
      await api.post('/auth/forgot-password', { email: forgotEmail.trim() })
      setForgotStep('code')
    } catch {
      Alert.alert('Erreur', 'Impossible d\'envoyer le code.')
    } finally {
      setForgotLoading(false)
    }
  }

  async function handleForgotReset() {
    if (!forgotCode.trim() || forgotNewPwd.length < 8) {
      Alert.alert('Erreur', 'Le mot de passe doit contenir au moins 8 caractères.')
      return
    }
    setForgotLoading(true)
    try {
      await api.post('/auth/reset-password', { email: forgotEmail.trim(), code: forgotCode.trim(), newPassword: forgotNewPwd })
      Alert.alert('Succès', 'Mot de passe réinitialisé. Tu peux te connecter.')
      setForgotVisible(false)
      setForgotStep('email')
      setForgotCode('')
      setForgotNewPwd('')
      setEmail(forgotEmail.trim())
    } catch (e: any) {
      Alert.alert('Erreur', e?.response?.data?.message ?? 'Code invalide ou expiré.')
    } finally {
      setForgotLoading(false)
    }
  }

  function closeForgot() {
    setForgotVisible(false)
    setForgotStep('email')
    setForgotEmail('')
    setForgotCode('')
    setForgotNewPwd('')
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={s.logo}>🚴</Text>
      <Text style={s.title}>CycloTrack</Text>
      <Text style={s.subtitle}>Connexion</Text>

      <TextInput
        style={s.input}
        placeholder="Email"
        placeholderTextColor={t.textMuted}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
      />
      <TextInput
        style={s.input}
        placeholder="Mot de passe"
        placeholderTextColor={t.textMuted}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="password"
      />

      <TouchableOpacity style={s.forgotLink} onPress={() => { setForgotEmail(email); setForgotVisible(true) }}>
        <Text style={s.forgotText}>Mot de passe oublié ?</Text>
      </TouchableOpacity>

      <TouchableOpacity style={s.btn} onPress={handleLogin} disabled={loading}>
        <Text style={s.btnText}>{loading ? 'Connexion...' : 'Se connecter'}</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={() => navigation.navigate('Register')}>
        <Text style={s.link}>Pas de compte ? S'inscrire</Text>
      </TouchableOpacity>

      {/* ── Forgot password modal ── */}
      <Modal visible={forgotVisible} transparent animationType="fade" onRequestClose={closeForgot}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>
              {forgotStep === 'email' ? 'Réinitialiser le mot de passe' : 'Entrer le code reçu'}
            </Text>

            {forgotStep === 'email' ? (
              <>
                <Text style={s.modalHint}>Un code à 6 chiffres sera envoyé à ton adresse email.</Text>
                <TextInput
                  style={s.input}
                  placeholder="Email"
                  placeholderTextColor={t.textMuted}
                  value={forgotEmail}
                  onChangeText={setForgotEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoFocus
                />
                <TouchableOpacity style={s.btn} onPress={handleForgotSendCode} disabled={forgotLoading}>
                  <Text style={s.btnText}>{forgotLoading ? 'Envoi...' : 'Envoyer le code'}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={s.modalHint}>Code envoyé à {forgotEmail}. Valable 15 min.</Text>
                <TextInput
                  style={s.input}
                  placeholder="Code à 6 chiffres"
                  placeholderTextColor={t.textMuted}
                  value={forgotCode}
                  onChangeText={setForgotCode}
                  keyboardType="number-pad"
                  maxLength={6}
                  autoFocus
                />
                <TextInput
                  style={s.input}
                  placeholder="Nouveau mot de passe"
                  placeholderTextColor={t.textMuted}
                  value={forgotNewPwd}
                  onChangeText={setForgotNewPwd}
                  secureTextEntry
                />
                <TouchableOpacity style={s.btn} onPress={handleForgotReset} disabled={forgotLoading}>
                  <Text style={s.btnText}>{forgotLoading ? 'Réinitialisation...' : 'Réinitialiser'}</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity style={s.modalCancelBtn} onPress={closeForgot}>
              <Text style={s.modalCancelText}>Annuler</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  )
}

const styles = (t: Theme) => StyleSheet.create({
  container:      { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: t.bg },
  logo:           { fontSize: 52, textAlign: 'center', marginBottom: 4 },
  title:          { fontSize: 32, fontWeight: 'bold', textAlign: 'center', marginBottom: 4, color: t.text },
  subtitle:       { fontSize: 18, fontWeight: '600', textAlign: 'center', marginBottom: 32, color: t.textSub },
  input:          { borderWidth: 1, borderColor: t.border, borderRadius: 12, padding: 14, marginBottom: 12, fontSize: 16, backgroundColor: t.card, color: t.text },
  forgotLink:     { alignSelf: 'flex-end', marginBottom: 16, marginTop: -4 },
  forgotText:     { color: t.blue, fontSize: 13 },
  btn:            { backgroundColor: t.blue, borderRadius: 12, padding: 16, alignItems: 'center', marginBottom: 16 },
  btnText:        { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  link:           { textAlign: 'center', color: t.blue, fontSize: 14 },

  modalOverlay:   { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalCard:      { backgroundColor: t.card, borderRadius: 20, padding: 24, width: '100%', maxWidth: 400 },
  modalTitle:     { fontSize: 18, fontWeight: '700', color: t.text, marginBottom: 8 },
  modalHint:      { fontSize: 13, color: t.textMuted, marginBottom: 16, lineHeight: 18 },
  modalCancelBtn: { marginTop: 4, alignItems: 'center', padding: 10 },
  modalCancelText:{ color: t.textMuted, fontSize: 14 },
})
