import { useLocalSearchParams } from 'expo-router';
import { ProductEditorScreen } from '../src/merchants/ProductScreens.tsx';

/** S32 (EP-045), above the tabs: no id adds a product, an id edits one. */
export default function ProductEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <ProductEditorScreen id={id ?? null} />;
}
