import { Suspense } from 'react';
import { TemplateEditorScreen } from '../../src/templates/TemplateEditorScreen.tsx';

// S13 (EP-015): /template/ creates, /template/?id=… edits (static export).
export default function TemplatePage() {
  return (
    <Suspense>
      <TemplateEditorScreen />
    </Suspense>
  );
}
