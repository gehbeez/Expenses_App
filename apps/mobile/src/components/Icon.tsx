import { DIRECTIONAL_ICONS, type IconName } from '@expense-planner/ui';
import {
  Languages,
  SunMoon,
  Percent,
  ShieldCheck,
  HardDrive,
  Archive,
  MonitorDown,
  FileSpreadsheet,
  Camera,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  Target,
  Tag,
  CalendarRange,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Banknote,
  Briefcase,
  Bus,
  Bell,
  Calendar,
  ChartColumn,
  ChartLine,
  ChartPie,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Coffee,
  Coins,
  CreditCard,
  Download,
  Ellipsis,
  FileText,
  Folder,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Inbox,
  Info,
  Landmark,
  List,
  Lock,
  type LucideIcon,
  PawPrint,
  Pencil,
  Plane,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Store,
  Gem,
  Car,
  LandPlot,
  Package,
  Ticket,
  Trash2,
  TriangleAlert,
  Undo2,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
  Zap,
  Star,
} from 'lucide-react-native';
import { I18nManager } from 'react-native';

/** The Lucide drawing for each icon name (packages/ui/src/icons.ts). */
const ICONS: Record<IconName, LucideIcon> = {
  home: House,
  transactions: List,
  add: Plus,
  budgets: ChartPie,
  wallets: Wallet,
  more: Ellipsis,
  reports: ChartColumn,
  settings: Settings,
  search: Search,
  filter: SlidersHorizontal,
  close: X,
  back: ChevronLeft,
  forward: ChevronRight,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  check: Check,
  calendar: Calendar,
  bell: Bell,
  edit: Pencil,
  trash: Trash2,
  income: ArrowUp,
  expense: ArrowDown,
  transfer: ArrowLeftRight,
  refund: Undo2,
  recurring: Repeat,
  template: FileText,
  sync: RefreshCw,
  lock: Lock,
  download: Download,
  alert: TriangleAlert,
  info: Info,
  empty: Inbox,
  language: Languages,
  theme: SunMoon,
  percent: Percent,
  shield: ShieldCheck,
  storage: HardDrive,
  backup: Archive,
  install: MonitorDown,
  spreadsheet: FileSpreadsheet,
  camera: Camera,
  image: ImageIcon,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  target: Target,
  tag: Tag,
  event: CalendarRange,
  star: Star,
  cash: Banknote,
  bank: Landmark,
  card: CreditCard,
  wallet: Wallet,
  basket: ShoppingCart,
  restaurant: UtensilsCrossed,
  coffee: Coffee,
  bus: Bus,
  fuel: Fuel,
  house: House,
  bolt: Zap,
  phone: Smartphone,
  heart: HeartPulse,
  school: GraduationCap,
  bag: ShoppingBag,
  ticket: Ticket,
  plane: Plane,
  people: Users,
  gift: Gift,
  receipt: Receipt,
  dots: Ellipsis,
  briefcase: Briefcase,
  store: Store,
  gem: Gem,
  car: Car,
  landPlot: LandPlot,
  package: Package,
  chart: ChartLine,
  money: Coins,
  paw: PawPrint,
  film: Clapperboard,
  folder: Folder,
};

/**
 * One icon from the shared set (ADR-040), drawn with react-native-svg. Decorative by default
 * (hidden from TalkBack, as a text label sits beside it); pass `label` for an icon that stands
 * alone. Icons that point along the reading direction mirror in Arabic.
 */
export function Icon({
  name,
  size = 20,
  color,
  label,
  filled = false,
}: {
  name: IconName;
  size?: number;
  color: string;
  label?: string | undefined;
  /** Fills the drawing with its colour, as a set star (EP-065). */
  filled?: boolean;
}) {
  const Drawing = ICONS[name];
  const mirror = I18nManager.isRTL && DIRECTIONAL_ICONS.has(name);
  const a11y =
    label === undefined
      ? {
          accessible: false,
          accessibilityElementsHidden: true,
          importantForAccessibility: 'no-hide-descendants' as const,
        }
      : { accessible: true, accessibilityLabel: label, accessibilityRole: 'image' as const };
  return (
    <Drawing
      size={size}
      color={color}
      fill={filled ? color : 'none'}
      strokeWidth={1.8}
      {...a11y}
      {...(mirror ? { style: { transform: [{ scaleX: -1 }] } } : {})}
    />
  );
}
