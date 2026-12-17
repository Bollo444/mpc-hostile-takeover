/** Shared cast + patrol data. Both the server simulation and the renderer read from here. */

export type Outfit = 'suit' | 'shirt' | 'hoodie' | 'sweater' | 'blouse' | 'overalls';
export type HairStyle = 'short' | 'bun' | 'long' | 'bald' | 'cap' | 'ponytail' | 'slick';

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  /** Public dossier: who they are around the office. */
  bio: string;
  /** Why the client wants them gone — the sin on their permanent record. */
  sin: string;
  outfit: Outfit;
  shirt: string;
  accent: string;
  pants: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  glasses: boolean;
  beard?: boolean;
  route: ReadonlyArray<readonly [number, number]>;
  pauseMin: number;
  pauseMax: number;
  speed: number;
}

export const NPC_DEFS: readonly NpcDef[] = [
  {
    id: 'chad',
    name: 'Chad Sterling',
    role: 'VP of Synergy',
    bio: 'Golden-boy VP who treats the office like a kingdom and the org chart like a trophy shelf.',
    sin: 'buried the safety audit that ended your career.',
    outfit: 'suit',
    shirt: '#3b82f6',
    accent: '#fbbf24',
    pants: '#1e3a5f',
    skin: '#f2c49b',
    hair: '#f6d365',
    hairStyle: 'slick',
    glasses: false,
    route: [[24, 2], [27, 2], [27, 3], [24, 3]],
    pauseMin: 4.5,
    pauseMax: 8.5,
    speed: 1.25,
  },
  {
    id: 'brenda',
    name: 'Brenda Volt',
    role: 'Chief Compliance Officer',
    bio: 'Runs compliance with an iron clipboard and knows where every policy is buried — because she wrote the loopholes.',
    sin: 'rubber-stamped the report that got you blacklisted.',
    outfit: 'blouse',
    shirt: '#8b5cf6',
    accent: '#fde68a',
    pants: '#3b2f63',
    skin: '#8d5524',
    hair: '#1f1630',
    hairStyle: 'bun',
    glasses: true,
    route: [[21, 10], [24, 10], [24, 13], [22, 13], [22, 12], [21, 12]],
    pauseMin: 4,
    pauseMax: 8,
    speed: 1.3,
  },
  {
    id: 'toby',
    name: 'Toby Flex',
    role: 'Crypto Evangelist',
    bio: 'Pitched “SynergyCoin” to the board and lost the company its holiday fund.',
    sin: 'traded your pension for a jpeg of a monkey.',
    outfit: 'hoodie',
    shirt: '#22c55e',
    accent: '#facc15',
    pants: '#334155',
    skin: '#f3c9a5',
    hair: '#d97706',
    hairStyle: 'cap',
    glasses: true,
    route: [[2, 3], [4, 3], [6, 3], [7, 5], [4, 5], [3, 5], [3, 7], [6, 7], [6, 8], [3, 8]],
    pauseMin: 2.5,
    pauseMax: 6,
    speed: 1.5,
  },
  {
    id: 'mona',
    name: 'Mona Clause',
    role: 'Legal Counsel',
    bio: 'Keeps the company out of court and your name on the wrong paperwork.',
    sin: 'filed the NDA that buried your whistleblower complaint.',
    outfit: 'suit',
    shirt: '#14b8a6',
    accent: '#f0fdfa',
    pants: '#0f3d3e',
    skin: '#c68642',
    hair: '#111827',
    hairStyle: 'long',
    glasses: true,
    route: [[4, 19], [4, 20], [8, 20], [8, 18], [4, 18]],
    pauseMin: 4,
    pauseMax: 7,
    speed: 1.25,
  },
  {
    id: 'rex',
    name: 'Rex Handler',
    role: 'Head of People Ops',
    bio: 'Smiles through exit interviews and remembers every name he has erased.',
    sin: 'made your firing look like a “culture fit” decision.',
    outfit: 'sweater',
    shirt: '#fb923c',
    accent: '#7c2d12',
    pants: '#4b3a2f',
    skin: '#e0ac69',
    hair: '#4a2c17',
    hairStyle: 'short',
    glasses: false,
    beard: true,
    route: [[5, 10], [5, 11], [7, 11], [7, 10]],
    pauseMin: 3,
    pauseMax: 6,
    speed: 1.25,
  },
  {
    id: 'priya',
    name: 'Priya Parsnip',
    role: 'Product Visionary',
    bio: 'Ships big ideas on other people’s backs and rebrands their work as her own.',
    sin: 'took credit for the project that made your career.',
    outfit: 'blouse',
    shirt: '#ec4899',
    accent: '#f9a8d4',
    pants: '#4c1d95',
    skin: '#a86b3c',
    hair: '#1f1630',
    hairStyle: 'ponytail',
    glasses: false,
    route: [
      [18, 17], [18, 16], [14, 16], [14, 15], [14, 14], [14, 13], [10, 13], [10, 11],
      [12, 11], [12, 10], [12, 9], [12, 8], [12, 9], [12, 10], [12, 11], [10, 11],
      [10, 13], [14, 13], [14, 14], [14, 15], [14, 16], [18, 16],
    ],
    pauseMin: 2,
    pauseMax: 4.5,
    speed: 1.6,
  },
  {
    id: 'linus',
    name: 'Linus Twerkle',
    role: 'IT Support',
    bio: 'Knows everyone’s passwords and has never once reset his own social life.',
    sin: 'quietly deleted the logs that would have cleared your name.',
    outfit: 'hoodie',
    shirt: '#0ea5e9',
    accent: '#e0f2fe',
    pants: '#1e293b',
    skin: '#f1c27d',
    hair: '#78350f',
    hairStyle: 'short',
    glasses: true,
    route: [[13, 3], [15, 3], [17, 3], [15, 3]],
    pauseMin: 4,
    pauseMax: 7.5,
    speed: 1.2,
  },
  {
    id: 'sasha',
    name: 'Sasha Sterling',
    role: 'Chief Revenue Officer',
    bio: 'Can sell ice to a freezer and blame the melting on your team.',
    sin: 'threw you under the bus to protect her quarterly bonus.',
    outfit: 'blouse',
    shirt: '#ef4444',
    accent: '#fecaca',
    pants: '#450a0a',
    skin: '#ffdbac',
    hair: '#e5e7eb',
    hairStyle: 'bun',
    glasses: false,
    route: [[27, 3], [28, 3], [28, 2], [27, 2], [27, 4], [24, 4], [24, 3]],
    pauseMin: 3.5,
    pauseMax: 7,
    speed: 1.35,
  },
  {
    id: 'gary',
    name: 'Gary Gantt',
    role: 'Senior Project Manager',
    bio: 'Has a Gantt chart for everything, including holding grudges.',
    sin: 'moved the deadline so your team took the fall.',
    outfit: 'shirt',
    shirt: '#eab308',
    accent: '#0f172a',
    pants: '#475569',
    skin: '#d9a066',
    hair: '#3f2a14',
    hairStyle: 'short',
    glasses: false,
    route: [[24, 12], [28, 12], [28, 14], [24, 14], [24, 13], [24, 12]],
    pauseMin: 4,
    pauseMax: 8,
    speed: 1.2,
  },
  {
    id: 'dot',
    name: 'Dot Matrix',
    role: 'Office Manager',
    bio: 'Controls the supplies, the schedules, and the petty drama.',
    sin: 'lost the keycard records that proved your innocence.',
    outfit: 'sweater',
    shirt: '#f472b6',
    accent: '#fbcfe8',
    pants: '#6b21a8',
    skin: '#f3d1b5',
    hair: '#9ca3af',
    hairStyle: 'bun',
    glasses: true,
    route: [[5, 3], [7, 3], [7, 5], [5, 5], [3, 5], [3, 3]],
    pauseMin: 4,
    pauseMax: 7,
    speed: 1.3,
  },
  {
    id: 'trent',
    name: 'Trent Pivot',
    role: 'Growth Hacker',
    bio: 'A/B tests everything, including loyalty and basic ethics.',
    sin: 'sold your user data to a shell company.',
    outfit: 'hoodie',
    shirt: '#facc15',
    accent: '#111827',
    pants: '#1f2937',
    skin: '#c68642',
    hair: '#111827',
    hairStyle: 'cap',
    glasses: false,
    route: [[18, 17], [19, 16], [19, 17], [19, 19], [19, 20], [17, 20], [17, 17]],
    pauseMin: 3,
    pauseMax: 6,
    speed: 1.5,
  },
  {
    id: 'hattie',
    name: 'Hattie Overtime',
    role: 'Facilities Lead',
    bio: 'Keeps the building humming and knows every secret crawlspace.',
    sin: 'sealed the quiet room where you used to hide.',
    outfit: 'overalls',
    shirt: '#a16207',
    accent: '#fef3c7',
    pants: '#3f6212',
    skin: '#8d5524',
    hair: '#d1d5db',
    hairStyle: 'cap',
    glasses: true,
    route: [[1, 20], [1, 18], [1, 16], [4, 16], [4, 18], [1, 18]],
    pauseMin: 4,
    pauseMax: 7,
    speed: 1.15,
  },
];

