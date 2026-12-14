// What the preset browser shows, shared with the top bar's previous/next
// buttons (which step through the same filtered list).

import { emptyQuery, search, type Entry, type Library, type Query } from '../../state/library';

export type TagMode = 'all' | 'any';

const AUTOPLAY_KEY = 'birdsynth.autoplay';
const FAVORITES_KEY = 'hummingbird.favorite-presets';
function readFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
const readAutoplay = () => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AUTOPLAY_KEY) === '1';
  } catch {
    return false;
  }
};

class Browse {
  open = $state(false);
  /** Play each preset's preview phrase as it loads (a setting of this browser). */
  autoplay = $state(readAutoplay());
  query = $state<Query>(emptyQuery());
  /** Tags ticked to include (matched per `mode`) or excluded. */
  include = $state<string[]>([]);
  exclude = $state<string[]>([]);
  mode = $state<TagMode>('all');
  collection = $state<'all' | 'favorite' | 'recent'>('all');
  favorites = $state(readFavorites());

  /** The query with the tag chips folded in. */
  get effective(): Query {
    const tags: Query['tags'] = {};
    for (const t of this.include) tags[t] = this.mode;
    for (const t of this.exclude) tags[t] = 'not';
    return { ...this.query, tags };
  }

  results(lib: Library | null): Entry[] {
    if (!lib) return [];
    if (this.collection === 'recent') return search(lib.entries, { ...this.effective, sort: 'modified' }).filter((entry) => entry.modified > 0);
    const entries = this.collection === 'favorite' ? lib.entries.filter((entry) => this.favorites.includes(entry.id)) : lib.entries;
    return search(entries, this.effective);
  }

  toggleFavorite(id: string): void {
    this.favorites = this.favorites.includes(id) ? this.favorites.filter((key) => key !== id) : [...this.favorites, id];
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(this.favorites)); } catch { /* private mode */ }
  }

  /** A chip click: off → include → exclude → off. */
  cycle(tag: string): void {
    if (this.include.includes(tag)) {
      this.include = this.include.filter((t) => t !== tag);
      this.exclude = [...this.exclude, tag];
    } else if (this.exclude.includes(tag)) {
      this.exclude = this.exclude.filter((t) => t !== tag);
    } else {
      this.include = [...this.include, tag];
    }
  }

  setAutoplay(on: boolean): void {
    this.autoplay = on;
    try {
      if (on) localStorage.setItem(AUTOPLAY_KEY, '1');
      else localStorage.removeItem(AUTOPLAY_KEY);
    } catch {
      // private mode: for this session only
    }
  }

  clear(): void {
    this.query = emptyQuery();
    this.include = [];
    this.exclude = [];
    this.collection = 'all';
  }
}

export const browse = new Browse();
