import type { Person } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { ContactImportScreen } from '../src/people/ContactImportScreen.tsx';
import { PeopleScreen } from '../src/people/PeopleScreens.tsx';
import { renderIn } from './helpers.tsx';
import { reset, state } from './mocks/expoContacts.ts';

/**
 * EP-087 (D9): the contacts permission is asked only when an import starts; only ticked
 * contacts become people, with a name and one number; people already there start unticked, so
 * a repeated import adds nobody; a refusal still leaves "Add person".
 */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const meta = {
  ownerId: 'p',
  createdAt: '2026-12-23T09:00:00.000Z',
  updatedAt: '2026-12-23T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};

let people: Person[] = [];
let ids = 0;
const created: { id: string; name: string; phone: string | null }[] = [];

function makeValue(): AppContextValue {
  const session = {
    people: {
      list: () => Promise.resolve(people),
      create: (id: string, input: Omit<Person, keyof typeof meta | 'id' | 'archivedAt'>) => {
        const found = people.find((p) => p.id === id);
        if (found) return Promise.resolve(found);
        const person = { ...meta, ...input, id, archivedAt: null } as Person;
        people = [...people, person];
        created.push({ id, name: person.name, phone: person.phone });
        return Promise.resolve(person);
      },
    },
    debts: { list: () => Promise.resolve([]), listSettlements: () => Promise.resolve([]) },
    household: { selfPersonId: () => Promise.resolve(null) },
  };
  return {
    app: {
      status: 'ready',
      deviceId: 'd',
      active: {
        profile: { timeZone: 'Asia/Riyadh', baseCurrency: 'SAR' } as never,
        session: session as never,
      },
    },
    deps: { ids: { newId: () => `id-${++ids}` }, events: { emit: jest.fn() } } as never,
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
}

async function show(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={makeValue()}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

const sara = {
  ...meta,
  id: 'p-sara',
  name: 'Sara',
  phone: null,
  note: null,
  groupKey: null,
  customGroup: null,
  archivedAt: null,
} as Person;

beforeEach(() => {
  reset();
  people = [];
  ids = 0;
  created.length = 0;
  jest.clearAllMocks();
  state.contacts = [
    { id: 'c1', name: 'Sara', phoneNumbers: [{ number: '0501234567' }] },
    {
      id: 'c2',
      name: 'Omar',
      phoneNumbers: [{ number: 'call me' }, { number: '+966 50 999 0000' }],
    },
    { id: 'c3', name: 'Huda', phoneNumbers: [] },
  ];
});

it('S14 offers the import without asking for the permission', async () => {
  people = [sara];
  await show(<PeopleScreen />);
  await fireEvent.press(await screen.findByTestId('people-import'));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/people-import', params: {} });
  expect(state.requests).toBe(0);
  expect(state.reads).toBe(0);
});

it('asks on import start, unticks people already there, and imports only the ticked', async () => {
  people = [sara];
  await show(<ContactImportScreen />);
  await screen.findByTestId('contact-c2');
  expect(state.requests).toBe(1);
  expect(screen.getByTestId('contact-c1').props.accessibilityState).toEqual({ checked: false });
  expect(screen.getByLabelText('Sara · 0501234567 · Already in People')).toBeTruthy();
  expect(screen.getByTestId('contact-c2').props.accessibilityState).toEqual({ checked: true });
  // Untick Huda: only Omar is imported, with the number the app accepts.
  await fireEvent.press(screen.getByTestId('contact-c3'));
  await fireEvent.press(screen.getByTestId('contacts-import'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(created).toEqual([{ id: 'id-1', name: 'Omar', phone: '+966 50 999 0000' }]);
});

it('a repeated import with the default selection adds nobody', async () => {
  people = [sara];
  await show(<ContactImportScreen />);
  await fireEvent.press(await screen.findByTestId('contacts-import'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(created.map((c) => c.name)).toEqual(['Huda', 'Omar']);
  created.length = 0;
  await screen.unmount();
  await show(<ContactImportScreen />);
  await screen.findByTestId('contact-c3');
  expect(screen.getByTestId('contacts-count')).toHaveTextContent('Selected: 0');
  await fireEvent.press(screen.getByTestId('contacts-import'));
  expect(await screen.findByTestId('contacts-problem')).toHaveTextContent(
    'Choose at least one contact.',
  );
  expect(created).toEqual([]);
});

it('a refusal reads nothing, says how to allow it, and still offers Add person', async () => {
  state.grantOnAsk = false;
  await show(<ContactImportScreen />);
  await screen.findByTestId('contacts-denied');
  expect(state.reads).toBe(0);
  await fireEvent.press(screen.getByTestId('contacts-add-manually'));
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/person-edit', params: {} });
});

it('shows the list in Arabic', async () => {
  await show(<ContactImportScreen />, 'ar');
  await screen.findByTestId('contact-c1');
  expect(screen.getByText('استيراد المحدد')).toBeTruthy();
  expect(screen.getByLabelText('Huda · بلا رقم هاتف')).toBeTruthy();
});

it('a read error offers Try again', async () => {
  state.status = 'granted';
  state.fail = true;
  await show(<ContactImportScreen />);
  await screen.findByTestId('contacts-error');
  state.fail = false;
  await fireEvent.press(screen.getByTestId('contacts-retry'));
  await screen.findByTestId('contact-c1');
});
