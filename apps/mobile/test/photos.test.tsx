import * as application from '@expense-planner/application';
import type { Attachment } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import * as nativeImage from '../src/photos/nativeImage.ts';
import { PhotoField, PhotosSection } from '../src/photos/Photos.tsx';
import { renderIn } from './helpers.tsx';

// EP-094: the photo screens on Android. The use cases are tested in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  addPhotos: jest.fn(),
  listPhotos: jest.fn(),
  readPhoto: jest.fn(),
  removePhoto: jest.fn(),
}));
jest.mock('../src/photos/nativeImage.ts', () => ({
  ...jest.requireActual<typeof nativeImage>('../src/photos/nativeImage.ts'),
  takePhoto: jest.fn(),
  chooseFromGallery: jest.fn(),
  prepareImage: jest.fn(),
}));

const mocked = jest.mocked(application);
const native = jest.mocked(nativeImage);
afterEach(() => jest.clearAllMocks());

const photo = (id: string, position: number): Attachment => ({
  id,
  ownerId: 'p',
  createdAt: '2026-11-18T09:00:00.000Z',
  updatedAt: '2026-11-18T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  subjectKind: 'transaction',
  subjectId: 't1',
  mediaType: 'image/jpeg',
  byteSize: 3,
  width: 400,
  height: 300,
  sha256: '0'.repeat(64),
  position,
});
const prepared = {
  full: new Uint8Array([1, 2, 3]),
  thumb: new Uint8Array([1]),
  width: 4,
  height: 3,
};

const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: { ids: { newId: () => 'k' } } as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
  theme: 'system',
  setTheme: jest.fn(),
  profileChanged: jest.fn(),
  resetApp: jest.fn(),
  restoreApp: jest.fn(),
  adoptedApp: jest.fn(),
};

