/**
 * renderMarkdown — rendu léger et sûr de markdown pour les messages de chat
 * (coach IA + Marcus Intelligence). Gère titres (#), gras (**), puces (-/•/*),
 * listes numérotées et gras inline. Volontairement minimal : pas de HTML, pas de
 * dépendance lourde. Factorisé depuis coaching.tsx pour éviter d'afficher du
 * markdown BRUT (`**texte**`) dans l'onglet IA.
 */
import React from 'react'
import { Text, StyleSheet } from 'react-native'
import { palette, sp, fontSize, fontFamily } from './design'

export function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split('\n')
  return lines.map((line, i) => {
    if (/^\*\*(.+)\*\*$/.test(line)) {
      return <Text key={i} style={md.bold}>{line.replace(/\*\*/g, '')}</Text>
    }
    if (/^#{1,3} /.test(line)) {
      return <Text key={i} style={md.heading}>{line.replace(/^#+\s/, '')}</Text>
    }
    if (/^[-•*] /.test(line)) {
      return <Text key={i} style={md.bullet}>{`  · ${line.replace(/^[-•*] /, '')}`}</Text>
    }
    if (/^\d+\. /.test(line)) {
      return <Text key={i} style={md.bullet}>{line}</Text>
    }
    if (line.trim() === '') return <Text key={i}>{'\n'}</Text>
    const inlineRe = /\*\*(.+?)\*\*/g
    const parts: React.ReactNode[] = []
    let last = 0
    let m: RegExpExecArray | null
    while ((m = inlineRe.exec(line)) !== null) {
      if (m.index > last) parts.push(<Text key={`t${i}-${last}`}>{line.slice(last, m.index)}</Text>)
      parts.push(<Text key={`b${i}-${m.index}`} style={md.boldInline}>{m[1]}</Text>)
      last = m.index + m[0].length
    }
    if (last < line.length) parts.push(<Text key={`t${i}-end`}>{line.slice(last)}</Text>)
    return <Text key={i} style={md.paragraph}>{parts}</Text>
  })
}

const md = StyleSheet.create({
  paragraph: { fontSize: fontSize.sm, color: palette.fg, lineHeight: 21, fontFamily: fontFamily.sans },
  bold: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg, lineHeight: 21, marginVertical: 2 },
  boldInline: { fontFamily: fontFamily.sansBold, color: palette.fg },
  heading: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.brandLight, lineHeight: 22, marginVertical: sp[1] },
  bullet: { fontSize: fontSize.sm, color: palette.fg, lineHeight: 21, paddingLeft: sp[1], fontFamily: fontFamily.sans },
})
