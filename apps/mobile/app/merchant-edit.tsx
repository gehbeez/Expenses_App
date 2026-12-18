import { useLocalSearchParams } from 'expo-router';
import { MerchantEditorScreen } from '../src/merchants/MerchantScreens.tsx';

/** S31 (EP-045), above the tabs: no id adds a merchant, an id edits one. */
export default function MerchantEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <MerchantEditorScreen id={id ?? null} />;
}