function renderWith(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

const subject = { kind: 'transaction' as const, id: 't1' };

describe('EP-094: photos on Android', () => {
  it('lists the photos, opens the viewer, zooms and steps between them', async () => {
    mocked.listPhotos.mockResolvedValue([photo('a', 0), photo('b', 1)]);
    mocked.readPhoto.mockResolvedValue(new Uint8Array([0xff, 0xd8]));
    await renderWith(<PhotosSection subject={subject} />);
    expect(await screen.findAllByTestId('photo-item')).toHaveLength(2);
    await fireEvent.press(screen.getByLabelText('Photo 1 of 2'));
    expect(await screen.findByTestId('photo-viewer')).toBeTruthy();
    expect(screen.getByTestId('photo-viewer-title')).toHaveTextContent('Photo 1 of 2');
    await fireEvent.press(screen.getByTestId('photo-zoom-in'));
    await fireEvent.press(screen.getByTestId('photo-next'));
    expect(screen.getByTestId('photo-viewer-title')).toHaveTextContent('Photo 2 of 2');
    await fireEvent.press(screen.getByTestId('photo-close'));
    await waitFor(() => expect(screen.queryByTestId('photo-viewer')).toBeNull());
  });

  it('adds photos from the gallery and says Saved', async () => {
    mocked.listPhotos.mockResolvedValue([]);
    mocked.addPhotos.mockResolvedValue([]);
    native.chooseFromGallery.mockResolvedValue({
      status: 'picked',
      images: [{ uri: 'file:///a.jpg', width: 4000, height: 3000 }],
    });
    native.prepareImage.mockResolvedValue(prepared);
    await renderWith(<PhotosSection subject={subject} />);
    await fireEvent.press(await screen.findByTestId('photo-add-gallery'));
    await waitFor(() => expect(mocked.addPhotos).toHaveBeenCalled());
    expect(native.chooseFromGallery).toHaveBeenCalledWith(5);
    expect(mocked.addPhotos.mock.calls[0]![2]).toEqual(subject);
    expect(mocked.addPhotos.mock.calls[0]![3]).toEqual([prepared]);
  });

  it('a camera refusal says so and leaves the gallery working', async () => {
    mocked.listPhotos.mockResolvedValue([]);
    native.takePhoto.mockResolvedValue({ status: 'denied' });
    await renderWith(<PhotosSection subject={subject} />);
    await fireEvent.press(await screen.findByTestId('photo-add-camera'));
    expect(
      await screen.findByText(
        'Camera access is off. You can still choose photos from the gallery.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('photo-add-gallery')).toBeEnabled();
    expect(mocked.addPhotos).not.toHaveBeenCalled();
  });

  it('asks before removing a photo', async () => {
    mocked.listPhotos.mockResolvedValue([photo('a', 0)]);
    mocked.readPhoto.mockResolvedValue(new Uint8Array([0xff]));
    mocked.removePhoto.mockResolvedValue();
    const alert = jest.spyOn(Alert, 'alert');
    await renderWith(<PhotosSection subject={subject} />);
    await fireEvent.press(await screen.findByTestId('photo-item-remove'));
    const buttons = alert.mock.calls[0]![2] as AlertButton[];
    expect(mocked.removePhoto).not.toHaveBeenCalled();
    buttons.find((b) => b.style === 'destructive')!.onPress!();
    await waitFor(() =>
      expect(mocked.removePhoto).toHaveBeenCalledWith(value.deps, expect.anything(), 'a'),
    );
  });

  it('shows a photo whose file is missing instead of hiding it', async () => {
    mocked.listPhotos.mockResolvedValue([photo('a', 0)]);
    mocked.readPhoto.mockResolvedValue(null);
    await renderWith(<PhotosSection subject={subject} />);
    expect(await screen.findByText('Photo not available on this device')).toBeTruthy();
  });

  it('S04 field: chosen photos wait for the save; at five no more can be added', async () => {
    native.chooseFromGallery.mockResolvedValue({
      status: 'picked',
      images: [{ uri: 'file:///a.jpg', width: 10, height: 10 }],
    });
    native.prepareImage.mockResolvedValue(prepared);
    const onChange = jest.fn();
    await renderWith(
      <PhotoField pending={[]} onChange={onChange} existing={4} onBusy={jest.fn()} />,
    );
    await fireEvent.press(screen.getByTestId('photo-add-gallery'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([prepared]));
    expect(native.chooseFromGallery).toHaveBeenCalledWith(1);
    expect(mocked.addPhotos).not.toHaveBeenCalled();
    await screen.unmount();
    await renderWith(
      <PhotoField pending={[prepared]} onChange={onChange} existing={4} onBusy={jest.fn()} />,
    );
    expect(screen.getAllByTestId('photo-pending')).toHaveLength(1);
    expect(screen.getByTestId('photo-add-gallery')).toBeDisabled();
    expect(screen.getByTestId('photo-add-camera')).toBeDisabled();
  });

  it('S04 field: reports a photo being prepared, so the form keeps Save unavailable (EP-111)', async () => {
    native.chooseFromGallery.mockResolvedValue({
      status: 'picked',
      images: [{ uri: 'file:///a.jpg', width: 10, height: 10 }],
    });
    let finish: (photo: typeof prepared) => void = () => undefined;
    native.prepareImage.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const onChange = jest.fn();
    const onBusy = jest.fn();
    await renderWith(<PhotoField pending={[]} onChange={onChange} existing={0} onBusy={onBusy} />);
    await fireEvent.press(screen.getByTestId('photo-add-gallery'));
    await waitFor(() => expect(native.prepareImage).toHaveBeenCalled());
    expect(onBusy).toHaveBeenLastCalledWith(true);
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => {
      finish(prepared);
      await Promise.resolve();
    });
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
    expect(onChange).toHaveBeenCalledWith([prepared]);
  });

  it('Arabic labels', async () => {
    mocked.listPhotos.mockResolvedValue([photo('a', 0)]);
    mocked.readPhoto.mockResolvedValue(new Uint8Array([0xff]));
    await renderWith(<PhotosSection subject={subject} />, 'ar');
    expect(await screen.findByText('الصور')).toBeTruthy();
    expect(await screen.findByLabelText('الصورة 1 من 1')).toBeTruthy();
  });
});
