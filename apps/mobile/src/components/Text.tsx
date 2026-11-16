import { NATIVE_FONT_FAMILIES, type FontWeight } from '@expense-planner/ui';
import type { ComponentProps } from 'react';
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextProps,
  type TextStyle,
} from 'react-native';

/**
 * Readex Pro on every label (ADR-040). The fonts are embedded at build time (expo-font
 * plugin in app.json), one family per weight, because Android cannot pick a weight from a
 * single family name. This maps the style's fontWeight to that family and drops the weight,
 * so Android never fakes a bold on top of it.
 */
function withFont(style: TextProps['style']): TextStyle[] {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  if (flat.fontFamily) return [flat];
  const weight = String(flat.fontWeight ?? '400');
  const key: FontWeight =
    weight === 'bold' || Number(weight) >= 700
      ? '700'
      : Number(weight) >= 600
        ? '600'
        : Number(weight) >= 500
          ? '500'
          : '400';
  return [flat, { fontFamily: NATIVE_FONT_FAMILIES[key], fontWeight: 'normal' }];
}

// React 19 passes `ref` as a prop, so it travels in `rest`.
export function Text({ style, ...rest }: ComponentProps<typeof NativeText>) {
  return <NativeText {...rest} style={withFont(style)} />;
}

export function TextInput({ style, ...rest }: ComponentProps<typeof NativeTextInput>) {
  return <NativeTextInput {...rest} style={withFont(style)} />;
}
