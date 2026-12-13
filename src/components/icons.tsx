// Ícones monocromáticos (traço fino, cor do texto) e todos do mesmo tamanho.
import { createElement } from "react";
import {
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Building,
  Bus,
  Camera,
  Car,
  Dumbbell,
  Flag,
  FolderOpen,
  Gift,
  GraduationCap,
  Hammer,
  Heart,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  Lightbulb,
  PawPrint,
  Phone,
  Plane,
  Receipt,
  RefreshCw,
  Settings,
  Shield,
  ShoppingCart,
  Smartphone,
  Sprout,
  Star,
  Tag,
  Users,
  Utensils,
  Wallet,
  Wrench,
  Archive,
  Brain,
  Cake,
  CircleUser,
  ClipboardList,
  Film,
  Globe,
  IdCard,
  KeyRound,
  Mail,
  Music,
  PartyPopper,
  Sparkles,
  Timer,
  Trophy,
  Zap,
  CalendarDays,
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
  ArrowLeftToLine,
  ArrowRightToLine,
  Eye,
  List,
  Code,
  Italic,
  Link2,
  ListOrdered,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Smile,
  ListTodo,
  Quote,
  Strikethrough,
  Table,
  SeparatorHorizontal,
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

// Ícones que podem ser escolhidos para uma pasta (chave guardada no banco -> ícone).
export const FOLDER_ICONS: Record<
  string,
  { label: string; Icon: ReturnType<typeof w> }
> = {
  casa: { label: "Casa", Icon: w(House) },
  recorrente: { label: "Recorrente", Icon: w(RefreshCw) },
  trabalho: { label: "Trabalho", Icon: w(Briefcase) },
  config: { label: "Configurações", Icon: w(Settings) },
  documentos: { label: "Documentos", Icon: w(FolderOpen) },
  telefone: { label: "Telefone", Icon: w(Phone) },
  dinheiro: { label: "Dinheiro", Icon: w(Banknote) },
  carro: { label: "Carro", Icon: w(Car) },
  apartamento: { label: "Apartamento", Icon: w(Building) },
  compras: { label: "Compras", Icon: w(ShoppingCart) },
  contas: { label: "Contas", Icon: w(Receipt) },
  banco: { label: "Banco", Icon: w(Landmark) },
  carteira: { label: "Carteira", Icon: w(Wallet) },
  saude: { label: "Saúde", Icon: w(HeartPulse) },
  familia: { label: "Família", Icon: w(Users) },
  coracao: { label: "Favorito", Icon: w(Heart) },
  estudo: { label: "Estudo", Icon: w(GraduationCap) },
  livro: { label: "Leitura", Icon: w(BookOpen) },
  viagem: { label: "Viagem", Icon: w(Plane) },
  onibus: { label: "Transporte", Icon: w(Bus) },
  ferramentas: { label: "Ferramentas", Icon: w(Wrench) },
  obra: { label: "Obras", Icon: w(Hammer) },
  academia: { label: "Exercício", Icon: w(Dumbbell) },
  comida: { label: "Comida", Icon: w(Utensils) },
  ideia: { label: "Ideias", Icon: w(Lightbulb) },
  presente: { label: "Presentes", Icon: w(Gift) },
  pet: { label: "Pets", Icon: w(PawPrint) },
  celular: { label: "Celular", Icon: w(Smartphone) },
  computador: { label: "Computador", Icon: w(Laptop) },
  seguro: { label: "Seguros", Icon: w(Shield) },
  plantas: { label: "Plantas", Icon: w(Sprout) },
  filhos: { label: "Crianças", Icon: w(Baby) },
  foto: { label: "Fotos", Icon: w(Camera) },
  estrela: { label: "Importante", Icon: w(Star) },
  etiqueta: { label: "Etiqueta", Icon: w(Tag) },
  bandeira: { label: "Bandeira", Icon: w(Flag) },
  agenda: { label: "Agenda", Icon: w(CalendarDays) },
  datas: { label: "Datas especiais", Icon: w(PartyPopper) },
  aniversario: { label: "Aniversários", Icon: w(Cake) },
  pessoal: { label: "Pessoal", Icon: w(CircleUser) },
  memoria: { label: "Memória", Icon: w(Brain) },
  facilidades: { label: "Facilidades", Icon: w(Sparkles) },
  profissional: { label: "Profissional", Icon: w(IdCard) },
  temporario: { label: "Temporário", Icon: w(Hourglass) },
  tempo: { label: "Prazos", Icon: w(Timer) },
  checklist: { label: "Checklist", Icon: w(ClipboardList) },
  senhas: { label: "Senhas", Icon: w(KeyRound) },
  email: { label: "E-mail", Icon: w(Mail) },
  internet: { label: "Internet", Icon: w(Globe) },
  musica: { label: "Música", Icon: w(Music) },
  filmes: { label: "Filmes", Icon: w(Film) },
  metas: { label: "Metas", Icon: w(Trophy) },
  energia: { label: "Energia", Icon: w(Zap) },
};
export const IcoSettings = w(Settings);
export const IcoEvent = w(CalendarDays);
export const IcoBullet = w(List);
export const IcoIndent = w(ArrowRightToLine);
export const IcoOutdent = w(ArrowLeftToLine);
export const IcoRule = w(SeparatorHorizontal);
export const IcoPreview = w(Eye);
export const IcoItalic = w(Italic);
export const IcoStrike = w(Strikethrough);
export const IcoCode = w(Code);
export const IcoQuote = w(Quote);
export const IcoOrdered = w(ListOrdered);
export const IcoTable = w(Table);
export const IcoLinkMd = w(Link2);
export const IcoAlignL = w(AlignLeft);
export const IcoAlignC = w(AlignCenter);
export const IcoAlignR = w(AlignRight);
export const IcoSmile = w(Smile);
