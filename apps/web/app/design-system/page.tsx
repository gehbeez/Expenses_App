import { notFound } from 'next/navigation';
import { DesignGallery } from '../../src/components/DesignGallery.tsx';

/**
 * Component gallery for design review (EP-088). Built only when NEXT_PUBLIC_DESIGN_GALLERY=1
 * (screenshot runs); a normal build leaves it out, so its sample figures never ship.
 */
export default function DesignSystemPage() {
  if (process.env['NEXT_PUBLIC_DESIGN_GALLERY'] !== '1') notFound();
  return <DesignGallery />;
}
