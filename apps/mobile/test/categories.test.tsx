import * as application from '@expense-planner/application';
import type { Category } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { CategoriesScreen } from '../src/categories/CategoriesScreen.tsx';
import { Alert, type AlertButton } from 'react-native';
import { renderIn } from './helpers.tsx';

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  categoryOverview: jest.fn(),
  createCategory: jest.fn(),
  updateCategory: jest.fn(),
  categoryMoveNeedsConfirmation: jest.fn(),
  moveCategory: jest.fn(),
  archiveCategory: jest.fn(),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const cat = (id: string, name: string, parentId: string | null = null): Category => ({
  ...meta,
  id,
  kind: 'expense',
  name,
  seedKey: null,
  parentId,
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null,
});
const entry = (c: Category) => ({ category: c, name: c.name ?? '', archived: false });
const food = cat('f', 'Food & dining');
const overview = {
  expense: [
    { ...entry(food), children: [entry(cat('c', 'Coffee shops', 'f'))] },
    { ...entry(cat('r', 'Rent')), children: [] },
  ],
  income: [],
};

const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: { ids: { newId: () => 'key' } } as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
};

async function renderScreen(language: 'en' | 'ar' = 'en') {
  mocked.categoryOverview.mockResolvedValue(overview);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>
        <CategoriesScreen />
      </AppContext>
    </QueryClientProvider>,
  );
}

describe('S11 categories (EP-015)', () => {
  it('opens groups by default with a count, collapses, and searches both levels', async () => {
    await renderScreen();
    await screen.findByTestId('category-Food & dining');
    expect(screen.getByTestId('category-Coffee shops')).toBeTruthy();
    expect(screen.getByText('Subcategories: 1')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hide subcategories of Food & dining'));
    expect(screen.queryByTestId('category-Coffee shops')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show subcategories of Food & dining'));
    expect(screen.getByTestId('category-Coffee shops')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hide subcategories of Food & dining'));
    await fireEvent.changeText(screen.getByTestId('category-search'), 'coffee');
    expect(screen.getByTestId('category-Coffee shops')).toBeTruthy();
    expect(screen.queryByTestId('category-Rent')).toBeNull();
  });

  it('moves at once when no record is affected (ADR-036)', async () => {
    mocked.updateCategory.mockResolvedValue(cat('r', 'Rent'));
    mocked.categoryMoveNeedsConfirmation.mockResolvedValue(false);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('category-actions-Rent'));
    await fireEvent.press(screen.getByTestId('category-edit'));
    await fireEvent.press(screen.getByTestId('category-parent-f'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByTestId('category-save'));
    await waitFor(() => expect(mocked.updateCategory).toHaveBeenCalledTimes(1));
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('asks for a confirmation when records are affected (ADR-036)', async () => {
    mocked.updateCategory.mockResolvedValue(cat('r', 'Rent'));
    mocked.categoryMoveNeedsConfirmation.mockResolvedValue(true);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('category-actions-Rent'));
    await fireEvent.press(screen.getByTestId('category-edit'));
    await fireEvent.press(screen.getByTestId('category-parent-f'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByTestId('category-save'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0]?.[1]).toMatch(/regrouped in reports and budgets/);
    expect(mocked.updateCategory).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    buttons.find((b) => b.text === 'Confirm move')?.onPress?.();
    await waitFor(() => expect(mocked.updateCategory).toHaveBeenCalledTimes(1));
    alert.mockRestore();
    expect(mocked.updateCategory.mock.calls[0]?.[3]).toMatchObject({ parentId: 'f' });
  });

  it('adds a subcategory under a main category', async () => {
    mocked.createCategory.mockResolvedValue(cat('n', 'Bakery', 'f'));
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('category-add-sub-Food & dining'));
    expect(screen.getByText('Add subcategory to Food & dining')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('category-name'), 'Bakery');
    await fireEvent.press(screen.getByTestId('category-save'));
    await waitFor(() =>
      expect(mocked.createCategory).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        kind: 'expense',
        name: 'Bakery',
        parentId: 'f',
        icon: null,
        color: null,
      }),
    );
  });

  it('shows a duplicate-name error and moves a category', async () => {
    mocked.createCategory.mockRejectedValue(new application.CategoryError('duplicate', 'dup'));
    mocked.moveCategory.mockResolvedValue();
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('category-add'));
    await fireEvent.changeText(screen.getByTestId('category-name'), 'Rent');
    await fireEvent.press(screen.getByTestId('category-save'));
    expect(await screen.findByText('A category with this name already exists here.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('category-cancel'));
    await fireEvent.press(screen.getByTestId('category-actions-Rent'));
    await fireEvent.press(screen.getByTestId('category-up'));
    await waitFor(() =>
      expect(mocked.moveCategory).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'r',
        'up',
      ),
    );
  });

  it('works in Arabic', async () => {
    await renderScreen('ar');
    expect(await screen.findByText('الفئات')).toBeTruthy();
    expect(screen.getByText('إضافة فئة')).toBeTruthy();
  });
});