export interface GuardDef {
  id: string;
  name: string;
  route: ReadonlyArray<readonly [number, number]>;
  speed: number;
}

export const GUARD_DEFS: readonly GuardDef[] = [
  {
    id: 'marge',
    name: 'Marge',
    route: [
      [3, 7], [15, 7], [15, 3], [21, 3], [24, 3], [24, 5], [25, 7], [28, 7], [28, 8],
      [20, 8], [10, 8], [3, 8],
    ],
    speed: 2.85,
  },
  {
    id: 'dwayne',
    name: 'Dwayne',
    route: [[5, 8], [5, 9], [5, 10], [6, 11], [10, 11], [10, 10], [12, 10], [12, 9], [12, 8], [8, 8]],
    speed: 2.8,
  },
  {
    id: 'roz',
    name: 'Roz',
    route: [
      [21, 10], [24, 10], [24, 9], [25, 8], [28, 8], [28, 9], [28, 10], [28, 13], [24, 13],
      [22, 13], [21, 12],
    ],
    speed: 2.9,
  },
  {
    id: 'tony',
    name: 'Big Tony',
    route: [
      [22, 17], [25, 17], [27, 17], [27, 20], [25, 20], [22, 20], [21, 19], [21, 17], [21, 18],
      [20, 18], [21, 18], [21, 17],
    ],
    speed: 2.75,
  },
];

