import { fireEvent, screen } from '@testing-library/react-native';
import { LanguageSwitch } from '../src/components/LanguageSwitch.tsx';
import { renderIn } from './helpers.tsx';

describe('LanguageSwitch (temporary, until S16)', () => {
  it('marks the current language and asks the app state to switch', async () => {
    const setLanguage = jest.fn();
    await renderIn('ar', <LanguageSwitch />, setLanguage);
    expect(await screen.findByRole('radio', { name: 'العربية', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('language-en'));
    expect(setLanguage).toHaveBeenCalledWith('en');
  });
});
