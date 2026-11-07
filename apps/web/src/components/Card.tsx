import type { HTMLAttributes, ReactNode } from 'react';

/** Card contract (EP-070): a surface with an optional heading; it holds no actions of its own. */
export function Card({
  title,
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { title?: ReactNode }) {
  return (
    <div {...rest} className={['card', className].filter(Boolean).join(' ')}>
      {title !== undefined && <h2 className="card-title">{title}</h2>}
      {children}
    </div>
  );
}
