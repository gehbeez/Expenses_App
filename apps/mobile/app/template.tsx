import { useLocalSearchParams } from 'expo-router';
import { TemplateEditorScreen } from '../src/templates/TemplateEditorScreen.tsx';

/** S13 (EP-015), above the tabs: no id creates a template, an id edits one. */
export default function TemplateRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <TemplateEditorScreen id={id ?? null} />;
}
