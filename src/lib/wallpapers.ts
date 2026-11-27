export type ChatWallpaperSection =
  | 'Nature'
  | 'Spider Man'
  | 'Pixel'
  | 'Cartoon'
  | 'Car'
  | 'Patterns';

export type ChatWallpaperId =
  | 'doodle-dots'
  | 'constellation'
  | 'diagonal-weave'
  | 'geometric-hex'
  | 'emerald-glow'
  | 'solid-obsidian'
  | 'nature-valley'
  | 'nature-earth'
  | 'nature-moon-peaks'
  | 'spider-comic'
  | 'spider-silhouette'
  | 'spider-chibi'
  | 'pixel-cyberpunk'
  | 'pixel-sky-tree'
  | 'pixel-campfire'
  | 'cartoon-reflection'
  | 'cartoon-cats'
  | 'cartoon-moon-bench'
  | 'car-sunset-muscle'
  | 'car-neon-classic'
  | 'car-misty-coupe'
  | 'custom';

export interface SavedChatMode {
  id: string;
  name: string;
  wallpaper: ChatWallpaperId;
  wallpaperUrl: string | null;
  opacity: number;
  bubbleColor: string;
}

export interface ChatWallpaperOption {
  id: Exclude<ChatWallpaperId, 'custom'>;
  name: string;
  description: string;
  section: ChatWallpaperSection;
  kind: 'pattern' | 'image';
  className?: string;
  imageUrl?: string;
  defaultBubbleColor: string;
}

export const WALLPAPER_SECTIONS: ChatWallpaperSection[] = [
  'Nature',
  'Spider Man',
  'Pixel',
  'Cartoon',
  'Car',
  'Patterns',
];

export const CHAT_BUBBLE_COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: 'Conogram Green', hex: '#005C4B' },
  { name: 'Vibrant Emerald', hex: '#00A884' },
  { name: 'Midnight Teal', hex: '#0F766E' },
  { name: 'Ocean Cobalt', hex: '#1D4ED8' },
  { name: 'Deep Indigo', hex: '#4338CA' },
  { name: 'Royal Plum', hex: '#6D28D9' },
  { name: 'Crimson Red', hex: '#9F1239' },
  { name: 'Sunset Amber', hex: '#B45309' },
  { name: 'Slate Steel', hex: '#334155' },
  { name: 'Charcoal Black', hex: '#1F2937' },
];

