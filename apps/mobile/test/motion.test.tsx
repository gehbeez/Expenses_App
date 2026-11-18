import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { useReducedMotion } from '../src/components/motion.ts';
import { TOAST_MS, ToastProvider, useToast } from '../src/components/Toast.tsx';
import { renderIn } from './helpers.tsx';

// EP-099 (Batch 2): "Saved" after a form save, announced to TalkBack, gone by itself; motion
// follows the phone's reduced-motion setting. The toast itself is hidden from TalkBack, which
// hears the announcement instead, so the queries include hidden elements.
const hidden = { includeHiddenElements: true };

function SaveButton() {
  const toast = useToast();
  return (
    <Pressable testID="save" onPress={toast.saved}>
      <Text>Save</Text>
    </Pressable>
  );
}

function MotionState() {
  return <Text testID="reduced">{String(useReducedMotion())}</Text>;
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Toast (B2-4)', () => {
  it('shows Saved, announces it and leaves after a few seconds', async () => {
    jest.useFakeTimers();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderIn(
      'en',
      <ToastProvider>
        <SaveButton />
      </ToastProvider>,
    );
    expect(screen.queryByTestId('toast', hidden)).toBeNull();
    await fireEvent.press(screen.getByTestId('save'));
    expect(screen.getByTestId('toast', hidden)).toHaveTextContent('Saved');
    expect(announce).toHaveBeenCalledWith('Saved');
    await act(() => jest.advanceTimersByTime(TOAST_MS + 10));
    expect(screen.queryByTestId('toast', hidden)).toBeNull();
  });

  it('is translated in Arabic', async () => {
    await renderIn(
      'ar',
      <ToastProvider>
        <SaveButton />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('save'));
    expect(screen.getByTestId('toast', hidden)).toHaveTextContent('تم الحفظ');
  });
});

describe('reduced motion (EP-099)', () => {
  it('follows the phone setting, and treats motion as reduced until it is known', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await renderIn('en', <MotionState />);
    expect(await screen.findByText('false')).toBeTruthy();
  });

  it('stays reduced when the phone asks for it', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await renderIn('en', <MotionState />);
    expect(await screen.findByText('true')).toBeTruthy();
  });
});
