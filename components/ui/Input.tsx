import { forwardRef, useState } from 'react'
import { TextInput, View, Text, TouchableOpacity, StyleSheet, TextInputProps, StyleProp, ViewStyle } from 'react-native'
import { palette, radius, sp, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'

type Props = TextInputProps & {
  label?: string
  error?: string
  hint?: string
  right?: React.ReactNode
  containerStyle?: StyleProp<ViewStyle>
  secure?: boolean
}

// forwardRef : le ref remonte jusqu'au TextInput interne pour chaîner les champs
// (ex. « Suivant » sur l'email → focus du mot de passe). Rétro-compatible : les
// usages existants qui ne passent pas de ref ne changent pas.
const Input = forwardRef<TextInput, Props>(function Input({
  label,
  error,
  hint,
  right,
  containerStyle,
  secure,
  ...props
}, ref) {
  const [focused, setFocused] = useState(false)
  const [showPw, setShowPw] = useState(false)

  return (
    <View style={[s.wrap, containerStyle]}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={[s.row, focused && s.rowFocused, !!error && s.rowError]}>
        <TextInput
          ref={ref}
          {...props}
          secureTextEntry={secure && !showPw}
          // Sécurité : un champ mot de passe masqué ne doit PAS exposer sa valeur
          // en clair à l'arbre d'accessibilité (uiautomator / services d'accessibilité
          // = keyloggers potentiels). On le retire de l'arbre a11y tant qu'il est
          // masqué ; quand l'utilisateur révèle le mot de passe (œil), on le rend de
          // nouveau lisible pour rester cohérent avec l'affichage. L'autofill n'est PAS
          // affecté (importantForAutofill est un mécanisme distinct).
          importantForAccessibility={
            secure ? (showPw ? 'auto' : 'no') : props.importantForAccessibility
          }
          style={[s.input, props.style]}
          placeholderTextColor={palette.dim}
          onFocus={e => { setFocused(true); props.onFocus?.(e) }}
          onBlur={e => { setFocused(false); props.onBlur?.(e) }}
        />
        {secure ? (
          <TouchableOpacity
            onPress={() => setShowPw(v => !v)}
            style={s.eyeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} color={palette.muted} />
          </TouchableOpacity>
        ) : right ? (
          <View style={s.right}>{right}</View>
        ) : null}
      </View>
      {error ? <Text style={s.error}>{error}</Text> : hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  )
})

export default Input

const s = StyleSheet.create({
  wrap: { gap: sp[1] },
  label: {
    fontSize: fontSize.xs,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    backgroundColor: palette.surface1,
    paddingHorizontal: sp[4],
    minHeight: 52,
  },
  rowFocused: {
    borderColor: palette.brandLight,
    backgroundColor: palette.brandGlow,
  },
  rowError: {
    borderColor: palette.negative + '60',
  },
  input: {
    flex: 1,
    fontSize: fontSize.md,
    fontFamily: fontFamily.sans,
    color: palette.fg,
    paddingVertical: sp[3],
  },
  eyeBtn: { paddingLeft: sp[2] },
  eyeIcon: { fontSize: 16 },
  right: { paddingLeft: sp[2] },
  error: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sansMedium,
    color: palette.negative,
  },
  hint: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: palette.dim,
  },
})