export const PLAYER_COLORS: readonly string[] = [
  '#ffcc33',
  '#ff6b6b',
  '#4ecdc4',
  '#a78bfa',
  '#f472b6',
  '#fb923c',
  '#34d399',
  '#60a5fa',
];

export interface AgentDef {
  id: string;
  name: string;
  role: string;
  color: string;
  backstory: string;
  motive: string;
}

/** Playable MPC operatives. Each has a past — and a reason to walk into this office with a contract. */
export const AGENT_DEFS: readonly AgentDef[] = [
  {
    id: 'mango',
    name: 'Mango Vega',
    role: 'The Fallen HR Rep',
    color: '#ffcc33',
    backstory:
      'Fired after finding the toxicity spreadsheet with the CEO’s name on it. She knows where every skeleton is filed — and exactly which filing cabinet.',
    motive: 'They destroyed your reputation. Now you’re returning the favor, one signed contract at a time.',
  },
  {
    id: 'wrench',
    name: 'Wrench Okafor',
    role: 'IT Ghost',
    color: '#4ecdc4',
    backstory:
      'A sysadmin scapegoated for a breach he reported. Locked out of every system, but never out of the building.',
    motive: 'They deleted your admin account. You still remember every password — and every person who signed off.',
  },
  {
    id: 'peaches',
    name: 'Peaches Duval',
    role: 'Sales Turncoat',
    color: '#ff6b6b',
    backstory:
      'The company’s top closer until a VP’s nephew stole her biggest account. She kept the client list and a grudge.',
    motive: 'They stole your accounts. You’re here to close a different kind of deal.',
  },
  {
    id: 'vesper',
    name: 'Vesper Quinn',
    role: 'Backstabbing Lawyer',
    color: '#a78bfa',
    backstory:
      'An ex-associate who kept copies of every document the partners thought they shredded.',
    motive: 'You read the fine print. Someone in that building buried your case — and you have the paperwork.',
  },
  {
    id: 'biscuit',
    name: 'Biscuit Nash',
    role: 'Union Fixer',
    color: '#f472b6',
    backstory:
      'A shop steward who watched a whistleblower get escorted out with a box and a gag order.',
    motive: 'You settle disputes. Today you’re settling one on behalf of everyone they stepped on.',
  },
  {
    id: 'nova',
    name: 'Nova Petrov',
    role: 'Burnout Auditor',
    color: '#fb923c',
    backstory:
      'A forensic accountant who worked 38 hours straight and found the money trail led to a corner office.',
    motive: 'You follow the numbers. They all point to whoever is on your contract.',
  },
];

export const DEFAULT_AGENT_ID = AGENT_DEFS[0]!.id;

export function npcDefById(id: string): NpcDef | undefined {
  return NPC_DEFS.find((n) => n.id === id);
}

export function agentDefById(id: string | null | undefined): AgentDef | undefined {
  return AGENT_DEFS.find((a) => a.id === id);
}

export function sanitizeAgentId(raw: unknown): string {
  const def = AGENT_DEFS.find((a) => a.id === raw);
  return def ? def.id : DEFAULT_AGENT_ID;
}
