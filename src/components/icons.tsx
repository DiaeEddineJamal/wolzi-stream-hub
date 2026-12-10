/* The app's one icon set: Phosphor (https://phosphoricons.com, MIT), drawn on a 256 grid with an
   even, slightly finer stroke than the usual defaults. Every icon in the app comes from here, so
   the set, weight and sizing stay consistent. The exported names are the app's own vocabulary;
   each maps to the Phosphor glyph that reads best for it.

   Props: `size` (default 24) and `className` as usual. `weight` picks a Phosphor weight directly.
   For convenience, `fill` (any colour but "none") gives the solid weight, used for Play, Pause
   and rating stars, and a `strokeWidth` of 2.25 or more gives the bold weight. */
import { forwardRef } from 'react';
import type { Icon as PhosphorIcon, IconProps as PhosphorProps, IconWeight } from '@phosphor-icons/react';
// One module per glyph: the package barrel holds ~3,000 icons and is slow to pre-bundle in dev.
import { ArrowClockwise } from '@phosphor-icons/react/dist/csr/ArrowClockwise';
import { ArrowCounterClockwise } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { ArrowsClockwise } from '@phosphor-icons/react/dist/csr/ArrowsClockwise';
import { ArrowLeft as PArrowLeft } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { ArrowRight as PArrowRight } from '@phosphor-icons/react/dist/csr/ArrowRight';
import { ArrowSquareOut } from '@phosphor-icons/react/dist/csr/ArrowSquareOut';
import { ArrowUpRight as PArrowUpRight } from '@phosphor-icons/react/dist/csr/ArrowUpRight';
import { BookmarkSimple } from '@phosphor-icons/react/dist/csr/BookmarkSimple';
import { Books } from '@phosphor-icons/react/dist/csr/Books';
import { Camera as PCamera } from '@phosphor-icons/react/dist/csr/Camera';
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretLeft } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import { CaretUp } from '@phosphor-icons/react/dist/csr/CaretUp';
import { ChatCenteredText } from '@phosphor-icons/react/dist/csr/ChatCenteredText';
import { Check as PCheck } from '@phosphor-icons/react/dist/csr/Check';
import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { Circle as PCircle } from '@phosphor-icons/react/dist/csr/Circle';
import { Clock as PClock } from '@phosphor-icons/react/dist/csr/Clock';
import { ClockCounterClockwise } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { Compass as PCompass } from '@phosphor-icons/react/dist/csr/Compass';
import { Copy as PCopy } from '@phosphor-icons/react/dist/csr/Copy';
import { CornersIn } from '@phosphor-icons/react/dist/csr/CornersIn';
import { CornersOut } from '@phosphor-icons/react/dist/csr/CornersOut';
import { Dot as PDot } from '@phosphor-icons/react/dist/csr/Dot';
import { DotsSixVertical } from '@phosphor-icons/react/dist/csr/DotsSixVertical';
import { DotsThree } from '@phosphor-icons/react/dist/csr/DotsThree';
import { DotsThreeVertical } from '@phosphor-icons/react/dist/csr/DotsThreeVertical';
import { DownloadSimple } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { EnvelopeSimpleOpen } from '@phosphor-icons/react/dist/csr/EnvelopeSimpleOpen';
import { Export } from '@phosphor-icons/react/dist/csr/Export';
import { FilmSlate } from '@phosphor-icons/react/dist/csr/FilmSlate';
import { FilmStrip } from '@phosphor-icons/react/dist/csr/FilmStrip';
import { GearSix } from '@phosphor-icons/react/dist/csr/GearSix';
import { Globe as PGlobe } from '@phosphor-icons/react/dist/csr/Globe';
import { HardDrives } from '@phosphor-icons/react/dist/csr/HardDrives';
import { House as PHouse } from '@phosphor-icons/react/dist/csr/House';
import { Info as PInfo } from '@phosphor-icons/react/dist/csr/Info';
import { List } from '@phosphor-icons/react/dist/csr/List';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { MagnifyingGlassPlus } from '@phosphor-icons/react/dist/csr/MagnifyingGlassPlus';
import { MaskHappy } from '@phosphor-icons/react/dist/csr/MaskHappy';
import { Minus as PMinus } from '@phosphor-icons/react/dist/csr/Minus';
import { Monitor } from '@phosphor-icons/react/dist/csr/Monitor';
import { Pause as PPause } from '@phosphor-icons/react/dist/csr/Pause';
import { PencilSimple } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { PictureInPicture } from '@phosphor-icons/react/dist/csr/PictureInPicture';
import { Play as PPlay } from '@phosphor-icons/react/dist/csr/Play';
import { Question } from '@phosphor-icons/react/dist/csr/Question';
import { Plus as PPlus } from '@phosphor-icons/react/dist/csr/Plus';
import { PlusSquare as PPlusSquare } from '@phosphor-icons/react/dist/csr/PlusSquare';
import { PuzzlePiece } from '@phosphor-icons/react/dist/csr/PuzzlePiece';
import { ShieldCheck as PShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { SidebarSimple } from '@phosphor-icons/react/dist/csr/SidebarSimple';
import { SignOut } from '@phosphor-icons/react/dist/csr/SignOut';
import { SkipForward as PSkipForward } from '@phosphor-icons/react/dist/csr/SkipForward';
import { SlidersHorizontal as PSlidersHorizontal } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { SortDescending } from '@phosphor-icons/react/dist/csr/SortDescending';
import { SpeakerHigh } from '@phosphor-icons/react/dist/csr/SpeakerHigh';
import { SpeakerSlash } from '@phosphor-icons/react/dist/csr/SpeakerSlash';
import { Square as PSquare } from '@phosphor-icons/react/dist/csr/Square';
import { Stack } from '@phosphor-icons/react/dist/csr/Stack';
import { Star as PStar } from '@phosphor-icons/react/dist/csr/Star';
import { Subtitles as PSubtitles } from '@phosphor-icons/react/dist/csr/Subtitles';
import { Television } from '@phosphor-icons/react/dist/csr/Television';
import { Trash } from '@phosphor-icons/react/dist/csr/Trash';
import { UploadSimple } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { User as PUser } from '@phosphor-icons/react/dist/csr/User';
import { X as PX } from '@phosphor-icons/react/dist/csr/X';

export type IconProps = Omit<PhosphorProps, 'weight'> & {
  weight?: IconWeight;
  fill?: string;
  strokeWidth?: number | string;
};

function icon(Base: PhosphorIcon, name: string) {
  const Component = forwardRef<SVGSVGElement, IconProps>(({ size = 24, weight, fill, strokeWidth, className, ...rest }, ref) => {
    // A Tailwind fill-current class asked lucide's outline for a solid shape; give the solid weight.
    const solid = (fill && fill !== 'none') || /(^|\s)fill-current(\s|$)/.test(className ?? '');
    const resolved: IconWeight = weight ?? (solid ? 'fill' : Number(strokeWidth) >= 2.25 ? 'bold' : 'regular');
    // Decorative by default, like the text beside it; a labelled icon stays announced.
    const hidden = rest['aria-label'] || rest['aria-labelledby'] ? undefined : true;
    return <Base ref={ref} size={size} weight={resolved} aria-hidden={hidden} className={className ? `icon icon-${name} ${className}` : `icon icon-${name}`} {...rest} />;
  });
  Component.displayName = name;
  return Component;
}

export type AppIcon = ReturnType<typeof icon>;

export const ArrowDownWideNarrow = icon(SortDescending, 'sort');
export const ArrowLeft = icon(PArrowLeft, 'arrow-left');
export const ArrowRight = icon(PArrowRight, 'arrow-right');
export const ArrowUpRight = icon(PArrowUpRight, 'arrow-up-right');
export const Bookmark = icon(BookmarkSimple, 'bookmark');
export const Camera = icon(PCamera, 'camera');
export const Check = icon(PCheck, 'check');
export const CheckCircle2 = icon(CheckCircle, 'check-circle');
export const ChevronDown = icon(CaretDown, 'chevron-down');
export const ChevronLeft = icon(CaretLeft, 'chevron-left');
export const ChevronRight = icon(CaretRight, 'chevron-right');
export const ChevronUp = icon(CaretUp, 'chevron-up');
export const Circle = icon(PCircle, 'circle');
export const CircleHelp = icon(Question, 'help');
export const Clapperboard = icon(FilmSlate, 'movies');
export const Clock = icon(PClock, 'clock');
export const Compass = icon(PCompass, 'compass');
export const Copy = icon(PCopy, 'copy');
export const Dot = icon(PDot, 'dot');
export const Download = icon(DownloadSimple, 'download');
export const Drama = icon(MaskHappy, 'anime');
export const EllipsisVertical = icon(DotsThreeVertical, 'more-vertical');
export const ExternalLink = icon(ArrowSquareOut, 'external-link');
export const Film = icon(FilmStrip, 'film');
export const Globe = icon(PGlobe, 'globe');
export const GripVertical = icon(DotsSixVertical, 'grip');
export const History = icon(ClockCounterClockwise, 'history');
export const House = icon(PHouse, 'home');
export const Info = icon(PInfo, 'info');
export const Layers = icon(Stack, 'layers');
export const Library = icon(Books, 'library');
export const LogOut = icon(SignOut, 'log-out');
export const MailCheck = icon(EnvelopeSimpleOpen, 'mail');
export const Maximize = icon(CornersOut, 'maximize');
export const Menu = icon(List, 'menu');
export const MessageSquare = icon(ChatCenteredText, 'message');
export const Minimize = icon(CornersIn, 'minimize');
export const Minus = icon(PMinus, 'minus');
export const MonitorDown = icon(Monitor, 'install');
export const MoreHorizontal = icon(DotsThree, 'more');
export const PanelLeft = icon(SidebarSimple, 'panel');
export const Pause = icon(PPause, 'pause');
export const Pencil = icon(PencilSimple, 'edit');
export const PictureInPicture2 = icon(PictureInPicture, 'pip');
export const Play = icon(PPlay, 'play');
export const Plus = icon(PPlus, 'plus');
export const PlusSquare = icon(PPlusSquare, 'plus-square');
export const Puzzle = icon(PuzzlePiece, 'addons');
export const RefreshCw = icon(ArrowsClockwise, 'refresh');
export const RotateCcw = icon(ArrowCounterClockwise, 'rotate-ccw');
export const RotateCw = icon(ArrowClockwise, 'rotate-cw');
export const Search = icon(MagnifyingGlass, 'search');
export const Server = icon(HardDrives, 'server');
export const Settings2 = icon(GearSix, 'settings');
export const Share = icon(Export, 'share');
export const ShieldCheck = icon(PShieldCheck, 'shield');
export const SkipForward = icon(PSkipForward, 'skip-forward');
export const SlidersHorizontal = icon(PSlidersHorizontal, 'sliders');
export const Square = icon(PSquare, 'square');
export const Star = icon(PStar, 'star');
export const Subtitles = icon(PSubtitles, 'subtitles');
export const Trash2 = icon(Trash, 'trash');
export const Tv = icon(Television, 'series');
export const Upload = icon(UploadSimple, 'upload');
export const User = icon(PUser, 'user');
export const Volume2 = icon(SpeakerHigh, 'volume');
export const VolumeX = icon(SpeakerSlash, 'muted');
export const X = icon(PX, 'close');
export const ZoomIn = icon(MagnifyingGlassPlus, 'zoom-in');
