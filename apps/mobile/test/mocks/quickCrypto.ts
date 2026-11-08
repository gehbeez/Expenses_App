// Jest has no native modules: the screens' tests never derive a backup key.
export function pbkdf2(): void {
  throw new Error('react-native-quick-crypto is not available in Jest');
}
