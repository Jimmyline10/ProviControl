import type { Session } from '@supabase/supabase-js'
import { createContext, ReactNode, useContext, useEffect, useState } from 'react'
import { setRemember, supabase } from '../services/supabase'

interface Auth {
  session: Session | null
  loading: boolean
  recovering: boolean
  /** Solo ve, sin editar ni exportar: roles 'invitado' y 'seguridad' (app_metadata.role en Supabase). */
  readOnly: boolean
  /** Rol seguridad (vigilancia de portería): solo ve la Agenda para dejar pasar a los proveedores programados. */
  agendaOnly: boolean
  /** Texto del rol para mostrar debajo del usuario. */
  roleLabel: string
  signIn: (email: string, password: string, remember: boolean) => Promise<string | null>
  sendReset: (email: string) => Promise<string | null>
  updatePassword: (password: string) => Promise<string | null>
  signOut: () => Promise<void>
}
const Ctx = createContext<Auth>(null!)
export const useAuth = () => useContext(Ctx)

const friendly = (m: string) =>
  /invalid login/i.test(m) ? 'Correo o contraseña incorrectos.'
  : /rate limit|too many/i.test(m) ? 'Demasiados intentos. Espere un momento e intente de nuevo.'
  : /email not confirmed/i.test(m) ? 'El correo aún no está confirmado.'
  : 'No se pudo completar la acción: ' + m

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      // Se renueva la sesión al abrir la app para traer el rol actual (app_metadata):
      // así un cambio de rol hecho en Supabase se aplica sin cerrar sesión.
      if (data.session) {
        const r = await supabase.auth.refreshSession()
        setSession(r.data.session ?? data.session)
      } else setSession(null)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  /** Devuelve null si todo salió bien, o el mensaje de error en español. */
  const signIn = async (email: string, password: string, remember: boolean) => {
    setRemember(remember)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? friendly(error.message) : null
  }
  const sendReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    return error ? friendly(error.message) : null
  }
  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return friendly(error.message)
    setRecovering(false)
    return null
  }
  const signOut = async () => { await supabase.auth.signOut() }

  const role = session?.user.app_metadata?.role
  const agendaOnly = role === 'seguridad'
  const readOnly = role === 'invitado' || agendaOnly
  const roleLabel = agendaOnly ? 'Seguridad · solo agenda' : readOnly ? 'Invitado · solo lectura' : 'Sesión activa'

  return <Ctx.Provider value={{ session, loading, recovering, readOnly, agendaOnly, roleLabel, signIn, sendReset, updatePassword, signOut }}>{children}</Ctx.Provider>
}