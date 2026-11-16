/**
 * Component gallery for design review (EP-088, Phase 2). Empty unless the build sets
 * EXPO_PUBLIC_DESIGN_GALLERY=1, which no shipped build does; the require is inside the check,
 * so a normal build drops the gallery and its sample figures from the bundle.
 */
export default function DesignSystemRoute() {
  if (process.env.EXPO_PUBLIC_DESIGN_GALLERY === '1') {
    const { DesignGallery } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../src/components/DesignGallery.tsx') as typeof import('../src/components/DesignGallery.tsx');
    return <DesignGallery />;
  }
  return null;
}
