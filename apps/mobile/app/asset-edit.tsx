import { useLocalSearchParams } from 'expo-router';
import { AssetEditorScreen } from '../src/assets/AssetScreens.tsx';

/** S33 (EP-042), above the tabs: no id adds an asset, an id edits one. */
export default function AssetEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <AssetEditorScreen id={id ?? null} />;
}
