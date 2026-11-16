import { render, screen } from '@testing-library/react-native';
import DesignSystemRoute from '../app/design-system.tsx';

describe('design gallery route (EP-088)', () => {
  it('renders nothing in a build without the flag', async () => {
    expect(process.env.EXPO_PUBLIC_DESIGN_GALLERY).toBeUndefined();
    await render(<DesignSystemRoute />);
    expect(screen.toJSON()).toBeNull();
  });
});
