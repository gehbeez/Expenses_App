import type { ReactNode } from 'react';

/**
 * One "label above value" line inside a `<dl>` (EP-074, G1): the label muted, the value below.
 * `testId` goes on the value; `rowTestId` on the whole line, with a plain label, as the Home
 * widgets have always drawn it.
 */
export function Fact({
  label,
  testId,
  rowTestId,
  children,
}: {
  label: ReactNode;
  testId?: string | undefined;
  rowTestId?: string | undefined;
  children: ReactNode;
}) {
  if (rowTestId !== undefined) {
    return (
      <div className="fact" data-testid={rowTestId}>
        <dt>{label}</dt>
        <dd>{children}</dd>
      </div>
    );
  }
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}
