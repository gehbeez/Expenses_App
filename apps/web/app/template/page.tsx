import { Suspense } from 'react';
import { RecordScope } from '../../src/navigation/recordIdentity.tsx';
import { TemplateEditorScreen } from '../../src/templates/TemplateEditorScreen.tsx';

// S13 (EP-015): /template/ creates, /template/#id=… edits.
export default function TemplatePage() {
  return (
    <Suspense>
      <RecordScope screen="template">
        <TemplateEditorScreen />
      </RecordScope>
    </Suspense>
  );
}
