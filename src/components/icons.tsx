// Ícones monocromáticos (traço fino, cor do texto) e todos do mesmo tamanho.
import { createElement } from "react";
import {
  Archive,
  BarChart3,
  Calendar,
  CalendarClock,
  Check,
  CheckCheck,
  CheckSquare,
  Circle,
  ClipboardPaste,
  Clock,
  FileText,
  Hourglass,
  Image,
  Link,
  ListTodo,
  LogOut,
  MapPin,
  Menu,
  Mic,
  Minus,
  Moon,
  PanelLeftClose,
  Paperclip,
  Pencil,
  Plus,
  Repeat,
  Save,
  Square,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";

export const ICON_SIZE = 18;
const w = (I: LucideIcon) => (p: { size?: number }) =>
  createElement(I, {
    size: p.size ?? ICON_SIZE,
    strokeWidth: 1.75,
    "aria-hidden": true,
  });

export const IcoArchive = w(Archive);
export const IcoReport = w(BarChart3);
export const IcoCalendar = w(Calendar);
export const IcoNext = w(CalendarClock);
export const IcoCheck = w(Check);
export const IcoDone = w(CheckCheck);
export const IcoTaskFolder = w(CheckSquare);
export const IcoNone = w(Circle);
export const IcoPaste = w(ClipboardPaste);
export const IcoClock = w(Clock);
export const IcoFile = w(FileText);
export const IcoWait = w(Hourglass);
export const IcoImage = w(Image);
export const IcoLink = w(Link);
export const IcoAll = w(ListTodo);
export const IcoLogout = w(LogOut);
export const IcoPin = w(MapPin);
export const IcoMenu = w(Menu);
export const IcoMic = w(Mic);
export const IcoMinus = w(Minus);
export const IcoCollapse = w(PanelLeftClose);
export const IcoClip = w(Paperclip);
export const IcoEdit = w(Pencil);
export const IcoPlus = w(Plus);
export const IcoRepeat = w(Repeat);
export const IcoSave = w(Save);
export const IcoStop = w(Square);
export const IcoNote = w(StickyNote);
export const IcoTrash = w(Trash2);
export const IcoUpload = w(Upload);
export const IcoX = w(X);
export const IcoSun = w(Sun);
export const IcoMoon = w(Moon);
