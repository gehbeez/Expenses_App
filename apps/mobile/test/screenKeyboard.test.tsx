import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Screen } from '../src/components/Screen.tsx';
import { renderIn } from './helpers.tsx';

// EP-075: S04 opts in to making room for the keyboard; other screens are unchanged.
describe('Screen keyboard handling', () => {
  it('makes room and keeps taps working when a form asks for it', async () => {
    await renderIn(
      'en',
      <Screen title="Form" testID="form" avoidKeyboard>
        <Text>Body</Text>
      </Screen>,
    );
    expect(screen.getByTestId('form').props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('stays as it was by default', async () => {
    await renderIn(
      'en',
      <Screen title="List" testID="list">
        <Text>Body</Text>
      </Screen>,
    );
    expect(screen.getByTestId('list').props.keyboardShouldPersistTaps).toBe('never');
  });
});