export const CHAT_WALLPAPERS: ChatWallpaperOption[] = [
  // Nature
  {
    id: 'nature-valley',
    name: 'Misty Blue Valley',
    description: 'Moonlit alpine river & pines',
    section: 'Nature',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_04b561f0.png',
    defaultBubbleColor: '#1D4ED8',
  },
  {
    id: 'nature-earth',
    name: 'Horizon Earth Rise',
    description: 'Deep starlit ocean coastline',
    section: 'Nature',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_ec5bea10.png',
    defaultBubbleColor: '#0F766E',
  },
  {
    id: 'nature-moon-peaks',
    name: 'Moonlit Peaks',
    description: 'Monochrome mist over mountains',
    section: 'Nature',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_0a3a1d10.png',
    defaultBubbleColor: '#334155',
  },

  // Spider Man
  {
    id: 'spider-comic',
    name: 'Comic Collage',
    description: 'Hooded monochrome comic wall',
    section: 'Spider Man',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_889ac3bd.png',
    defaultBubbleColor: '#1F2937',
  },
  {
    id: 'spider-silhouette',
    name: 'Crimson Silhouette',
    description: 'Glowing red suit emblem',
    section: 'Spider Man',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_9848049d.png',
    defaultBubbleColor: '#9F1239',
  },
  {
    id: 'spider-chibi',
    name: 'Upside-Down Chibi',
    description: 'Minimalist web drop',
    section: 'Spider Man',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_319a590b.png',
    defaultBubbleColor: '#9F1239',
  },

  // Pixel
  {
    id: 'pixel-cyberpunk',
    name: 'Cyberpunk Blossom',
    description: 'Neon pixel skyline & sakura',
    section: 'Pixel',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_1d2e3700.png',
    defaultBubbleColor: '#6D28D9',
  },
  {
    id: 'pixel-sky-tree',
    name: 'Sky Island Tree',
    description: 'Floating pixel sanctuary',
    section: 'Pixel',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_a69434ba.png',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'pixel-campfire',
    name: 'Starry Campfire',
    description: 'Cozy night forest tent',
    section: 'Pixel',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_a835b9f8.png',
    defaultBubbleColor: '#B45309',
  },

  // Cartoon
  {
    id: 'cartoon-reflection',
    name: 'Rain Reflection',
    description: 'Puddle reflection miniature',
    section: 'Cartoon',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_3116455a.png',
    defaultBubbleColor: '#0F766E',
  },
  {
    id: 'cartoon-cats',
    name: 'Starry Night Cats',
    description: 'Playful wide-eyed silhouettes',
    section: 'Cartoon',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_f3987005.png',
    defaultBubbleColor: '#4338CA',
  },
  {
    id: 'cartoon-moon-bench',
    name: 'Moonlit Bench',
    description: 'Cozy evening lantern overlook',
    section: 'Cartoon',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_d2d970a2.png',
    defaultBubbleColor: '#1D4ED8',
  },

  // Car
  {
    id: 'car-sunset-muscle',
    name: 'Sunset Muscle',
    description: 'Red moon & palm silhouettes',
    section: 'Car',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_5ff74ba9.png',
    defaultBubbleColor: '#9F1239',
  },
  {
    id: 'car-neon-classic',
    name: 'Neon Street Classic',
    description: 'Rain-slicked midnight boulevard',
    section: 'Car',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_9f317d19.png',
    defaultBubbleColor: '#4338CA',
  },
  {
    id: 'car-misty-coupe',
    name: 'Misty Forest Coupe',
    description: 'Warm headlights in pine fog',
    section: 'Car',
    kind: 'image',
    imageUrl: '/assets/aistudio/image_02ee7147.png',
    defaultBubbleColor: '#005C4B',
  },

  // Patterns
  {
    id: 'doodle-dots',
    name: 'Conogram Dots',
    description: 'Subtle dual-tone dot matrix',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-doodle-dots',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'constellation',
    name: 'Constellation',
    description: 'Fine architectural grid lines',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-constellation',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'diagonal-weave',
    name: 'Diagonal Weave',
    description: 'Soft angled hairline texture',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-diagonal-weave',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'geometric-hex',
    name: 'Honeycomb Mesh',
    description: 'Minimalist geometric tiling',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-geometric-hex',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'emerald-glow',
    name: 'Emerald Mist',
    description: 'Ambient deep teal sheen',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-emerald-glow',
    defaultBubbleColor: '#005C4B',
  },
  {
    id: 'solid-obsidian',
    name: 'Solid Dark',
    description: 'Clean distraction-free canvas',
    section: 'Patterns',
    kind: 'pattern',
    className: 'chat-wallpaper-solid-obsidian',
    defaultBubbleColor: '#005C4B',
  },
];

export const VALID_CHAT_WALLPAPER_IDS = new Set<string>([
  ...CHAT_WALLPAPERS.map((w) => w.id),
  'custom',
]);

export function getWallpaperOption(id?: string | null): ChatWallpaperOption | null {
  return CHAT_WALLPAPERS.find((w) => w.id === id) || null;
}

export function getChatWallpaperClass(id?: string | null): string {
  const match = CHAT_WALLPAPERS.find((w) => w.id === id && w.kind === 'pattern');
  return match ? match.className || 'chat-wallpaper-doodle-dots' : 'chat-wallpaper-solid-obsidian';
}

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

export function getContrastTextColor(hexColor?: string | null): string {
  if (!hexColor || !isValidHexColor(hexColor)) return '#E9EDEF';
  const r = parseInt(hexColor.slice(1, 3), 16);
  const g = parseInt(hexColor.slice(3, 5), 16);
  const b = parseInt(hexColor.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#111B21' : '#E9EDEF';
}
