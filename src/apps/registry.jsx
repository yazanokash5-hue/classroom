import { lazy } from 'react';

/**
 * NOVA application registry. Every entry points at a real, functional app.
 * `multi` means the app opens a fresh window per launch instead of focusing
 * an existing one. `desktop` marks apps shown as desktop icons.
 */
export const APP_LIST = [
  { id: 'browser', name: 'NOVA Browser', glyph: '🌐', color: '#2563eb', cat: 'Internet', desc: 'Real web browser with tabs, bookmarks, history, downloads and embedded pages', w: 1200, h: 760, minW: 420, minH: 360, multi: true, pin: true, desktop: true, component: lazy(() => import('./Browser.jsx')) },
  { id: 'ai', name: 'AI Assistant', glyph: '✦', color: '#7c3aed', cat: 'AI', desc: 'Real AI conversations (needs an API key)', w: 980, h: 700, minW: 380, minH: 360, pin: true, desktop: true, component: lazy(() => import('./AI.jsx')) },
  { id: 'files', name: 'Files', glyph: '📁', color: '#f59e0b', cat: 'System', desc: 'Real file manager for your NOVA storage', w: 1040, h: 660, minW: 380, minH: 340, pin: true, desktop: true, component: lazy(() => import('./Files.jsx')) },
  { id: 'notes', name: 'Notes', glyph: '📝', color: '#eab308', cat: 'Productivity', desc: 'Rich notes with search and folders', w: 900, h: 620, minW: 340, minH: 300, pin: true, desktop: true, component: lazy(() => import('./Notes.jsx')) },
  { id: 'calculator', name: 'Calculator', glyph: '🧮', color: '#475569', cat: 'Utilities', desc: 'Basic and scientific calculator', w: 420, h: 640, minW: 320, minH: 480, pin: true, component: lazy(() => import('./CalculatorApp.jsx')) },
  { id: 'calendar', name: 'Calendar', glyph: '📅', color: '#ef4444', cat: 'Productivity', desc: 'Month view, events and reminders', w: 960, h: 660, minW: 360, minH: 340, component: lazy(() => import('./Calendar.jsx')) },
  { id: 'clock', name: 'Clock', glyph: '⏰', color: '#0ea5e9', cat: 'Utilities', desc: 'World clock, alarms, stopwatch and timer', w: 720, h: 560, minW: 340, minH: 340, pin: true, component: lazy(() => import('./Clock.jsx')) },
  { id: 'photos', name: 'Photos', glyph: '🖼️', color: '#f97316', cat: 'Media', desc: 'Gallery and image viewer with editing', w: 1020, h: 680, minW: 360, minH: 340, pin: true, component: lazy(() => import('./Photos.jsx')) },
  { id: 'videos', name: 'Videos', glyph: '🎬', color: '#dc2626', cat: 'Media', desc: 'Video player for your files', w: 1000, h: 660, minW: 360, minH: 320, component: lazy(() => import('./Videos.jsx')) },
  { id: 'music', name: 'Music', glyph: '🎵', color: '#db2777', cat: 'Media', desc: 'Music player with playlist and volume', w: 860, h: 600, minW: 340, minH: 320, pin: true, component: lazy(() => import('./Music.jsx')) },
  { id: 'camera', name: 'Camera', glyph: '📷', color: '#334155', cat: 'Media', desc: 'Webcam capture and photo saving', w: 760, h: 620, minW: 340, minH: 320, component: lazy(() => import('./Camera.jsx')) },
  { id: 'draw', name: 'Drawing', glyph: '🖌️', color: '#8b5cf6', cat: 'Creativity', desc: 'Drawing canvas with brushes, shapes and export', w: 960, h: 660, minW: 360, minH: 340, component: lazy(() => import('./Draw.jsx')) },
  { id: 'design', name: 'Design Studio', glyph: '🎨', color: '#14b8a6', cat: 'Creativity', desc: 'Poster and graphic layout editor', w: 1040, h: 680, minW: 380, minH: 340, component: lazy(() => import('./Design.jsx')) },
  { id: 'docs', name: 'Documents', glyph: '📄', color: '#3b82f6', cat: 'Productivity', desc: 'Rich document editor saved to your files', w: 960, h: 680, minW: 380, minH: 340, desktop: true, component: lazy(() => import('./Docs.jsx')) },
  { id: 'sheets', name: 'Spreadsheets', glyph: '📊', color: '#16a34a', cat: 'Productivity', desc: 'Spreadsheet editor with live formulas', w: 1040, h: 680, minW: 420, minH: 340, component: lazy(() => import('./Sheets.jsx')) },
  { id: 'slides', name: 'Presentations', glyph: '📽️', color: '#ea580c', cat: 'Productivity', desc: 'Presentation editor with slideshow mode', w: 1000, h: 680, minW: 380, minH: 340, component: lazy(() => import('./Slides.jsx')) },
  { id: 'school', name: 'School', glyph: '🎓', color: '#0d9488', cat: 'Education', desc: 'Subjects, timetable, homework and study planner', w: 1080, h: 720, minW: 380, minH: 340, pin: true, desktop: true, component: lazy(() => import('./School.jsx')) },
  { id: 'books', name: 'Books', glyph: '📚', color: '#92400e', cat: 'Education', desc: 'E-book reader for EPUB, TXT and Markdown', w: 880, h: 680, minW: 340, minH: 340, component: lazy(() => import('./Books.jsx')) },
  { id: 'mail', name: 'Mail', glyph: '✉️', color: '#0284c7', cat: 'Communication', desc: 'Send real email through your SMTP account', w: 1000, h: 660, minW: 380, minH: 340, component: lazy(() => import('./Mail.jsx')) },
  { id: 'messaging', name: 'Messages', glyph: '💬', color: '#22c55e', cat: 'Communication', desc: 'Real-time messaging between NOVA profiles', w: 940, h: 640, minW: 360, minH: 340, component: lazy(() => import('./Messaging.jsx')) },
  { id: 'contacts', name: 'Contacts', glyph: '👥', color: '#0891b2', cat: 'Communication', desc: 'Address book (also feeds Mail)', w: 860, h: 600, minW: 340, minH: 320, component: lazy(() => import('./Contacts.jsx')) },
  { id: 'maps', name: 'Maps', glyph: '🗺️', color: '#059669', cat: 'Internet', desc: 'OpenStreetMap viewer and search', w: 960, h: 660, minW: 380, minH: 340, component: lazy(() => import('./Maps.jsx')) },
  { id: 'weather', name: 'Weather', glyph: '🌤️', color: '#38bdf8', cat: 'Utilities', desc: 'Live forecasts from Open-Meteo', w: 820, h: 620, minW: 340, minH: 340, component: lazy(() => import('./Weather.jsx')) },
  { id: 'store', name: 'App Store', glyph: '🛍️', color: '#6366f1', cat: 'System', desc: 'Install web apps and tools into NOVA', w: 1000, h: 680, minW: 380, minH: 340, component: lazy(() => import('./Store.jsx')) },
  { id: 'downloads', name: 'Downloads', glyph: '⬇️', color: '#0d9488', cat: 'Internet', desc: 'Server-side download manager', w: 860, h: 560, minW: 340, minH: 320, component: lazy(() => import('./Downloads.jsx')) },
  { id: 'cloud', name: 'Cloud', glyph: '☁️', color: '#60a5fa', cat: 'System', desc: 'Profile cloud sync status, backup and restore', w: 820, h: 600, minW: 360, minH: 340, component: lazy(() => import('./Cloud.jsx')) },
  { id: 'code', name: 'Code Studio', glyph: '🧩', color: '#1e293b', cat: 'Development', desc: 'Code editor with project files and preview', w: 1120, h: 720, minW: 420, minH: 340, desktop: true, component: lazy(() => import('./Code.jsx')) },
  { id: 'terminal', name: 'Terminal', glyph: '>_', color: '#111827', cat: 'Development', desc: 'Shell over your real NOVA file system', w: 860, h: 520, minW: 360, minH: 260, component: lazy(() => import('./Terminal.jsx')) },
  { id: 'games', name: 'Games', glyph: '🎮', color: '#9333ea', cat: 'Entertainment', desc: 'Real playable games and gaming launcher', w: 1040, h: 700, minW: 380, minH: 340, pin: true, component: lazy(() => import('./Games.jsx')) },
  { id: 'media', name: 'Media Tools', glyph: '🎞️', color: '#a855f7', cat: 'Creativity', desc: 'PDF viewer and document tools', w: 960, h: 680, minW: 360, minH: 340, component: lazy(() => import('./Media.jsx')) },
  { id: 'security', name: 'Security Center', glyph: '🛡️', color: '#b91c1c', cat: 'System', desc: 'Sessions, access code, audit log', w: 900, h: 620, minW: 360, minH: 340, component: lazy(() => import('./Security.jsx')) },
  { id: 'system', name: 'System Monitor', glyph: '📈', color: '#0f766e', cat: 'System', desc: 'Storage, memory and server status', w: 820, h: 600, minW: 360, minH: 340, component: lazy(() => import('./SystemMonitor.jsx')) },
  { id: 'settings', name: 'Settings', glyph: '⚙️', color: '#6b7280', cat: 'System', desc: 'Appearance, profiles, security, storage, update', w: 980, h: 680, minW: 380, minH: 340, pin: true, desktop: true, component: lazy(() => import('./Settings.jsx')) },
];

export const APP_MAP = Object.fromEntries(APP_LIST.map((a) => [a.id, a]));
export function getApp(id) { return APP_MAP[id]; }
export const CATEGORIES = [...new Set(APP_LIST.map((a) => a.cat))];
export const DEFAULT_PINNED = APP_LIST.filter((a) => a.pin).map((a) => a.id);
export const DEFAULT_DESKTOP = APP_LIST.filter((a) => a.desktop).map((a) => a.id);
